'use client';

import * as React from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/Button';
import { BingoCardView, CurrentBall, CalledBoard } from '@/components/bingo/BingoCard';
import { CallerControls, AutoDaubToggle } from '@/components/bingo/CallerControls';
import {
  generateCard,
  hasBingo,
  winningLines,
  numbersNeeded,
  markedCount,
  nextBall,
} from '@/lib/bingo/bingo';
import {
  BINGO_KEYS,
  BingoLocalSnapshot,
  isBingoLocalSnapshot,
  newBingoGameId,
  loadAutoDaub,
  saveAutoDaub,
} from '@/lib/bingo/session';
import { loadSession, saveSession, clearSession } from '@/lib/game/persistence';
import { ArrowLeft, Smartphone, Trophy, RotateCcw } from 'lucide-react';

const inputClass =
  'w-full bg-slate-950 border-2 border-slate-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors';

interface LocalResult {
  winnerIndexes: number[];
  message: string;
}

export default function BingoLocalPage() {
  const [snapshot, setSnapshot] = React.useState<BingoLocalSnapshot | null>(null);
  const [result, setResult] = React.useState<LocalResult | null>(null);
  const [claimMsgs, setClaimMsgs] = React.useState<Record<number, string>>({});
  const [autoCall, setAutoCall] = React.useState(true);
  const [playerCount, setPlayerCount] = React.useState(2);
  const [names, setNames] = React.useState<string[]>(['Player 1', 'Player 2', 'Player 3', 'Player 4']);
  const [speedMs, setSpeedMs] = React.useState(3000);
  const [autoDaub, setAutoDaub] = React.useState(true);

  /* eslint-disable react-hooks/set-state-in-effect -- hydrating from localStorage on mount */
  React.useEffect(() => {
    setAutoDaub(loadAutoDaub());
    const saved = loadSession(BINGO_KEYS.local, isBingoLocalSnapshot);
    if (saved && saved.status === 'playing') {
      setSnapshot(saved);
      setSpeedMs(saved.speedMs);
      setAutoDaub(saved.autoDaub);
      setPlayerCount(saved.names.length);
      setNames([...saved.names, 'Player 3', 'Player 4'].slice(0, 4));
    }
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const persist = (next: BingoLocalSnapshot) => {
    setSnapshot(next);
    saveSession(BINGO_KEYS.local, next);
  };

  const startGame = (useNames?: string[]) => {
    const gameNames = (useNames ?? names.slice(0, playerCount)).map(
      (n, i) => n.trim() || `Player ${i + 1}`
    );
    setResult(null);
    setClaimMsgs({});
    setAutoCall(true);
    persist({
      gameId: newBingoGameId('local'),
      names: gameNames,
      cards: gameNames.map(() => generateCard()),
      called: [],
      speedMs,
      autoDaub,
      markedByCard: gameNames.map(() => []),
      status: 'playing',
    });
  };

  const called = React.useMemo(() => snapshot?.called ?? [], [snapshot]);
  const calledSet = React.useMemo(() => new Set(called), [called]);

  const markedFor = (index: number): Set<number> => {
    if (!snapshot) return new Set();
    if (snapshot.autoDaub)
      return new Set(snapshot.cards[index].filter(n => n !== 0 && calledSet.has(n)));
    return new Set(snapshot.markedByCard[index] ?? []);
  };

  const finish = (snap: BingoLocalSnapshot, res: LocalResult) => {
    setResult(res);
    setAutoCall(false);
    persist({ ...snap, status: 'finished' });
  };

  const callNext = React.useCallback(() => {
    if (!snapshot || snapshot.status !== 'playing' || result) return;
    const ball = nextBall(snapshot.called);
    if (ball === null) return;
    const next = { ...snapshot, called: [...snapshot.called, ball], speedMs };
    if (next.called.length >= 75) {
      const winners = next.cards
        .map((card, i) => (hasBingo(card, next.called) ? i : -1))
        .filter(i => i >= 0);
      finish(next, {
        winnerIndexes: winners,
        message:
          winners.length > 0
            ? `All 75 balls are out. ${winners.map(i => next.names[i]).join(' and ')} had a complete line.`
            : 'All 75 balls are out with no winner.',
      });
      return;
    }
    persist(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- persist/finish are page-local helpers
  }, [snapshot, result, speedMs]);

  React.useEffect(() => {
    if (!autoCall || !snapshot || snapshot.status !== 'playing' || result) return;
    const timer = setInterval(callNext, speedMs);
    return () => clearInterval(timer);
  }, [autoCall, snapshot, result, speedMs, callNext]);

  const handleClaim = (index: number) => {
    if (!snapshot || result) return;
    if (!hasBingo(snapshot.cards[index], snapshot.called)) {
      setClaimMsgs(prev => ({
        ...prev,
        [index]: `Not yet, ${snapshot.names[index]} — no complete line. Keep playing!`,
      }));
      return;
    }
    // Anyone else complete on the same calls shares the win (fair tie).
    const winners = snapshot.cards
      .map((card, i) => (hasBingo(card, snapshot.called) ? i : -1))
      .filter(i => i >= 0);
    finish(snapshot, {
      winnerIndexes: winners,
      message:
        winners.length > 1
          ? `${winners.map(i => snapshot.names[i]).join(' and ')} completed a line on the same calls. Draw!`
          : `${snapshot.names[index]} shouted BINGO first! 🎉`,
    });
  };

  const handleCellTap = (cardIndex: number, n: number) => {
    if (!snapshot || snapshot.autoDaub || result) return;
    if (!calledSet.has(n)) {
      setClaimMsgs(prev => ({ ...prev, [cardIndex]: `${n} has not been called yet.` }));
      return;
    }
    const markedByCard = snapshot.markedByCard.map((marked, i) => {
      if (i !== cardIndex) return marked;
      const set = new Set(marked);
      if (set.has(n)) set.delete(n);
      else set.add(n);
      return [...set];
    });
    persist({ ...snapshot, markedByCard });
  };

  const handleAutoDaubChange = (value: boolean) => {
    setAutoDaub(value);
    saveAutoDaub(value);
    if (snapshot) {
      persist({
        ...snapshot,
        autoDaub: value,
        markedByCard: value
          ? snapshot.markedByCard
          : snapshot.cards.map(card => card.filter(n => n !== 0 && calledSet.has(n))),
      });
    }
  };

  const backToSetup = () => {
    clearSession(BINGO_KEYS.local);
    setSnapshot(null);
    setResult(null);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 overflow-x-hidden">
      <main className="max-w-4xl mx-auto w-full px-4 sm:px-6 pt-8 pb-20 flex flex-col gap-6">
        <div>
          <Link href="/bingo">
            <Button variant="ghost" className="gap-2">
              <ArrowLeft className="w-5 h-5" /> Bingo
            </Button>
          </Link>
        </div>

        <div className="text-center">
          <h1 className="text-4xl sm:text-5xl font-black text-white mb-2 flex items-center justify-center gap-3">
            <Smartphone className="w-10 h-10 text-amber-400" /> LOCAL BINGO
          </h1>
          <p className="text-slate-400">
            2–4 cards on this one device. Everyone watches their own card and shouts BINGO!
          </p>
        </div>

        {!snapshot && (
          <section className="bg-slate-900/70 border border-slate-800 rounded-3xl p-6 flex flex-col gap-6 max-w-2xl mx-auto w-full">
            <div>
              <p className="text-xs font-bold tracking-widest text-slate-500 mb-3">HOW MANY CARDS?</p>
              <div className="flex gap-2">
                {[2, 3, 4].map(count => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => setPlayerCount(count)}
                    aria-pressed={playerCount === count}
                    className={cn(
                      'w-14 h-14 rounded-2xl font-black text-xl border-2 transition-colors',
                      playerCount === count
                        ? 'border-amber-500 bg-amber-500/15 text-amber-300'
                        : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'
                    )}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-3">
              {names.slice(0, playerCount).map((name, i) => (
                <div key={i}>
                  <label className="block text-sm font-bold text-slate-300 mb-1.5">
                    CARD {i + 1} NAME
                  </label>
                  <input
                    type="text"
                    value={name}
                    maxLength={15}
                    onChange={e =>
                      setNames(prev => prev.map((n, j) => (j === i ? e.target.value : n)))
                    }
                    className={inputClass}
                    aria-label={`Name for card ${i + 1}`}
                  />
                </div>
              ))}
            </div>
            <Button onClick={() => startGame()} className="w-full text-lg h-16">
              START LOCAL GAME
            </Button>
          </section>
        )}

        {snapshot && (
          <>
            {result && (
              <motion.div
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                className="text-center bg-gradient-to-br from-yellow-400/20 to-amber-500/10 border border-yellow-400/40 rounded-3xl p-8"
              >
                <Trophy className="w-14 h-14 text-yellow-300 mx-auto mb-3" />
                <h2 className="text-4xl font-black text-white mb-2">
                  {result.winnerIndexes.length > 1
                    ? "IT'S A DRAW!"
                    : result.winnerIndexes.length === 1
                      ? `${snapshot.names[result.winnerIndexes[0]]} WINS! 🎉`
                      : 'NO WINNER'}
                </h2>
                <p className="text-slate-200 font-medium">{result.message}</p>
                <p className="text-slate-400 text-sm mt-1">{called.length} balls called</p>
              </motion.div>
            )}

            <div className="bg-slate-900/70 border border-slate-800 rounded-3xl p-5">
              <CurrentBall called={called} />
            </div>

            {!result && (
              <CallerControls
                onCallNext={callNext}
                callDisabled={called.length >= 75}
                autoCall={autoCall}
                onAutoCallChange={setAutoCall}
                speedMs={speedMs}
                onSpeedChange={ms => {
                  setSpeedMs(ms);
                  persist({ ...snapshot, speedMs: ms });
                }}
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <AutoDaubToggle autoDaub={snapshot.autoDaub} onChange={handleAutoDaubChange} />
              {!snapshot.autoDaub && (
                <p className="text-sm text-slate-400">Manual daubing: tap glowing numbers to mark them.</p>
              )}
            </div>

            <div className="grid gap-8 md:grid-cols-2">
              {snapshot.cards.map((card, i) => {
                const needed = numbersNeeded(card, called);
                const ready = !result && needed === 0;
                return (
                  <div key={i} className="flex flex-col gap-3">
                    <BingoCardView
                      card={card}
                      marked={markedFor(i)}
                      called={calledSet}
                      winningLine={
                        result && result.winnerIndexes.includes(i)
                          ? winningLines(card, called)[0]
                          : null
                      }
                      onCellTap={
                        snapshot.autoDaub || result ? undefined : n => handleCellTap(i, n)
                      }
                      title={snapshot.names[i]}
                      subtitle={
                        needed === 0
                          ? 'complete line!'
                          : needed === 1
                            ? 'one away! 🔥'
                            : `${markedCount(card, called)}/24`
                      }
                    />
                    {!result && (
                      <Button
                        onClick={() => handleClaim(i)}
                        className={cn(
                          'w-full h-16 text-2xl font-black tracking-widest rounded-3xl max-w-[440px] mx-auto',
                          ready
                            ? 'bg-yellow-300 text-black hover:bg-yellow-200 shadow-[0_0_30px_rgba(253,224,71,0.65)] animate-pulse'
                            : 'bg-rose-500 text-white hover:bg-rose-400'
                        )}
                      >
                        🎉 BINGO — {snapshot.names[i]}
                      </Button>
                    )}
                    {claimMsgs[i] && !result && (
                      <p className="text-center text-amber-200 font-bold text-sm" role="alert">
                        {claimMsgs[i]}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <CalledBoard called={called} />

            <div className="flex flex-col sm:flex-row gap-3">
              <Button onClick={() => startGame(snapshot.names)} className="flex-1 gap-2 text-lg">
                <RotateCcw className="w-5 h-5" /> {result ? 'PLAY AGAIN' : 'NEW CARDS'}
              </Button>
              <Button variant="outline" onClick={backToSetup} className="flex-1 text-lg">
                CHANGE PLAYERS
              </Button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
