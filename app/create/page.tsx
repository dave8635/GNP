'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { supabase } from '@/lib/supabase/client';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

export default function CreateGame() {
  const router = useRouter();
  const [name, setName] = React.useState('');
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
        .insert([{ room_code: roomCode, status: 'waiting_for_opponent' }])
        .select()
        .single();

      if (roomError) throw roomError;

      // Create player
      const { data: playerData, error: playerError } = await supabase
        .from('players')
        .insert([{ room_id: roomData.id, name: name.trim() }])
        .select()
        .single();

      if (playerError) throw playerError;

      // Save player ID to local storage so the game page knows who we are
      localStorage.setItem(`gnp_player_${roomCode}`, playerData.id);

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
          <p className="text-slate-400">Set up a new match and invite an opponent.</p>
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
