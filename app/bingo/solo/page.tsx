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
  BingoCard,
} from '@/lib/bingo/bingo';
import {
  BINGO_KEYS,
  BingoSoloSnapshot,
  isBingoSoloSnapshot,
  newBingoGameId,
  loadAutoDaub,
  saveAutoDaub,
  recordBingoResult,
} from '@/lib/bingo/session';
import { loadSession, saveSession, clearSession } from '@/lib/game/persistence';
import { ArrowLeft, Bot, Trophy, RotateCcw } from 'lucide-react';

type Difficulty = BingoSoloSnapshot['difficulty'];
const COMPUTER_CLAIM_DELAY: Record<Difficulty, number> = { easy: 2, normal: 1, hard: 0 };
const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: 'Easy — computers are slow to shout',
  normal: 'Normal — computers shout after one more ball',
  hard: 'Hard — computers shout instantly',
};

interface SoloResult {
  outcome: 'win' | 'loss' | 'draw';
  message: string;
  winningComputerIndex: number | null;
}

export default function BingoSoloPage() {
  const [snapshot, setSnapshot] = React.useState<BingoSoloSnapshot | null>(null);
  const [result, setResult] = React.useState<SoloResult | null>(null);
  const [claimMsg, setClaimMsg] = React.useState('');
  const [autoCall, setAutoCall] = React.useState(true);
  const [computerCount, setComputerCount] = React.useState(3);
  const [difficulty, setDifficulty] = React.useState<Difficulty>('normal');
  const [speedMs, setSpeedMs] = React.useState(3000);
  const [autoDaub, setAutoDaub] = React.useState(true);
  // Call count at which a computer first completed a line.
  const computerCompleteAt = React.useRef<number | null>(null);

  /* eslint-disable react-hooks/set-state-in-effect -- hydrating from localStorage on mount */
  React.useEffect(() => {
    setAutoDaub(loadAutoDaub());
    const saved = loadSession(BINGO_KEYS.solo, isBingoSoloSnapshot);
    if (saved && saved.status === 'playing') {
      setSnapshot(saved);
      setSpeedMs(saved.speedMs);
      setAutoDaub(saved.autoDaub);
      setDifficulty(saved.difficulty);
      setComputerCount(saved.computerCards.length);
    }
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const persist = (next: BingoSoloSnapshot) => {
    setSnapshot(next);
    saveSession(BINGO_KEYS.solo, next);
  };

  const startGame = () => {
    computerCompleteAt.current = null;
    setResult(null);
    setClaimMsg('');
    setAutoCall(true);
    persist({
      gameId: newBingoGameId('solo'),
      playerCard: generateCard(),
      computerCards: Array.from({ length: computerCount }, () => generateCard()),
      called: [],
      difficulty,
      speedMs,
      autoDaub,
      marked: [],
      status: 'playing',
    });
  };

  const called = React.useMemo(() => snapshot?.called ?? [], [snapshot]);
  const calledSet = React.useMemo(() => new Set(called), [called]);
  const myMarked = React.useMemo(() => {
    if (!snapshot) return new Set<number>();
    if (snapshot.autoDaub)
      return new Set(snapshot.playerCard.filter(n => n !== 0 && calledSet.has(n)));
    return new Set(snapshot.marked);
  }, [snapshot, calledSet]);

  const finish = React.useCallback(
    (snap: BingoSoloSnapshot, res: SoloResult) => {
      setResult(res);
      setAutoCall(false);
      const finished = { ...snap, status: 'finished' as const };
      setSnapshot(finished);
      saveSession(BINGO_KEYS.solo, finished);
      recordBingoResult({
        id: snap.gameId,
        playedAt: Date.now(),
        mode: 'solo',
        outcome: res.outcome,
        detail:
          res.outcome === 'win'
            ? `Beat ${snap.computerCards.length} computer cards (${snap.difficulty})`
            : res.outcome === 'draw'
              ? `Drew with the computer (${snap.difficulty})`
              : `Computer won (${snap.difficulty})`,
        calls: snap.called.length,
      });
    },
    []
  );

  const callNext = React.useCallback(() => {
    if (!snapshot || snapshot.status !== 'playing' || result) return;
    const ball = nextBall(snapshot.called);
    if (ball === null) return;
    const nextCalled = [...snapshot.called, ball];
    const next = { ...snapshot, called: nextCalled, speedMs };

    const playerDone = hasBingo(next.playerCard, nextCalled);
    const computerIndex = next.computerCards.findIndex(card => hasBingo(card, nextCalled));

    if (computerIndex >= 0 && computerCompleteAt.current === null) {
      computerCompleteAt.current = nextCalled.length;
    }
    const delay = COMPUTER_CLAIM_DELAY[next.difficulty];
    const computerClaims =
      computerIndex >= 0 &&
      computerCompleteAt.current !== null &&
      nextCalled.length >= computerCompleteAt.current + delay;

    if (computerClaims) {
      finish(next, {
        outcome: playerDone ? 'draw' : 'loss',
        message: playerDone
          ? `Computer ${computerIndex + 1} shouted BINGO — but your card was complete too. Draw!`
          : `Computer ${computerIndex + 1} shouted BINGO first!`,
        winningComputerIndex: computerIndex,
      });
      return;
    }
    if (nextCalled.length >= 75) {
      finish(next, {
        outcome: playerDone && computerIndex < 0 ? 'win' : playerDone ? 'draw' : 'loss',
        message: 'All 75 balls are out!',
        winningComputerIndex: computerIndex >= 0 ? computerIndex : null,
      });
      return;
    }
    persist(next);
  }, [snapshot, result, speedMs, finish]);

  React.useEffect(() => {
    if (!autoCall || !snapshot || snapshot.status !== 'playing' || result) return;
    const timer = setInterval(callNext, speedMs);
    return () => clearInterval(timer);
  }, [autoCall, snapshot, result, speedMs, callNext]);

  const handleClaim = () => {
    if (!snapshot || result) return;
    if (!hasBingo(snapshot.playerCard, snapshot.called)) {
      setClaimMsg('Not yet — no complete row, column, or diagonal on your card. Keep playing!');
      return;
    }
    const computerIndex = snapshot.computerCards.findIndex(card =>
      hasBingo(card, snapshot.called)
    );
    finish(snapshot, {
      outcome: computerIndex >= 0 ? 'draw' : 'win',
      message:
        computerIndex >= 0
          ? `You shouted BINGO — but Computer ${computerIndex + 1} was complete too. Draw!`
          : 'You shouted BINGO first. You win! 🎉',
      winningComputerIndex: computerIndex >= 0 ? computerIndex : null,
    });
  };

  const handleCellTap = (n: number) => {
    if (!snapshot || snapshot.autoDaub || result) return;
    if (!calledSet.has(n)) {
      setClaimMsg(`${n} has not been called yet.`);
      return;
    }
    const marked = new Set(snapshot.marked);
    if (marked.has(n)) marked.delete(n);
    else marked.add(n);
    persist({ ...snapshot, marked: [...marked] });
  };

  const handleAutoDaubChange = (value: boolean) => {
    setAutoDaub(value);
    saveAutoDaub(value);
    if (snapshot) {
      persist({
        ...snapshot,
        autoDaub: value,
        marked: value
          ? snapshot.marked
          : snapshot.playerCard.filter(n => n !== 0 && calledSet.has(n)),
      });
    }
  };

  const backToSetup = () => {
    clearSession(BINGO_KEYS.solo);
    setSnapshot(null);
    setResult(null);
    computerCompleteAt.current = null;
  };

  const myBingoReady = !!snapshot && !result && hasBingo(snapshot.playerCard, called);
  const myNeeded = snapshot ? numbersNeeded(snapshot.playerCard, called) : 5;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 overflow-x-hidden">
      <main className="max-w-3xl mx-auto w-full px-4 sm:px-6 pt-8 pb-20 flex flex-col gap-6">
        <div>
          <Link href="/bingo">
            <Button variant="ghost" className="gap-2">
              <ArrowLeft className="w-5 h-5" /> Bingo
            </Button>
          </Link>
        </div>

        <div className="text-center">
          <h1 className="text-4xl sm:text-5xl font-black text-white mb-2 flex items-center justify-center gap-3">
            <Bot className="w-10 h-10 text-sky-400" /> SOLO BINGO
          </h1>
          <p className="text-slate-400">Your card against the computer. Shout BINGO first!</p>
        </div>

        {!snapshot && (
          <section className="bg-slate-900/70 border border-slate-800 rounded-3xl p-6 flex flex-col gap-6">
            <div>
              <p className="text-xs font-bold tracking-widest text-slate-500 mb-3">COMPUTER CARDS</p>
              <div className="flex flex-wrap gap-2">
                {[1, 2, 3, 4, 5].map(count => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => setComputerCount(count)}
                    aria-pressed={computerCount === count}
                    className={cn(
                      'w-14 h-14 rounded-2xl font-black text-xl border-2 transition-colors',
                      computerCount === count
                        ? 'border-sky-500 bg-sky-500/15 text-sky-300'
                        : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'
                    )}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-xs font-bold tracking-widest text-slate-500 mb-3">DIFFICULTY</p>
              <div className="flex flex-col gap-2">
                {(Object.keys(DIFFICULTY_LABEL) as Difficulty[]).map(level => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setDifficulty(level)}
                    aria-pressed={difficulty === level}
                    className={cn(
                      'text-left rounded-xl px-4 py-3 font-bold border-2 transition-colors capitalize',
                      difficulty === level
                        ? 'border-sky-500 bg-sky-500/15 text-sky-200'
                        : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'
                    )}
                  >
                    {DIFFICULTY_LABEL[level]}
                  </button>
                ))}
              </div>
            </div>
            <Button onClick={startGame} className="w-full text-lg h-16">
              START SOLO GAME
            </Button>
          </section>
        )}

        {snapshot && (
          <>
            {result && (
              <motion.div
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                className="text-center bg-gradient-to-br from-yellow-400/20 to-sky-500/10 border border-yellow-400/40 rounded-3xl p-8"
              >
                <Trophy className="w-14 h-14 text-yellow-300 mx-auto mb-3" />
                <h2 className="text-4xl font-black text-white mb-2">
                  {result.outcome === 'win' ? 'YOU WIN! 🎉' : result.outcome === 'draw' ? "IT'S A DRAW!" : 'COMPUTER WINS'}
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
                  if (snapshot) persist({ ...snapshot, speedMs: ms });
                }}
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <AutoDaubToggle autoDaub={snapshot.autoDaub} onChange={handleAutoDaubChange} />
              <p className="text-sm font-bold text-slate-400" aria-live="polite">
                {result
                  ? `${markedCount(snapshot.playerCard, called)}/24 marked on your card`
                  : myBingoReady
                    ? '🎉 You have a complete line!'
                    : myNeeded === 1
                      ? '🔥 One away from Bingo!'
                      : `${myNeeded} numbers from your closest line`}
              </p>
            </div>

            <BingoCardView
              card={snapshot.playerCard}
              marked={myMarked}
              called={calledSet}
              winningLine={result && result.outcome !== 'loss' ? winningLines(snapshot.playerCard, called)[0] : null}
              onCellTap={snapshot.autoDaub || result ? undefined : handleCellTap}
              title="Your card"
              subtitle={`${markedCount(snapshot.playerCard, called)}/24`}
            />

            {!result && (
              <>
                <Button
                  onClick={handleClaim}
                  className={cn(
                    'w-full h-20 text-4xl font-black tracking-widest rounded-3xl',
                    myBingoReady
                      ? 'bg-yellow-300 text-black hover:bg-yellow-200 shadow-[0_0_35px_rgba(253,224,71,0.65)] animate-pulse'
                      : 'bg-rose-500 text-white hover:bg-rose-400 shadow-[0_0_25px_rgba(244,63,94,0.45)]'
                  )}
                >
                  🎉 BINGO!
                </Button>
                {claimMsg && (
                  <p className="text-center text-amber-200 font-bold" role="alert">
                    {claimMsg}
                  </p>
                )}
              </>
            )}

            <section>
              <h2 className="text-xs font-bold tracking-widest text-slate-500 mb-3">
                COMPUTER CARDS
              </h2>
              <div className="grid gap-6 sm:grid-cols-2">
                {snapshot.computerCards.map((card: BingoCard, i: number) => (
                  <BingoCardView
                    key={i}
                    card={card}
                    marked={new Set(card.filter(n => n !== 0 && calledSet.has(n)))}
                    called={calledSet}
                    winningLine={
                      result && result.winningComputerIndex === i
                        ? winningLines(card, called)[0]
                        : null
                    }
                    title={`Computer ${i + 1}`}
                    subtitle={
                      numbersNeeded(card, called) === 0
                        ? 'complete!'
                        : numbersNeeded(card, called) === 1
                          ? 'one away!'
                          : `${markedCount(card, called)}/24`
                    }
                    compact={snapshot.computerCards.length > 2}
                  />
                ))}
              </div>
            </section>

            <CalledBoard called={called} />

            <div className="flex flex-col sm:flex-row gap-3">
              <Button onClick={startGame} className="flex-1 gap-2 text-lg">
                <RotateCcw className="w-5 h-5" /> {result ? 'PLAY AGAIN' : 'NEW CARDS'}
              </Button>
              <Button variant="outline" onClick={backToSetup} className="flex-1 text-lg">
                CHANGE SETTINGS
              </Button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
