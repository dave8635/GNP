'use client';

import * as React from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { supabase } from '@/lib/supabase/client';
import {
  SESSION_KEYS,
  loadSession,
  clearSession,
  loadOnlineSession,
  clearOnlineSession,
  isRecord,
  OnlineSession,
} from '@/lib/game/persistence';
import { Play, Trash2, Gamepad2 } from 'lucide-react';
import { HeadToHeadSection } from '@/components/game/HeadToHead';
import {
  BINGO_KEYS,
  loadBingoOnlineSession,
  clearBingoOnlineSession,
  isBingoSoloSnapshot,
  isBingoLocalSnapshot,
} from '@/lib/bingo/session';

interface ResumeEntry {
  kind: 'online' | 'vsAi' | 'passPlay' | 'bingoOnline' | 'bingoSolo' | 'bingoLocal';
  title: string;
  detail: string;
  href: string;
}

export default function Home() {
  const [demoState, setDemoState] = React.useState(0);
  const [resumeEntries, setResumeEntries] = React.useState<ResumeEntry[]>([]);

  // Saved sessions live only in this browser's localStorage.
  /* eslint-disable react-hooks/set-state-in-effect -- hydrating state from localStorage on mount */
  React.useEffect(() => {
    const entries: ResumeEntry[] = [];

    const vsAi = loadSession(SESSION_KEYS.vsAi, (d): d is Record<string, unknown> =>
      isRecord(d) && (d.gameStatus === 'playing' || d.gameStatus === 'choosing_secret')
    );
    if (vsAi) {
      const count = Array.isArray(vsAi.guesses) ? vsAi.guesses.length : 0;
      entries.push({
        kind: 'vsAi',
        title: 'Resume vs AI',
        detail: `${vsAi.difficulty === 'hard' ? 'Smart' : 'Random'} AI · ${count} guesses so far`,
        href: '/vs-ai',
      });
    }

    const passPlay = loadSession(SESSION_KEYS.passPlay, (d): d is Record<string, unknown> =>
      isRecord(d) && typeof d.phase === 'string' && d.phase !== 'names' && d.phase !== 'game_over'
    );
    if (passPlay) {
      const names = Array.isArray(passPlay.names) ? passPlay.names : [];
      const count = Array.isArray(passPlay.guesses) ? passPlay.guesses.length : 0;
      entries.push({
        kind: 'passPlay',
        title: 'Resume Pass & Play',
        detail: `${names.join(' vs ')} · ${count} guesses so far`,
        href: '/pass-and-play',
      });
    }

    // Bingo solo/local sessions (this browser only, same rule as GNP).
    const bingoSolo = loadSession(BINGO_KEYS.solo, isBingoSoloSnapshot);
    if (bingoSolo && bingoSolo.status === 'playing') {
      entries.push({
        kind: 'bingoSolo',
        title: 'Resume Solo Bingo',
        detail: `vs ${bingoSolo.computerCards.length} computer cards · ${bingoSolo.called.length} balls called`,
        href: '/bingo/solo',
      });
    }
    const bingoLocal = loadSession(BINGO_KEYS.local, isBingoLocalSnapshot);
    if (bingoLocal && bingoLocal.status === 'playing') {
      entries.push({
        kind: 'bingoLocal',
        title: 'Resume Local Bingo',
        detail: `${bingoLocal.names.join(', ')} · ${bingoLocal.called.length} balls called`,
        href: '/bingo/local',
      });
    }

    setResumeEntries(entries);

    // Bingo online session.
    const bingoOnline = loadBingoOnlineSession();
    if (bingoOnline) {
      const entry: ResumeEntry = {
        kind: 'bingoOnline',
        title: `Resume Bingo room ${bingoOnline.roomCode}`,
        detail: `playing as ${bingoOnline.playerName}`,
        href: `/bingo/room/${bingoOnline.roomCode}`,
      };
      setResumeEntries(prev => [entry, ...prev]);
      supabase
        .from('bingo_rooms')
        .select('status')
        .eq('room_code', bingoOnline.roomCode)
        .single()
        .then(({ data, error }) => {
          if ((error as { code?: string } | null)?.code === 'PGRST116' || data?.status === 'finished') {
            if ((error as { code?: string } | null)?.code === 'PGRST116') {
              clearBingoOnlineSession();
            }
            setResumeEntries(prev => prev.filter(e => e.kind !== 'bingoOnline'));
          }
        });
    }

    // Online session: verify the room still exists and isn't finished.
    // A network failure keeps the card — resume can retry in the room.
    const online: OnlineSession | null = loadOnlineSession();
    if (online) {
      const entry: ResumeEntry = {
        kind: 'online',
        title: `Resume online game ${online.roomCode}`,
        detail: `${online.playerCount}-player${online.playerCount > 2 ? ' rotation 🔄' : ''} · playing as ${online.playerName}`,
        href: `/game/${online.roomCode}`,
      };
      setResumeEntries(prev => [entry, ...prev]);
      supabase
        .from('rooms')
        .select('status')
        .eq('room_code', online.roomCode)
        .single()
        .then(({ data, error }) => {
          if ((error as { code?: string } | null)?.code === 'PGRST116' || data?.status === 'game_over') {
            clearOnlineSession(online.roomCode);
            setResumeEntries(prev => prev.filter(e => e.kind !== 'online'));
          }
        });
    }
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const discardResume = (kind: ResumeEntry['kind']) => {
    if (kind === 'online') clearOnlineSession();
    else if (kind === 'bingoOnline') clearBingoOnlineSession();
    else if (kind === 'bingoSolo') clearSession(BINGO_KEYS.solo);
    else if (kind === 'bingoLocal') clearSession(BINGO_KEYS.local);
    else clearSession(SESSION_KEYS[kind]);
    setResumeEntries(prev => prev.filter(e => e.kind !== kind));
  };

  React.useEffect(() => {
    const interval = setInterval(() => {
      setDemoState((prev) => (prev + 1) % 4);
    }, 2000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 flex flex-col overflow-x-hidden">
      {/* Ambient background */}
      <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(16,185,129,0.05),transparent_50%)]" />
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-emerald-500/10 rounded-full blur-[128px]" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-blue-500/10 rounded-full blur-[128px]" />
      </div>

      <main className="relative z-10 flex-1 flex flex-col items-center pt-24 px-6 max-w-5xl mx-auto w-full">
        <motion.div 
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: "easeOut" }}
          className="text-center"
        >
          <h1 className="text-7xl md:text-9xl font-black tracking-tighter bg-clip-text text-transparent bg-gradient-to-br from-emerald-400 to-emerald-700 drop-shadow-sm mb-2">
            GNP
          </h1>
          <h2 className="text-2xl md:text-3xl font-bold tracking-widest text-slate-300 mb-6">
            GUESS NUMBER POSITION
          </h2>
          
          <p className="text-xl md:text-2xl font-medium text-emerald-400 mb-6 italic">
            Think fast. Guess smarter.
          </p>

          <p className="max-w-2xl text-slate-400 text-lg mx-auto mb-12 leading-relaxed">
            Pick a secret number. Read the clues. Crack your opponent before they crack you.
          </p>
        </motion.div>

        {/* Resume saved games (this browser only) */}
        {resumeEntries.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.15 }}
            className="w-full max-w-2xl flex flex-col gap-3 mb-10"
          >
            {resumeEntries.map(entry => (
              <div
                key={entry.kind}
                className="flex items-center gap-3 bg-emerald-950/40 border border-emerald-500/40 rounded-2xl px-5 py-4 text-left"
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
          </motion.div>
        )}

        {/* Games lobby: GNP + Bingo in one app */}
        <motion.section
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.2 }}
          className="w-full max-w-3xl mb-14"
          aria-label="Choose your game"
        >
          <h2 className="flex items-center justify-center gap-2 text-sm font-black tracking-[0.3em] text-slate-400 mb-5">
            <Gamepad2 className="w-5 h-5 text-emerald-400" /> CHOOSE YOUR GAME
          </h2>
          <div className="grid sm:grid-cols-2 gap-5">
            <a
              href="#gnp-play"
              className="block bg-slate-900/70 border-2 border-emerald-500/40 hover:border-emerald-400 rounded-3xl p-6 text-left transition-colors"
            >
              <p className="text-3xl font-black text-emerald-400 mb-1">GNP</p>
              <p className="font-bold text-white mb-2">Guess Number Position</p>
              <p className="text-sm text-slate-400">
                Crack secret numbers with Number &amp; Position clues. 2–20 players online,
                vs AI, or Pass &amp; Play.
              </p>
              <p className="mt-4 font-black text-emerald-300">PLAY GNP ↓</p>
            </a>
            <Link
              href="/bingo"
              className="block bg-slate-900/70 border-2 border-rose-500/40 hover:border-rose-400 rounded-3xl p-6 text-left transition-colors"
            >
              <div className="flex gap-1.5 mb-2" aria-hidden="true">
                {['B', 'I', 'N', 'G', 'O'].map((letter, i) => (
                  <span
                    key={letter}
                    className={`w-9 h-9 rounded-full flex items-center justify-center font-black text-white bg-gradient-to-br border border-white/20 ${
                      ['from-sky-400 to-sky-700', 'from-rose-400 to-rose-700', 'from-emerald-400 to-emerald-700', 'from-amber-300 to-amber-600', 'from-violet-400 to-violet-700'][i]
                    }`}
                  >
                    {letter}
                  </span>
                ))}
              </div>
              <p className="font-bold text-white mb-2">Bingo — new!</p>
              <p className="text-sm text-slate-400">
                75 balls, your own 5×5 card. Play online with friends, solo vs computer, or
                2–4 cards on one device.
              </p>
              <p className="mt-4 font-black text-rose-300">PLAY BINGO →</p>
            </Link>
          </div>
        </motion.section>

        {/* GNP action buttons */}
        <h2 id="gnp-play" className="text-sm font-black tracking-[0.3em] text-slate-400 mb-6 scroll-mt-8">
          GNP — GUESS NUMBER POSITION
        </h2>
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, delay: 0.3 }}
          className="flex flex-col sm:flex-row flex-wrap justify-center gap-6 mb-24"
        >
          <Link href="/create">
            <Button size="lg" className="w-full sm:w-64 text-xl">
              CREATE GAME
            </Button>
          </Link>
          <Link href="/join">
            <Button size="lg" variant="outline" className="w-full sm:w-64 text-xl border-emerald-500/50 hover:bg-emerald-500/10 hover:text-emerald-400">
              JOIN GAME
            </Button>
          </Link>
          <Link href="/vs-ai">
            <Button size="lg" variant="outline" className="w-full sm:w-64 text-xl border-blue-500/50 hover:bg-blue-500/10 hover:text-blue-400">
              PLAY VS AI
            </Button>
          </Link>
          <Link href="/pass-and-play">
            <Button size="lg" variant="outline" className="w-full sm:w-64 text-xl border-amber-500/50 hover:bg-amber-500/10 hover:text-amber-400">
              PASS &amp; PLAY
            </Button>
          </Link>
        </motion.div>

        {/* Local head-to-head record (this browser only) */}
        <HeadToHeadSection />

        {/* Animated Example */}
        <motion.div 
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.6 }}
          className="w-full max-w-md bg-slate-900/50 backdrop-blur-xl border border-slate-800 rounded-3xl p-5 sm:p-8 shadow-2xl mb-24 overflow-hidden"
        >
          <div className="flex flex-col min-[420px]:flex-row justify-between items-center gap-6 min-[420px]:gap-2 mb-8">
            <div className="flex flex-col items-center">
              <span className="text-xs font-bold text-slate-500 mb-2 tracking-widest">SECRET</span>
              <div className="flex gap-1.5 sm:gap-2">
                {['1', '8', '6', '5'].map((d, i) => (
                  <div key={i} className="w-8 h-11 sm:w-10 sm:h-12 shrink-0 bg-slate-950 border border-slate-800 rounded flex items-center justify-center text-xl font-bold text-slate-300">
                    {d}
                  </div>
                ))}
              </div>
            </div>
            
            <div className="flex flex-col items-center">
              <span className="text-xs font-bold text-slate-500 mb-2 tracking-widest">GUESS</span>
              <div className="flex gap-1.5 sm:gap-2">
                {['1', '9', '6', '8'].map((d, i) => (
                  <motion.div 
                    key={i}
                    animate={{
                      y: demoState > 0 ? 0 : 10,
                      opacity: demoState > 0 ? 1 : 0.5
                    }}
                    className="w-8 h-11 sm:w-10 sm:h-12 shrink-0 bg-slate-800 border border-slate-700 rounded flex items-center justify-center text-xl font-bold text-white shadow-inner"
                  >
                    {d}
                  </motion.div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-center gap-8 sm:gap-12">
            <div className="flex flex-col items-center">
              <span className="text-xs font-bold text-slate-500 mb-2 tracking-widest">NUMBER</span>
              <motion.div 
                animate={{
                  scale: demoState >= 2 ? [1, 1.2, 1] : 1,
                  color: demoState >= 2 ? '#60a5fa' : '#334155'
                }}
                className="text-4xl font-black text-slate-700 transition-colors"
              >
                {demoState >= 2 ? '3' : '-'}
              </motion.div>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-xs font-bold text-slate-500 mb-2 tracking-widest">POSITION</span>
              <motion.div 
                animate={{
                  scale: demoState >= 3 ? [1, 1.2, 1] : 1,
                  color: demoState >= 3 ? '#34d399' : '#334155'
                }}
                className="text-4xl font-black text-slate-700 transition-colors"
              >
                {demoState >= 3 ? '2' : '-'}
              </motion.div>
            </div>
          </div>
        </motion.div>

        {/* How to play */}
        <div className="grid md:grid-cols-3 gap-8 w-full pb-24 text-center">
          <motion.div whileHover={{ y: -5 }} className="bg-slate-900/40 p-8 rounded-2xl border border-slate-800/50">
            <div className="text-5xl font-black text-slate-800 mb-4">01</div>
            <h3 className="text-xl font-bold text-white mb-2">PICK</h3>
            <p className="text-slate-400">Choose your secret 4-digit number. No duplicates allowed.</p>
          </motion.div>
          <motion.div whileHover={{ y: -5 }} className="bg-slate-900/40 p-8 rounded-2xl border border-slate-800/50">
            <div className="text-5xl font-black text-slate-800 mb-4">02</div>
            <h3 className="text-xl font-bold text-white mb-2">GUESS</h3>
            <p className="text-slate-400">Take turns guessing and read the clues. Number means right digit, Position means exactly right.</p>
          </motion.div>
          <motion.div whileHover={{ y: -5 }} className="bg-slate-900/40 p-8 rounded-2xl border border-slate-800/50">
            <div className="text-5xl font-black text-slate-800 mb-4">03</div>
            <h3 className="text-xl font-bold text-emerald-400 mb-2">CRACK</h3>
            <p className="text-slate-400">Be the first to get all 4 positions correct to win the game.</p>
          </motion.div>
        </div>
      </main>
    </div>
  );
}
