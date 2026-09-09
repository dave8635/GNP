-- Enable realtime for the tables so the game updates instantly
alter publication supabase_realtime add table public.rooms;
alter publication supabase_realtime add table public.players;
alter publication supabase_realtime add table public.guesses;
