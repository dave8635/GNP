import { describe, it, expect } from 'vitest';
import { decideGuessOutcome } from '../lib/game/outcome';

describe('Equal-guesses outcome rule', () => {
  it('first player cracks with more guesses: opponent gets a final guess', () => {
    // Dawit cracks on his 6th guess, friend has only had 5.
    expect(
      decideGuessOutcome({
        guesserCracked: true,
        guesserCount: 6,
        opponentCount: 5,
        opponentAlreadyCracked: false,
      })
    ).toBe('final_guess');
  });

  it('final equalizing guess cracks the code: draw', () => {
    // Friend cracks it on his 6th guess too.
    expect(
      decideGuessOutcome({
        guesserCracked: true,
        guesserCount: 6,
        opponentCount: 6,
        opponentAlreadyCracked: true,
      })
    ).toBe('draw');
  });

  it('final equalizing guess misses: first cracker wins', () => {
    expect(
      decideGuessOutcome({
        guesserCracked: false,
        guesserCount: 6,
        opponentCount: 6,
        opponentAlreadyCracked: true,
      })
    ).toBe('opponent_wins');
  });

  it('second player cracks at equal guess counts: immediate win', () => {
    // Both have had 6 guesses; the first player already missed their 6th.
    expect(
      decideGuessOutcome({
        guesserCracked: true,
        guesserCount: 6,
        opponentCount: 6,
        opponentAlreadyCracked: false,
      })
    ).toBe('guesser_wins');
  });

  it('normal miss with nobody cracked: game continues', () => {
    expect(
      decideGuessOutcome({
        guesserCracked: false,
        guesserCount: 3,
        opponentCount: 2,
        opponentAlreadyCracked: false,
      })
    ).toBe('continue');
    expect(
      decideGuessOutcome({
        guesserCracked: false,
        guesserCount: 3,
        opponentCount: 3,
        opponentAlreadyCracked: false,
      })
    ).toBe('continue');
  });

  it('very first guess cracks the code: opponent still gets one guess', () => {
    expect(
      decideGuessOutcome({
        guesserCracked: true,
        guesserCount: 1,
        opponentCount: 0,
        opponentAlreadyCracked: false,
      })
    ).toBe('final_guess');
  });
});
