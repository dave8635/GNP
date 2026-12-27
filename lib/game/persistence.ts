/**
 * Session persistence for GNP, stored ONLY in the browser's localStorage.
 *
 * Nothing here is sent to Supabase: if the player clears their browser
 * data, every saved session is gone. Online games persist just enough
 * identity (room code + player id) to re-enter the live match, whose
 * state itself remains in Supabase. Local modes (vs AI, Pass & Play)
 * persist their full progress, which necessarily includes the secrets —
 * inspectable by whoever owns the device, in exchange for being able to
 * resume after a reload.
 */

export const SESSION_KEYS = {
  online: 'gnp_session_online_v1',
  vsAi: 'gnp_session_vs_ai_v1',
  passPlay: 'gnp_session_pass_play_v1',
} as const;

const SESSION_VERSION = 1;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface SessionEnvelope<T> {
  v: number;
  savedAt: number;
  expiresAt: number;
  data: T;
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null; // localStorage can throw in some privacy modes
  }
}

export function saveSession<T>(
  key: string,
  data: T,
  storage: StorageLike | null = defaultStorage(),
  now: number = Date.now()
): void {
  if (!storage) return;
  const envelope: SessionEnvelope<T> = {
    v: SESSION_VERSION,
    savedAt: now,
    expiresAt: now + SESSION_TTL_MS,
    data,
  };
  try {
    storage.setItem(key, JSON.stringify(envelope));
  } catch {
    // Quota / privacy-mode failures must never break the game.
  }
}

/**
 * Load a saved session. Returns null (and clears the key) when the data
 * is missing, expired, from another schema version, or fails validation.
 */
export function loadSession<T>(
  key: string,
  validate: (data: unknown) => data is T,
  storage: StorageLike | null = defaultStorage(),
  now: number = Date.now()
): T | null {
  if (!storage) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<SessionEnvelope<unknown>>;
    if (
      parsed.v !== SESSION_VERSION ||
      typeof parsed.expiresAt !== 'number' ||
      parsed.expiresAt <= now ||
      !validate(parsed.data)
    ) {
      clearSession(key, storage);
      return null;
    }
    return parsed.data;
  } catch {
    clearSession(key, storage);
    return null;
  }
}

export function clearSession(
  key: string,
  storage: StorageLike | null = defaultStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}

// --- Online session -------------------------------------------------------

export interface OnlineSession {
  roomCode: string;
  playerId: string;
  playerName: string;
  playerCount: number;
}

export function isOnlineSession(data: unknown): data is OnlineSession {
  if (!isRecord(data)) return false;
  return (
    typeof data.roomCode === 'string' &&
    data.roomCode.length > 0 &&
    typeof data.playerId === 'string' &&
    data.playerId.length > 0 &&
    typeof data.playerName === 'string' &&
    typeof data.playerCount === 'number' &&
    Number.isInteger(data.playerCount) &&
    data.playerCount >= 2 &&
    data.playerCount <= 20
  );
}

export function saveOnlineSession(session: OnlineSession): void {
  saveSession(SESSION_KEYS.online, session);
  // Legacy per-room key, kept so older builds/tabs still recognize us.
  try {
    window.localStorage.setItem(`gnp_player_${session.roomCode}`, session.playerId);
  } catch {
    // ignore
  }
}

export function loadOnlineSession(): OnlineSession | null {
  return loadSession(SESSION_KEYS.online, isOnlineSession);
}

export function clearOnlineSession(roomCode?: string): void {
  const existing = loadOnlineSession();
  clearSession(SESSION_KEYS.online);
  const code = roomCode ?? existing?.roomCode;
  if (code) clearSession(`gnp_player_${code}`);
}

// --- Validation helpers for local-mode snapshots --------------------------

export function isRecord(data: unknown): data is Record<string, unknown> {
  return typeof data === 'object' && data !== null && !Array.isArray(data);
}

export interface SavedGuess {
  id: string;
  player_id: string;
  guess: string;
  number_score: number;
  position_score: number;
  isMine: boolean;
  created_at?: string;
  target_player_id?: string;
}

export function isSavedGuess(data: unknown): data is SavedGuess {
  if (!isRecord(data)) return false;
  return (
    typeof data.id === 'string' &&
    typeof data.player_id === 'string' &&
    typeof data.guess === 'string' &&
    /^[0-9]{4}$/.test(data.guess) &&
    typeof data.number_score === 'number' &&
    typeof data.position_score === 'number' &&
    typeof data.isMine === 'boolean'
  );
}

export function isSavedGuessList(data: unknown): data is SavedGuess[] {
  return Array.isArray(data) && data.every(isSavedGuess);
}

export function isSecretString(data: unknown): data is string {
  return (
    typeof data === 'string' &&
    /^[0-9]{4}$/.test(data) &&
    new Set(data).size === 4
  );
}
