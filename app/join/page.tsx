'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { supabase } from '@/lib/supabase/client';
import { loadOnlineSession, saveOnlineSession } from '@/lib/game/persistence';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

interface RoomPlayer {
  id: string;
  name: string;
  seat: number | null;
}

interface ReclaimState {
  code: string;
  roomId: string;
  playerCount: number;
  candidates: RoomPlayer[];
  canJoinNew: boolean;
}

export default function JoinGame() {
  const router = useRouter();
  const [name, setName] = React.useState('');
  const [roomCode, setRoomCode] = React.useState('');
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [reclaim, setReclaim] = React.useState<ReclaimState | null>(null);

  // Reclaim an existing seat (e.g. after exiting or discarding the
  // saved resume session): restore this browser's session for that
  // player and enter the match at its current state. No duplicate
  // player is created.
  const reclaimSeat = (state: ReclaimState, player: RoomPlayer) => {
    saveOnlineSession({
      roomCode: state.code,
      playerId: player.id,
      playerName: player.name,
      playerCount: state.playerCount,
    });
    localStorage.setItem(`gnp_player_${state.code}`, player.id);
    router.push(`/game/${state.code}`);
  };

  const joinAsNewPlayer = async (
    code: string,
    roomId: string,
    playerCount: number
  ) => {
    // Join with the next free seat. Retry once if someone grabbed the
    // same seat at the same moment (unique index on room+seat).
    let playerData: { id: string } | null = null;
    for (let attempt = 0; attempt < 2 && !playerData; attempt++) {
      const { count, error: countError } = await supabase
        .from('players')
        .select('*', { count: 'exact', head: true })
        .eq('room_id', roomId);

      if (countError) throw countError;
      const joined = count ?? 0;
      if (joined >= playerCount) {
        throw new Error(`Room is full (${playerCount}/${playerCount} players joined).`);
      }

      const { data, error: playerError } = await supabase
        .from('players')
        .insert([{ room_id: roomId, name: name.trim(), seat: joined }])
        .select()
        .single();

      if (!playerError) {
        playerData = data;
        // Last player in? Move everyone to secret-choosing.
        if (joined + 1 >= playerCount) {
          await supabase
            .from('rooms')
            .update({ status: 'choosing_secret' })
            .eq('id', roomId);
        }
      } else if (attempt === 1) {
        throw playerError;
      }
    }

    if (!playerData) {
      throw new Error('Failed to join game. Please try again.');
    }

    saveOnlineSession({
      roomCode: code,
      playerId: playerData.id,
      playerName: name.trim(),
      playerCount,
    });
    localStorage.setItem(`gnp_player_${code}`, playerData.id);
    router.push(`/game/${code}`);
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !roomCode.trim()) {
      setError('Please enter both your name and a room code.');
      return;
    }

    setIsLoading(true);
    setError('');
    setReclaim(null);

    try {
      const code = roomCode.trim().toUpperCase();

      // Already in this room on this browser? Resume instead of joining twice.
      const saved = loadOnlineSession();
      if (saved && saved.roomCode === code) {
        router.push(`/game/${code}`);
        return;
      }

      const { data: roomData, error: roomError } = await supabase
        .from('rooms')
        .select('*')
        .eq('room_code', code)
        .single();

      if (roomError || !roomData) {
        throw new Error('Room not found. Please check the code and try again.');
      }

      const playerCount: number =
        Number.isInteger(roomData.player_count) && roomData.player_count >= 2
          ? Math.min(roomData.player_count, 20)
          : 2;

      const { data: playersData, error: playersError } = await supabase
        .from('players')
        .select('id, name, seat')
        .eq('room_id', roomData.id)
        .order('seat', { ascending: true, nullsFirst: false });
      if (playersError) throw playersError;
      const players = (playersData ?? []) as RoomPlayer[];

      // Rejoin-by-code: if this name already has a seat in the room,
      // reclaim it instead of creating a duplicate -- even mid-game,
      // after exiting, or after discarding the resume session.
      const matches = players.filter(
        p => p.name.trim().toLowerCase() === name.trim().toLowerCase()
      );
      const canJoinNew =
        roomData.status === 'waiting_for_opponent' &&
        players.length < playerCount;

      if (matches.length === 1 && !canJoinNew) {
        reclaimSeat(
          { code, roomId: roomData.id, playerCount, candidates: matches, canJoinNew },
          matches[0]
        );
        return;
      }
      if (matches.length > 0) {
        // Duplicate names, or lobby with open slots (rejoin vs new
        // player is ambiguous): let them pick.
        setReclaim({
          code,
          roomId: roomData.id,
          playerCount,
          candidates: matches,
          canJoinNew,
        });
        setIsLoading(false);
        return;
      }

      if (roomData.status !== 'waiting_for_opponent') {
        throw new Error(
          'This match is already in progress and no player with that name is in it. ' +
            'To rejoin your own match, enter the exact name you joined with.'
        );
      }
      if (!canJoinNew) {
        throw new Error(
          `Room is full (${playerCount}/${playerCount} players joined). ` +
            'If one of those players is you, enter the exact name you joined with to rejoin.'
        );
      }

      await joinAsNewPlayer(code, roomData.id, playerCount);
    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Failed to join game.');
      setIsLoading(false);
    }
  };

  const handleJoinNewFromReclaim = async () => {
    if (!reclaim) return;
    setIsLoading(true);
    setError('');
    try {
      await joinAsNewPlayer(reclaim.code, reclaim.roomId, reclaim.playerCount);
    } catch (err: any) {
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
          <p className="text-slate-400">Enter a room code to join — or rejoin your active match with the name you used.</p>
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

          {reclaim && (
            <div className="bg-slate-950 border border-amber-500/50 rounded-lg p-4 space-y-3">
              <p className="text-amber-200 text-sm font-bold">
                {reclaim.candidates.length > 1
                  ? 'More than one player has that name. Which seat is yours?'
                  : 'That name already has a seat in this match.'}
              </p>
              {reclaim.candidates.map(player => (
                <Button
                  key={player.id}
                  type="button"
                  className="w-full"
                  onClick={() => reclaimSeat(reclaim, player)}
                >
                  Rejoin as {player.name}
                  {player.seat !== null ? ` (seat ${player.seat + 1})` : ''}
                </Button>
              ))}
              {reclaim.canJoinNew && (
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full"
                  disabled={isLoading}
                  onClick={handleJoinNewFromReclaim}
                >
                  Join as a new player instead
                </Button>
              )}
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
