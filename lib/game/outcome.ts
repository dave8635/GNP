/**
 * Equal-guesses outcome rule for GNP.
 *
 * Players alternate guesses, so the player who guesses first in a round can
 * crack the code having taken one more guess than their opponent. The game
 * does not end there: the opponent gets one final, equalizing guess.
 *  - Final guess cracks the code  -> draw (same number of guesses).
 *  - Final guess misses           -> the first cracker wins.
 * If the second player cracks the code when both have already taken the
 * same number of guesses, they win immediately — the first player already
 * had their equal chance and missed.
 *
 * The multiplayer Supabase RPC `submit_guess` mirrors this exact logic,
 * generalized to any number of players in rotation (see
 * decideMultiGuessOutcome below).
 */
export type GuessOutcome =
  | 'continue' // nobody has cracked it yet; turn switches
  | 'final_guess' // guesser cracked it first with more guesses; opponent gets one equalizing guess
  | 'guesser_wins'
  | 'opponent_wins' // guesser missed their equalizing guess; earlier cracker wins
  | 'draw';

export interface GuessOutcomeInput {
  /** Did the guess that was just made crack the code (position score 4)? */
  guesserCracked: boolean;
  /** Guesser's total guess count, including the guess just made. */
  guesserCount: number;
  /** Opponent's total guess count so far. */
  opponentCount: number;
  /** Had the opponent already cracked the code on an earlier guess? */
  opponentAlreadyCracked: boolean;
}

export function decideGuessOutcome({
  guesserCracked,
  guesserCount,
  opponentCount,
  opponentAlreadyCracked,
}: GuessOutcomeInput): GuessOutcome {
  if (guesserCracked) {
    if (opponentAlreadyCracked) return 'draw';
    if (guesserCount > opponentCount) return 'final_guess';
    return 'guesser_wins';
  }
  if (opponentAlreadyCracked) return 'opponent_wins';
  return 'continue';
}

// --- Multiplayer rotation mode -------------------------------------------
//
// Join order defines seats A, B, C, D... Each player guesses the next
// player's secret and the last guesses the first, in sequential rotation.
// The creator chooses how many players (2-20); there is no preset cap. The equal-guesses rule
// generalizes: once someone cracks their target, every player who has
// taken fewer guesses than the cracker gets an equalizing final guess in
// rotation. When guess counts are equal, the cracker(s) with the fewest
// guesses win; more than one cracker at that count is a draw.

export const MIN_PLAYERS = 2;
/** Generous sanity cap chosen by the creator-facing UI/DB, not a preset mode limit. */
export const MAX_PLAYERS = 20;

/** Seat label A, B, C... for join-order seats. */
export function seatLabel(seat: number): string {
  return String.fromCharCode(65 + seat);
}

/** Seat index of the player whose secret `seat` is guessing. */
export function targetSeat(seat: number, playerCount: number): number {
  return (seat + 1) % playerCount;
}

export interface MultiPlayerState {
  id: string;
  /** Total guesses taken, including any guess just made. */
  guessCount: number;
  /** Has this player cracked their target's code? */
  cracked: boolean;
}

export interface MultiGuessOutcome {
  status: 'continue' | 'final_guesses' | 'game_over';
  /** Whose turn is next; null when the game is over. */
  nextPlayerId: string | null;
  /** Players still owed an equalizing final guess, in turn order. */
  finalGuessPlayerIds: string[];
  /** Winners when status is 'game_over' (more than one = draw). */
  winnerIds: string[];
}

/**
 * Decide the state after a guess, given every player in rotation order
 * (seat order) with their post-guess counts, and who just guessed.
 * Works for 2 players too, matching decideGuessOutcome.
 */
export function decideMultiGuessOutcome(
  playersInRotation: MultiPlayerState[],
  guesserId: string
): MultiGuessOutcome {
  const n = playersInRotation.length;
  const guesserIndex = playersInRotation.findIndex(p => p.id === guesserId);
  const nextInRotation = (fromIndex: number) =>
    playersInRotation[(fromIndex + 1) % n].id;

  const crackers = playersInRotation.filter(p => p.cracked);
  if (crackers.length === 0) {
    return {
      status: 'continue',
      nextPlayerId: nextInRotation(guesserIndex),
      finalGuessPlayerIds: [],
      winnerIds: [],
    };
  }

  // The fewest guesses any cracker needed sets the count everyone must
  // reach before the game can end.
  const targetCount = Math.min(...crackers.map(p => p.guessCount));

  // Players still owed an equalizing guess, in rotation order starting
  // after the player who just guessed.
  const finalGuessPlayerIds: string[] = [];
  for (let step = 1; step < n; step++) {
    const player = playersInRotation[(guesserIndex + step) % n];
    if (player.guessCount < targetCount) finalGuessPlayerIds.push(player.id);
  }

  if (finalGuessPlayerIds.length > 0) {
    return {
      status: 'final_guesses',
      nextPlayerId: finalGuessPlayerIds[0],
      finalGuessPlayerIds,
      winnerIds: [],
    };
  }

  return {
    status: 'game_over',
    nextPlayerId: null,
    finalGuessPlayerIds: [],
    winnerIds: crackers
      .filter(p => p.guessCount === targetCount)
      .map(p => p.id),
  };
}
