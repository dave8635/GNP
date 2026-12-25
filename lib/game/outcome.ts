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
 * The multiplayer Supabase RPC `submit_guess` mirrors this exact logic.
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
