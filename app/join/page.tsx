'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { supabase } from '@/lib/supabase/client';
import { loadOnlineSession, saveOnlineSession } from '@/lib/game/persistence';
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

      // Already in this room on this browser? Resume instead of joining twice.
      const saved = loadOnlineSession();
      if (saved && saved.roomCode === code) {
        router.push(`/game/${code}`);
        return;
      }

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

      const playerCount: number =
        Number.isInteger(roomData.player_count) && roomData.player_count >= 2
          ? Math.min(roomData.player_count, 20)
          : 2;

      // Join with the next free seat. Retry once if someone grabbed the
      // same seat at the same moment (unique index on room+seat).
      let playerData: { id: string } | null = null;
      for (let attempt = 0; attempt < 2 && !playerData; attempt++) {
        const { count, error: countError } = await supabase
          .from('players')
          .select('*', { count: 'exact', head: true })
          .eq('room_id', roomData.id);

        if (countError) throw countError;
        const joined = count ?? 0;
        if (joined >= playerCount) {
          throw new Error(`Room is full (${playerCount}/${playerCount} players joined).`);
        }

        const { data, error: playerError } = await supabase
          .from('players')
          .insert([{ room_id: roomData.id, name: name.trim(), seat: joined }])
          .select()
          .single();

        if (!playerError) {
          playerData = data;
          // Last player in? Move everyone to secret-choosing.
          if (joined + 1 >= playerCount) {
            await supabase
              .from('rooms')
              .update({ status: 'choosing_secret' })
              .eq('id', roomData.id);
          }
        } else if (attempt === 1) {
          throw playerError;
        }
      }

      if (!playerData) {
        throw new Error('Failed to join game. Please try again.');
      }

      // Persist the session in this browser only, so a reload or lost
      // connection can re-enter the same match.
      saveOnlineSession({
        roomCode: code,
        playerId: playerData.id,
        playerName: name.trim(),
        playerCount,
      });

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
          <p className="text-slate-400">Enter a room code to join the match.</p>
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
