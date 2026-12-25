-- Create rooms table
CREATE TABLE public.rooms (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  room_code text UNIQUE NOT NULL,
  status text NOT NULL DEFAULT 'waiting_for_opponent', -- 'waiting_for_opponent', 'choosing_secret', 'playing', 'game_over'
  current_turn_id uuid,
  winner_id uuid,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Create players table
CREATE TABLE public.players (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  room_id uuid REFERENCES public.rooms(id) ON DELETE CASCADE,
  name text NOT NULL,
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
  guess text NOT NULL,
  number_score integer NOT NULL,
  position_score integer NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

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

-- Function to submit a guess securely (bypasses RLS)
CREATE OR REPLACE FUNCTION submit_guess(
    p_room_id uuid,
    p_player_id uuid,
    p_guess text
) RETURNS void AS $$
DECLARE
    v_room record;
    v_opponent_id uuid;
    v_opponent_secret text;
    v_number_score int := 0;
    v_position_score int := 0;
    v_my_count int := 0;
    v_opponent_count int := 0;
    v_opponent_cracked boolean := false;
    i int;
    v_char char(1);
BEGIN
    -- Validate room and turn
    SELECT * INTO v_room FROM public.rooms WHERE id = p_room_id;
    IF v_room.status != 'playing' THEN
        RAISE EXCEPTION 'Game is not in playing state';
    END IF;
    IF v_room.current_turn_id != p_player_id THEN
        RAISE EXCEPTION 'Not your turn';
    END IF;
    
    -- Get opponent's secret
    SELECT secret_number INTO v_opponent_secret 
    FROM public.player_secrets 
    WHERE room_id = p_room_id AND player_id != p_player_id
    LIMIT 1;
    
    IF v_opponent_secret IS NULL THEN
        RAISE EXCEPTION 'Opponent secret not found';
    END IF;
    
    -- Calculate scores
    FOR i IN 1..4 LOOP
        v_char := substr(p_guess, i, 1);
        IF substr(v_opponent_secret, i, 1) = v_char THEN
            v_position_score := v_position_score + 1;
            v_number_score := v_number_score + 1;
        ELSIF strpos(v_opponent_secret, v_char) > 0 THEN
            v_number_score := v_number_score + 1;
        END IF;
    END LOOP;
    
    -- Insert guess
    INSERT INTO public.guesses (room_id, player_id, guess, number_score, position_score)
    VALUES (p_room_id, p_player_id, p_guess, v_number_score, v_position_score);

    -- Equal-guesses rule (mirrors lib/game/outcome.ts):
    -- Players alternate, so the first cracker may have taken one more guess
    -- than the opponent. The game does not end yet then: the opponent gets
    -- one final equalizing guess. Crack it too -> draw (winner_id NULL);
    -- miss -> the first cracker wins. Cracking at equal guess counts wins
    -- immediately, because the opponent already had their equal chance.
    SELECT id INTO v_opponent_id
    FROM public.players
    WHERE room_id = p_room_id AND id != p_player_id
    LIMIT 1;

    SELECT count(*) INTO v_my_count
    FROM public.guesses
    WHERE room_id = p_room_id AND player_id = p_player_id;

    SELECT count(*) INTO v_opponent_count
    FROM public.guesses
    WHERE room_id = p_room_id AND player_id = v_opponent_id;

    SELECT EXISTS (
        SELECT 1 FROM public.guesses
        WHERE room_id = p_room_id
          AND player_id = v_opponent_id
          AND position_score = 4
    ) INTO v_opponent_cracked;

    IF v_position_score = 4 THEN
        IF v_opponent_cracked THEN
            -- Equalizing guess also cracked it: draw.
            UPDATE public.rooms SET status = 'game_over', winner_id = NULL WHERE id = p_room_id;
        ELSIF v_my_count > v_opponent_count THEN
            -- First crack, but opponent has had fewer guesses: they get
            -- one final equalizing guess. Status stays 'playing', so the
            -- secrets stay hidden.
            UPDATE public.rooms SET current_turn_id = v_opponent_id WHERE id = p_room_id;
        ELSE
            -- Equal guess counts: immediate win.
            UPDATE public.rooms SET status = 'game_over', winner_id = p_player_id WHERE id = p_room_id;
        END IF;
    ELSIF v_opponent_cracked THEN
        -- This was the equalizing guess and it missed: first cracker wins.
        UPDATE public.rooms SET status = 'game_over', winner_id = v_opponent_id WHERE id = p_room_id;
    ELSE
        -- Change turn to opponent
        UPDATE public.rooms SET current_turn_id = v_opponent_id WHERE id = p_room_id;
    END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to lock in a secret and optionally start the game
CREATE OR REPLACE FUNCTION lock_in_secret(
    p_room_id uuid,
    p_player_id uuid,
    p_secret text
) RETURNS void AS $$
DECLARE
    v_ready_count int;
    v_first_player_id uuid;
BEGIN
    -- Insert the secret
    INSERT INTO public.player_secrets (player_id, room_id, secret_number)
    VALUES (p_player_id, p_room_id, p_secret)
    ON CONFLICT (player_id) DO UPDATE SET secret_number = EXCLUDED.secret_number;

    -- Mark player as ready
    UPDATE public.players SET is_ready = true WHERE id = p_player_id;

    -- Check if both are ready
    SELECT count(*) INTO v_ready_count FROM public.players WHERE room_id = p_room_id AND is_ready = true;
    
    IF v_ready_count = 2 THEN
        -- Randomly select first turn
        SELECT id INTO v_first_player_id FROM public.players WHERE room_id = p_room_id ORDER BY random() LIMIT 1;
        
        UPDATE public.rooms 
        SET status = 'playing', current_turn_id = v_first_player_id
        WHERE id = p_room_id;
    END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
