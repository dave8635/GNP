/**
 * Local head-to-head match history for GNP, stored ONLY in the browser's
 * localStorage (same rule as session resume): clearing browser data
 * deletes the whole record, and nothing here is sent to Supabase.
 *
 * Opponents are identified by name (case-insensitive, trimmed), so two
 * different people who play under the same name share one record.
 */

import { isRecord, StorageLike } from './persistence';

export const HISTORY_KEY = 'gnp_match_history_v1';
const HISTORY_VERSION = 1;
export const MAX_STORED_MATCHES = 200;

export type MatchMode = 'online' | 'vs_ai' | 'pass_play';
export type MatchOutcome = 'win' | 'loss' | 'draw';

export interface OpponentResult {
  /** Display name as entered in the game. */
  name: string;
  /** Outcome from the local player's perspective. */
  outcome: MatchOutcome;
  myGuesses: number;
  opponentGuesses: number;
}

export interface MatchRecord {
  /** Stable game-instance key; recording the same id twice is a no-op. */
  id: string;
  /** Epoch milliseconds when the game finished (first recorded). */
  playedAt: number;
  mode: MatchMode;
  /** Name the local player played under ("You" for vs AI). */
  localPlayerName: string;
  opponents: OpponentResult[];
}

export interface HeadToHeadEntry {
  localPlayerName: string;
  opponentName: string;
  wins: number;
  losses: number;
  draws: number;
  played: number;
  lastPlayedAt: number;
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

export function newMatchId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${prefix}:${rand}`;
}

function isOpponentResult(data: unknown): data is OpponentResult {
  if (!isRecord(data)) return false;
  return (
    typeof data.name === 'string' &&
    data.name.trim().length > 0 &&
    (data.outcome === 'win' || data.outcome === 'loss' || data.outcome === 'draw') &&
    Number.isInteger(data.myGuesses) &&
    (data.myGuesses as number) >= 0 &&
    Number.isInteger(data.opponentGuesses) &&
    (data.opponentGuesses as number) >= 0
  );
}

export function isMatchRecord(data: unknown): data is MatchRecord {
  if (!isRecord(data)) return false;
  return (
    typeof data.id === 'string' &&
    data.id.length > 0 &&
    typeof data.playedAt === 'number' &&
    Number.isFinite(data.playedAt) &&
    (data.mode === 'online' || data.mode === 'vs_ai' || data.mode === 'pass_play') &&
    typeof data.localPlayerName === 'string' &&
    Array.isArray(data.opponents) &&
    data.opponents.length > 0 &&
    data.opponents.every(isOpponentResult)
  );
}

interface HistoryEnvelope {
  v: number;
  matches: MatchRecord[];
}

/** Load stored matches, newest first. Corrupt data is cleared. */
export function loadMatchHistory(
  storage: StorageLike | null = defaultStorage()
): MatchRecord[] {
  if (!storage) return [];
  let raw: string | null;
  try {
    raw = storage.getItem(HISTORY_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as Partial<HistoryEnvelope>;
    if (parsed.v !== HISTORY_VERSION || !Array.isArray(parsed.matches)) {
      storage.removeItem(HISTORY_KEY);
      return [];
    }
    // Keep valid records only; drop anything malformed.
    return parsed.matches.filter(isMatchRecord).slice(0, MAX_STORED_MATCHES);
  } catch {
    try {
      storage.removeItem(HISTORY_KEY);
    } catch {
      // ignore
    }
    return [];
  }
}

function saveMatchHistory(matches: MatchRecord[], storage: StorageLike): void {
  try {
    const envelope: HistoryEnvelope = { v: HISTORY_VERSION, matches };
    storage.setItem(HISTORY_KEY, JSON.stringify(envelope));
  } catch {
    // Quota / privacy-mode failures must never break the game.
  }
}

/**
 * Record a finished match. Returns the full history (newest first) and
 * whether this call actually added it — recording the same match id
 * again (reload, resume, re-render) never double-counts.
 */
export function recordMatch(
  record: MatchRecord,
  storage: StorageLike | null = defaultStorage()
): { matches: MatchRecord[]; added: boolean } {
  const existing = loadMatchHistory(storage);
  if (!storage || !isMatchRecord(record)) {
    return { matches: existing, added: false };
  }
  if (existing.some(m => m.id === record.id)) {
    return { matches: existing, added: false };
  }
  const matches = [record, ...existing].slice(0, MAX_STORED_MATCHES);
  saveMatchHistory(matches, storage);
  return { matches, added: true };
}

export function clearMatchHistory(
  storage: StorageLike | null = defaultStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(HISTORY_KEY);
  } catch {
    // ignore
  }
}

/**
 * Aggregate wins/losses/draws per opponent (from the local player's
 * perspective), most recently played first. Names match
 * case-insensitively; the most recent spelling is displayed.
 */
export function aggregateHeadToHead(matches: MatchRecord[]): HeadToHeadEntry[] {
  const byKey = new Map<string, HeadToHeadEntry>();
  // Oldest first so later (newer) spellings win for display names.
  for (const match of [...matches].reverse()) {
    for (const opp of match.opponents) {
      const key = `${normalizeName(match.localPlayerName)}|${normalizeName(opp.name)}`;
      let entry = byKey.get(key);
      if (!entry) {
        entry = {
          localPlayerName: match.localPlayerName,
          opponentName: opp.name,
          wins: 0,
          losses: 0,
          draws: 0,
          played: 0,
          lastPlayedAt: match.playedAt,
        };
        byKey.set(key, entry);
      }
      entry.localPlayerName = match.localPlayerName;
      entry.opponentName = opp.name;
      entry.played += 1;
      if (opp.outcome === 'win') entry.wins += 1;
      else if (opp.outcome === 'loss') entry.losses += 1;
      else entry.draws += 1;
      entry.lastPlayedAt = Math.max(entry.lastPlayedAt, match.playedAt);
    }
  }
  return [...byKey.values()].sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
}

/** "vs Luna: W4 L2 D1" lines for the given opponents, if recorded. */
export function headToHeadLines(
  matches: MatchRecord[],
  localPlayerName: string,
  opponentNames: string[]
): string[] {
  const entries = aggregateHeadToHead(matches);
  const lines: string[] = [];
  for (const name of opponentNames) {
    const entry = entries.find(
      e =>
        normalizeName(e.localPlayerName) === normalizeName(localPlayerName) &&
        normalizeName(e.opponentName) === normalizeName(name)
    );
    if (entry) {
      lines.push(
        `vs ${entry.opponentName}: W${entry.wins} L${entry.losses} D${entry.draws}`
      );
    }
  }
  return lines;
}
