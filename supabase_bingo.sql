-- Bingo (second game in the GNP app): 75-ball, 5x5 B-I-N-G-O cards,
-- free center, any complete row/column/diagonal wins.
--
-- Run this once in the Supabase SQL editor (after supabase_schema.sql).
-- It is idempotent: safe to re-run.
--
-- Design notes:
-- * Cards are generated on the server and stored per player, so a
--   BINGO claim is validated against the stored card and the room's
--   called numbers inside bingo_claim() -- a false claim cannot win.
-- * Called numbers live as an int[] on the room, appended atomically
--   by bingo_call_next() under a row lock, so every player sees the
--   same calls in the same order via Realtime.
-- * Anon clients may only SELECT these tables. Every mutation goes
--   through the SECURITY DEFINER functions below (a tighter posture
--   than the GNP tables, which allow anon writes directly).
-- * Ties: when a claim succeeds, every other player whose card is
--   also complete with the numbers called so far is a co-winner
--   (winner_ids), so completing on the same ball draws fairly even
--   if one player presses BINGO first.

CREATE TABLE IF NOT EXISTS public.bingo_rooms (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  room_code text UNIQUE NOT NULL,
  status text NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'playing', 'finished')),
  host_player_id uuid,
  called_numbers integer[] NOT NULL DEFAULT ARRAY[]::integer[],
  current_number integer,
  winner_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  winning_line integer[] NOT NULL DEFAULT ARRAY[]::integer[], -- cell indices 0-24 of the claimer's line
  round integer NOT NULL DEFAULT 1,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.bingo_players (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES public.bingo_rooms(id) ON DELETE CASCADE,
  name text NOT NULL,
  seat integer NOT NULL, -- join order 0..n-1
  is_host boolean NOT NULL DEFAULT false,
  card integer[] NOT NULL, -- 25 numbers row-major, center (index 12) = 0 free space
  joined_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS bingo_players_room_seat_unique
  ON public.bingo_players (room_id, seat);

ALTER TABLE public.bingo_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bingo_players ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow anon read access on bingo_rooms" ON public.bingo_rooms;
CREATE POLICY "Allow anon read access on bingo_rooms"
  ON public.bingo_rooms FOR SELECT TO anon USING (true);
DROP POLICY IF EXISTS "Allow anon read access on bingo_players" ON public.bingo_players;
CREATE POLICY "Allow anon read access on bingo_players"
  ON public.bingo_players FOR SELECT TO anon USING (true);

REVOKE ALL ON public.bingo_rooms FROM anon, authenticated;
REVOKE ALL ON public.bingo_players FROM anon, authenticated;
GRANT SELECT ON public.bingo_rooms TO anon, authenticated;
GRANT SELECT ON public.bingo_players TO anon, authenticated;

-- Full row images so Realtime UPDATE payloads carry every column.
ALTER TABLE public.bingo_rooms REPLICA IDENTITY FULL;
ALTER TABLE public.bingo_players REPLICA IDENTITY FULL;

-- Generate a valid 75-ball card: B 1-15, I 16-30, N 31-45, G 46-60,
-- O 61-75, five distinct numbers per column, center free (0).
CREATE OR REPLACE FUNCTION public.bingo_generate_card()
RETURNS integer[] AS $$
DECLARE
  v_card integer[] := ARRAY[]::integer[];
  v_cols integer[][] := ARRAY[]::integer[][];
  v_col integer[];
  c int;
  r int;
BEGIN
  FOR c IN 0..4 LOOP
    SELECT array_agg(n) INTO v_col
    FROM (
      SELECT n FROM generate_series(c * 15 + 1, c * 15 + 15) AS n
      ORDER BY random()
      LIMIT 5
    ) s;
    v_cols := v_cols || ARRAY[v_col];
  END LOOP;
  FOR r IN 0..4 LOOP
    FOR c IN 0..4 LOOP
      v_card := v_card || v_cols[c + 1][r + 1];
    END LOOP;
  END LOOP;
  v_card[13] := 0; -- center cell (1-based position 13) is free
  RETURN v_card;
END;
$$ LANGUAGE plpgsql VOLATILE;

-- First complete winning line (cell indices 0-24) on a card given the
-- called numbers, or an empty array when there is no Bingo yet.
CREATE OR REPLACE FUNCTION public.bingo_winning_line(
  p_card integer[],
  p_called integer[]
) RETURNS integer[] AS $$
DECLARE
  v_lines integer[][] := ARRAY[
    ARRAY[0,1,2,3,4], ARRAY[5,6,7,8,9], ARRAY[10,11,12,13,14],
    ARRAY[15,16,17,18,19], ARRAY[20,21,22,23,24],
    ARRAY[0,5,10,15,20], ARRAY[1,6,11,16,21], ARRAY[2,7,12,17,22],
    ARRAY[3,8,13,18,23], ARRAY[4,9,14,19,24],
    ARRAY[0,6,12,18,24], ARRAY[4,8,12,16,20]
  ];
  v_line integer[];
  v_idx int;
  v_ok boolean;
BEGIN
  FOREACH v_line SLICE 1 IN ARRAY v_lines LOOP
    v_ok := true;
    FOREACH v_idx IN ARRAY v_line LOOP
      IF v_idx <> 12 AND NOT (p_card[v_idx + 1] = ANY (p_called)) THEN
        v_ok := false;
        EXIT;
      END IF;
    END LOOP;
    IF v_ok THEN
      RETURN v_line;
    END IF;
  END LOOP;
  RETURN ARRAY[]::integer[];
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- Create a room and seat the host. Returns {room_id, room_code, player_id}.
CREATE OR REPLACE FUNCTION public.bingo_create_room(p_name text)
RETURNS jsonb AS $$
DECLARE
  v_code text;
  v_room public.bingo_rooms;
  v_player_id uuid;
  v_attempt int;
BEGIN
  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'Please enter your name.';
  END IF;
  FOR v_attempt IN 1..20 LOOP
    v_code := 'BNG-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 4));
    BEGIN
      INSERT INTO public.bingo_rooms (room_code) VALUES (v_code)
      RETURNING * INTO v_room;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      v_room := NULL;
    END;
  END LOOP;
  IF v_room IS NULL THEN
    RAISE EXCEPTION 'Could not create a room. Please try again.';
  END IF;

  INSERT INTO public.bingo_players (room_id, name, seat, is_host, card)
  VALUES (v_room.id, trim(p_name), 0, true, public.bingo_generate_card())
  RETURNING id INTO v_player_id;

  UPDATE public.bingo_rooms SET host_player_id = v_player_id WHERE id = v_room.id;

  RETURN jsonb_build_object(
    'room_id', v_room.id,
    'room_code', v_code,
    'player_id', v_player_id
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Join a lobby as a new player (max 30). Rejoining an existing seat
-- is handled client-side by reclaiming the player row, like GNP.
CREATE OR REPLACE FUNCTION public.bingo_join_room(p_room_code text, p_name text)
RETURNS jsonb AS $$
DECLARE
  v_room public.bingo_rooms;
  v_count int;
  v_player_id uuid;
BEGIN
  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'Please enter your name.';
  END IF;
  SELECT * INTO v_room FROM public.bingo_rooms
  WHERE room_code = upper(trim(p_room_code)) FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Room not found. Please check the code and try again.';
  END IF;
  IF v_room.status <> 'lobby' THEN
    RAISE EXCEPTION 'This Bingo game already started. To rejoin your own game, enter the exact name you joined with.';
  END IF;
  SELECT count(*) INTO v_count FROM public.bingo_players WHERE room_id = v_room.id;
  IF v_count >= 30 THEN
    RAISE EXCEPTION 'Room is full (30/30 players joined).';
  END IF;

  INSERT INTO public.bingo_players (room_id, name, seat, is_host, card)
  VALUES (v_room.id, trim(p_name), v_count, false, public.bingo_generate_card())
  RETURNING id INTO v_player_id;

  RETURN jsonb_build_object(
    'room_id', v_room.id,
    'room_code', v_room.room_code,
    'player_id', v_player_id
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Host starts the game from the lobby (needs at least 2 players).
CREATE OR REPLACE FUNCTION public.bingo_start_game(p_room_id uuid, p_player_id uuid)
RETURNS void AS $$
DECLARE
  v_room public.bingo_rooms;
  v_count int;
BEGIN
  SELECT * INTO v_room FROM public.bingo_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Room not found.'; END IF;
  IF v_room.host_player_id <> p_player_id THEN
    RAISE EXCEPTION 'Only the host can start the game.';
  END IF;
  IF v_room.status <> 'lobby' THEN
    RAISE EXCEPTION 'Game already started.';
  END IF;
  SELECT count(*) INTO v_count FROM public.bingo_players WHERE room_id = p_room_id;
  IF v_count < 2 THEN
    RAISE EXCEPTION 'Wait for at least one more player to join.';
  END IF;
  UPDATE public.bingo_rooms
  SET status = 'playing', updated_at = now()
  WHERE id = p_room_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Host calls the next ball. Atomic under the room row lock, so
-- manual taps and auto-call can never call the same ball twice.
-- Returns the called number, or NULL when all 75 are out (the room
-- is then finished with every complete card as co-winner).
CREATE OR REPLACE FUNCTION public.bingo_call_next(p_room_id uuid, p_player_id uuid)
RETURNS integer AS $$
DECLARE
  v_room public.bingo_rooms;
  v_next int;
  v_winners uuid[];
BEGIN
  SELECT * INTO v_room FROM public.bingo_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Room not found.'; END IF;
  IF v_room.host_player_id <> p_player_id THEN
    RAISE EXCEPTION 'Only the host can call numbers.';
  END IF;
  IF v_room.status <> 'playing' THEN
    RETURN NULL;
  END IF;

  SELECT n INTO v_next
  FROM generate_series(1, 75) AS n
  WHERE NOT (n = ANY (v_room.called_numbers))
  ORDER BY random()
  LIMIT 1;

  IF v_next IS NULL THEN
    SELECT array_agg(id ORDER BY seat) INTO v_winners
    FROM public.bingo_players
    WHERE room_id = p_room_id
      AND array_length(public.bingo_winning_line(card, v_room.called_numbers), 1) IS NOT NULL;
    UPDATE public.bingo_rooms
    SET status = 'finished',
        winner_ids = coalesce(v_winners, ARRAY[]::uuid[]),
        updated_at = now()
    WHERE id = p_room_id;
    RETURN NULL;
  END IF;

  UPDATE public.bingo_rooms
  SET called_numbers = called_numbers || v_next,
      current_number = v_next,
      updated_at = now()
  WHERE id = p_room_id;
  RETURN v_next;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Claim BINGO. Validated server-side against the stored card and the
-- called numbers. A false claim returns {ok:false,...} and the game
-- continues. A true claim finishes the room; anyone else whose card
-- is also complete on the same calls is a co-winner (fair tie).
CREATE OR REPLACE FUNCTION public.bingo_claim(p_room_id uuid, p_player_id uuid)
RETURNS jsonb AS $$
DECLARE
  v_room public.bingo_rooms;
  v_player public.bingo_players;
  v_line integer[];
  v_winners uuid[];
BEGIN
  SELECT * INTO v_room FROM public.bingo_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Room not found.'; END IF;
  SELECT * INTO v_player FROM public.bingo_players
  WHERE id = p_player_id AND room_id = p_room_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Player not in room.'; END IF;
  IF v_room.status = 'finished' THEN
    RETURN jsonb_build_object('ok', false, 'message', 'This game is already finished.');
  END IF;
  IF v_room.status <> 'playing' THEN
    RETURN jsonb_build_object('ok', false, 'message', 'The game has not started yet.');
  END IF;

  v_line := public.bingo_winning_line(v_player.card, v_room.called_numbers);
  IF array_length(v_line, 1) IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'message', 'Not yet — no complete row, column, or diagonal on your card. Keep playing!'
    );
  END IF;

  SELECT array_agg(id ORDER BY seat) INTO v_winners
  FROM public.bingo_players
  WHERE room_id = p_room_id
    AND array_length(public.bingo_winning_line(card, v_room.called_numbers), 1) IS NOT NULL;

  UPDATE public.bingo_rooms
  SET status = 'finished',
      winner_ids = coalesce(v_winners, ARRAY[p_player_id]),
      winning_line = v_line,
      updated_at = now()
  WHERE id = p_room_id;

  RETURN jsonb_build_object(
    'ok', true,
    'message', 'BINGO!',
    'winner_ids', coalesce(v_winners, ARRAY[p_player_id]),
    'winning_line', v_line
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Play again: fresh cards for everyone, calls cleared, back to the
-- lobby so new players can join before the host starts the next
-- round. Race-safe and idempotent like GNP's rematch_room: only a
-- finished room can be reset, a second call is a safe no-op.
CREATE OR REPLACE FUNCTION public.bingo_rematch(p_room_id uuid, p_player_id uuid)
RETURNS boolean AS $$
DECLARE
  v_room public.bingo_rooms;
BEGIN
  SELECT * INTO v_room FROM public.bingo_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Room not found.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.bingo_players
    WHERE id = p_player_id AND room_id = p_room_id
  ) THEN
    RAISE EXCEPTION 'Player not in room.';
  END IF;
  IF v_room.status <> 'finished' THEN
    RETURN false;
  END IF;

  UPDATE public.bingo_players
  SET card = public.bingo_generate_card()
  WHERE room_id = p_room_id;

  UPDATE public.bingo_rooms
  SET status = 'lobby',
      called_numbers = ARRAY[]::integer[],
      current_number = NULL,
      winner_ids = ARRAY[]::uuid[],
      winning_line = ARRAY[]::integer[],
      round = round + 1,
      updated_at = now()
  WHERE id = p_room_id;
  RETURN true;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

GRANT EXECUTE ON FUNCTION public.bingo_create_room(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bingo_join_room(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bingo_start_game(uuid, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bingo_call_next(uuid, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bingo_claim(uuid, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bingo_rematch(uuid, uuid) TO anon, authenticated;

-- Realtime sync for rooms and players.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public' AND tablename = 'bingo_rooms'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.bingo_rooms;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public' AND tablename = 'bingo_players'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.bingo_players;
  END IF;
END $$;
