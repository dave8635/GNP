-- Create rooms table
CREATE TABLE public.rooms (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  room_code text UNIQUE NOT NULL,
  status text NOT NULL DEFAULT 'waiting_for_opponent', -- 'waiting_for_opponent', 'choosing_secret', 'playing', 'game_over'
  player_count integer NOT NULL DEFAULT 2 CHECK (player_count BETWEEN 2 AND 20), -- creator-chosen; 2 = classic, 3+ = rotation
  current_turn_id uuid,
  winner_id uuid, -- single winner; NULL on a draw (see winner_ids)
  winner_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[], -- all winners; >1 means draw
  rematch_count integer NOT NULL DEFAULT 0, -- increments each rematch; targets shuffle
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Create players table
CREATE TABLE public.players (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  room_id uuid REFERENCES public.rooms(id) ON DELETE CASCADE,
  name text NOT NULL,
  seat integer, -- join order 0..player_count-1; defines rotation/targets
  is_ready boolean DEFAULT false,
  joined_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Add foreign keys for rooms that reference players
ALTER TABLE public.rooms ADD CONSTRAINT fk_current_turn FOREIGN KEY (current_turn_id) REFERENCES public.players(id) ON DELETE SET NULL;
ALTER TABLE public.rooms ADD CONSTRAINT fk_winner FOREIGN KEY (winner_id) REFERENCES public.players(id) ON DELETE SET NULL;

-- Create player_secrets table (kept separate to easily hide via RLS)
CREATE TABLE public.player_secrets (
  player_id uuid PRIMARY KEY REFERENCES public.players(id) ON DELETE CASCADE,
  room_id uuid REFERENCES public.rooms(id) ON DELETE CASCADE,
  secret_number text NOT NULL
);

-- Create guesses table
CREATE TABLE public.guesses (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  room_id uuid REFERENCES public.rooms(id) ON DELETE CASCADE,
  player_id uuid REFERENCES public.players(id) ON DELETE CASCADE,
  target_player_id uuid REFERENCES public.players(id) ON DELETE SET NULL, -- whose secret was guessed
  guess text NOT NULL,
  number_score integer NOT NULL,
  position_score integer NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- One player per seat in a room
CREATE UNIQUE INDEX players_room_seat_unique
  ON public.players (room_id, seat)
  WHERE seat IS NOT NULL;

-- Enable RLS
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guesses ENABLE ROW LEVEL SECURITY;

-- Allow anonymous access to everything for simplicity, except for player_secrets which is selectively readable.
-- Note: In a true production app with auth, you'd restrict this based on user session.
-- Here we'll use an anonymous flow where the client uses a locally generated player_id (uuid) or similar,
-- but since Supabase by default provides an anon key, we'll just allow all operations for anon on rooms/players/guesses.

CREATE POLICY "Allow anon read access on rooms" ON public.rooms FOR SELECT TO anon USING (true);
CREATE POLICY "Allow anon insert on rooms" ON public.rooms FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "Allow anon update on rooms" ON public.rooms FOR UPDATE TO anon USING (true);
CREATE POLICY "Allow anon delete on rooms" ON public.rooms FOR DELETE TO anon USING (true);

CREATE POLICY "Allow anon read access on players" ON public.players FOR SELECT TO anon USING (true);
CREATE POLICY "Allow anon insert on players" ON public.players FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "Allow anon update on players" ON public.players FOR UPDATE TO anon USING (true);
CREATE POLICY "Allow anon delete on players" ON public.players FOR DELETE TO anon USING (true);

CREATE POLICY "Allow anon read access on guesses" ON public.guesses FOR SELECT TO anon USING (true);
CREATE POLICY "Allow anon insert on guesses" ON public.guesses FOR INSERT TO anon WITH CHECK (true);
CREATE POLICY "Allow anon delete on guesses" ON public.guesses FOR DELETE TO anon USING (true);

-- SECRETS POLICY:
-- You can only read secrets if the game is over.
CREATE POLICY "Allow reading secrets if game over" ON public.player_secrets FOR SELECT TO anon 
USING (
  (SELECT status FROM public.rooms WHERE id = room_id) = 'game_over'
);
-- We allow insertion of secrets freely by anyone (since they create their own secret)
CREATE POLICY "Allow anon insert on player_secrets" ON public.player_secrets FOR INSERT TO anon WITH CHECK (true);
-- Allow delete for rematch
CREATE POLICY "Allow anon delete on player_secrets" ON public.player_secrets FOR DELETE TO anon USING (true);

-- Function to submit a guess securely (bypasses RLS).
-- Generalized for any creator-chosen player count (2-20): join order
-- (seat) defines rotation; each player guesses the next player's secret
-- and the last guesses the first (A->B, B->C, ..., last->A). Equal-guesses rule mirrors
-- lib/game/outcome.ts decideMultiGuessOutcome: once someone cracks their
-- target, players with fewer guesses get equalizing final guesses in
-- rotation; at equal counts the cracker(s) with the fewest guesses win
-- (more than one = draw, winner_id NULL and winner_ids lists them all).
CREATE OR REPLACE FUNCTION submit_guess(
    p_room_id uuid,
    p_player_id uuid,
    p_guess text
) RETURNS void AS $$
DECLARE
    v_room record;
    v_players uuid[];
    v_n int;
    v_idx int;
    v_target_id uuid;
    v_target_secret text;
    v_number_score int := 0;
    v_position_score int := 0;
    v_counts int[];
    v_cracked boolean[];
    v_target_count int;
    v_pending uuid[];
    v_winners uuid[];
    i int;
    k int;
    v_char char(1);
BEGIN
    -- Validate guess format (4 unique digits, same as the client)
    IF p_guess !~ '^[0-9]{4}$'
       OR (SELECT count(DISTINCT ch) FROM regexp_split_to_table(p_guess, '') AS ch) <> 4 THEN
        RAISE EXCEPTION 'Guess must be 4 unique digits';
    END IF;

    -- Lock the room row so simultaneous guesses serialize
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Room not found';
    END IF;
    IF v_room.status != 'playing' THEN
        RAISE EXCEPTION 'Game is not in playing state';
    END IF;
    IF v_room.current_turn_id != p_player_id THEN
        RAISE EXCEPTION 'Not your turn';
    END IF;

    -- Players in rotation (seat) order
    SELECT array_agg(id ORDER BY seat NULLS LAST, joined_at, id)
    INTO v_players
    FROM public.players
    WHERE room_id = p_room_id;

    v_n := coalesce(array_length(v_players, 1), 0);
    IF v_n <> v_room.player_count THEN
        RAISE EXCEPTION 'Room is not full';
    END IF;

    v_idx := array_position(v_players, p_player_id);
    IF v_idx IS NULL THEN
        RAISE EXCEPTION 'Player not in room';
    END IF;

    -- Target is the next player in rotation
    v_target_id := v_players[(v_idx % v_n) + 1];

    SELECT secret_number INTO v_target_secret
    FROM public.player_secrets
    WHERE room_id = p_room_id AND player_id = v_target_id;

    IF v_target_secret IS NULL THEN
        RAISE EXCEPTION 'Target secret not found';
    END IF;

    -- Calculate scores
    FOR i IN 1..4 LOOP
        v_char := substr(p_guess, i, 1);
        IF substr(v_target_secret, i, 1) = v_char THEN
            v_position_score := v_position_score + 1;
            v_number_score := v_number_score + 1;
        ELSIF strpos(v_target_secret, v_char) > 0 THEN
            v_number_score := v_number_score + 1;
        END IF;
    END LOOP;

    -- Insert guess
    INSERT INTO public.guesses (room_id, player_id, target_player_id, guess, number_score, position_score)
    VALUES (p_room_id, p_player_id, v_target_id, p_guess, v_number_score, v_position_score);

    -- Per-player guess counts and cracked flags, aligned with v_players
    SELECT array_agg(cnt ORDER BY ord), array_agg(crk ORDER BY ord)
    INTO v_counts, v_cracked
    FROM (
        SELECT p.ord,
               count(g.id)::int AS cnt,
               coalesce(bool_or(g.position_score = 4), false) AS crk
        FROM unnest(v_players) WITH ORDINALITY AS p(id, ord)
        LEFT JOIN public.guesses g
          ON g.room_id = p_room_id AND g.player_id = p.id
        GROUP BY p.ord
    ) s;

    -- Fewest guesses any cracker needed; NULL while nobody has cracked
    v_target_count := NULL;
    FOR i IN 1..v_n LOOP
        IF v_cracked[i] AND (v_target_count IS NULL OR v_counts[i] < v_target_count) THEN
            v_target_count := v_counts[i];
        END IF;
    END LOOP;

    IF v_target_count IS NULL THEN
        -- Nobody cracked yet: next player in rotation
        UPDATE public.rooms
        SET current_turn_id = v_players[(v_idx % v_n) + 1]
        WHERE id = p_room_id;
    ELSE
        -- Players still owed an equalizing final guess, in rotation
        -- order starting after the guesser
        v_pending := ARRAY[]::uuid[];
        FOR k IN 1..(v_n - 1) LOOP
            i := ((v_idx - 1 + k) % v_n) + 1;
            IF v_counts[i] < v_target_count THEN
                v_pending := v_pending || v_players[i];
            END IF;
        END LOOP;

        IF array_length(v_pending, 1) IS NOT NULL THEN
            -- Final guesses remain; status stays 'playing' so the
            -- secrets stay hidden
            UPDATE public.rooms
            SET current_turn_id = v_pending[1]
            WHERE id = p_room_id;
        ELSE
            -- Counts are equal: cracker(s) at the target count win
            v_winners := ARRAY[]::uuid[];
            FOR i IN 1..v_n LOOP
                IF v_cracked[i] AND v_counts[i] = v_target_count THEN
                    v_winners := v_winners || v_players[i];
                END IF;
            END LOOP;

            UPDATE public.rooms
            SET status = 'game_over',
                winner_ids = v_winners,
                winner_id = CASE
                    WHEN array_length(v_winners, 1) = 1 THEN v_winners[1]
                    ELSE NULL
                END,
                current_turn_id = NULL
            WHERE id = p_room_id;
        END IF;
    END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to lock in a secret and start the game once every player in
-- the room has locked one in. 2-player keeps the random first turn;
-- 3+ players start with seat A so rotation follows join order.
CREATE OR REPLACE FUNCTION lock_in_secret(
    p_room_id uuid,
    p_player_id uuid,
    p_secret text
) RETURNS void AS $$
DECLARE
    v_room record;
    v_player_total int;
    v_ready_count int;
    v_first_player_id uuid;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Room not found';
    END IF;
    IF v_room.status IN ('playing', 'game_over') THEN
        RAISE EXCEPTION 'Game already started';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.players
        WHERE id = p_player_id AND room_id = p_room_id
    ) THEN
        RAISE EXCEPTION 'Player not in room';
    END IF;

    -- Insert the secret
    INSERT INTO public.player_secrets (player_id, room_id, secret_number)
    VALUES (p_player_id, p_room_id, p_secret)
    ON CONFLICT (player_id) DO UPDATE SET secret_number = EXCLUDED.secret_number;

    -- Mark player as ready
    UPDATE public.players SET is_ready = true WHERE id = p_player_id;

    SELECT count(*), count(*) FILTER (WHERE is_ready)
    INTO v_player_total, v_ready_count
    FROM public.players
    WHERE room_id = p_room_id;

    IF v_player_total = v_room.player_count
       AND v_ready_count = v_room.player_count THEN
        IF v_room.player_count > 2 THEN
            SELECT id INTO v_first_player_id
            FROM public.players
            WHERE room_id = p_room_id
            ORDER BY seat NULLS LAST, joined_at, id
            LIMIT 1;
        ELSE
            SELECT id INTO v_first_player_id
            FROM public.players
            WHERE room_id = p_room_id
            ORDER BY random()
            LIMIT 1;
        END IF;

        UPDATE public.rooms
        SET status = 'playing',
            current_turn_id = v_first_player_id,
            winner_id = NULL,
            winner_ids = ARRAY[]::uuid[]
        WHERE id = p_room_id;
    END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Rematch: atomically reset a finished room for a new game, shuffling
-- the rotation so targets change. Seats are randomly reassigned to form
-- a new cycle; for 3+ players the shuffle is retried until EVERY player
-- has a different target than the previous game (always possible for
-- N>=3). For 2 players targets necessarily stay each other.
-- Race-safe: the room row is locked, and only a game_over room can be
-- rematched -- a second simultaneous call sees choosing_secret and
-- returns false without shuffling again (idempotent).
CREATE OR REPLACE FUNCTION rematch_room(
    p_room_id uuid,
    p_player_id uuid
) RETURNS boolean AS $$
DECLARE
    v_room record;
    v_old uuid[];
    v_new uuid[];
    v_n int;
    v_attempt int;
    v_ok boolean;
    i int;
    j int;
BEGIN
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Room not found';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.players
        WHERE id = p_player_id AND room_id = p_room_id
    ) THEN
        RAISE EXCEPTION 'Player not in room';
    END IF;
    IF v_room.status != 'game_over' THEN
        -- Already rematched (or game still running): safe no-op.
        RETURN false;
    END IF;

    SELECT array_agg(id ORDER BY seat NULLS LAST, joined_at, id)
    INTO v_old
    FROM public.players
    WHERE room_id = p_room_id;
    v_n := coalesce(array_length(v_old, 1), 0);

    -- Clear the finished game
    DELETE FROM public.guesses WHERE room_id = p_room_id;
    DELETE FROM public.player_secrets WHERE room_id = p_room_id;
    UPDATE public.players SET is_ready = false WHERE room_id = p_room_id;

    IF v_n >= 3 THEN
        -- Shuffle seats until nobody keeps their previous target.
        v_ok := false;
        FOR v_attempt IN 1..200 LOOP
            SELECT array_agg(id ORDER BY random())
            INTO v_new
            FROM public.players
            WHERE room_id = p_room_id;
            v_ok := true;
            FOR j IN 1..v_n LOOP
                i := array_position(v_old, v_new[j]);
                IF v_new[(j % v_n) + 1] = v_old[(i % v_n) + 1] THEN
                    v_ok := false;
                    EXIT;
                END IF;
            END LOOP;
            EXIT WHEN v_ok;
        END LOOP;
        IF NOT v_ok THEN
            -- Extremely unlikely fallback: reverse the cycle, which
            -- gives everyone a different target for N>=3.
            SELECT array_agg(id ORDER BY ord DESC) INTO v_new
            FROM unnest(v_old) WITH ORDINALITY AS t(id, ord);
        END IF;

        -- Two-phase seat update to respect the unique (room_id, seat) index
        UPDATE public.players SET seat = seat + 1000 WHERE room_id = p_room_id;
        FOR j IN 1..v_n LOOP
            UPDATE public.players SET seat = j - 1 WHERE id = v_new[j];
        END LOOP;
    END IF;

    UPDATE public.rooms
    SET status = 'choosing_secret',
        winner_id = NULL,
        winner_ids = ARRAY[]::uuid[],
        current_turn_id = NULL,
        rematch_count = rematch_count + 1
    WHERE id = p_room_id;
    RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
