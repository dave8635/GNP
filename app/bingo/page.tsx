'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { supabase } from '@/lib/supabase/client';
import {
  saveBingoOnlineSession,
  loadBingoOnlineSession,
  clearBingoOnlineSession,
  loadBingoHistory,
  bingoHistorySummary,
  BingoHistoryRecord,
} from '@/lib/bingo/session';
import { loadSession } from '@/lib/game/persistence';
import {
  BINGO_KEYS,
  isBingoSoloSnapshot,
  isBingoLocalSnapshot,
} from '@/lib/bingo/session';
import { ArrowLeft, Play, Trash2, Users, Bot, Smartphone, Trophy } from 'lucide-react';

interface ResumeEntry {
  kind: 'online' | 'solo' | 'local';
  title: string;
  detail: string;
  href: string;
}

const inputClass =
  'w-full bg-slate-950 border-2 border-slate-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors';

export default function BingoHub() {
  const router = useRouter();
  const [createName, setCreateName] = React.useState('');
  const [joinName, setJoinName] = React.useState('');
  const [joinCode, setJoinCode] = React.useState('');
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [resumeEntries, setResumeEntries] = React.useState<ResumeEntry[]>([]);
  const [history, setHistory] = React.useState<BingoHistoryRecord[]>([]);

  /* eslint-disable react-hooks/set-state-in-effect -- hydrating from localStorage on mount */
  React.useEffect(() => {
    const entries: ResumeEntry[] = [];
    const solo = loadSession(BINGO_KEYS.solo, isBingoSoloSnapshot);
    if (solo && solo.status === 'playing') {
      entries.push({
        kind: 'solo',
        title: 'Resume Solo Bingo',
        detail: `vs ${solo.computerCards.length} computer card${solo.computerCards.length > 1 ? 's' : ''} · ${solo.called.length} balls called`,
        href: '/bingo/solo',
      });
    }
    const local = loadSession(BINGO_KEYS.local, isBingoLocalSnapshot);
    if (local && local.status === 'playing') {
      entries.push({
        kind: 'local',
        title: 'Resume Local Bingo',
        detail: `${local.names.join(', ')} · ${local.called.length} balls called`,
        href: '/bingo/local',
      });
    }
    setResumeEntries(entries);
    setHistory(loadBingoHistory());

    const online = loadBingoOnlineSession();
    if (online) {
      const entry: ResumeEntry = {
        kind: 'online',
        title: `Resume Bingo room ${online.roomCode}`,
        detail: `playing as ${online.playerName}`,
        href: `/bingo/room/${online.roomCode}`,
      };
      setResumeEntries(prev => [entry, ...prev]);
      supabase
        .from('bingo_rooms')
        .select('status')
        .eq('room_code', online.roomCode)
        .single()
        .then(({ data, error: err }) => {
          if ((err as { code?: string } | null)?.code === 'PGRST116' || data?.status === 'finished') {
            // Keep finished rooms resumable only while in the room;
            // from the hub, a finished room is done.
            if ((err as { code?: string } | null)?.code === 'PGRST116') {
              clearBingoOnlineSession();
              setResumeEntries(prev => prev.filter(e => e.kind !== 'online'));
            }
          }
        });
    }
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const discardResume = (kind: ResumeEntry['kind']) => {
    if (kind === 'online') clearBingoOnlineSession();
    else {
      try {
        window.localStorage.removeItem(kind === 'solo' ? BINGO_KEYS.solo : BINGO_KEYS.local);
      } catch {
        // ignore
      }
    }
    setResumeEntries(prev => prev.filter(e => e.kind !== kind));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createName.trim()) return;
    setIsLoading(true);
    setError('');
    const { data, error: rpcError } = await supabase.rpc('bingo_create_room', {
      p_name: createName.trim(),
    });
    if (rpcError || !data) {
      setError(rpcError?.message || 'Failed to create room. Please try again.');
      setIsLoading(false);
      return;
    }
    saveBingoOnlineSession({
      roomCode: data.room_code,
      playerId: data.player_id,
      playerName: createName.trim(),
    });
    router.push(`/bingo/room/${data.room_code}`);
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = joinName.trim();
    const code = joinCode.trim().toUpperCase();
    if (!name || !code) return;
    setIsLoading(true);
    setError('');
    try {
      // Already in this room on this browser? Resume instead of joining twice.
      const saved = loadBingoOnlineSession();
      if (saved && saved.roomCode === code) {
        router.push(`/bingo/room/${code}`);
        return;
      }

      const { data: room, error: roomError } = await supabase
        .from('bingo_rooms')
        .select('id, status')
        .eq('room_code', code)
        .single();
      if (roomError || !room) {
        throw new Error('Room not found. Please check the code and try again.');
      }

      const { data: players, error: playersError } = await supabase
        .from('bingo_players')
        .select('id, name, seat')
        .eq('room_id', room.id)
        .order('seat', { ascending: true });
      if (playersError) throw playersError;

      // Rejoin: exact name already has a seat -> reclaim it, no duplicate.
      const matches = (players ?? []).filter(
        p => p.name.trim().toLowerCase() === name.toLowerCase()
      );
      if (matches.length === 1 && room.status !== 'lobby') {
        saveBingoOnlineSession({ roomCode: code, playerId: matches[0].id, playerName: matches[0].name });
        router.push(`/bingo/room/${code}`);
        return;
      }
      if (matches.length > 0 && room.status !== 'lobby') {
        throw new Error('More than one player has that name in this game. Rejoin from the device you started on.');
      }
      if (matches.length === 1 && room.status === 'lobby') {
        // Same name in the lobby: most likely you rejoining.
        saveBingoOnlineSession({ roomCode: code, playerId: matches[0].id, playerName: matches[0].name });
        router.push(`/bingo/room/${code}`);
        return;
      }

      const { data, error: rpcError } = await supabase.rpc('bingo_join_room', {
        p_room_code: code,
        p_name: name,
      });
      if (rpcError || !data) throw new Error(rpcError?.message || 'Failed to join room.');
      saveBingoOnlineSession({ roomCode: data.room_code, playerId: data.player_id, playerName: name });
      router.push(`/bingo/room/${data.room_code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to join room.');
      setIsLoading(false);
    }
  };

  const summary = bingoHistorySummary(history);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 flex flex-col overflow-x-hidden">
      <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(244,63,94,0.06),transparent_55%)]" />
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-rose-500/10 rounded-full blur-[128px]" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-violet-500/10 rounded-full blur-[128px]" />
      </div>

      <main className="relative z-10 flex-1 flex flex-col items-center px-6 pt-10 pb-20 max-w-3xl mx-auto w-full">
        <div className="self-start mb-6">
          <Link href="/">
            <Button variant="ghost" className="gap-2">
              <ArrowLeft className="w-5 h-5" /> All games
            </Button>
          </Link>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: 'easeOut' }}
          className="text-center mb-10"
        >
          <div className="flex justify-center gap-2 mb-4" aria-hidden="true">
            {['B', 'I', 'N', 'G', 'O'].map((letter, i) => (
              <span
                key={letter}
                className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center text-2xl font-black text-white bg-gradient-to-br border-2 border-white/20 ${
                  ['from-sky-400 to-sky-700', 'from-rose-400 to-rose-700', 'from-emerald-400 to-emerald-700', 'from-amber-300 to-amber-600', 'from-violet-400 to-violet-700'][i]
                }`}
              >
                {letter}
              </span>
            ))}
          </div>
          <h1 className="text-6xl md:text-7xl font-black tracking-tighter text-white mb-3">BINGO</h1>
          <p className="max-w-xl text-slate-400 text-lg mx-auto leading-relaxed">
            75 balls, your own 5×5 card, free center. First complete row, column, or
            diagonal shouts BINGO!
          </p>
        </motion.div>

        {resumeEntries.length > 0 && (
          <div className="w-full flex flex-col gap-3 mb-8">
            {resumeEntries.map(entry => (
              <div
                key={entry.kind}
                className="flex items-center gap-3 bg-rose-950/40 border border-rose-500/40 rounded-2xl px-5 py-4 text-left"
              >
                <div className="flex-1 min-w-0">
                  <p className="font-black text-white truncate">{entry.title}</p>
                  <p className="text-sm text-slate-400 truncate">{entry.detail}</p>
                </div>
                <Link href={entry.href}>
                  <Button size="sm" className="gap-1">
                    <Play className="w-4 h-4" /> RESUME
                  </Button>
                </Link>
                <button
                  onClick={() => discardResume(entry.kind)}
                  aria-label={`Discard ${entry.title}`}
                  className="p-2 text-slate-500 hover:text-red-400"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div className="w-full text-red-300 text-sm font-medium bg-red-950/40 border border-red-900/60 rounded-xl p-4 mb-6">
            {error}
          </div>
        )}

        <div className="w-full grid gap-6">
          {/* Online */}
          <section className="bg-slate-900/70 border border-slate-800 rounded-3xl p-6 shadow-2xl">
            <h2 className="text-xl font-black text-white flex items-center gap-2 mb-1">
              <Users className="w-6 h-6 text-rose-400" /> PLAY ONLINE WITH FRIENDS
            </h2>
            <p className="text-slate-400 mb-6">
              Create a room, share the code, host calls the balls. Up to 30 players, everyone
              gets their own card.
            </p>
            <form onSubmit={handleCreate} className="flex flex-col sm:flex-row gap-3 mb-6">
              <input
                type="text"
                value={createName}
                onChange={e => setCreateName(e.target.value)}
                className={inputClass}
                placeholder="Your name"
                maxLength={15}
                aria-label="Your name for creating a room"
              />
              <Button type="submit" disabled={isLoading || !createName.trim()} className="shrink-0">
                {isLoading ? 'CREATING…' : 'CREATE ROOM'}
              </Button>
            </form>
            <div className="flex items-center gap-4 mb-6" aria-hidden="true">
              <div className="h-px bg-slate-800 flex-1" />
              <span className="text-xs font-bold tracking-widest text-slate-500">OR JOIN / REJOIN</span>
              <div className="h-px bg-slate-800 flex-1" />
            </div>
            <form onSubmit={handleJoin} className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={joinName}
                onChange={e => setJoinName(e.target.value)}
                className={inputClass}
                placeholder="Your name"
                maxLength={15}
                aria-label="Your name for joining a room"
              />
              <input
                type="text"
                value={joinCode}
                onChange={e => setJoinCode(e.target.value.toUpperCase())}
                className={`${inputClass} font-mono uppercase sm:max-w-[170px]`}
                placeholder="BNG-XXXX"
                maxLength={10}
                aria-label="Room code"
              />
              <Button
                type="submit"
                variant="outline"
                disabled={isLoading || !joinName.trim() || !joinCode.trim()}
                className="shrink-0 border-rose-500/50 hover:bg-rose-500/10 hover:text-rose-300"
              >
                {isLoading ? 'JOINING…' : 'JOIN ROOM'}
              </Button>
            </form>
            <p className="text-xs text-slate-500 mt-4">
              Rejoining a game you left? Enter the same code and the exact name you joined with.
            </p>
          </section>

          {/* Solo + Local */}
          <div className="grid sm:grid-cols-2 gap-6">
            <section className="bg-slate-900/70 border border-slate-800 rounded-3xl p-6 shadow-2xl flex flex-col">
              <h2 className="text-xl font-black text-white flex items-center gap-2 mb-1">
                <Bot className="w-6 h-6 text-sky-400" /> SOLO VS COMPUTER
              </h2>
              <p className="text-slate-400 mb-6 flex-1">
                Your card against computer cards. Pick how many and how sharp they are.
              </p>
              <Link href="/bingo/solo">
                <Button variant="outline" className="w-full border-sky-500/50 hover:bg-sky-500/10 hover:text-sky-300">
                  PLAY SOLO
                </Button>
              </Link>
            </section>
            <section className="bg-slate-900/70 border border-slate-800 rounded-3xl p-6 shadow-2xl flex flex-col">
              <h2 className="text-xl font-black text-white flex items-center gap-2 mb-1">
                <Smartphone className="w-6 h-6 text-amber-400" /> LOCAL · ONE DEVICE
              </h2>
              <p className="text-slate-400 mb-6 flex-1">
                2–4 cards on this phone or computer, side by side. Great around one table.
              </p>
              <Link href="/bingo/local">
                <Button variant="outline" className="w-full border-amber-500/50 hover:bg-amber-500/10 hover:text-amber-300">
                  PLAY LOCAL
                </Button>
              </Link>
            </section>
          </div>

          {/* Local history (this browser only) */}
          {summary.played > 0 && (
            <section className="bg-slate-900/50 border border-slate-800 rounded-3xl p-6">
              <h2 className="text-lg font-black text-white flex items-center gap-2 mb-3">
                <Trophy className="w-5 h-5 text-yellow-400" /> YOUR BINGO RECORD
                <span className="text-xs font-bold text-slate-500 tracking-widest">THIS BROWSER ONLY</span>
              </h2>
              <p className="text-slate-300 font-bold mb-4">
                {summary.wins} wins · {summary.losses} losses · {summary.draws} draws ·{' '}
                {summary.played} games
              </p>
              <ul className="flex flex-col gap-2">
                {history.slice(0, 5).map(record => (
                  <li
                    key={record.id}
                    className="flex items-center justify-between gap-3 bg-slate-950/60 border border-slate-800 rounded-xl px-4 py-2.5 text-sm"
                  >
                    <span className="text-slate-300 truncate">
                      <span
                        className={
                          record.outcome === 'win'
                            ? 'text-emerald-400 font-black'
                            : record.outcome === 'draw'
                              ? 'text-amber-300 font-black'
                              : 'text-rose-400 font-black'
                        }
                      >
                        {record.outcome.toUpperCase()}
                      </span>{' '}
                      · {record.detail}
                    </span>
                    <span className="text-slate-500 shrink-0">{record.calls} balls</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* How to play */}
          <section className="grid sm:grid-cols-3 gap-4 text-center">
            {[
              ['01', 'GET YOUR CARD', '5×5 numbers under B-I-N-G-O, with a free center. Every player gets a different card.'],
              ['02', 'DAUB THE CALLS', 'Balls are called one by one. Mark matching numbers on your card — or let auto-daub do it.'],
              ['03', 'SHOUT BINGO', 'Complete any row, column, or diagonal, then press BINGO before the next ball.'],
            ].map(([num, title, text]) => (
              <div key={num} className="bg-slate-900/40 p-6 rounded-2xl border border-slate-800/60">
                <div className="text-4xl font-black text-slate-800 mb-2">{num}</div>
                <h3 className="font-bold text-white mb-1">{title}</h3>
                <p className="text-sm text-slate-400">{text}</p>
              </div>
            ))}
          </section>
        </div>
      </main>
    </div>
  );
}
