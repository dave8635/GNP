'use client';

import * as React from 'react';
import { Button } from '@/components/ui/Button';
import { DigitInputGroup } from '@/components/game/DigitInputGroup';
import { PlayerCard } from '@/components/game/PlayerCard';
import { GuessHistory } from '@/components/game/GuessHistory';
import { validateGuess, isValidSecret } from '@/lib/game/validation';
import { generateSecret, calculateClues, generateGuess } from '@/lib/game/ai';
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
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Loader2, Play, Home, RotateCcw, Brain, Dices } from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/components/ui/Button';

type GameStatus = 'setup' | 'choosing_secret' | 'playing' | 'game_over';
type Difficulty = 'easy' | 'hard';

interface VsAiSnapshot {
  matchId?: string;
  difficulty: Difficulty;
  gameStatus: 'choosing_secret' | 'playing';
  playerSecret: string;
  aiSecret: string;
  guesses: any[];
  isPlayerTurn: boolean;
}

function isVsAiSnapshot(data: unknown): data is VsAiSnapshot {
  if (!isRecord(data)) return false;
  if (data.matchId !== undefined && typeof data.matchId !== 'string') return false;
  if (data.difficulty !== 'easy' && data.difficulty !== 'hard') return false;
  if (data.gameStatus !== 'choosing_secret' && data.gameStatus !== 'playing') return false;
  if (!isSavedGuessList(data.guesses)) return false;
  if (typeof data.isPlayerTurn !== 'boolean') return false;
  if (data.gameStatus === 'playing') {
    return isSecretString(data.playerSecret) && isSecretString(data.aiSecret);
  }
  return true;
}

export default function VsAiPage() {
  const [gameStatus, setGameStatus] = React.useState<GameStatus>('setup');
  const [difficulty, setDifficulty] = React.useState<Difficulty>('hard');
  
  const [playerSecret, setPlayerSecret] = React.useState('');
  const [aiSecret, setAiSecret] = React.useState('');
  
  // Aligning with the existing GuessRecord shape for GuessHistory
  const [guesses, setGuesses] = React.useState<any[]>([]);
  
  const [isPlayerTurn, setIsPlayerTurn] = React.useState(true);
  const [winnerId, setWinnerId] = React.useState<'player' | 'ai' | 'draw' | null>(null);
  
  const [secretInput, setSecretInput] = React.useState('');
  const [guessInput, setGuessInput] = React.useState('');
  
  const [errorMsg, setErrorMsg] = React.useState('');
  const [hydrated, setHydrated] = React.useState(false);
  const [matchId, setMatchId] = React.useState<string | null>(null);
  const [recordLines, setRecordLines] = React.useState<string[]>([]);

  // Setup Phase: Choose Difficulty
  const startChoosingSecret = (diff: Difficulty) => {
    setDifficulty(diff);
    setMatchId(newMatchId('vs_ai'));
    setRecordLines([]);
    setGameStatus('choosing_secret');
  };

  // Lock in Secret Phase
  const handleLockSecret = () => {
    if (!isValidSecret(secretInput)) {
      setErrorMsg('Secret must be 4 unique digits.');
      return;
    }
    setErrorMsg('');
    setPlayerSecret(secretInput);
    setAiSecret(generateSecret());
    setGameStatus('playing');
    setIsPlayerTurn(Math.random() > 0.5); // Randomly decide who goes first
  };

  // Restore a saved game from this browser (reload / interruption).
  /* eslint-disable react-hooks/set-state-in-effect -- hydrating state from localStorage on mount */
  React.useEffect(() => {
    const saved = loadSession(SESSION_KEYS.vsAi, isVsAiSnapshot);
    if (saved) {
      setMatchId(saved.matchId ?? newMatchId('vs_ai'));
      setDifficulty(saved.difficulty);
      setPlayerSecret(saved.playerSecret);
      setAiSecret(saved.aiSecret);
      setGuesses(saved.guesses);
      setIsPlayerTurn(saved.isPlayerTurn);
      setGameStatus(saved.gameStatus);
    }
    setHydrated(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Persist progress in this browser only; clear on setup/game over.
  React.useEffect(() => {
    if (!hydrated) return;
    if (gameStatus === 'choosing_secret' || gameStatus === 'playing') {
      saveSession<VsAiSnapshot>(SESSION_KEYS.vsAi, {
        matchId: matchId ?? undefined,
        difficulty,
        gameStatus,
        playerSecret,
        aiSecret,
        guesses,
        isPlayerTurn,
      });
    } else {
      clearSession(SESSION_KEYS.vsAi);
    }
  }, [hydrated, matchId, difficulty, gameStatus, playerSecret, aiSecret, guesses, isPlayerTurn]);

  // Record the finished game in this browser's local head-to-head
  // history; the match id dedupes reloads and re-renders.
  React.useEffect(() => {
    if (gameStatus !== 'game_over' || !winnerId || !matchId) return;
    const { matches } = recordMatch({
      id: matchId,
      playedAt: Date.now(),
      mode: 'vs_ai',
      localPlayerName: 'You',
      opponents: [
        {
          name: 'AI',
          outcome:
            winnerId === 'player' ? 'win' : winnerId === 'draw' ? 'draw' : 'loss',
          myGuesses: guesses.filter(g => g.isMine).length,
          opponentGuesses: guesses.filter(g => !g.isMine).length,
        },
      ],
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing scoreboard with localStorage record
    setRecordLines(headToHeadLines(matches, 'You', ['AI']));
  }, [gameStatus, winnerId, matchId, guesses]);

  const abandonGame = () => {
    clearSession(SESSION_KEYS.vsAi);
    handleRematch();
  };

  // Handle AI turn
  React.useEffect(() => {
    if (gameStatus === 'playing' && !isPlayerTurn && !winnerId) {
      
      const timer = setTimeout(() => {
        // AI makes a guess
        const aiGuessesSoFar = guesses
          .filter(g => !g.isMine)
          .map(g => ({ guess: g.guess, numberScore: g.number_score, positionScore: g.position_score }))
          .reverse(); // oldest first or whatever order, order doesn't strictly matter for the filter logic but chronological makes sense conceptually
        
        const aiGuessString = generateGuess(aiGuessesSoFar, difficulty);
        const { numberScore, positionScore } = calculateClues(aiGuessString, playerSecret);
        
        const newGuess = {
          id: Math.random().toString(36).substring(7),
          player_id: 'ai',
          guess: aiGuessString,
          number_score: numberScore,
          position_score: positionScore,
          created_at: new Date().toISOString(),
          isMine: false
        };
        
        setGuesses(prev => [newGuess, ...prev]);

        // Equal-guesses rule: see lib/game/outcome.ts
        const outcome = decideGuessOutcome({
          guesserCracked: positionScore === 4,
          guesserCount: guesses.filter(g => !g.isMine).length + 1,
          opponentCount: guesses.filter(g => g.isMine).length,
          opponentAlreadyCracked: guesses.some(g => g.isMine && g.position_score === 4),
        });
        if (outcome === 'draw') {
          setWinnerId('draw');
          setGameStatus('game_over');
        } else if (outcome === 'guesser_wins') {
          setWinnerId('ai');
          setGameStatus('game_over');
        } else if (outcome === 'opponent_wins') {
          // AI missed its equalizing guess; the player cracked it first.
          setWinnerId('player');
          setGameStatus('game_over');
        } else {
          // 'continue' or 'final_guess' (player gets one equalizing guess)
          setIsPlayerTurn(true);
        }
      }, 1500); // 1.5s thinking delay
      
      return () => clearTimeout(timer);
    }
  }, [gameStatus, isPlayerTurn, winnerId, guesses, difficulty, playerSecret]);

  // Handle Player guess
  const handleGuess = () => {
    const valResult = validateGuess(guessInput);
    if (!valResult.isValid) {
      setErrorMsg(valResult.error || 'Invalid guess.');
      return;
    }
    if (guesses.some(g => g.guess === guessInput && g.isMine)) {
      setErrorMsg('You already guessed this number.');
      return;
    }
    
    setErrorMsg('');
    
    const { numberScore, positionScore } = calculateClues(guessInput, aiSecret);
    
    const newGuess = {
      id: Math.random().toString(36).substring(7),
      player_id: 'player',
      guess: guessInput,
      number_score: numberScore,
      position_score: positionScore,
      created_at: new Date().toISOString(),
      isMine: true
    };
    
    setGuesses(prev => [newGuess, ...prev]);
    setGuessInput('');

    // Equal-guesses rule: see lib/game/outcome.ts
    const outcome = decideGuessOutcome({
      guesserCracked: positionScore === 4,
      guesserCount: guesses.filter(g => g.isMine).length + 1,
      opponentCount: guesses.filter(g => !g.isMine).length,
      opponentAlreadyCracked: guesses.some(g => !g.isMine && g.position_score === 4),
    });
    if (outcome === 'draw') {
      setWinnerId('draw');
      setGameStatus('game_over');
    } else if (outcome === 'guesser_wins') {
      setWinnerId('player');
      setGameStatus('game_over');
    } else if (outcome === 'opponent_wins') {
      // Player missed the equalizing guess; the AI cracked it first.
      setWinnerId('ai');
      setGameStatus('game_over');
    } else {
      // 'continue' or 'final_guess' (AI gets one equalizing guess)
      setIsPlayerTurn(false);
    }
  };

  const handleRematch = () => {
    setMatchId(null);
    setRecordLines([]);
    setGameStatus('setup');
    setGuesses([]);
    setSecretInput('');
    setGuessInput('');
    setWinnerId(null);
    setPlayerSecret('');
    setAiSecret('');
  };

  // View: Setup
  if (gameStatus === 'setup') {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-center">
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-slate-900 border border-slate-800 p-12 rounded-3xl shadow-2xl w-full max-w-lg">
          <h1 className="text-3xl font-black text-white mb-2">VS AI MODE</h1>
          <p className="text-slate-400 mb-8">Choose your opponent&apos;s intelligence.</p>
          
          <div className="flex flex-col gap-4 w-full">
            <Button onClick={() => startChoosingSecret('easy')} variant="outline" className="w-full h-24 text-xl border-emerald-500/50 hover:bg-emerald-500/10 hover:text-emerald-400 flex flex-col items-center justify-center gap-2">
              <div className="flex items-center gap-2"><Dices className="w-6 h-6" /> RANDOM AI (EASY)</div>
              <span className="text-xs font-normal text-slate-400">Guesses randomly without using clues.</span>
            </Button>
            
            <Button onClick={() => startChoosingSecret('hard')} variant="outline" className="w-full h-24 text-xl border-red-500/50 hover:bg-red-500/10 hover:text-red-400 flex flex-col items-center justify-center gap-2">
              <div className="flex items-center gap-2"><Brain className="w-6 h-6" /> SMART AI (HARD)</div>
              <span className="text-xs font-normal text-slate-400">Plays perfectly. Eliminates impossible combinations.</span>
            </Button>
          </div>
          
          <div className="mt-8">
             <Link href="/">
               <Button variant="ghost" className="text-slate-400 hover:text-white">Cancel</Button>
             </Link>
          </div>
        </motion.div>
      </div>
    );
  }

  // View: Choosing Secret
  if (gameStatus === 'choosing_secret') {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6">
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="text-center w-full max-w-lg">
          <h1 className="text-4xl font-black text-white mb-2">CHOOSE YOUR SECRET</h1>
          <p className="text-slate-400 mb-12 italic">Keep it hidden. The {difficulty === 'hard' ? 'Smart' : 'Random'} AI is ready.</p>
          
          <div className="bg-slate-900 border border-slate-800 p-8 rounded-3xl flex flex-col items-center shadow-2xl">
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
              onClick={handleLockSecret} 
              className="w-full text-xl" 
              disabled={secretInput.replace(/\s/g, '').length !== 4}
            >
              START GAME
            </Button>
          </div>
        </motion.div>
      </div>
    );
  }

  // View: Playing & Game Over Layout
  const aiName = difficulty === 'hard' ? 'Smart AI' : 'Random AI';
  const myGuessCount = guesses.filter(g => g.isMine).length;
  const aiGuessCount = guesses.filter(g => !g.isMine).length;
  const playerCracked = guesses.some(g => g.isMine && g.position_score === 4);
  const aiCracked = guesses.some(g => !g.isMine && g.position_score === 4);
  const isFinalGuess = gameStatus === 'playing' && playerCracked !== aiCracked;
  
  return (
    <div className="min-h-dvh bg-slate-950 flex flex-col p-4 md:p-8">
      {/* Header / Game Board */}
      <div className="w-full max-w-5xl mx-auto mb-4 md:mb-8">
        <div className="grid grid-cols-2 gap-4 md:gap-12 items-center">
          <PlayerCard 
            name="You" 
            isOnline={true} 
            status={gameStatus === 'game_over' ? (winnerId === 'draw' ? 'draw' : winnerId === 'player' ? 'winner' : 'loser') : (isPlayerTurn ? 'playing' : 'waiting')} 
            isTurn={isPlayerTurn && gameStatus === 'playing'} 
          />
          <PlayerCard 
            name={aiName} 
            isOnline={true} 
            status={gameStatus === 'game_over' ? (winnerId === 'draw' ? 'draw' : winnerId === 'ai' ? 'winner' : 'loser') : (!isPlayerTurn ? 'thinking' : 'waiting')} 
            isTurn={!isPlayerTurn && gameStatus === 'playing'} 
          />
        </div>
      </div>

      <div className="w-full max-w-5xl mx-auto flex flex-col lg:flex-row gap-4 lg:gap-8 flex-1">
        
        {/* Left Column: Guess Input / Victory Screen */}
        <div className="flex-1 flex flex-col">
          <AnimatePresence mode="wait">
            {gameStatus === 'playing' && (
              <motion.div
                key="playing"
                id="guess-panel"
                initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}
                className="bg-slate-900 border border-slate-800 p-5 md:p-8 rounded-3xl shadow-2xl flex-1 flex flex-col justify-center items-center text-center relative overflow-hidden scroll-mt-4"
              >
                {!isPlayerTurn && (
                   <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm z-10 flex flex-col items-center justify-center">
                     <Loader2 className="w-12 h-12 text-slate-500 animate-spin mb-4" />
                     <h2 className="text-2xl font-black text-white mb-2">{isFinalGuess ? 'YOU CRACKED IT! 🎉' : "AI'S TURN"}</h2>
                     <p className="text-slate-400">{isFinalGuess ? 'The AI gets one final guess to draw.' : 'Computing probabilities...'}</p>
                   </div>
                )}
                
                {isFinalGuess && (
                  <div className="w-full max-w-sm text-amber-300 text-sm font-bold bg-amber-950/40 border border-amber-500/50 rounded-lg p-3 mb-6">
                    FINAL GUESS — the {aiName} cracked your code. Crack theirs now to draw!
                  </div>
                )}
                <h1 className="text-2xl md:text-3xl font-black text-white mb-2 tracking-wide uppercase">Crack the code</h1>
                <p className="text-slate-400 mb-6 md:mb-12 italic">Enter your best guess.</p>

                <div className="mb-6 md:mb-8 w-full flex justify-center">
                  <DigitInputGroup value={guessInput} onChange={(v) => { setGuessInput(v); setErrorMsg(''); }} disabled={!isPlayerTurn} autoFocus={isPlayerTurn} />
                </div>
                
                {errorMsg && (
                  <div className="w-full max-w-sm text-red-400 text-sm font-medium bg-red-950/30 border border-red-900/50 rounded-lg p-3 mb-6">
                    {errorMsg}
                  </div>
                )}

                <Button 
                  onClick={handleGuess} 
                  className="w-full max-w-sm text-xl" 
                  disabled={!isPlayerTurn || guessInput.replace(/\s/g, '').length !== 4}
                >
                  GUESS
                </Button>

                {/* On mobile the history stacks below this panel, so give
                    players a visible way to jump straight to it. */}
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

            {gameStatus === 'game_over' && (
              <motion.div
                key="game_over"
                id="guess-panel"
                initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
                className={cn(
                  "border p-8 rounded-3xl shadow-2xl flex-1 flex flex-col items-center text-center",
                  winnerId === 'draw' ? "bg-amber-950/30 border-amber-500/50" : winnerId === 'player' ? "bg-emerald-950/30 border-emerald-500/50" : "bg-red-950/30 border-red-500/50"
                )}
              >
                <div className="mb-6">
                  {winnerId === 'player' ? (
                    <span className="inline-block p-4 bg-emerald-500/20 rounded-full mb-4">
                      <Play className="w-12 h-12 text-emerald-400" />
                    </span>
                  ) : (
                    <span className="inline-block p-4 bg-red-500/20 rounded-full mb-4">
                      <RotateCcw className="w-12 h-12 text-red-400" />
                    </span>
                  )}
                  <h1 className="text-5xl font-black text-white mb-2">
                    {winnerId === 'draw' ? 'DRAW 🤝' : winnerId === 'player' ? 'CODE CRACKED 🎉' : 'GAME OVER'}
                  </h1>
                  <p className="text-xl font-bold text-slate-300">
                    {winnerId === 'draw'
                      ? `BOTH CRACKED IT IN ${myGuessCount} GUESSES`
                      : winnerId === 'player' ? 'YOU BEAT THE AI!' : `THE ${aiName.toUpperCase()} WINS`}
                  </p>
                </div>

                <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-6 mb-8">
                  <h3 className="text-sm font-bold text-slate-500 tracking-widest uppercase mb-4">FINAL NUMBERS</h3>
                  
                  <div className="flex justify-between items-center mb-4 pb-4 border-b border-slate-800">
                    <span className="font-bold text-slate-300">
                      You
                      <span className="block text-xs font-medium text-slate-500">{myGuessCount} {myGuessCount === 1 ? 'guess' : 'guesses'}</span>
                    </span>
                    <span className="text-2xl font-mono font-bold text-emerald-400">
                      {playerSecret}
                    </span>
                  </div>
                  
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-slate-300">
                      {aiName}
                      <span className="block text-xs font-medium text-slate-500">{aiGuessCount} {aiGuessCount === 1 ? 'guess' : 'guesses'}</span>
                    </span>
                    <span className="text-2xl font-mono font-bold text-blue-400">
                      {aiSecret}
                    </span>
                  </div>
                </div>

                <RecordLines lines={recordLines} />
                <div className="flex flex-col sm:flex-row gap-4 w-full max-w-sm">
                  <Button onClick={handleRematch} className="flex-1 text-lg gap-2">
                    <RotateCcw className="w-5 h-5" /> PLAY AGAIN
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

        {/* Right Column: History */}
        <div className="w-full lg:w-[400px] flex flex-col shrink-0">
          {/* flex-none on mobile: flex-1 (basis 0) lets iOS WebKit collapse
              this fixed-height panel to just its heading, hiding the list.
              A definite height also lets the page scroll to reveal it. */}
          <div id="match-history" className="bg-slate-900 border border-slate-800 p-5 md:p-6 rounded-3xl shadow-2xl flex-none lg:flex-1 flex flex-col h-[520px] lg:h-[600px] scroll-mt-4">
            <div className="flex items-center justify-between gap-4 mb-4 md:mb-6">
              <h2 className="text-xl font-black text-white uppercase tracking-wider">Match History</h2>
              <a href="#guess-panel" className="text-sm font-bold text-emerald-400 underline underline-offset-4 lg:hidden">
                Back to guess ↑
              </a>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">
              <GuessHistory 
                guesses={guesses} 
                myPlayerName="You" 
                opponentName={aiName} 
              />
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
