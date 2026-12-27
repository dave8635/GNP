import { describe, expect, it } from 'vitest';
import {
  HISTORY_KEY,
  MAX_STORED_MATCHES,
  MatchRecord,
  aggregateHeadToHead,
  clearMatchHistory,
  headToHeadLines,
  loadMatchHistory,
  recordMatch,
} from '../lib/game/history';
import { StorageLike } from '../lib/game/persistence';

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: key => void data.delete(key),
  };
}

function match(overrides: Partial<MatchRecord> = {}): MatchRecord {
  return {
    id: 'online:room1:0',
    playedAt: 1000,
    mode: 'online',
    localPlayerName: 'Dawit',
    opponents: [
      { name: 'Luna', outcome: 'win', myGuesses: 5, opponentGuesses: 5 },
    ],
    ...overrides,
  };
}

describe('match history storage', () => {
  it('records a match and loads it back', () => {
    const storage = memoryStorage();
    const { matches, added } = recordMatch(match(), storage);
    expect(added).toBe(true);
    expect(matches).toHaveLength(1);
    expect(loadMatchHistory(storage)).toEqual(matches);
  });

  it('never double-counts the same match id (reload / resume)', () => {
    const storage = memoryStorage();
    recordMatch(match(), storage);
    const again = recordMatch(match({ playedAt: 2000 }), storage);
    expect(again.added).toBe(false);
    expect(again.matches).toHaveLength(1);
    expect(again.matches[0].playedAt).toBe(1000);
  });

  it('caps stored matches at the limit, newest first', () => {
    const storage = memoryStorage();
    for (let i = 0; i < MAX_STORED_MATCHES + 5; i++) {
      recordMatch(match({ id: `m${i}`, playedAt: i }), storage);
    }
    const matches = loadMatchHistory(storage);
    expect(matches).toHaveLength(MAX_STORED_MATCHES);
    expect(matches[0].id).toBe(`m${MAX_STORED_MATCHES + 4}`);
  });

  it('clears corrupt data instead of crashing', () => {
    const storage = memoryStorage();
    storage.setItem(HISTORY_KEY, '{not json');
    expect(loadMatchHistory(storage)).toEqual([]);
    expect(storage.getItem(HISTORY_KEY)).toBeNull();

    storage.setItem(HISTORY_KEY, JSON.stringify({ v: 99, matches: [] }));
    expect(loadMatchHistory(storage)).toEqual([]);
    expect(storage.getItem(HISTORY_KEY)).toBeNull();
  });

  it('drops malformed records but keeps valid ones', () => {
    const storage = memoryStorage();
    storage.setItem(
      HISTORY_KEY,
      JSON.stringify({ v: 1, matches: [match(), { id: 'bad' }, null] })
    );
    expect(loadMatchHistory(storage)).toHaveLength(1);
  });

  it('clearMatchHistory removes everything', () => {
    const storage = memoryStorage();
    recordMatch(match(), storage);
    clearMatchHistory(storage);
    expect(loadMatchHistory(storage)).toEqual([]);
  });
});

describe('head-to-head aggregation', () => {
  it('counts wins, losses and draws per opponent', () => {
    const matches = [
      match({ id: 'a', playedAt: 3 }),
      match({
        id: 'b',
        playedAt: 2,
        opponents: [
          { name: 'Luna', outcome: 'loss', myGuesses: 6, opponentGuesses: 5 },
          { name: 'K', outcome: 'loss', myGuesses: 6, opponentGuesses: 4 },
        ],
      }),
      match({
        id: 'c',
        playedAt: 1,
        opponents: [
          { name: 'Luna', outcome: 'draw', myGuesses: 4, opponentGuesses: 4 },
        ],
      }),
    ];
    const entries = aggregateHeadToHead(matches);
    const luna = entries.find(e => e.opponentName === 'Luna');
    expect(luna).toMatchObject({ wins: 1, losses: 1, draws: 1, played: 3, lastPlayedAt: 3 });
    const k = entries.find(e => e.opponentName === 'K');
    expect(k).toMatchObject({ wins: 0, losses: 1, draws: 0, played: 1 });
  });

  it('matches names case-insensitively and trims whitespace', () => {
    const matches = [
      match({ id: 'a', playedAt: 2, opponents: [
        { name: 'LUNA', outcome: 'win', myGuesses: 3, opponentGuesses: 3 },
      ] }),
      match({ id: 'b', playedAt: 1, localPlayerName: ' dawit ', opponents: [
        { name: ' luna ', outcome: 'win', myGuesses: 3, opponentGuesses: 3 },
      ] }),
    ];
    const entries = aggregateHeadToHead(matches);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ opponentName: 'LUNA', wins: 2, played: 2 });
  });

  it('sorts by most recently played', () => {
    const matches = [
      match({ id: 'a', playedAt: 10, opponents: [
        { name: 'K', outcome: 'win', myGuesses: 3, opponentGuesses: 3 },
      ] }),
      match({ id: 'b', playedAt: 20, opponents: [
        { name: 'Luna', outcome: 'win', myGuesses: 3, opponentGuesses: 3 },
      ] }),
    ];
    expect(aggregateHeadToHead(matches).map(e => e.opponentName)).toEqual([
      'Luna',
      'K',
    ]);
  });

  it('formats scoreboard lines only for known opponents', () => {
    const matches = [match()];
    expect(headToHeadLines(matches, 'dawit', ['Luna', 'Nobody'])).toEqual([
      'vs Luna: W1 L0 D0',
    ]);
  });
});
