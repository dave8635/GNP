'use client';

import * as React from 'react';
import { useParams, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import { Button } from '@/components/ui/Button';
import { DigitInputGroup } from '@/components/game/DigitInputGroup';
import { PlayerCard } from '@/components/game/PlayerCard';
import { GuessHistory, GuessRecord } from '@/components/game/GuessHistory';
import { validateGuess, isValidSecret } from '@/lib/game/validation';
import { motion, AnimatePresence } from 'framer-motion';
import { Copy, Check, Loader2, Play, Home, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/components/ui/Button';

export default function GameRoom() {
  const { roomCode } = useParams() as { roomCode: string };
  const router = useRouter();

  const [roomId, setRoomId] = React.useState<string | null>(null);
  const [myPlayerId, setMyPlayerId] = React.useState<string | null>(null);
  const [roomStatus, setRoomStatus] = React.useState<string>('');
  const [currentTurnId, setCurrentTurnId] = React.useState<string | null>(null);
  const [winnerId, setWinnerId] = React.useState<string | null>(null);
  
  const [players, setPlayers] = React.useState<any[]>([]);
  const [guesses, setGuesses] = React.useState<GuessRecord[]>([]);
  const [secrets, setSecrets] = React.useState<any[]>([]); // Only available at game_over
  
  const [secretInput, setSecretInput] = React.useState('');
  const [guessInput, setGuessInput] = React.useState('');
  
  const [isLoading, setIsLoading] = React.useState(true);
  const [isLocking, setIsLocking] = React.useState(false);
  const [isGuessing, setIsGuessing] = React.useState(false);
  
  const [copied, setCopied] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState('');

  const myPlayer = players.find(p => p.id === myPlayerId);
  const opponent = players.find(p => p.id !== myPlayerId);

  // Initialize Game State
  React.useEffect(() => {
    const initGame = async () => {
      // 1. Get my player ID from local storage
      const pid = localStorage.getItem(`gnp_player_${roomCode}`);
      if (!pid) {
        router.push('/');
        return;
      }
      setMyPlayerId(pid);

      // 2. Fetch initial room state
      const { data: room, error: roomError } = await supabase
        .from('rooms')
        .select('*')
        .eq('room_code', roomCode)
        .single();
      
      if (roomError || !room) {
        router.push('/');
        return;
      }

      setRoomId(room.id);
      setRoomStatus(room.status);
      setCurrentTurnId(room.current_turn_id);
      setWinnerId(room.winner_id);

      // 3. Fetch players
      const { data: playersData } = await supabase
        .from('players')
        .select('*')
        .eq('room_id', room.id);
      
      if (playersData) setPlayers(playersData);

      // 4. Fetch guesses
      const { data: guessesData } = await supabase
        .from('guesses')
        .select('*')
        .eq('room_id', room.id)
        .order('created_at', { ascending: false });
      
      if (guessesData) {
        setGuesses(guessesData.map(g => ({
          ...g,
          isMine: g.player_id === pid
        })));
      }
      
      // If game is over, try to fetch secrets
      if (room.status === 'game_over') {
        const { data: secretsData } = await supabase
          .from('player_secrets')
          .select('*')
          .eq('room_id', room.id);
        if (secretsData) setSecrets(secretsData);
      }

      setIsLoading(false);
    };

    initGame();
    
    // Fallback polling (every 3 seconds) just in case Realtime is blocked by adblockers/network
    const pollInterval = setInterval(initGame, 3000);
    return () => clearInterval(pollInterval);
  }, [roomCode, router]);

  // Subscriptions
  React.useEffect(() => {
    if (!roomId) return;

    const roomSub = supabase
      .channel('room-updates')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` }, (payload) => {
        const newRoom = payload.new as any;
        setRoomStatus(newRoom.status);
        setCurrentTurnId(newRoom.current_turn_id);
        setWinnerId(newRoom.winner_id);
        
        // Fetch secrets if game just ended
        if (newRoom.status === 'game_over') {
           supabase.from('player_secrets').select('*').eq('room_id', roomId).then(({data}) => {
             if (data) setSecrets(data);
           });
        }
        
        // If rematch happened
        if (newRoom.status === 'waiting_for_opponent' || newRoom.status === 'choosing_secret') {
           setGuesses([]);
           setSecretInput('');
           setGuessInput('');
        }
      })
      .subscribe();

    const playerSub = supabase
      .channel('player-updates')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: `room_id=eq.${roomId}` }, async () => {
        const { data } = await supabase.from('players').select('*').eq('room_id', roomId);
        if (data) setPlayers(data);
      })
      .subscribe();

    const guessSub = supabase
      .channel('guess-updates')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'guesses', filter: `room_id=eq.${roomId}` }, (payload) => {
        const newGuess = payload.new as any;
        setGuesses(prev => [{
          ...newGuess,
          isMine: newGuess.player_id === myPlayerId
        }, ...prev]);
        setGuessInput('');
      })
      .subscribe();

    return () => {
      supabase.removeChannel(roomSub);
      supabase.removeChannel(playerSub);
      supabase.removeChannel(guessSub);
    };
  }, [roomId, myPlayerId]);

  const copyCode = () => {
    navigator.clipboard.writeText(roomCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleLockSecret = async () => {
    if (!isValidSecret(secretInput)) {
      setErrorMsg('Secret must be 4 unique digits.');
      return;
    }
    
    setIsLocking(true);
    setErrorMsg('');
    try {
      const { error } = await supabase.rpc('lock_in_secret', {
        p_room_id: roomId,
        p_player_id: myPlayerId,
        p_secret: secretInput
      });
      if (error) throw error;
      
      // Update local state immediately so UI changes to "LOCKED"
      setPlayers(prev => prev.map(p => p.id === myPlayerId ? { ...p, is_ready: true } : p));
      
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to lock secret.');
    } finally {
      setIsLocking(false);
    }
  };

  const handleGuess = async () => {
    const valResult = validateGuess(guessInput);
    if (!valResult.isValid) {
      setErrorMsg(valResult.error || 'Invalid guess.');
      return;
    }
    // Prevent same guess if already in history
    if (guesses.some(g => g.guess === guessInput && g.player_id === myPlayerId)) {
      setErrorMsg('You already guessed this number.');
      return;
    }
    
    setIsGuessing(true);
    setErrorMsg('');
    try {
      const { error } = await supabase.rpc('submit_guess', {
        p_room_id: roomId,
        p_player_id: myPlayerId,
        p_guess: guessInput
      });
      if (error) throw error;
      
      // Clear the input instantly so the player can prepare their next guess
      setGuessInput('');
      
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to submit guess.');
    } finally {
      setIsGuessing(false);
    }
  };

  const handleRematch = async () => {
    // Reset room to choosing_secret, delete guesses and secrets
    await supabase.from('rooms').update({ status: 'choosing_secret', winner_id: null, current_turn_id: null }).eq('id', roomId);
    await supabase.from('guesses').delete().eq('room_id', roomId);
    await supabase.from('player_secrets').delete().eq('room_id', roomId);
    await supabase.from('players').update({ is_ready: false }).eq('room_id', roomId);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <Loader2 className="w-12 h-12 text-emerald-500 animate-spin" />
      </div>
    );
  }

  // View: Waiting for opponent
  if (roomStatus === 'waiting_for_opponent') {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-center">
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-slate-900 border border-slate-800 p-12 rounded-3xl shadow-2xl w-full max-w-lg">
          <h1 className="text-3xl font-black text-white mb-2">GAME CREATED</h1>
          <p className="text-slate-400 mb-8">Share this code with your opponent.</p>
          
          <div className="text-6xl font-black tracking-widest text-emerald-400 mb-8 font-mono">
            {roomCode}
          </div>
          
          <Button onClick={copyCode} variant="secondary" className="gap-2 mb-12 w-full text-lg">
            {copied ? <Check className="w-5 h-5 text-emerald-400" /> : <Copy className="w-5 h-5" />}
            {copied ? 'COPIED!' : 'COPY CODE'}
          </Button>

          <div className="flex flex-col items-center gap-4">
            <Loader2 className="w-8 h-8 text-slate-500 animate-spin" />
            <span className="text-sm font-bold text-slate-400 tracking-widest uppercase">Waiting for opponent...</span>
          </div>
        </motion.div>
      </div>
    );
  }

  // View: Choosing Secret
  if (roomStatus === 'choosing_secret') {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6">
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="text-center w-full max-w-lg">
          <h1 className="text-4xl font-black text-white mb-2">CHOOSE YOUR SECRET</h1>
          <p className="text-slate-400 mb-12 italic">Keep it hidden. Your opponent is coming for it.</p>
          
          {myPlayer?.is_ready ? (
             <div className="bg-slate-900 border border-slate-800 p-12 rounded-3xl flex flex-col items-center">
                <Check className="w-16 h-16 text-emerald-500 mb-4" />
                <h2 className="text-2xl font-bold text-white mb-2">SECRET LOCKED</h2>
                <p className="text-slate-400">Waiting for {opponent?.name || 'opponent'}...</p>
             </div>
          ) : (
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
                disabled={isLocking || secretInput.replace(/\s/g, '').length !== 4}
              >
                {isLocking ? 'LOCKING...' : 'LOCK IN SECRET'}
              </Button>
            </div>
          )}
        </motion.div>
      </div>
    );
  }

  // View: Playing & Game Over Layout
  const isMyTurn = currentTurnId === myPlayerId;
  const myGuessCount = guesses.filter(g => g.player_id === myPlayerId).length;
  const opponentGuessCount = guesses.filter(g => g.player_id !== myPlayerId).length;
  const iCracked = guesses.some(g => g.player_id === myPlayerId && g.position_score === 4);
  const opponentCracked = guesses.some(g => g.player_id !== myPlayerId && g.position_score === 4);
  // Equal-guesses rule: one player cracked it first with more guesses, so
  // the other gets one final guess to draw (see lib/game/outcome.ts).
  const isFinalGuess = roomStatus === 'playing' && iCracked !== opponentCracked;
  const isDraw = roomStatus === 'game_over' && !winnerId && iCracked && opponentCracked;
  
  return (
    <div className="min-h-dvh bg-slate-950 flex flex-col p-4 md:p-8">
      {/* Header / Game Board */}
      <div className="w-full max-w-5xl mx-auto mb-4 md:mb-8">
        <div className="grid grid-cols-2 gap-4 md:gap-12 items-center">
          <PlayerCard 
            name={myPlayer?.name || ''} 
            isOnline={true} 
            status={roomStatus === 'game_over' ? (isDraw ? 'draw' : winnerId === myPlayerId ? 'winner' : 'loser') : (isMyTurn ? 'playing' : 'waiting')} 
            isTurn={isMyTurn && roomStatus === 'playing'} 
          />
          <PlayerCard 
            name={opponent?.name || ''} 
            isOnline={true} 
            status={roomStatus === 'game_over' ? (isDraw ? 'draw' : winnerId === opponent?.id ? 'winner' : 'loser') : (!isMyTurn ? 'thinking' : 'waiting')} 
            isTurn={!isMyTurn && roomStatus === 'playing'} 
          />
        </div>
      </div>

      <div className="w-full max-w-5xl mx-auto flex flex-col lg:flex-row gap-4 lg:gap-8 flex-1">
        
        {/* Left Column: Guess Input / Victory Screen */}
        <div className="flex-1 flex flex-col">
          <AnimatePresence mode="wait">
            {roomStatus === 'playing' && (
              <motion.div
                key="playing"
                id="guess-panel"
                initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}
                className="bg-slate-900 border border-slate-800 p-5 md:p-8 rounded-3xl shadow-2xl flex-1 flex flex-col justify-center items-center text-center relative overflow-hidden scroll-mt-4"
              >
                {!isMyTurn && (
                   <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm z-10 flex flex-col items-center justify-center">
                     <Loader2 className="w-12 h-12 text-slate-500 animate-spin mb-4" />
                     <h2 className="text-2xl font-black text-white mb-2">{isFinalGuess ? 'YOU CRACKED IT! 🎉' : "OPPONENT'S TURN"}</h2>
                     <p className="text-slate-400">{isFinalGuess ? `${opponent?.name || 'Your opponent'} gets one final guess to draw.` : "They're calculating..."}</p>
                   </div>
                )}
                
                {isFinalGuess && (
                  <div className="w-full max-w-sm text-amber-300 text-sm font-bold bg-amber-950/40 border border-amber-500/50 rounded-lg p-3 mb-6">
                    FINAL GUESS — {opponent?.name || 'your opponent'} cracked your code. Crack theirs now to draw!
                  </div>
                )}
                <h1 className="text-2xl md:text-3xl font-black text-white mb-2 tracking-wide uppercase">Crack the code</h1>
                <p className="text-slate-400 mb-6 md:mb-12 italic">Enter your best guess.</p>

                <div className="mb-6 md:mb-8 w-full flex justify-center">
                  <DigitInputGroup value={guessInput} onChange={(v) => { setGuessInput(v); setErrorMsg(''); }} disabled={!isMyTurn} autoFocus={isMyTurn} />
                </div>
                
                {errorMsg && (
                  <div className="w-full max-w-sm text-red-400 text-sm font-medium bg-red-950/30 border border-red-900/50 rounded-lg p-3 mb-6">
                    {errorMsg}
                  </div>
                )}

                <Button 
                  onClick={handleGuess} 
                  className="w-full max-w-sm text-xl" 
                  disabled={!isMyTurn || isGuessing || guessInput.replace(/\s/g, '').length !== 4}
                >
                  {isGuessing ? 'GUESSING...' : 'GUESS'}
                </Button>

                {/* On mobile the history stacks below this panel, so give
                    players a visible way to jump straight to it. Normal
                    page scrolling still works too. */}
                <a
                  href="#match-history"
                  className="mt-4 text-sm font-bold text-emerald-400 underline underline-offset-4 lg:hidden"
                >
                  View match history{guesses.length > 0 ? ` (${guesses.length})` : ''} ↓
                </a>
              </motion.div>
            )}

            {roomStatus === 'game_over' && (
              <motion.div
                key="game_over"
                id="guess-panel"
                initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
                className={cn(
                  "border p-8 rounded-3xl shadow-2xl flex-1 flex flex-col items-center text-center",
                  isDraw ? "bg-amber-950/30 border-amber-500/50" : winnerId === myPlayerId ? "bg-emerald-950/30 border-emerald-500/50" : "bg-red-950/30 border-red-500/50"
                )}
              >
                <div className="mb-6">
                  {winnerId === myPlayerId ? (
                    <span className="inline-block p-4 bg-emerald-500/20 rounded-full mb-4">
                      <Play className="w-12 h-12 text-emerald-400" />
                    </span>
                  ) : (
                    <span className="inline-block p-4 bg-red-500/20 rounded-full mb-4">
                      <RotateCcw className="w-12 h-12 text-red-400" />
                    </span>
                  )}
                  <h1 className="text-5xl font-black text-white mb-2">
                    {isDraw ? 'DRAW 🤝' : winnerId === myPlayerId ? 'CODE CRACKED 🎉' : 'GAME OVER'}
                  </h1>
                  <p className="text-xl font-bold text-slate-300">
                    {isDraw
                      ? `BOTH CRACKED IT IN ${myGuessCount} GUESSES`
                      : winnerId === myPlayerId ? 'YOU WIN!' : `${opponent?.name || 'OPPONENT'} WINS`}
                  </p>
                </div>

                <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-6 mb-8">
                  <h3 className="text-sm font-bold text-slate-500 tracking-widest uppercase mb-4">FINAL NUMBERS</h3>
                  
                  <div className="flex justify-between items-center mb-4 pb-4 border-b border-slate-800">
                    <span className="font-bold text-slate-300">
                      You ({myPlayer?.name})
                      <span className="block text-xs font-medium text-slate-500">{myGuessCount} {myGuessCount === 1 ? 'guess' : 'guesses'}</span>
                    </span>
                    <span className="text-2xl font-mono font-bold text-emerald-400">
                      {secrets.find(s => s.player_id === myPlayerId)?.secret_number || '****'}
                    </span>
                  </div>
                  
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-slate-300">
                      {opponent?.name}
                      <span className="block text-xs font-medium text-slate-500">{opponentGuessCount} {opponentGuessCount === 1 ? 'guess' : 'guesses'}</span>
                    </span>
                    <span className="text-2xl font-mono font-bold text-blue-400">
                      {secrets.find(s => s.player_id !== myPlayerId)?.secret_number || '****'}
                    </span>
                  </div>
                </div>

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
                myPlayerName={myPlayer?.name || 'You'} 
                opponentName={opponent?.name || 'Opponent'} 
              />
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
