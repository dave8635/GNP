'use client';

import * as React from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import { Home, RotateCcw, Smartphone, EyeOff, Trophy } from 'lucide-react';
import { Button, cn } from '@/components/ui/Button';
import { DigitInputGroup } from '@/components/game/DigitInputGroup';
import { PlayerCard } from '@/components/game/PlayerCard';
import { GuessHistory, GuessRecord } from '@/components/game/GuessHistory';
import { validateGuess, isValidSecret } from '@/lib/game/validation';
import { calculateClues } from '@/lib/game/ai';
import { decideGuessOutcome } from '@/lib/game/outcome';
import {
  SESSION_KEYS,
  saveSession,
  loadSession,
  clearSession,
  isRecord,
  isSavedGuessList,
  isSecretString,
} from '@/lib/game/persistence';
import { recordMatch, headToHeadLines, newMatchId } from '@/lib/game/history';
import { RecordLines } from '@/components/game/HeadToHead';

type Phase =
  | 'names'
  | 'secret' // current player is entering their secret
  | 'pass' // handoff screen: pass the phone to `passTo`
  | 'playing'
  | 'guess_result' // guesser sees their clue before passing
  | 'game_over';

type PlayerIndex = 0 | 1;

interface PassPlaySnapshot {
  matchId?: string;
  phase: Exclude<Phase, 'names' | 'game_over'>;
  names: [string, string];
  secrets: [string, string];
  current: PlayerIndex;
  passTo: PlayerIndex;
  passNext: 'secret' | 'playing';
  guesses: GuessRecord[];
  lastGuess: GuessRecord | null;
  lastWasFinalChance: boolean;
}

function isPlayerIndex(v: unknown): v is PlayerIndex {
  return v === 0 || v === 1;
}

function isPassPlaySnapshot(data: unknown): data is PassPlaySnapshot {
  if (!isRecord(data)) return false;
  if (data.matchId !== undefined && typeof data.matchId !== 'string') return false;
  if (!['secret', 'pass', 'playing', 'guess_result'].includes(data.phase as string)) return false;
  if (!Array.isArray(data.names) || data.names.length !== 2 ||
      !data.names.every(n => typeof n === 'string')) return false;
  if (!Array.isArray(data.secrets) || data.secrets.length !== 2 ||
      !data.secrets.every(s => s === '' || isSecretString(s))) return false;
  // Once play has started both secrets must exist.
  if ((data.phase === 'playing' || data.phase === 'guess_result') &&
      !data.secrets.every(s => isSecretString(s))) return false;
  if (!isPlayerIndex(data.current) || !isPlayerIndex(data.passTo)) return false;
  if (data.passNext !== 'secret' && data.passNext !== 'playing') return false;
  if (!isSavedGuessList(data.guesses)) return false;
  if (data.phase === 'guess_result' &&
      !(isRecord(data.lastGuess) && isSavedGuessList([data.lastGuess]))) return false;
  return typeof data.lastWasFinalChance === 'boolean';
}

// Background tint per player so it's obvious whose turn it is at a glance.
// Always paired with the player's name in text, never color alone.
const PLAYER_BG = ['#0a2018', '#0d1b31'] as const; // emerald tint / blue tint
const PLAYER_ACCENT = ['text-emerald-400', 'text-blue-400'] as const;

export default function PassAndPlayPage() {
  const [phase, setPhase] = React.useState<Phase>('names');
  const [nameInputs, setNameInputs] = React.useState(['', '']);
  const [names, setNames] = React.useState<[string, string]>(['Player 1', 'Player 2']);
  const [secrets, setSecrets] = React.useState<[string, string]>(['', '']);
  const [current, setCurrent] = React.useState<PlayerIndex>(0);
  const [passTo, setPassTo] = React.useState<PlayerIndex>(1);
  const [passNext, setPassNext] = React.useState<'secret' | 'playing'>('secret');
  const [guesses, setGuesses] = React.useState<GuessRecord[]>([]);
  const [winner, setWinner] = React.useState<PlayerIndex | 'draw' | null>(null);
  const [secretInput, setSecretInput] = React.useState('');
  const [guessInput, setGuessInput] = React.useState('');
  const [errorMsg, setErrorMsg] = React.useState('');
  const [lastGuess, setLastGuess] = React.useState<GuessRecord | null>(null);
  const [lastWasFinalChance, setLastWasFinalChance] = React.useState(false);
  const [hydrated, setHydrated] = React.useState(false);
  const [matchId, setMatchId] = React.useState<string | null>(null);
  const [recordLines, setRecordLines] = React.useState<string[]>([]);

  // Restore a saved game from this browser (reload / interruption).
  // A restored 'pass' phase keeps secrets hidden behind the handoff.
  /* eslint-disable react-hooks/set-state-in-effect -- hydrating state from localStorage on mount */
  React.useEffect(() => {
    const saved = loadSession(SESSION_KEYS.passPlay, isPassPlaySnapshot);
    if (saved) {
      setMatchId(saved.matchId ?? newMatchId('pass_play'));
      setNames(saved.names);
      setNameInputs([...saved.names]);
      setSecrets(saved.secrets);
      setCurrent(saved.current);
      setPassTo(saved.passTo);
      setPassNext(saved.passNext);
      setGuesses(saved.guesses);
      setLastGuess(saved.lastGuess);
      setLastWasFinalChance(saved.lastWasFinalChance);
      setPhase(saved.phase);
    }
    setHydrated(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Persist progress in this browser only; clear on names/game over.
  React.useEffect(() => {
    if (!hydrated) return;
    if (phase === 'names' || phase === 'game_over') {
      clearSession(SESSION_KEYS.passPlay);
    } else {
      saveSession<PassPlaySnapshot>(SESSION_KEYS.passPlay, {
        matchId: matchId ?? undefined,
        phase,
        names,
        secrets,
        current,
        passTo,
        passNext,
        guesses,
        lastGuess,
        lastWasFinalChance,
      });
    }
  }, [hydrated, matchId, phase, names, secrets, current, passTo, passNext, guesses, lastGuess, lastWasFinalChance]);

  // Record the finished match between the two named players in this
  // browser's local head-to-head history (Player 1's perspective);
  // the match id dedupes reloads and re-renders.
  React.useEffect(() => {
    if (phase !== 'game_over' || winner === null || !matchId) return;
    const { matches } = recordMatch({
      id: matchId,
      playedAt: Date.now(),
      mode: 'pass_play',
      localPlayerName: names[0],
      opponents: [
        {
          name: names[1],
          outcome: winner === 'draw' ? 'draw' : winner === 0 ? 'win' : 'loss',
          myGuesses: guesses.filter(g => g.player_id === 'p1').length,
          opponentGuesses: guesses.filter(g => g.player_id === 'p2').length,
        },
      ],
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing scoreboard with localStorage record
    setRecordLines(headToHeadLines(matches, names[0], [names[1]]));
  }, [phase, winner, matchId, names, guesses]);

  const abandonGame = () => {
    setMatchId(null);
    setRecordLines([]);
    clearSession(SESSION_KEYS.passPlay);
    setSecrets(['', '']);
    setGuesses([]);
    setWinner(null);
    setSecretInput('');
    setGuessInput('');
    setLastGuess(null);
    setPhase('names');
  };

  const opponent = (p: PlayerIndex): PlayerIndex => (p === 0 ? 1 : 0);
  const guessCount = (p: PlayerIndex) =>
    guesses.filter(g => g.player_id === `p${p + 1}`).length;
  const cracked = (p: PlayerIndex) =>
    guesses.some(g => g.player_id === `p${p + 1}` && g.position_score === 4);
  const isFinalGuess = phase === 'playing' && cracked(0) !== cracked(1);

  // Whose color the page wears right now.
  const tintPlayer: PlayerIndex =
    phase === 'pass' ? passTo : phase === 'guess_result' ? current : current;

  const startSecrets = () => {
    setMatchId(newMatchId('pass_play'));
    setRecordLines([]);
    setNames([
      nameInputs[0].trim() || 'Player 1',
      nameInputs[1].trim() || 'Player 2',
    ]);
    setSecrets(['', '']);
    setGuesses([]);
    setWinner(null);
    setSecretInput('');
    setErrorMsg('');
    setCurrent(0);
    setPhase('secret');
  };

  const lockSecret = () => {
    if (!isValidSecret(secretInput)) {
      setErrorMsg('Secret must be 4 unique digits.');
      return;
    }
    setErrorMsg('');
    const next: [string, string] = [...secrets];
    next[current] = secretInput;
    setSecrets(next);
    setSecretInput(''); // never leave a secret on screen
    if (current === 0) {
      setPassTo(1);
      setPassNext('secret');
      setPhase('pass');
    } else {
      // Both secrets locked: random starter, handed over via pass screen.
      const starter = (Math.random() > 0.5 ? 1 : 0) as PlayerIndex;
      setPassTo(starter);
      setPassNext('playing');
      setPhase('pass');
    }
  };

  const acceptPass = () => {
    setCurrent(passTo);
    setGuessInput('');
    setSecretInput('');
    setErrorMsg('');
    setPhase(passNext);
  };

  const handleGuess = () => {
    const valResult = validateGuess(guessInput);
    if (!valResult.isValid) {
      setErrorMsg(valResult.error || 'Invalid guess.');
      return;
    }
    if (guesses.some(g => g.guess === guessInput && g.player_id === `p${current + 1}`)) {
      setErrorMsg('You already guessed this number.');
      return;
    }
    setErrorMsg('');

    const other = opponent(current);
    const { numberScore, positionScore } = calculateClues(guessInput, secrets[other]);
    const newGuess: GuessRecord = {
      id: Math.random().toString(36).substring(7),
      player_id: `p${current + 1}`,
      guess: guessInput,
      number_score: numberScore,
      position_score: positionScore,
      isMine: current === 0,
    };
    setGuesses(prev => [newGuess, ...prev]);
    setGuessInput('');
    setLastGuess(newGuess);

    // Equal-guesses rule: see lib/game/outcome.ts
    const outcome = decideGuessOutcome({
      guesserCracked: positionScore === 4,
      guesserCount: guessCount(current) + 1,
      opponentCount: guessCount(other),
      opponentAlreadyCracked: cracked(other),
    });
    setLastWasFinalChance(outcome === 'final_guess');

    if (outcome === 'draw') {
      setWinner('draw');
      setPhase('game_over');
    } else if (outcome === 'guesser_wins') {
      setWinner(current);
      setPhase('game_over');
    } else if (outcome === 'opponent_wins') {
      setWinner(other);
      setPhase('game_over');
    } else {
      // 'continue' or 'final_guess': show the clue, then pass the phone.
      setPhase('guess_result');
    }
  };

  const passAfterGuess = () => {
    setPassTo(opponent(current));
    setPassNext('playing');
    setPhase('pass');
  };

  const rematch = () => {
    setMatchId(newMatchId('pass_play'));
    setRecordLines([]);
    setSecrets(['', '']);
    setGuesses([]);
    setWinner(null);
    setSecretInput('');
    setGuessInput('');
    setErrorMsg('');
    setLastGuess(null);
    setCurrent(0);
    setPhase('secret');
  };

  const wrapperStyle = {
    backgroundColor: PLAYER_BG[tintPlayer],
    transition: 'background-color 700ms ease',
  } as React.CSSProperties;

  // --- Names ---
  if (phase === 'names') {
    return (
      <div style={wrapperStyle} className="min-h-dvh flex flex-col items-center justify-center p-6 text-center">
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-slate-900/90 border border-slate-800 p-8 md:p-12 rounded-3xl shadow-2xl w-full max-w-lg">
          <Smartphone className="w-12 h-12 text-emerald-400 mx-auto mb-4" />
          <h1 className="text-3xl font-black text-white mb-2">PASS &amp; PLAY</h1>
          <p className="text-slate-400 mb-8">Two players, one phone. Take turns guessing each other&apos;s secret.</p>
          <div className="flex flex-col gap-4 text-left">
            {[0, 1].map(i => (
              <label key={i} className="block">
                <span className={cn('text-sm font-bold uppercase tracking-wider', PLAYER_ACCENT[i])}>
                  Player {i + 1} name
                </span>
                <input
                  value={nameInputs[i]}
                  onChange={e => {
                    const next = [...nameInputs];
                    next[i] = e.target.value.slice(0, 20);
                    setNameInputs(next);
                  }}
                  placeholder={`Player ${i + 1}`}
                  className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 text-white placeholder:text-slate-600 outline-none focus:border-emerald-500"
                />
              </label>
            ))}
          </div>
          <Button onClick={startSecrets} className="w-full text-xl mt-8">START</Button>
          <div className="mt-6">
            <Link href="/">
              <Button variant="ghost" className="text-slate-400 hover:text-white">Cancel</Button>
            </Link>
          </div>
        </motion.div>
      </div>
    );
  }

  // --- Pass-the-phone handoff (hides secrets and history) ---
  if (phase === 'pass') {
    return (
      <div style={wrapperStyle} className="min-h-dvh flex flex-col items-center justify-center p-6 text-center">
        <motion.div key={passTo} initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-slate-900/90 border border-slate-800 p-8 md:p-12 rounded-3xl shadow-2xl w-full max-w-lg">
          <Smartphone className={cn('w-16 h-16 mx-auto mb-6', PLAYER_ACCENT[passTo])} />
          <p className="text-slate-400 uppercase tracking-widest text-sm font-bold mb-2">Pass the phone to</p>
          <h1 className={cn('text-4xl font-black mb-8', PLAYER_ACCENT[passTo])}>{names[passTo]}</h1>
          <Button onClick={acceptPass} className="w-full text-xl">
            I&apos;m {names[passTo]} — continue
          </Button>
          <button
            onClick={abandonGame}
            className="mt-4 text-xs font-bold text-slate-500 hover:text-red-400 underline underline-offset-4"
          >
            Abandon game
          </button>
        </motion.div>
      </div>
    );
  }

  // --- Secret entry ---
  if (phase === 'secret') {
    return (
      <div style={wrapperStyle} className="min-h-dvh flex flex-col items-center justify-center p-6">
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="text-center w-full max-w-lg">
          <p className={cn('uppercase tracking-widest text-sm font-bold mb-2', PLAYER_ACCENT[current])}>
            {names[current]}&apos;s secret
          </p>
          <h1 className="text-4xl font-black text-white mb-2">CHOOSE YOUR SECRET</h1>
          <p className="text-slate-400 mb-12 italic flex items-center justify-center gap-2">
            <EyeOff className="w-4 h-4" /> Make sure {names[opponent(current)]} isn&apos;t looking.
          </p>
          <div className="bg-slate-900/90 border border-slate-800 p-8 rounded-3xl flex flex-col items-center shadow-2xl">
            <div className="mb-8 w-full">
              <DigitInputGroup value={secretInput} onChange={setSecretInput} autoFocus />
            </div>
            <p className="text-sm font-medium text-slate-500 mb-8 tracking-widest uppercase">
              4 digits • 0–9 • No duplicates
            </p>
            {errorMsg && (
              <div className="w-full text-red-400 text-sm font-medium bg-red-950/30 border border-red-900/50 rounded-lg p-3 mb-6">
                {errorMsg}
              </div>
            )}
            <Button
              onClick={lockSecret}
              className="w-full text-xl"
              disabled={secretInput.replace(/\s/g, '').length !== 4}
            >
              LOCK IN SECRET
            </Button>
          </div>
        </motion.div>
      </div>
    );
  }

  // --- Guess result, shown to the guesser before passing ---
  if (phase === 'guess_result' && lastGuess) {
    return (
      <div style={wrapperStyle} className="min-h-dvh flex flex-col items-center justify-center p-6 text-center">
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-slate-900/90 border border-slate-800 p-8 md:p-12 rounded-3xl shadow-2xl w-full max-w-lg">
          <p className={cn('uppercase tracking-widest text-sm font-bold mb-2', PLAYER_ACCENT[current])}>
            {names[current]} guessed
          </p>
          <div className="text-6xl font-black tracking-widest text-white font-mono mb-8">{lastGuess.guess}</div>
          <div className="flex justify-center gap-4 mb-8">
            <div className="bg-slate-950/60 rounded-xl px-6 py-3">
              <div className="text-xs text-slate-400 font-bold">NUM</div>
              <div className="text-3xl font-bold text-blue-400">{lastGuess.number_score}</div>
            </div>
            <div className="bg-slate-950/60 rounded-xl px-6 py-3">
              <div className="text-xs text-slate-400 font-bold">POS</div>
              <div className="text-3xl font-bold text-emerald-400">{lastGuess.position_score}</div>
            </div>
          </div>
          {lastWasFinalChance && (
            <div className="text-amber-300 text-sm font-bold bg-amber-950/40 border border-amber-500/50 rounded-lg p-3 mb-8">
              You cracked it, {names[current]}! {names[opponent(current)]} gets one final guess to draw.
            </div>
          )}
          <Button onClick={passAfterGuess} className="w-full text-xl">
            Pass to {names[opponent(current)]}
          </Button>
        </motion.div>
      </div>
    );
  }

  // --- Playing & game over ---
  return (
    <div style={wrapperStyle} className="min-h-dvh flex flex-col p-4 md:p-8">
      <div className="w-full max-w-5xl mx-auto mb-4 md:mb-8">
        <p className={cn('text-center uppercase tracking-widest text-sm font-bold mb-4', PLAYER_ACCENT[current])}>
          {phase === 'game_over'
            ? winner === 'draw'
              ? 'Draw — same number of guesses'
              : `${names[winner as PlayerIndex]} wins`
            : `${names[current]}'s turn`}
        </p>
        <div className="grid grid-cols-2 gap-4 md:gap-12 items-center">
          {([0, 1] as PlayerIndex[]).map(p => (
            <PlayerCard
              key={p}
              name={names[p]}
              isOnline={true}
              status={
                phase === 'game_over'
                  ? winner === 'draw'
                    ? 'draw'
                    : winner === p
                      ? 'winner'
                      : 'loser'
                  : current === p
                    ? 'playing'
                    : 'waiting'
              }
              isTurn={phase === 'playing' && current === p}
            />
          ))}
        </div>
      </div>

      <div className="w-full max-w-5xl mx-auto flex flex-col lg:flex-row gap-4 lg:gap-8 flex-1">
        <div className="flex-1 flex flex-col">
          <AnimatePresence mode="wait">
            {phase === 'playing' && (
              <motion.div
                key={`playing-${current}-${guesses.length}`}
                id="guess-panel"
                initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}
                className="bg-slate-900/90 border border-slate-800 p-5 md:p-8 rounded-3xl shadow-2xl flex-1 flex flex-col justify-center items-center text-center relative overflow-hidden scroll-mt-4"
              >
                {isFinalGuess && (
                  <div className="w-full max-w-sm text-amber-300 text-sm font-bold bg-amber-950/40 border border-amber-500/50 rounded-lg p-3 mb-6">
                    FINAL GUESS — {names[opponent(current)]} cracked your code. Crack theirs now to draw!
                  </div>
                )}
                <h1 className="text-2xl md:text-3xl font-black text-white mb-2 tracking-wide uppercase">
                  {names[current]}, crack the code
                </h1>
                <p className="text-slate-400 mb-6 md:mb-12 italic">Enter your best guess.</p>

                <div className="mb-6 md:mb-8 w-full flex justify-center">
                  <DigitInputGroup
                    value={guessInput}
                    onChange={v => { setGuessInput(v); setErrorMsg(''); }}
                    autoFocus
                  />
                </div>

                {errorMsg && (
                  <div className="w-full max-w-sm text-red-400 text-sm font-medium bg-red-950/30 border border-red-900/50 rounded-lg p-3 mb-6">
                    {errorMsg}
                  </div>
                )}

                <Button
                  onClick={handleGuess}
                  className="w-full max-w-sm text-xl"
                  disabled={guessInput.replace(/\s/g, '').length !== 4}
                >
                  GUESS
                </Button>

                <a
                  href="#match-history"
                  className="mt-4 text-sm font-bold text-emerald-400 underline underline-offset-4 lg:hidden"
                >
                  View match history{guesses.length > 0 ? ` (${guesses.length})` : ''} ↓
                </a>
                <button
                  onClick={abandonGame}
                  className="mt-3 text-xs font-bold text-slate-500 hover:text-red-400 underline underline-offset-4"
                >
                  Abandon game
                </button>
              </motion.div>
            )}

            {phase === 'game_over' && (
              <motion.div
                key="game_over"
                id="guess-panel"
                initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
                className={cn(
                  'border p-8 rounded-3xl shadow-2xl flex-1 flex flex-col items-center text-center',
                  winner === 'draw'
                    ? 'bg-amber-950/30 border-amber-500/50'
                    : 'bg-emerald-950/30 border-emerald-500/50'
                )}
              >
                <div className="mb-6">
                  <span className="inline-block p-4 bg-emerald-500/20 rounded-full mb-4">
                    <Trophy className="w-12 h-12 text-emerald-400" />
                  </span>
                  <h1 className="text-5xl font-black text-white mb-2">
                    {winner === 'draw' ? 'DRAW 🤝' : 'CODE CRACKED 🎉'}
                  </h1>
                  <p className="text-xl font-bold text-slate-300">
                    {winner === 'draw'
                      ? `BOTH CRACKED IT IN ${guessCount(0)} GUESSES`
                      : `${names[winner as PlayerIndex].toUpperCase()} WINS!`}
                  </p>
                </div>

                <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-6 mb-8">
                  <h3 className="text-sm font-bold text-slate-500 tracking-widest uppercase mb-4">FINAL NUMBERS</h3>
                  {([0, 1] as PlayerIndex[]).map(p => (
                    <div
                      key={p}
                      className={cn(
                        'flex justify-between items-center',
                        p === 0 && 'mb-4 pb-4 border-b border-slate-800'
                      )}
                    >
                      <span className="font-bold text-slate-300 text-left">
                        {names[p]}
                        <span className="block text-xs font-medium text-slate-500">
                          {guessCount(p)} {guessCount(p) === 1 ? 'guess' : 'guesses'}
                        </span>
                      </span>
                      <span className={cn('text-2xl font-mono font-bold', PLAYER_ACCENT[p])}>
                        {secrets[p]}
                      </span>
                    </div>
                  ))}
                </div>

                <RecordLines lines={recordLines} />
                <div className="flex flex-col sm:flex-row gap-4 w-full max-w-sm">
                  <Button onClick={rematch} className="flex-1 text-lg gap-2">
                    <RotateCcw className="w-5 h-5" /> REMATCH
                  </Button>
                  <Link href="/" className="flex-1">
                    <Button variant="secondary" className="w-full text-lg gap-2">
                      <Home className="w-5 h-5" /> HOME
                    </Button>
                  </Link>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* History: definite height + min-h-0 chain keeps the list visible
            and touch-scrollable on iPhone; page scrolls normally on Android. */}
        <div className="w-full lg:w-[400px] flex flex-col shrink-0">
          <div id="match-history" className="bg-slate-900/90 border border-slate-800 p-5 md:p-6 rounded-3xl shadow-2xl flex-none lg:flex-1 flex flex-col h-[520px] lg:h-[600px] scroll-mt-4">
            <div className="flex items-center justify-between gap-4 mb-4 md:mb-6">
              <h2 className="text-xl font-black text-white uppercase tracking-wider">Match History</h2>
              <a href="#guess-panel" className="text-sm font-bold text-emerald-400 underline underline-offset-4 lg:hidden">
                Back to guess ↑
              </a>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">
              <GuessHistory guesses={guesses} myPlayerName={names[0]} opponentName={names[1]} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
