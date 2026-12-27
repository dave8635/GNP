'use client';

import * as React from 'react';
import { useParams, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import { Button } from '@/components/ui/Button';
import { DigitInputGroup } from '@/components/game/DigitInputGroup';
import { PlayerCard } from '@/components/game/PlayerCard';
import { GuessHistory, GuessRecord, HistoryAccent } from '@/components/game/GuessHistory';
import { validateGuess, isValidSecret } from '@/lib/game/validation';
import { targetSeat, seatLabel, MAX_PLAYERS } from '@/lib/game/outcome';
import {
  loadOnlineSession,
  saveOnlineSession,
  clearOnlineSession,
} from '@/lib/game/persistence';
import { recordMatch, headToHeadLines } from '@/lib/game/history';
import { RecordLines } from '@/components/game/HeadToHead';
import { motion, AnimatePresence } from 'framer-motion';
import { Copy, Check, Loader2, Play, Home, RotateCcw, WifiOff } from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/components/ui/Button';

interface Player {
  id: string;
  room_id: string;
  name: string;
  seat: number | null;
  is_ready: boolean;
  joined_at: string;
}

const SEAT_ACCENTS: HistoryAccent[] = ['emerald', 'blue', 'amber'];

function sortPlayers(players: Player[]): Player[] {
  return [...players].sort((a, b) => {
    const seatA = a.seat ?? 99;
    const seatB = b.seat ?? 99;
    if (seatA !== seatB) return seatA - seatB;
    return a.joined_at.localeCompare(b.joined_at) || a.id.localeCompare(b.id);
  });
}

export default function GameRoom() {
  const { roomCode } = useParams() as { roomCode: string };
  const router = useRouter();

  const [roomId, setRoomId] = React.useState<string | null>(null);
  const [myPlayerId, setMyPlayerId] = React.useState<string | null>(null);
  const [roomStatus, setRoomStatus] = React.useState<string>('');
  const [playerCount, setPlayerCount] = React.useState(2);
  const [currentTurnId, setCurrentTurnId] = React.useState<string | null>(null);
  const [winnerId, setWinnerId] = React.useState<string | null>(null);
  const [winnerIds, setWinnerIds] = React.useState<string[]>([]);
  const [rematchCount, setRematchCount] = React.useState(0);
  const [isRematching, setIsRematching] = React.useState(false);

  const [players, setPlayers] = React.useState<Player[]>([]);
  const [guesses, setGuesses] = React.useState<GuessRecord[]>([]);
  const [secrets, setSecrets] = React.useState<any[]>([]); // Only available at game_over

  const [secretInput, setSecretInput] = React.useState('');
  const [guessInput, setGuessInput] = React.useState('');

  const [isLoading, setIsLoading] = React.useState(true);
  const [isLocking, setIsLocking] = React.useState(false);
  const [isGuessing, setIsGuessing] = React.useState(false);
  const [connectionLost, setConnectionLost] = React.useState(false);

  const [recordLines, setRecordLines] = React.useState<string[]>([]);
  const [copied, setCopied] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState('');

  const orderedPlayers = sortPlayers(players);
  const myIndex = orderedPlayers.findIndex(p => p.id === myPlayerId);
  const myPlayer = myIndex >= 0 ? orderedPlayers[myIndex] : undefined;
  const isMultiPlayer = playerCount > 2;
  // Triangle: I guess the next player's secret; the previous player guesses mine.
  const targetPlayer =
    myIndex >= 0 && orderedPlayers.length === playerCount
      ? orderedPlayers[targetSeat(myIndex, playerCount)]
      : undefined;
  const hunterPlayer =
    myIndex >= 0 && orderedPlayers.length === playerCount
      ? orderedPlayers[(myIndex + playerCount - 1) % playerCount]
      : undefined;
  const opponent = orderedPlayers.find(p => p.id !== myPlayerId);
  const turnPlayer = orderedPlayers.find(p => p.id === currentTurnId);

  const guessCountOf = (playerId?: string | null) =>
    guesses.filter(g => g.player_id === playerId).length;
  const crackedBy = (playerId?: string | null) =>
    guesses.some(g => g.player_id === playerId && g.position_score === 4);

  // Fetch (or re-fetch) the full room state. Used on first load, on a
  // polling fallback, and to recover after an internet interruption.
  // Returns false only when the room/session is definitively gone.
  const fetchState = React.useCallback(
    async (pid: string, initial: boolean): Promise<boolean> => {
      const { data: room, error: roomError } = await supabase
        .from('rooms')
        .select('*')
        .eq('room_code', roomCode)
        .single();

      if (roomError || !room) {
        // PGRST116 = no rows: the room is really gone. Anything else is
        // likely a network hiccup — keep the saved session and retry.
        if ((roomError as { code?: string } | null)?.code === 'PGRST116') {
          clearOnlineSession(roomCode);
          router.push('/');
          return false;
        }
        setConnectionLost(true);
        if (initial) setIsLoading(false);
        return true;
      }
      setConnectionLost(false);

      const { data: playersData, error: playersError } = await supabase
        .from('players')
        .select('*')
        .eq('room_id', room.id);

      if (playersError || !playersData) {
        setConnectionLost(true);
        if (initial) setIsLoading(false);
        return true;
      }

      const me = (playersData as Player[]).find(p => p.id === pid);
      if (!me) {
        // Our saved identity is not in this room anymore.
        clearOnlineSession(roomCode);
        router.push('/');
        return false;
      }

      const count: number =
        Number.isInteger(room.player_count) && room.player_count >= 2
          ? Math.min(room.player_count, MAX_PLAYERS)
          : 2;
      setRoomId(room.id);
      setRoomStatus(room.status);
      setPlayerCount(count);
      setCurrentTurnId(room.current_turn_id);
      setWinnerId(room.winner_id);
      setWinnerIds(room.winner_ids ?? (room.winner_id ? [room.winner_id] : []));
      setRematchCount(room.rematch_count ?? 0);
      setPlayers(playersData as Player[]);

      // Refresh the browser-only resume session.
      saveOnlineSession({
        roomCode,
        playerId: pid,
        playerName: me.name,
        playerCount: count,
      });

      const { data: guessesData } = await supabase
        .from('guesses')
        .select('*')
        .eq('room_id', room.id)
        .order('created_at', { ascending: false });

      if (guessesData) {
        setGuesses(
          guessesData.map(g => ({ ...g, isMine: g.player_id === pid }))
        );
      }

      if (room.status === 'game_over') {
        const { data: secretsData } = await supabase
          .from('player_secrets')
          .select('*')
          .eq('room_id', room.id);
        if (secretsData) setSecrets(secretsData);
      }

      setIsLoading(false);
      return true;
    },
    [roomCode, router]
  );

  // Initialize: restore identity from this browser's saved session.
  /* eslint-disable react-hooks/set-state-in-effect -- hydrating state from localStorage on mount */
  React.useEffect(() => {
    const saved = loadOnlineSession();
    const pid =
      saved && saved.roomCode === roomCode
        ? saved.playerId
        : localStorage.getItem(`gnp_player_${roomCode}`);
    if (!pid) {
      router.push('/');
      return;
    }
    setMyPlayerId(pid);
    if (saved && saved.roomCode === roomCode) {
      setPlayerCount(saved.playerCount);
    }

    let cancelled = false;
    fetchState(pid, true);

    // Polling fallback in case Realtime is blocked, and the recovery
    // path after an internet interruption.
    const pollInterval = setInterval(() => {
      if (!cancelled) fetchState(pid, false);
    }, 3000);
    return () => {
      cancelled = true;
      clearInterval(pollInterval);
    };
  }, [roomCode, router, fetchState]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Subscriptions
  React.useEffect(() => {
    if (!roomId) return;

    const roomSub = supabase
      .channel(`room-updates-${roomId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` },
        payload => {
          const newRoom = payload.new as any;
          setRoomStatus(newRoom.status);
          setCurrentTurnId(newRoom.current_turn_id);
          setWinnerId(newRoom.winner_id);
          setWinnerIds(
            newRoom.winner_ids ?? (newRoom.winner_id ? [newRoom.winner_id] : [])
          );
          setRematchCount(newRoom.rematch_count ?? 0);
          if (Number.isInteger(newRoom.player_count) && newRoom.player_count >= 2) {
            setPlayerCount(Math.min(newRoom.player_count, MAX_PLAYERS));
          }

          if (newRoom.status === 'game_over') {
            supabase
              .from('player_secrets')
              .select('*')
              .eq('room_id', roomId)
              .then(({ data }) => {
                if (data) setSecrets(data);
              });
          }

          if (newRoom.status === 'choosing_secret') {
            setGuesses([]);
            setSecrets([]);
            setSecretInput('');
            setGuessInput('');
          }
        }
      )
      .subscribe();

    const playerSub = supabase
      .channel(`player-updates-${roomId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'players', filter: `room_id=eq.${roomId}` },
        async () => {
          const { data } = await supabase
            .from('players')
            .select('*')
            .eq('room_id', roomId);
          if (data) setPlayers(data as Player[]);
        }
      )
      .subscribe();

    const guessSub = supabase
      .channel(`guess-updates-${roomId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'guesses', filter: `room_id=eq.${roomId}` },
        payload => {
          const newGuess = payload.new as any;
          setGuesses(prev =>
            prev.some(g => g.id === newGuess.id)
              ? prev
              : [{ ...newGuess, isMine: newGuess.player_id === myPlayerId }, ...prev]
          );
          if (newGuess.player_id === myPlayerId) setGuessInput('');
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(roomSub);
      supabase.removeChannel(playerSub);
      supabase.removeChannel(guessSub);
    };
  }, [roomId, myPlayerId]);

  // Record the finished game in this browser's local head-to-head
  // history. The match id (room + rematch count) dedupes reloads,
  // resumes, and realtime re-renders.
  React.useEffect(() => {
    if (roomStatus !== 'game_over' || !roomId || !myPlayerId) return;
    const me = players.find(p => p.id === myPlayerId);
    if (!me || players.length !== playerCount) return;
    const winnerSet = new Set(
      winnerIds.length > 0 ? winnerIds : winnerId ? [winnerId] : []
    );
    if (winnerSet.size === 0) return;
    // Wait until the winners' cracking guesses have loaded so guess
    // counts are complete.
    const winnersLoaded = [...winnerSet].every(id =>
      guesses.some(g => g.player_id === id && g.position_score === 4)
    );
    if (!winnersLoaded) return;

    const outcome = !winnerSet.has(myPlayerId)
      ? ('loss' as const)
      : winnerSet.size > 1
        ? ('draw' as const)
        : ('win' as const);
    const opponents = sortPlayers(players).filter(p => p.id !== myPlayerId);
    const { matches } = recordMatch({
      id: `online:${roomId}:${rematchCount}`,
      playedAt: Date.now(),
      mode: 'online',
      localPlayerName: me.name,
      opponents: opponents.map(p => ({
        name: p.name,
        outcome,
        myGuesses: guesses.filter(g => g.player_id === myPlayerId).length,
        opponentGuesses: guesses.filter(g => g.player_id === p.id).length,
      })),
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing scoreboard with localStorage record
    setRecordLines(
      headToHeadLines(matches, me.name, opponents.map(p => p.name))
    );
  }, [
    roomStatus,
    roomId,
    rematchCount,
    myPlayerId,
    players,
    playerCount,
    winnerId,
    winnerIds,
    guesses,
  ]);

  const copyCode = () => {
    navigator.clipboard.writeText(roomCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const leaveGame = () => {
    clearOnlineSession(roomCode);
    router.push('/');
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
        p_secret: secretInput,
      });
      if (error) throw error;

      setSecretInput('');
      setPlayers(prev =>
        prev.map(p => (p.id === myPlayerId ? { ...p, is_ready: true } : p))
      );
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to lock secret.');
    } finally {
      setIsLocking(false);
    }
  };

  const handleGuess = async () => {
    // Guess boxes stay editable while waiting so a guess can be prepared,
    // but submitting is only possible on your own turn.
    if (currentTurnId !== myPlayerId || isGuessing) return;
    const valResult = validateGuess(guessInput);
    if (!valResult.isValid) {
      setErrorMsg(valResult.error || 'Invalid guess.');
      return;
    }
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
        p_guess: guessInput,
      });
      if (error) throw error;
      setGuessInput('');
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to submit guess.');
    } finally {
      setIsGuessing(false);
    }
  };

  const handleRematch = async () => {
    if (isRematching) return;
    setIsRematching(true);
    setErrorMsg('');
    try {
      // Atomic RPC: resets the room and, for 3+ players, shuffles the
      // rotation so everyone gets a new target. Safe if another player
      // tapped rematch first -- the second call is a no-op.
      const { error } = await supabase.rpc('rematch_room', {
        p_room_id: roomId,
        p_player_id: myPlayerId,
      });
      if (error) throw error;
      setGuesses([]);
      setSecrets([]);
      setSecretInput('');
      setGuessInput('');
      if (myPlayerId) await fetchState(myPlayerId, false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to start rematch.');
    } finally {
      setIsRematching(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center gap-4">
        <Loader2 className="w-12 h-12 text-emerald-500 animate-spin" />
        {connectionLost && (
          <p className="text-slate-400 text-sm">Reconnecting to your game…</p>
        )}
      </div>
    );
  }

  const connectionBanner = connectionLost && (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-amber-950/90 border border-amber-500/50 text-amber-200 text-sm font-bold rounded-full px-4 py-2 shadow-2xl">
      <WifiOff className="w-4 h-4" /> Connection lost — reconnecting…
    </div>
  );

  // View: Waiting for players to join
  if (roomStatus === 'waiting_for_opponent') {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-center">
        {connectionBanner}
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-slate-900 border border-slate-800 p-12 rounded-3xl shadow-2xl w-full max-w-lg">
          <h1 className="text-3xl font-black text-white mb-2">
            {isMultiPlayer ? `${playerCount}-PLAYER ROTATION 🔄` : 'GAME CREATED'}
          </h1>
          <p className="text-slate-400 mb-8">
            Share this code with {isMultiPlayer ? `${playerCount - 1} friends` : 'your opponent'}.
          </p>

          <div className="text-6xl font-black tracking-widest text-emerald-400 mb-8 font-mono">
            {roomCode}
          </div>

          <Button onClick={copyCode} variant="secondary" className="gap-2 mb-8 w-full text-lg">
            {copied ? <Check className="w-5 h-5 text-emerald-400" /> : <Copy className="w-5 h-5" />}
            {copied ? 'COPIED!' : 'COPY CODE'}
          </Button>

          <div className="mb-8 text-left">
            <p className="text-sm font-bold text-slate-400 tracking-widest uppercase mb-3 text-center">
              Players joined {orderedPlayers.length}/{playerCount}
            </p>
            <ul className="space-y-2">
              {orderedPlayers.map((p, i) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-xl px-4 py-2"
                >
                  <span className="font-bold text-slate-200">
                    {isMultiPlayer ? `${seatLabel(i)} · ` : ''}
                    {p.name}
                    {p.id === myPlayerId ? ' (you)' : ''}
                  </span>
                  <Check className="w-4 h-4 text-emerald-400" />
                </li>
              ))}
              {Array.from({ length: playerCount - orderedPlayers.length }).map((_, i) => (
                <li
                  key={`empty-${i}`}
                  className="flex items-center gap-2 bg-slate-950/50 border border-dashed border-slate-800 rounded-xl px-4 py-2 text-slate-500"
                >
                  <Loader2 className="w-4 h-4 animate-spin" /> Waiting to join…
                </li>
              ))}
            </ul>
          </div>

          <button
            onClick={leaveGame}
            className="text-sm font-bold text-slate-500 hover:text-red-400 underline underline-offset-4"
          >
            Leave game
          </button>
        </motion.div>
      </div>
    );
  }

  // View: Choosing Secret
  if (roomStatus === 'choosing_secret') {
    const waitingFor = orderedPlayers.filter(p => !p.is_ready && p.id !== myPlayerId);
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6">
        {connectionBanner}
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="text-center w-full max-w-lg">
          <h1 className="text-4xl font-black text-white mb-2">CHOOSE YOUR SECRET</h1>
          <p className="text-slate-400 mb-4 italic">
            {isMultiPlayer && targetPlayer && hunterPlayer
              ? `You'll guess ${targetPlayer.name}'s secret. ${hunterPlayer.name} will guess yours.`
              : 'Keep it hidden. Your opponent is coming for it.'}
          </p>
          {isMultiPlayer && rematchCount > 0 && (
            <p className="inline-block text-sm font-bold text-amber-300 bg-amber-950/40 border border-amber-500/50 rounded-full px-4 py-1 mb-6">
              🔀 Targets shuffled for the rematch!
            </p>
          )}

          {isMultiPlayer && (
            <div className="flex justify-center gap-2 mb-8 flex-wrap">
              {orderedPlayers.map((p, i) => (
                <span
                  key={p.id}
                  className={cn(
                    'text-xs font-bold rounded-full px-3 py-1 border',
                    p.is_ready
                      ? 'border-emerald-500/50 text-emerald-300 bg-emerald-950/40'
                      : 'border-slate-700 text-slate-400 bg-slate-900'
                  )}
                >
                  {seatLabel(i)} · {p.name}
                  {p.id === myPlayerId ? ' (you)' : ''} {p.is_ready ? '✓ locked' : '… choosing'}
                </span>
              ))}
            </div>
          )}

          {myPlayer?.is_ready ? (
            <div className="bg-slate-900 border border-slate-800 p-12 rounded-3xl flex flex-col items-center">
              <Check className="w-16 h-16 text-emerald-500 mb-4" />
              <h2 className="text-2xl font-bold text-white mb-2">SECRET LOCKED</h2>
              <p className="text-slate-400">
                Waiting for {waitingFor.map(p => p.name).join(' and ') || 'the others'}…
              </p>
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
  const crackers = orderedPlayers.filter(p => crackedBy(p.id));
  const iCracked = crackedBy(myPlayerId);
  // Equal-guesses rule: someone cracked it, but players with fewer
  // guesses are still owed equalizing final guesses.
  const isFinalPhase = roomStatus === 'playing' && crackers.length > 0;
  const winners =
    winnerIds.length > 0
      ? orderedPlayers.filter(p => winnerIds.includes(p.id))
      : winnerId
        ? orderedPlayers.filter(p => p.id === winnerId)
        : [];
  const isDraw = roomStatus === 'game_over' && winners.length > 1;
  const iWon = winners.some(p => p.id === myPlayerId);
  const winnerGuessCount = winners.length > 0 ? guessCountOf(winners[0].id) : 0;

  const cardStatus = (player: Player) => {
    if (roomStatus === 'game_over') {
      if (isDraw && winners.some(w => w.id === player.id)) return 'draw' as const;
      return winners.some(w => w.id === player.id)
        ? ('winner' as const)
        : ('loser' as const);
    }
    if (currentTurnId === player.id) {
      return player.id === myPlayerId ? ('playing' as const) : ('thinking' as const);
    }
    return 'waiting' as const;
  };

  const displayPlayers = isMultiPlayer
    ? orderedPlayers
    : [...orderedPlayers].sort((a, b) =>
        a.id === myPlayerId ? -1 : b.id === myPlayerId ? 1 : 0
      );

  const historyColumns = orderedPlayers.map((player, i) => {
    const theirTarget =
      orderedPlayers.length === playerCount
        ? orderedPlayers[targetSeat(i, playerCount)]
        : undefined;
    return {
      title:
        isMultiPlayer && theirTarget
          ? `${player.name} → ${theirTarget.name}`
          : player.name,
      guesses: guesses.filter(g => g.player_id === player.id),
      accent: SEAT_ACCENTS[i % SEAT_ACCENTS.length],
    };
  });

  return (
    <div className="min-h-dvh bg-slate-950 flex flex-col p-4 md:p-8">
      {connectionBanner}
      {/* Header / Game Board */}
      <div className="w-full max-w-5xl mx-auto mb-4 md:mb-8">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-bold text-slate-500 tracking-widest uppercase">
            Room {roomCode}
            {isMultiPlayer ? ` · ${playerCount}-player rotation 🔄` : ''}
          </span>
          <Link
            href="/"
            className="text-xs font-bold text-slate-400 hover:text-emerald-400 underline underline-offset-4"
          >
            Home — game saved, resume anytime
          </Link>
        </div>
        <div
          className={cn(
            'grid gap-3 md:gap-8 items-stretch',
            playerCount === 2 ? 'grid-cols-2 md:gap-12' : playerCount === 3 ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
          )}
        >
          {displayPlayers.map(player => {
            const seatIndex = orderedPlayers.indexOf(player);
            const theirTarget =
              orderedPlayers.length === playerCount
                ? orderedPlayers[targetSeat(seatIndex, playerCount)]
                : undefined;
            return (
              <PlayerCard
                key={player.id}
                name={player.id === myPlayerId ? `${player.name} (you)` : player.name}
                isOnline={true}
                status={cardStatus(player)}
                isTurn={currentTurnId === player.id && roomStatus === 'playing'}
                compact={isMultiPlayer}
                subtitle={
                  isMultiPlayer && theirTarget
                    ? `Guessing ${theirTarget.name} · ${guessCountOf(player.id)} guesses`
                    : undefined
                }
              />
            );
          })}
        </div>
        {roomStatus === 'playing' && turnPlayer && (
          <p className="text-center text-sm font-bold text-slate-400 mt-3">
            {isMyTurn
              ? `Your turn — crack ${targetPlayer?.name ?? "your opponent"}'s code`
              : `${turnPlayer.name}'s turn${
                  isMultiPlayer
                    ? ` — guessing ${
                        orderedPlayers[
                          targetSeat(orderedPlayers.indexOf(turnPlayer), playerCount)
                        ]?.name ?? ''
                      }`
                    : ''
                }`}
          </p>
        )}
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
                  <div className="w-full max-w-sm text-slate-300 text-sm font-bold bg-slate-950/60 border border-slate-700 rounded-lg p-3 mb-6">
                    <span className="flex items-center justify-center gap-2 text-white">
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      {iCracked
                        ? 'YOU CRACKED IT! 🎉'
                        : `${(turnPlayer?.name ?? 'OPPONENT').toUpperCase()}'S TURN${
                            isMultiPlayer && turnPlayer
                              ? ` — GUESSING ${(
                                  orderedPlayers[
                                    targetSeat(orderedPlayers.indexOf(turnPlayer), playerCount)
                                  ]?.name ?? ''
                                ).toUpperCase()}`
                              : ''
                          }`}
                    </span>
                    <span className="block mt-1 font-medium text-slate-400">
                      {isFinalPhase
                        ? iCracked
                          ? 'Final guesses are happening — equal guesses decide it.'
                          : `${crackers.map(p => p.name).join(' and ')} cracked it. Final guesses decide it.`
                        : 'Prepare your guess below — the button unlocks on your turn.'}
                    </span>
                  </div>
                )}

                {isFinalPhase && isMyTurn && !iCracked && (
                  <div className="w-full max-w-sm text-amber-300 text-sm font-bold bg-amber-950/40 border border-amber-500/50 rounded-lg p-3 mb-6">
                    FINAL GUESS — {crackers.map(p => p.name).join(' and ')} cracked
                    {isMultiPlayer ? ' their target' : ' your code'}. Crack{' '}
                    {targetPlayer?.name ?? 'theirs'} now to draw!
                  </div>
                )}
                <h1 className="text-2xl md:text-3xl font-black text-white mb-2 tracking-wide uppercase">
                  Crack {targetPlayer ? `${targetPlayer.name}'s` : 'the'} code
                </h1>
                <p className="text-slate-400 mb-6 md:mb-12 italic">{isMyTurn ? 'Enter your best guess.' : 'Get your guess ready.'}</p>

                <div className="mb-6 md:mb-8 w-full flex justify-center">
                  <DigitInputGroup value={guessInput} onChange={v => { setGuessInput(v); setErrorMsg(''); }} disabled={isGuessing} autoFocus={isMyTurn} />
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
                  'border p-8 rounded-3xl shadow-2xl flex-1 flex flex-col items-center text-center',
                  isDraw
                    ? 'bg-amber-950/30 border-amber-500/50'
                    : iWon
                      ? 'bg-emerald-950/30 border-emerald-500/50'
                      : 'bg-red-950/30 border-red-500/50'
                )}
              >
                <div className="mb-6">
                  {iWon ? (
                    <span className="inline-block p-4 bg-emerald-500/20 rounded-full mb-4">
                      <Play className="w-12 h-12 text-emerald-400" />
                    </span>
                  ) : (
                    <span className="inline-block p-4 bg-red-500/20 rounded-full mb-4">
                      <RotateCcw className="w-12 h-12 text-red-400" />
                    </span>
                  )}
                  <h1 className="text-5xl font-black text-white mb-2">
                    {isDraw ? 'DRAW 🤝' : iWon ? 'CODE CRACKED 🎉' : 'GAME OVER'}
                  </h1>
                  <p className="text-xl font-bold text-slate-300">
                    {isDraw
                      ? `${winners.map(w => w.name.toUpperCase()).join(' & ')} CRACKED IT IN ${winnerGuessCount} GUESSES`
                      : iWon
                        ? 'YOU WIN!'
                        : `${winners.map(w => w.name.toUpperCase()).join(' & ') || 'OPPONENT'} WINS`}
                  </p>
                </div>

                <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-6 mb-8">
                  <h3 className="text-sm font-bold text-slate-500 tracking-widest uppercase mb-4">FINAL NUMBERS</h3>
                  {orderedPlayers.map((player, i) => {
                    const theirTarget =
                      orderedPlayers.length === playerCount
                        ? orderedPlayers[targetSeat(i, playerCount)]
                        : undefined;
                    const count = guessCountOf(player.id);
                    const isWinner = winners.some(w => w.id === player.id);
                    return (
                      <div
                        key={player.id}
                        className={cn(
                          'flex justify-between items-center',
                          i < orderedPlayers.length - 1 &&
                            'mb-4 pb-4 border-b border-slate-800'
                        )}
                      >
                        <span className="font-bold text-slate-300 text-left">
                          {player.name}
                          {player.id === myPlayerId ? ' (you)' : ''}
                          {isWinner ? ' 🏆' : ''}
                          <span className="block text-xs font-medium text-slate-500">
                            {count} {count === 1 ? 'guess' : 'guesses'}
                            {isMultiPlayer && theirTarget
                              ? ` · was guessing ${theirTarget.name}`
                              : ''}
                          </span>
                        </span>
                        <span
                          className={cn(
                            'text-2xl font-mono font-bold',
['text-emerald-400', 'text-blue-400', 'text-amber-400'][i % 3]
                          )}
                        >
                          {secrets.find(s => s.player_id === player.id)?.secret_number || '****'}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <RecordLines lines={recordLines} />
                {isMultiPlayer && (
                  <p className="text-sm text-slate-400 mb-4">
                    🔀 Rematch shuffles targets — everyone guesses someone new.
                  </p>
                )}
                {errorMsg && (
                  <div className="w-full max-w-sm text-red-400 text-sm font-medium bg-red-950/30 border border-red-900/50 rounded-lg p-3 mb-4">
                    {errorMsg}
                  </div>
                )}
                <div className="flex flex-col sm:flex-row gap-4 w-full max-w-sm">
                  <Button onClick={handleRematch} disabled={isRematching} className="flex-1 text-lg gap-2">
                    <RotateCcw className="w-5 h-5" /> {isRematching ? 'SHUFFLING…' : 'PLAY AGAIN'}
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
          <div id="match-history" className="bg-slate-900 border border-slate-800 p-4 md:p-6 rounded-3xl shadow-2xl flex-none lg:flex-1 flex flex-col h-[520px] lg:h-[600px] scroll-mt-4">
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
                columns={isMultiPlayer ? historyColumns : undefined}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
