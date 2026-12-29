import { describe, it, expect } from 'vitest';
import {
  generateCard,
  isValidCard,
  columnRange,
  letterForNumber,
  winningLines,
  hasBingo,
  numbersNeeded,
  markedCount,
  shuffledDeck,
  nextBall,
  WINNING_LINES,
  FREE_CELL,
} from '../lib/bingo/bingo';
import {
  recordBingoResult,
  loadBingoHistory,
  bingoHistorySummary,
} from '../lib/bingo/session';
import { StorageLike } from '../lib/game/persistence';

// Deterministic RNG (mulberry32) so tests never flake.
function seededRng(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A known card: columns B=1..5, I=16..20, N=31..35, G=46..50, O=61..65.
const KNOWN_CARD = [
  1, 16, 31, 46, 61,
  2, 17, 32, 47, 62,
  3, 18, 0, 48, 63,
  4, 19, 33, 49, 64,
  5, 20, 34, 50, 65,
];

describe('Bingo card generation', () => {
  it('generates valid cards with correct column ranges', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const card = generateCard(seededRng(seed));
      expect(isValidCard(card)).toBe(true);
      expect(card).toHaveLength(25);
      expect(card[FREE_CELL]).toBe(0);
      for (let i = 0; i < 25; i++) {
        if (i === FREE_CELL) continue;
        const [lo, hi] = columnRange(i % 5);
        expect(card[i]).toBeGreaterThanOrEqual(lo);
        expect(card[i]).toBeLessThanOrEqual(hi);
      }
      const numbers = card.filter((_, i) => i !== FREE_CELL);
      expect(new Set(numbers).size).toBe(24);
    }
  });

  it('rejects invalid cards', () => {
    expect(isValidCard(KNOWN_CARD)).toBe(true);
    expect(isValidCard(KNOWN_CARD.slice(0, 24))).toBe(false);
    const wrongRange = [...KNOWN_CARD];
    wrongRange[0] = 16; // I number in B column
    expect(isValidCard(wrongRange)).toBe(false);
    const duplicate = [...KNOWN_CARD];
    duplicate[5] = 1;
    expect(isValidCard(duplicate)).toBe(false);
    const noFree = [...KNOWN_CARD];
    noFree[FREE_CELL] = 35;
    expect(isValidCard(noFree)).toBe(false);
    expect(isValidCard('not a card')).toBe(false);
    expect(isValidCard(null)).toBe(false);
  });

  it('maps numbers to B-I-N-G-O letters', () => {
    expect(letterForNumber(1)).toBe('B');
    expect(letterForNumber(15)).toBe('B');
    expect(letterForNumber(16)).toBe('I');
    expect(letterForNumber(30)).toBe('I');
    expect(letterForNumber(31)).toBe('N');
    expect(letterForNumber(45)).toBe('N');
    expect(letterForNumber(46)).toBe('G');
    expect(letterForNumber(60)).toBe('G');
    expect(letterForNumber(61)).toBe('O');
    expect(letterForNumber(75)).toBe('O');
    expect(letterForNumber(0)).toBe('');
    expect(letterForNumber(76)).toBe('');
  });
});

describe('Bingo win detection', () => {
  it('has exactly 12 winning lines', () => {
    expect(WINNING_LINES).toHaveLength(12);
  });

  it('detects a complete row', () => {
    const called = [1, 16, 31, 46, 61];
    expect(hasBingo(KNOWN_CARD, called)).toBe(true);
    expect(winningLines(KNOWN_CARD, called)).toEqual([[0, 1, 2, 3, 4]]);
  });

  it('detects a complete column', () => {
    const called = [16, 17, 18, 19, 20];
    expect(hasBingo(KNOWN_CARD, called)).toBe(true);
    expect(winningLines(KNOWN_CARD, called)).toEqual([[1, 6, 11, 16, 21]]);
  });

  it('detects diagonals using the free center', () => {
    expect(hasBingo(KNOWN_CARD, [1, 17, 49, 65])).toBe(true); // \ diagonal, center free
    expect(winningLines(KNOWN_CARD, [1, 17, 49, 65])).toEqual([[0, 6, 12, 18, 24]]);
    expect(hasBingo(KNOWN_CARD, [61, 47, 19, 5])).toBe(true); // / diagonal
    expect(winningLines(KNOWN_CARD, [61, 47, 19, 5])).toEqual([[4, 8, 12, 16, 20]]);
  });

  it('detects the middle row and column through the free center', () => {
    expect(hasBingo(KNOWN_CARD, [3, 18, 48, 63])).toBe(true);
    expect(hasBingo(KNOWN_CARD, [31, 32, 33, 34])).toBe(true);
  });

  it('rejects false claims (incomplete lines)', () => {
    expect(hasBingo(KNOWN_CARD, [])).toBe(false);
    expect(hasBingo(KNOWN_CARD, [1, 16, 31, 46])).toBe(false); // row missing 61
    expect(hasBingo(KNOWN_CARD, [1, 2, 3, 4])).toBe(false); // column missing 5
    expect(hasBingo(KNOWN_CARD, [1, 17, 49])).toBe(false); // diagonal missing 65
    // Four in a row plus unrelated numbers is still not a Bingo.
    expect(hasBingo(KNOWN_CARD, [1, 16, 31, 46, 62, 63, 64, 65])).toBe(false);
    expect(winningLines(KNOWN_CARD, [1, 16, 31, 46])).toEqual([]);
  });

  it('reports numbers needed for the closest line', () => {
    expect(numbersNeeded(KNOWN_CARD, [])).toBe(4); // lines through free center
    expect(numbersNeeded(KNOWN_CARD, [1, 16, 31, 46])).toBe(1);
    expect(numbersNeeded(KNOWN_CARD, [1, 16, 31, 46, 61])).toBe(0);
  });

  it('counts marked numbers excluding the free center', () => {
    expect(markedCount(KNOWN_CARD, [])).toBe(0);
    expect(markedCount(KNOWN_CARD, [1, 16, 75, 74])).toBe(2);
    expect(markedCount(KNOWN_CARD, Array.from({ length: 75 }, (_, i) => i + 1))).toBe(24);
  });
});

describe('Bingo ball calling', () => {
  it('shuffles a full 1-75 deck without repeats', () => {
    const deck = shuffledDeck(seededRng(42));
    expect(deck).toHaveLength(75);
    expect(new Set(deck).size).toBe(75);
    expect(Math.min(...deck)).toBe(1);
    expect(Math.max(...deck)).toBe(75);
  });

  it('never calls an already-called ball', () => {
    const called: number[] = [];
    const rng = seededRng(7);
    for (let i = 0; i < 75; i++) {
      const ball = nextBall(called, rng);
      expect(ball).not.toBeNull();
      expect(called).not.toContain(ball);
      called.push(ball as number);
    }
    expect(nextBall(called, rng)).toBeNull();
  });
});

describe('Bingo local history', () => {
  function memoryStorage(): StorageLike {
    const map = new Map<string, string>();
    return {
      getItem: k => map.get(k) ?? null,
      setItem: (k, v) => void map.set(k, v),
      removeItem: k => void map.delete(k),
    };
  }

  it('records results once per game id (no double-count on reload)', () => {
    const storage = memoryStorage();
    const record = {
      id: 'online:room-1:1',
      playedAt: 1000,
      mode: 'online' as const,
      outcome: 'win' as const,
      detail: 'Beat Alex online',
      calls: 32,
    };
    expect(recordBingoResult(record, storage).added).toBe(true);
    expect(recordBingoResult(record, storage).added).toBe(false);
    expect(loadBingoHistory(storage)).toHaveLength(1);

    recordBingoResult(
      { ...record, id: 'online:room-1:2', outcome: 'loss', detail: 'Alex won online' },
      storage
    );
    const summary = bingoHistorySummary(loadBingoHistory(storage));
    expect(summary).toEqual({ wins: 1, losses: 1, draws: 0, played: 2 });
  });

  it('clears corrupt history instead of crashing', () => {
    const storage = memoryStorage();
    storage.setItem('bingo_history_v1', '{not json');
    expect(loadBingoHistory(storage)).toEqual([]);
  });
});
