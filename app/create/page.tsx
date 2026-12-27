'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { supabase } from '@/lib/supabase/client';
import { saveOnlineSession } from '@/lib/game/persistence';
import { cn } from '@/components/ui/Button';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

export default function CreateGame() {
  const router = useRouter();
  const [name, setName] = React.useState('');
  const [playerCount, setPlayerCount] = React.useState<2 | 3>(2);
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter your name.');
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      // Generate a random room code
      const roomCode = 'GNP-' + Math.random().toString(36).substring(2, 6).toUpperCase();

      // Create room
      const { data: roomData, error: roomError } = await supabase
        .from('rooms')
        .insert([{ room_code: roomCode, status: 'waiting_for_opponent', player_count: playerCount }])
        .select()
        .single();

      if (roomError) throw roomError;

      // Create player
      const { data: playerData, error: playerError } = await supabase
        .from('players')
        .insert([{ room_id: roomData.id, name: name.trim(), seat: 0 }])
        .select()
        .single();

      if (playerError) throw playerError;

      // Persist the session in this browser only, so a reload or lost
      // connection can re-enter the same match.
      saveOnlineSession({
        roomCode,
        playerId: playerData.id,
        playerName: name.trim(),
        playerCount,
      });

      // Navigate to game room
      router.push(`/game/${roomCode}`);
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Failed to create game. Please try again.');
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6">
      <div className="absolute top-8 left-8">
        <Link href="/">
          <Button variant="ghost" className="gap-2">
            <ArrowLeft className="w-5 h-5" /> Back
          </Button>
        </Link>
      </div>

      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-8 shadow-2xl"
      >
        <div className="text-center mb-8">
          <h1 className="text-3xl font-black text-white mb-2">CREATE GAME</h1>
          <p className="text-slate-400">Set up a new match and invite your opponents.</p>
        </div>

        <form onSubmit={handleCreate} className="space-y-6">
          <div>
            <label className="block text-sm font-bold text-slate-300 mb-2">YOUR NAME</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-slate-950 border-2 border-slate-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors"
              placeholder="e.g. Dawit"
              maxLength={15}
              autoFocus
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-300 mb-2">PLAYERS</label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setPlayerCount(2)}
                className={cn(
                  'rounded-xl border-2 px-4 py-3 text-left transition-colors',
                  playerCount === 2
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-slate-800 bg-slate-950 hover:border-slate-600'
                )}
              >
                <span className="block font-black text-white">2 PLAYERS</span>
                <span className="block text-xs text-slate-400 mt-1">Classic head-to-head.</span>
              </button>
              <button
                type="button"
                onClick={() => setPlayerCount(3)}
                className={cn(
                  'rounded-xl border-2 px-4 py-3 text-left transition-colors',
                  playerCount === 3
                    ? 'border-amber-500 bg-amber-500/10'
                    : 'border-slate-800 bg-slate-950 hover:border-slate-600'
                )}
              >
                <span className="block font-black text-white">3 PLAYERS 🔺</span>
                <span className="block text-xs text-slate-400 mt-1">
                  Triangle: A guesses B, B guesses C, C guesses A.
                </span>
              </button>
            </div>
          </div>

          {error && (
            <div className="text-red-400 text-sm font-medium bg-red-950/30 border border-red-900/50 rounded-lg p-3">
              {error}
            </div>
          )}

          <Button 
            type="submit" 
            className="w-full text-lg" 
            disabled={isLoading || !name.trim()}
          >
            {isLoading ? 'CREATING...' : 'CREATE ROOM'}
          </Button>
        </form>
      </motion.div>
    </div>
  );
}
