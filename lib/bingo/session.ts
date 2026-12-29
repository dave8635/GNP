/**
 * Bingo sessions and win history, stored ONLY in the browser's
 * localStorage — the same rule as GNP (Dawit's standing requirement):
 * clearing browser data deletes saved sessions and history, and none
 * of it is sent to Supabase. Online game state itself (room, cards,
 * called numbers) lives in Supabase so every player stays in sync;
 * this file only remembers who you are in that room.
 */

import {
  saveSession,
  loadSession,
  clearSession,
  isRecord,
  StorageLike,
} from '../game/persistence';
import { isValidCard, BingoCard } from './bingo';

export const BINGO_KEYS = {
  online: 'bingo_session_online_v1',
  solo: 'bingo_session_solo_v1',
  local: 'bingo_session_local_v1',
  history: 'bingo_history_v1',
  autoDaub: 'bingo_auto_daub_v1',
} as const;

// --- Online session -------------------------------------------------------

export interface BingoOnlineSession {
  roomCode: string;
  playerId: string;
  playerName: string;
}

export function isBingoOnlineSession(data: unknown): data is BingoOnlineSession {
  return (
    isRecord(data) &&
    typeof data.roomCode === 'string' &&
    data.roomCode.length > 0 &&
    typeof data.playerId === 'string' &&
    data.playerId.length > 0 &&
    typeof data.playerName === 'string'
  );
}

export function saveBingoOnlineSession(session: BingoOnlineSession): void {
  saveSession(BINGO_KEYS.online, session);
}

export function loadBingoOnlineSession(): BingoOnlineSession | null {
  return loadSession(BINGO_KEYS.online, isBingoOnlineSession);
}

export function clearBingoOnlineSession(): void {
  clearSession(BINGO_KEYS.online);
}

// --- Solo / local snapshots ------------------------------------------------

export interface BingoSoloSnapshot {
  gameId: string;
  playerCard: BingoCard;
  computerCards: BingoCard[];
  called: number[];
  difficulty: 'easy' | 'normal' | 'hard';
  speedMs: number;
  autoDaub: boolean;
  marked: number[];
  status: 'playing' | 'finished';
}

export function isBingoSoloSnapshot(data: unknown): data is BingoSoloSnapshot {
  return (
    isRecord(data) &&
    typeof data.gameId === 'string' &&
    isValidCard(data.playerCard) &&
    Array.isArray(data.computerCards) &&
    data.computerCards.length >= 1 &&
    data.computerCards.every(isValidCard) &&
    Array.isArray(data.called) &&
    data.called.every(n => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 75) &&
    (data.difficulty === 'easy' || data.difficulty === 'normal' || data.difficulty === 'hard') &&
    typeof data.speedMs === 'number' &&
    typeof data.autoDaub === 'boolean' &&
    Array.isArray(data.marked) &&
    (data.status === 'playing' || data.status === 'finished')
  );
}

export interface BingoLocalSnapshot {
  gameId: string;
  names: string[];
  cards: BingoCard[];
  called: number[];
  speedMs: number;
  autoDaub: boolean;
  markedByCard: number[][];
  status: 'playing' | 'finished';
}

export function isBingoLocalSnapshot(data: unknown): data is BingoLocalSnapshot {
  return (
    isRecord(data) &&
    typeof data.gameId === 'string' &&
    Array.isArray(data.names) &&
    data.names.length >= 2 &&
    data.names.length <= 4 &&
    data.names.every(n => typeof n === 'string') &&
    Array.isArray(data.cards) &&
    data.cards.length === data.names.length &&
    data.cards.every(isValidCard) &&
    Array.isArray(data.called) &&
    data.called.every(n => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 75) &&
    typeof data.speedMs === 'number' &&
    typeof data.autoDaub === 'boolean' &&
    Array.isArray(data.markedByCard) &&
    (data.status === 'playing' || data.status === 'finished')
  );
}

export function newBingoGameId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${prefix}:${rand}`;
}

// --- Auto-daub preference ---------------------------------------------------

export function loadAutoDaub(): boolean {
  try {
    const raw = window.localStorage.getItem(BINGO_KEYS.autoDaub);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function saveAutoDaub(value: boolean): void {
  try {
    window.localStorage.setItem(BINGO_KEYS.autoDaub, value ? '1' : '0');
  } catch {
    // ignore
  }
}

// --- Local win history -------------------------------------------------------

export type BingoMode = 'online' | 'solo' | 'local';
export type BingoOutcome = 'win' | 'loss' | 'draw';

export interface BingoHistoryRecord {
  /** Stable game-instance key; recording the same id twice is a no-op. */
  id: string;
  playedAt: number;
  mode: BingoMode;
  outcome: BingoOutcome;
  /** Who won / who you played, for display. */
  detail: string;
  calls: number;
}

const MAX_BINGO_HISTORY = 200;

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function isBingoHistoryRecord(data: unknown): data is BingoHistoryRecord {
  return (
    isRecord(data) &&
    typeof data.id === 'string' &&
    data.id.length > 0 &&
    typeof data.playedAt === 'number' &&
    (data.mode === 'online' || data.mode === 'solo' || data.mode === 'local') &&
    (data.outcome === 'win' || data.outcome === 'loss' || data.outcome === 'draw') &&
    typeof data.detail === 'string' &&
    Number.isInteger(data.calls)
  );
}

export function loadBingoHistory(
  storage: StorageLike | null = defaultStorage()
): BingoHistoryRecord[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(BINGO_KEYS.history);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { v?: number; records?: unknown };
    if (parsed.v !== 1 || !Array.isArray(parsed.records)) {
      storage.removeItem(BINGO_KEYS.history);
      return [];
    }
    return parsed.records.filter(isBingoHistoryRecord).slice(0, MAX_BINGO_HISTORY);
  } catch {
    try {
      storage.removeItem(BINGO_KEYS.history);
    } catch {
      // ignore
    }
    return [];
  }
}

/**
 * Record a finished Bingo game. Reloads/resumes never double-count:
 * the same game id is recorded at most once.
 */
export function recordBingoResult(
  record: BingoHistoryRecord,
  storage: StorageLike | null = defaultStorage()
): { records: BingoHistoryRecord[]; added: boolean } {
  const existing = loadBingoHistory(storage);
  if (!storage || !isBingoHistoryRecord(record)) return { records: existing, added: false };
  if (existing.some(r => r.id === record.id)) return { records: existing, added: false };
  const records = [record, ...existing].slice(0, MAX_BINGO_HISTORY);
  try {
    storage.setItem(BINGO_KEYS.history, JSON.stringify({ v: 1, records }));
  } catch {
    // ignore quota/privacy failures
  }
  return { records, added: true };
}

export function bingoHistorySummary(records: BingoHistoryRecord[]): {
  wins: number;
  losses: number;
  draws: number;
  played: number;
} {
  return {
    wins: records.filter(r => r.outcome === 'win').length,
    losses: records.filter(r => r.outcome === 'loss').length,
    draws: records.filter(r => r.outcome === 'draw').length,
    played: records.length,
  };
}
