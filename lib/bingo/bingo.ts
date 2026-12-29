/**
 * Pure Bingo logic: 75-ball, 5x5 B-I-N-G-O card, free center.
 *
 * A card is 25 numbers in row-major order (index = row * 5 + column).
 * Column ranges: B 1-15, I 16-30, N 31-45, G 46-60, O 61-75.
 * The center cell (index 12) is the free space, stored as 0.
 * A win is any complete row, column, or diagonal where every number
 * has been called (the free center always counts).
 */

export const BINGO_LETTERS = ['B', 'I', 'N', 'G', 'O'] as const;
export const FREE_CELL = 12;
export const TOTAL_BALLS = 75;

export type BingoCard = number[]; // length 25, center 0

/** Inclusive [min, max] number range for a column (0=B .. 4=O). */
export function columnRange(column: number): [number, number] {
  return [column * 15 + 1, column * 15 + 15];
}

export function letterForNumber(n: number): string {
  if (n < 1 || n > TOTAL_BALLS) return '';
  return BINGO_LETTERS[Math.floor((n - 1) / 15)];
}

function shuffled<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Generate a valid random card. `rng` is injectable for tests. */
export function generateCard(rng: () => number = Math.random): BingoCard {
  const card: BingoCard = new Array(25).fill(0);
  for (let col = 0; col < 5; col++) {
    const [lo, hi] = columnRange(col);
    const pool: number[] = [];
    for (let n = lo; n <= hi; n++) pool.push(n);
    const picks = shuffled(pool, rng).slice(0, 5);
    for (let row = 0; row < 5; row++) {
      card[row * 5 + col] = picks[row];
    }
  }
  card[FREE_CELL] = 0;
  return card;
}

export function isValidCard(card: unknown): card is BingoCard {
  if (!Array.isArray(card) || card.length !== 25) return false;
  if (card[FREE_CELL] !== 0) return false;
  const seen = new Set<number>();
  for (let i = 0; i < 25; i++) {
    if (i === FREE_CELL) continue;
    const n = card[i];
    if (!Number.isInteger(n)) return false;
    const [lo, hi] = columnRange(i % 5);
    if (n < lo || n > hi || seen.has(n)) return false;
    seen.add(n);
  }
  return true;
}

/** All 12 winning lines as cell-index arrays (rows, columns, diagonals). */
export const WINNING_LINES: number[][] = [
  // Rows
  [0, 1, 2, 3, 4],
  [5, 6, 7, 8, 9],
  [10, 11, 12, 13, 14],
  [15, 16, 17, 18, 19],
  [20, 21, 22, 23, 24],
  // Columns
  [0, 5, 10, 15, 20],
  [1, 6, 11, 16, 21],
  [2, 7, 12, 17, 22],
  [3, 8, 13, 18, 23],
  [4, 9, 14, 19, 24],
  // Diagonals
  [0, 6, 12, 18, 24],
  [4, 8, 12, 16, 20],
];

function cellCovered(card: BingoCard, index: number, called: Set<number>): boolean {
  return index === FREE_CELL || called.has(card[index]);
}

/** Every complete winning line on this card given the called numbers. */
export function winningLines(card: BingoCard, calledNumbers: Iterable<number>): number[][] {
  const called = new Set(calledNumbers);
  return WINNING_LINES.filter(line => line.every(i => cellCovered(card, i, called)));
}

export function hasBingo(card: BingoCard, calledNumbers: Iterable<number>): boolean {
  return winningLines(card, calledNumbers).length > 0;
}

/**
 * How many numbers the card still needs for its closest line
 * (0 = already a Bingo, 1 = "one away").
 */
export function numbersNeeded(card: BingoCard, calledNumbers: Iterable<number>): number {
  const called = new Set(calledNumbers);
  let best = 5;
  for (const line of WINNING_LINES) {
    const missing = line.filter(i => !cellCovered(card, i, called)).length;
    if (missing < best) best = missing;
  }
  return best;
}

/** Count of card numbers that have been called (excluding free center). */
export function markedCount(card: BingoCard, calledNumbers: Iterable<number>): number {
  const called = new Set(calledNumbers);
  return card.filter((n, i) => i !== FREE_CELL && called.has(n)).length;
}

/** A shuffled deck of all 75 balls, for solo/local calling. */
export function shuffledDeck(rng: () => number = Math.random): number[] {
  return shuffled(
    Array.from({ length: TOTAL_BALLS }, (_, i) => i + 1),
    rng
  );
}

/** Next uncalled ball, or null when all 75 are out. */
export function nextBall(calledNumbers: Iterable<number>, rng: () => number = Math.random): number | null {
  const called = new Set(calledNumbers);
  const remaining: number[] = [];
  for (let n = 1; n <= TOTAL_BALLS; n++) if (!called.has(n)) remaining.push(n);
  if (remaining.length === 0) return null;
  return remaining[Math.floor(rng() * remaining.length)];
}
