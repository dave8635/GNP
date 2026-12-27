import { describe, it, expect } from 'vitest';
import {
  saveSession,
  loadSession,
  clearSession,
  isOnlineSession,
  StorageLike,
} from '../lib/game/persistence';

function fakeStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: k => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: k => void map.delete(k),
  };
}

const online = {
  roomCode: 'GNP-AB12',
  playerId: 'player-1',
  playerName: 'Dawit',
  playerCount: 3 as const,
};

describe('localStorage session persistence', () => {
  it('round-trips a saved session', () => {
    const storage = fakeStorage();
    saveSession('k', online, storage, 1000);
    expect(loadSession('k', isOnlineSession, storage, 2000)).toEqual(online);
  });

  it('expires after 7 days and clears the key', () => {
    const storage = fakeStorage();
    saveSession('k', online, storage, 0);
    const after8Days = 8 * 24 * 60 * 60 * 1000;
    expect(loadSession('k', isOnlineSession, storage, after8Days)).toBeNull();
    expect(storage.map.has('k')).toBe(false);
  });

  it('rejects corrupt JSON without throwing', () => {
    const storage = fakeStorage();
    storage.setItem('k', '{not json');
    expect(loadSession('k', isOnlineSession, storage)).toBeNull();
    expect(storage.map.has('k')).toBe(false);
  });

  it('rejects a schema-version mismatch', () => {
    const storage = fakeStorage();
    storage.setItem(
      'k',
      JSON.stringify({ v: 99, savedAt: 0, expiresAt: Date.now() + 10000, data: online })
    );
    expect(loadSession('k', isOnlineSession, storage)).toBeNull();
  });

  it('rejects data that fails validation', () => {
    const storage = fakeStorage();
    saveSession('k', { roomCode: 'GNP-AB12' }, storage);
    expect(loadSession('k', isOnlineSession, storage)).toBeNull();
  });

  it('clearSession removes the saved session', () => {
    const storage = fakeStorage();
    saveSession('k', online, storage);
    clearSession('k', storage);
    expect(loadSession('k', isOnlineSession, storage)).toBeNull();
  });

  it('missing storage (SSR / privacy mode) is a safe no-op', () => {
    expect(() => saveSession('k', online, null)).not.toThrow();
    expect(loadSession('k', isOnlineSession, null)).toBeNull();
  });
  it('accepts creator-chosen player counts up to 20, rejects beyond', () => {
    expect(isOnlineSession({ ...online, playerCount: 6 })).toBe(true);
    expect(isOnlineSession({ ...online, playerCount: 20 })).toBe(true);
    expect(isOnlineSession({ ...online, playerCount: 21 })).toBe(false);
    expect(isOnlineSession({ ...online, playerCount: 1 })).toBe(false);
  });
});
