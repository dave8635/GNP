'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { supabase } from '@/lib/supabase/client';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

export default function JoinGame() {
  const router = useRouter();
  const [name, setName] = React.useState('');
  const [roomCode, setRoomCode] = React.useState('');
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState('');

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !roomCode.trim()) {
      setError('Please enter both your name and a room code.');
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      const code = roomCode.trim().toUpperCase();

      // Check if room exists
      const { data: roomData, error: roomError } = await supabase
        .from('rooms')
        .select('*')
        .eq('room_code', code)
        .single();

      if (roomError || !roomData) {
        throw new Error('Room not found. Please check the code and try again.');
      }

      // Check if room is joinable
      if (roomData.status !== 'waiting_for_opponent') {
        throw new Error('This game has already started or finished.');
      }

      // Check player count (should be exactly 1 if waiting for opponent)
      const { count, error: countError } = await supabase
        .from('players')
        .select('*', { count: 'exact', head: true })
        .eq('room_id', roomData.id);

      if (countError) throw countError;
      
      if (count && count >= 2) {
        throw new Error('Room is full.');
      }

      // Join room by creating player
      const { data: playerData, error: playerError } = await supabase
        .from('players')
        .insert([{ room_id: roomData.id, name: name.trim() }])
        .select()
        .single();

      if (playerError) throw playerError;

      // Transition room state to choosing_secret
      await supabase
        .from('rooms')
        .update({ status: 'choosing_secret' })
        .eq('id', roomData.id);

      // Save player ID
      localStorage.setItem(`gnp_player_${code}`, playerData.id);

      // Navigate to game room
      router.push(`/game/${code}`);
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Failed to join game.');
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
          <h1 className="text-3xl font-black text-white mb-2">JOIN GAME</h1>
          <p className="text-slate-400">Enter a room code to challenge your opponent.</p>
        </div>

        <form onSubmit={handleJoin} className="space-y-6">
          <div>
            <label className="block text-sm font-bold text-slate-300 mb-2">YOUR NAME</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-slate-950 border-2 border-slate-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors"
              placeholder="e.g. Alex"
              maxLength={15}
              autoFocus
            />
          </div>
          
          <div>
            <label className="block text-sm font-bold text-slate-300 mb-2">ROOM CODE</label>
            <input
              type="text"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              className="w-full bg-slate-950 border-2 border-slate-800 rounded-xl px-4 py-3 text-white font-mono uppercase focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors"
              placeholder="GNP-XXXX"
              maxLength={10}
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
            disabled={isLoading || !name.trim() || !roomCode.trim()}
          >
            {isLoading ? 'JOINING...' : 'JOIN GAME'}
          </Button>
        </form>
      </motion.div>
    </div>
  );
}
