'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/Button';
import { supabase } from '@/lib/supabase/client';
import { BingoCardView, CurrentBall, CalledBoard } from '@/components/bingo/BingoCard';
import { CallerControls, AutoDaubToggle } from '@/components/bingo/CallerControls';
import {
  hasBingo,
  winningLines,
  numbersNeeded,
  markedCount,
} from '@/lib/bingo/bingo';
import {
  loadBingoOnlineSession,
  saveBingoOnlineSession,
  clearBingoOnlineSession,
  loadAutoDaub,
  saveAutoDaub,
  recordBingoResult,
} from '@/lib/bingo/session';
import { ArrowLeft, Copy, Check, Loader2, Trophy, RotateCcw, Crown, WifiOff } from 'lucide-react';

interface BingoRoom {
  id: string;
  room_code: string;
  status: 'lobby' | 'playing' | 'finished';
  host_player_id: string | null;
  called_numbers: number[];
  current_number: number | null;
  winner_ids: string[];
  winning_line: number[];
  round: number;
}

interface BingoPlayer {
  id: string;
  room_id: string;
  name: string;
  seat: number;
  is_host: boolean;
  card: number[];
  joined_at: string;
}

export default function BingoRoomPage() {
  const { roomCode } = useParams() as { roomCode: string };
  const router = useRouter();
  const code = roomCode.toUpperCase();

  const [myPlayerId, setMyPlayerId] = React.useState<string | null>(null);
  const [room, setRoom] = React.useState<BingoRoom | null>(null);
  const [players, setPlayers] = React.useState<BingoPlayer[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [connectionLost, setConnectionLost] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState('');
  const [claimMsg, setClaimMsg] = React.useState('');
  const [isClaiming, setIsClaiming] = React.useState(false);
  const [isStarting, setIsStarting] = React.useState(false);
  const [isRematching, setIsRematching] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [autoCall, setAutoCall] = React.useState(true);
  const [speedMs, setSpeedMs] = React.useState(3000);
  const [autoDaub, setAutoDaub] = React.useState(true);
  const [manualMarked, setManualMarked] = React.useState<Set<number>>(new Set());
  const callInFlight = React.useRef(false);

  const me = players.find(p => p.id === myPlayerId);
  const isHost = !!room && !!myPlayerId && room.host_player_id === myPlayerId;
  const called = React.useMemo(() => room?.called_numbers ?? [], [room]);
  const calledSet = React.useMemo(() => new Set(called), [called]);
  const winners = players.filter(p => room?.winner_ids.includes(p.id));
  const iWon = !!myPlayerId && !!room?.winner_ids.includes(myPlayerId);

  const myMarked = React.useMemo(() => {
    if (!me) return new Set<number>();
    if (autoDaub) return new Set(me.card.filter(n => n !== 0 && calledSet.has(n)));
    return manualMarked;
  }, [me, autoDaub, calledSet, manualMarked]);

  const myBingoReady = !!me && room?.status === 'playing' && hasBingo(me.card, called);
  const myNeeded = me ? numbersNeeded(me.card, called) : 5;

  const fetchState = React.useCallback(
    async (pid: string, initial: boolean): Promise<boolean> => {
      const { data: roomData, error: roomError } = await supabase
        .from('bingo_rooms')
        .select('*')
        .eq('room_code', code)
        .single();
      if (roomError || !roomData) {
        if ((roomError as { code?: string } | null)?.code === 'PGRST116') {
          clearBingoOnlineSession();
          router.push('/bingo');
          return false;
        }
        setConnectionLost(true);
        if (initial) setIsLoading(false);
        return true;
      }
      const { data: playersData, error: playersError } = await supabase
        .from('bingo_players')
        .select('*')
        .eq('room_id', roomData.id)
        .order('seat', { ascending: true });
      if (playersError || !playersData) {
        setConnectionLost(true);
        if (initial) setIsLoading(false);
        return true;
      }
      const meRow = (playersData as BingoPlayer[]).find(p => p.id === pid);
      if (!meRow) {
        clearBingoOnlineSession();
        router.push('/bingo');
        return false;
      }
      setConnectionLost(false);
      setRoom(roomData as BingoRoom);
      setPlayers(playersData as BingoPlayer[]);
      saveBingoOnlineSession({ roomCode: code, playerId: pid, playerName: meRow.name });
      setIsLoading(false);
      return true;
    },
    [code, router]
  );

  /* eslint-disable react-hooks/set-state-in-effect -- hydrating from localStorage on mount */
  React.useEffect(() => {
    const saved = loadBingoOnlineSession();
    if (!saved || saved.roomCode !== code) {
      router.push('/bingo');
      return;
    }
    setMyPlayerId(saved.playerId);
    setAutoDaub(loadAutoDaub());
    fetchState(saved.playerId, true);
    const poll = setInterval(() => fetchState(saved.playerId, false), 3000);
    return () => clearInterval(poll);
  }, [code, router, fetchState]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Realtime sync (polling above is the fallback if Realtime is blocked).
  React.useEffect(() => {
    if (!room?.id || !myPlayerId) return;
    const roomId = room.id;
    const roomSub = supabase
      .channel(`bingo-room-${roomId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bingo_rooms', filter: `id=eq.${roomId}` },
        payload => {
          const next = payload.new as BingoRoom;
          if (next && next.id) setRoom(next);
        }
      )
      .subscribe();
    const playerSub = supabase
      .channel(`bingo-players-${roomId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bingo_players', filter: `room_id=eq.${roomId}` },
        async () => {
          const { data } = await supabase
            .from('bingo_players')
            .select('*')
            .eq('room_id', roomId)
            .order('seat', { ascending: true });
          if (data) setPlayers(data as BingoPlayer[]);
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(roomSub);
      supabase.removeChannel(playerSub);
    };
  }, [room?.id, myPlayerId]);

  // Manual daubs persist per room+player+round in this browser only.
  const markedKey =
    room && myPlayerId ? `bingo_marked_${room.id}_${myPlayerId}_${room.round}` : null;
  /* eslint-disable react-hooks/set-state-in-effect -- hydrating from localStorage */
  React.useEffect(() => {
    if (!markedKey) return;
    try {
      const raw = window.localStorage.getItem(markedKey);
      setManualMarked(new Set(raw ? (JSON.parse(raw) as number[]) : []));
    } catch {
      setManualMarked(new Set());
    }
    setClaimMsg('');
  }, [markedKey]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const persistManualMarked = (next: Set<number>) => {
    setManualMarked(next);
    if (markedKey) {
      try {
        window.localStorage.setItem(markedKey, JSON.stringify([...next]));
      } catch {
        // ignore
      }
    }
  };

  const handleCellTap = (n: number) => {
    if (autoDaub || room?.status !== 'playing') return;
    if (!calledSet.has(n)) {
      setClaimMsg(`${n} has not been called yet.`);
      return;
    }
    const next = new Set(manualMarked);
    if (next.has(n)) next.delete(n);
    else next.add(n);
    persistManualMarked(next);
  };

  const handleAutoDaubChange = (value: boolean) => {
    if (!value && me) {
      // Switching to manual keeps everything daubed so far.
      persistManualMarked(new Set(me.card.filter(n => n !== 0 && calledSet.has(n))));
    }
    setAutoDaub(value);
    saveAutoDaub(value);
  };

  const callNext = React.useCallback(async () => {
    if (!room || !myPlayerId || callInFlight.current) return;
    callInFlight.current = true;
    const { error } = await supabase.rpc('bingo_call_next', {
      p_room_id: room.id,
      p_player_id: myPlayerId,
    });
    callInFlight.current = false;
    if (error) setErrorMsg(error.message);
  }, [room, myPlayerId]);

  // Host-driven auto-call.
  React.useEffect(() => {
    if (!autoCall || !isHost || room?.status !== 'playing') return;
    const timer = setInterval(callNext, speedMs);
    return () => clearInterval(timer);
  }, [autoCall, isHost, room?.status, speedMs, callNext]);

  // Record the finished round in this browser's Bingo history once.
  React.useEffect(() => {
    if (!room || room.status !== 'finished' || !me || winners.length === 0) return;
    const outcome = !iWon ? 'loss' : winners.length > 1 ? 'draw' : 'win';
    recordBingoResult({
      id: `online:${room.id}:${room.round}`,
      playedAt: Date.now(),
      mode: 'online',
      outcome,
      detail:
        outcome === 'win'
          ? `Beat ${players.filter(p => p.id !== me.id).map(p => p.name).join(', ')} online`
          : outcome === 'draw'
            ? `Drew with ${winners.filter(p => p.id !== me.id).map(p => p.name).join(', ')} online`
            : `${winners.map(p => p.name).join(', ')} won online`,
      calls: called.length,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- record once per finished round; deduped by id
  }, [room?.status, room?.id, room?.round]);

  const handleStart = async () => {
    if (!room || !myPlayerId) return;
    setIsStarting(true);
    setErrorMsg('');
    const { error } = await supabase.rpc('bingo_start_game', {
      p_room_id: room.id,
      p_player_id: myPlayerId,
    });
    if (error) setErrorMsg(error.message);
    setIsStarting(false);
  };

  const handleClaim = async () => {
    if (!room || !myPlayerId) return;
    setIsClaiming(true);
    setClaimMsg('');
    const { data, error } = await supabase.rpc('bingo_claim', {
      p_room_id: room.id,
      p_player_id: myPlayerId,
    });
    setIsClaiming(false);
    if (error) {
      setClaimMsg(error.message);
      return;
    }
    if (data && !data.ok) setClaimMsg(data.message);
    // On success the room flips to finished via Realtime/poll.
  };

  const handleRematch = async () => {
    if (!room || !myPlayerId) return;
    setIsRematching(true);
    setErrorMsg('');
    const { error } = await supabase.rpc('bingo_rematch', {
      p_room_id: room.id,
      p_player_id: myPlayerId,
    });
    if (error) setErrorMsg(error.message);
    setIsRematching(false);
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable; code is visible on screen
    }
  };

  if (isLoading || !room || !me) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center gap-4 text-slate-300">
        <Loader2 className="w-10 h-10 animate-spin text-rose-400" />
        <p className="font-bold">Loading Bingo room {code}…</p>
      </div>
    );
  }

  const playerProgress = (p: BingoPlayer) => ({
    marked: markedCount(p.card, called),
    needed: numbersNeeded(p.card, called),
  });

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 overflow-x-hidden">
      <main className="max-w-3xl mx-auto w-full px-4 sm:px-6 pt-8 pb-20 flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/bingo">
            <Button variant="ghost" className="gap-2">
              <ArrowLeft className="w-5 h-5" /> Bingo
            </Button>
          </Link>
          <button
            type="button"
            onClick={copyCode}
            className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-full px-4 py-2 font-mono font-black text-white hover:border-rose-500/60"
            aria-label={`Copy room code ${code}`}
          >
            {code}
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4 text-slate-400" />}
          </button>
          <span className="text-sm font-bold text-slate-400">
            Round {room.round} · {players.length} player{players.length === 1 ? '' : 's'}
          </span>
        </div>

        {connectionLost && (
          <div className="flex items-center gap-2 text-amber-200 bg-amber-950/40 border border-amber-900/60 rounded-xl p-4 text-sm font-medium">
            <WifiOff className="w-5 h-5 shrink-0" />
            Connection hiccup — trying to reconnect. Your seat is saved in this browser.
          </div>
        )}
        {errorMsg && (
          <div className="text-red-300 bg-red-950/40 border border-red-900/60 rounded-xl p-4 text-sm font-medium">
            {errorMsg}
          </div>
        )}

        {room.status === 'lobby' && (
          <>
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="text-center">
              <h1 className="text-4xl sm:text-5xl font-black text-white mb-2">BINGO LOBBY</h1>
              <p className="text-slate-400">
                Share code <span className="font-mono font-black text-rose-300">{code}</span> with
                your friends. {isHost ? 'Start when everyone is in.' : 'Waiting for the host to start…'}
              </p>
            </motion.div>

            <section className="bg-slate-900/70 border border-slate-800 rounded-3xl p-5">
              <h2 className="text-xs font-bold tracking-widest text-slate-500 mb-3">PLAYERS</h2>
              <ul className="flex flex-col gap-2 max-h-72 overflow-y-auto pr-1">
                {players.map(p => (
                  <li
                    key={p.id}
                    className={cn(
                      'flex items-center gap-3 rounded-xl px-4 py-3 border',
                      p.id === myPlayerId
                        ? 'bg-rose-950/40 border-rose-500/40'
                        : 'bg-slate-950/60 border-slate-800'
                    )}
                  >
                    <span className="font-black text-white truncate">{p.name}</span>
                    {p.id === myPlayerId && <span className="text-xs font-bold text-rose-300">YOU</span>}
                    {p.is_host && (
                      <span className="ml-auto flex items-center gap-1 text-xs font-bold text-amber-300">
                        <Crown className="w-4 h-4" /> HOST
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {isHost ? (
                <Button
                  onClick={handleStart}
                  disabled={isStarting || players.length < 2}
                  className="w-full mt-5 text-lg"
                >
                  {players.length < 2
                    ? 'WAITING FOR PLAYERS…'
                    : isStarting
                      ? 'STARTING…'
                      : `START GAME (${players.length} PLAYERS)`}
                </Button>
              ) : (
                <p className="text-center text-slate-400 font-medium mt-5">
                  The host will start the game. Your card is ready below.
                </p>
              )}
            </section>

            <BingoCardView card={me.card} marked={new Set()} called={calledSet} title="Your card" subtitle={me.name} />
          </>
        )}

        {room.status === 'playing' && (
          <>
            <div className="bg-slate-900/70 border border-slate-800 rounded-3xl p-5">
              <CurrentBall called={called} />
            </div>

            <CallerControls
              onCallNext={callNext}
              callDisabled={called.length >= 75}
              autoCall={autoCall}
              onAutoCallChange={setAutoCall}
              speedMs={speedMs}
              onSpeedChange={setSpeedMs}
              waitingText={
                isHost
                  ? undefined
                  : `${players.find(p => p.is_host)?.name ?? 'The host'} is calling the balls. Watch your card!`
              }
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <AutoDaubToggle autoDaub={autoDaub} onChange={handleAutoDaubChange} />
              <p className="text-sm font-bold text-slate-400" aria-live="polite">
                {myBingoReady
                  ? '🎉 You have a complete line!'
                  : myNeeded === 1
                    ? '🔥 One away from Bingo!'
                    : `${myNeeded} numbers from your closest line`}
              </p>
            </div>
            {!autoDaub && (
              <p className="text-sm text-slate-400 -mt-3">
                Manual daubing: tap a glowing number on your card to mark it.
              </p>
            )}

            <BingoCardView
              card={me.card}
              marked={myMarked}
              called={calledSet}
              onCellTap={autoDaub ? undefined : handleCellTap}
              title="Your card"
              subtitle={me.name}
            />

            <Button
              onClick={handleClaim}
              disabled={isClaiming}
              className={cn(
                'w-full h-20 text-4xl font-black tracking-widest rounded-3xl',
                myBingoReady
                  ? 'bg-yellow-300 text-black hover:bg-yellow-200 shadow-[0_0_35px_rgba(253,224,71,0.65)] animate-pulse'
                  : 'bg-rose-500 text-white hover:bg-rose-400 shadow-[0_0_25px_rgba(244,63,94,0.45)]'
              )}
            >
              {isClaiming ? 'CHECKING…' : '🎉 BINGO!'}
            </Button>
            {claimMsg && (
              <p className="text-center text-amber-200 font-bold" role="alert">
                {claimMsg}
              </p>
            )}

            <section className="bg-slate-900/60 border border-slate-800 rounded-3xl p-5">
              <h2 className="text-xs font-bold tracking-widest text-slate-500 mb-3">PLAYERS</h2>
              <ul className="flex flex-col gap-2 max-h-80 overflow-y-auto pr-1">
                {players.map(p => {
                  const progress = playerProgress(p);
                  return (
                    <li
                      key={p.id}
                      className={cn(
                        'flex items-center gap-3 rounded-xl px-4 py-3 border',
                        p.id === myPlayerId
                          ? 'bg-rose-950/40 border-rose-500/40'
                          : 'bg-slate-950/60 border-slate-800'
                      )}
                    >
                      <span className="font-black text-white truncate">{p.name}</span>
                      {p.is_host && <Crown className="w-4 h-4 text-amber-300 shrink-0" />}
                      <span className="ml-auto text-sm text-slate-400 shrink-0">
                        {progress.marked}/24 marked
                      </span>
                      {progress.needed === 1 && (
                        <span className="text-xs font-black text-amber-300 bg-amber-500/15 border border-amber-500/40 rounded-full px-2.5 py-1 shrink-0">
                          ONE AWAY
                        </span>
                      )}
                      {progress.needed === 0 && (
                        <span className="text-xs font-black text-black bg-yellow-300 rounded-full px-2.5 py-1 shrink-0">
                          BINGO READY
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>

            <CalledBoard called={called} />
          </>
        )}

        {room.status === 'finished' && (
          <>
            <motion.div
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ type: 'spring', stiffness: 200, damping: 20 }}
              className="text-center bg-gradient-to-br from-yellow-400/20 to-rose-500/10 border border-yellow-400/40 rounded-3xl p-8"
            >
              <Trophy className="w-16 h-16 text-yellow-300 mx-auto mb-3" />
              <h1 className="text-5xl font-black text-white mb-2">
                {winners.length > 1 ? "IT'S A DRAW!" : iWon ? 'YOU WIN! 🎉' : 'BINGO!'}
              </h1>
              <p className="text-lg text-slate-200 font-medium">
                {winners.length > 1
                  ? `${winners.map(p => p.name).join(' and ')} completed a line on the same calls.`
                  : winners.length === 1
                    ? `${winners[0].name} completed a line after ${called.length} balls.`
                    : `All 75 balls were called with no winner.`}
              </p>
            </motion.div>

            {winners.map(winner => (
              <BingoCardView
                key={winner.id}
                card={winner.card}
                marked={new Set(winner.card.filter(n => n !== 0 && calledSet.has(n)))}
                called={calledSet}
                winningLine={winningLines(winner.card, called)[0] ?? room.winning_line}
                title={`${winner.name}'s winning card`}
                subtitle={winner.id === myPlayerId ? 'You' : undefined}
              />
            ))}

            {!iWon && (
              <BingoCardView
                card={me.card}
                marked={myMarked}
                called={calledSet}
                title="Your card"
                subtitle={`${markedCount(me.card, called)}/24 marked`}
              />
            )}

            <section className="bg-slate-900/60 border border-slate-800 rounded-3xl p-5">
              <h2 className="text-xs font-bold tracking-widest text-slate-500 mb-3">FINAL STANDINGS</h2>
              <ul className="flex flex-col gap-2 max-h-80 overflow-y-auto pr-1">
                {[...players]
                  .sort((a, b) => numbersNeeded(a.card, called) - numbersNeeded(b.card, called))
                  .map(p => (
                    <li
                      key={p.id}
                      className={cn(
                        'flex items-center gap-3 rounded-xl px-4 py-3 border',
                        room.winner_ids.includes(p.id)
                          ? 'bg-yellow-400/10 border-yellow-400/50'
                          : 'bg-slate-950/60 border-slate-800'
                      )}
                    >
                      {room.winner_ids.includes(p.id) && <Trophy className="w-5 h-5 text-yellow-300 shrink-0" />}
                      <span className="font-black text-white truncate">{p.name}</span>
                      <span className="ml-auto text-sm text-slate-400 shrink-0">
                        {markedCount(p.card, called)}/24 marked
                        {numbersNeeded(p.card, called) > 0
                          ? ` · ${numbersNeeded(p.card, called)} away`
                          : ' · complete line'}
                      </span>
                    </li>
                  ))}
              </ul>
            </section>

            <div className="flex flex-col sm:flex-row gap-3">
              <Button onClick={handleRematch} disabled={isRematching} className="flex-1 gap-2 text-lg">
                <RotateCcw className="w-5 h-5" />
                {isRematching ? 'SETTING UP…' : 'PLAY AGAIN'}
              </Button>
              <Link href="/bingo" className="flex-1">
                <Button variant="outline" className="w-full text-lg">
                  BINGO HOME
                </Button>
              </Link>
            </div>
            <p className="text-center text-sm text-slate-500">
              Play again gives everyone a fresh card and returns to the lobby, so new friends can
              join with code {code} before the host starts.
            </p>

            <CalledBoard called={called} />
          </>
        )}
      </main>
    </div>
  );
}
