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

import { decideMultiGuessOutcome, targetSeat } from '../lib/game/outcome';

describe('Three-player triangular outcome rule', () => {
  const p = (id: string, guessCount: number, cracked = false) => ({
    id,
    guessCount,
    cracked,
  });

  it('triangle targets rotate A->B, B->C, C->A', () => {
    expect(targetSeat(0, 3)).toBe(1);
    expect(targetSeat(1, 3)).toBe(2);
    expect(targetSeat(2, 3)).toBe(0);
  });

  it('nobody cracked: turn passes in rotation', () => {
    const out = decideMultiGuessOutcome([p('A', 2), p('B', 2), p('C', 1)], 'B');
    expect(out.status).toBe('continue');
    expect(out.nextPlayerId).toBe('C');
  });

  it('A cracks first in a round: B and C each get a final guess', () => {
    // A cracks on guess 6; B and C have only had 5.
    const out = decideMultiGuessOutcome(
      [p('A', 6, true), p('B', 5), p('C', 5)],
      'A'
    );
    expect(out.status).toBe('final_guesses');
    expect(out.finalGuessPlayerIds).toEqual(['B', 'C']);
    expect(out.nextPlayerId).toBe('B');
  });

  it('B cracks: only C gets a final guess (A already had equal count)', () => {
    const out = decideMultiGuessOutcome(
      [p('A', 6), p('B', 6, true), p('C', 5)],
      'B'
    );
    expect(out.status).toBe('final_guesses');
    expect(out.finalGuessPlayerIds).toEqual(['C']);
    expect(out.nextPlayerId).toBe('C');
  });

  it('C cracks at equal counts: game ends immediately, C wins', () => {
    const out = decideMultiGuessOutcome(
      [p('A', 6), p('B', 6), p('C', 6, true)],
      'C'
    );
    expect(out.status).toBe('game_over');
    expect(out.winnerIds).toEqual(['C']);
    expect(out.nextPlayerId).toBeNull();
  });

  it('A cracks, B misses final, C still owed a final guess', () => {
    const out = decideMultiGuessOutcome(
      [p('A', 6, true), p('B', 6), p('C', 5)],
      'B'
    );
    expect(out.status).toBe('final_guesses');
    expect(out.finalGuessPlayerIds).toEqual(['C']);
  });

  it('A and C both crack in 6, B misses: A and C draw', () => {
    const out = decideMultiGuessOutcome(
      [p('A', 6, true), p('B', 6), p('C', 6, true)],
      'C'
    );
    expect(out.status).toBe('game_over');
    expect(out.winnerIds).toEqual(['A', 'C']);
  });

  it('all three crack in the same number of guesses: three-way draw', () => {
    const out = decideMultiGuessOutcome(
      [p('A', 4, true), p('B', 4, true), p('C', 4, true)],
      'C'
    );
    expect(out.status).toBe('game_over');
    expect(out.winnerIds).toEqual(['A', 'B', 'C']);
  });

  it('final guesses both miss: first cracker wins alone', () => {
    const out = decideMultiGuessOutcome(
      [p('A', 6, true), p('B', 6), p('C', 6)],
      'C'
    );
    expect(out.status).toBe('game_over');
    expect(out.winnerIds).toEqual(['A']);
  });

  it('two-player equivalence: first cracker waits, draw on equal crack', () => {
    expect(
      decideMultiGuessOutcome([p('A', 6, true), p('B', 5)], 'A').status
    ).toBe('final_guesses');
    const draw = decideMultiGuessOutcome([p('A', 6, true), p('B', 6, true)], 'B');
    expect(draw.status).toBe('game_over');
    expect(draw.winnerIds).toEqual(['A', 'B']);
  });
  it('five players: A cracks first, B-E all owed final guesses in rotation', () => {
    const out = decideMultiGuessOutcome(
      [p('A', 3, true), p('B', 2), p('C', 2), p('D', 2), p('E', 2)],
      'A'
    );
    expect(out.status).toBe('final_guesses');
    expect(out.finalGuessPlayerIds).toEqual(['B', 'C', 'D', 'E']);
    expect(out.nextPlayerId).toBe('B');
  });

  it('five players: C cracks, only D and E still owed finals', () => {
    const out = decideMultiGuessOutcome(
      [p('A', 3), p('B', 3), p('C', 3, true), p('D', 2), p('E', 2)],
      'C'
    );
    expect(out.finalGuessPlayerIds).toEqual(['D', 'E']);
  });

  it('five players: last seat cracks at equal counts, wins immediately', () => {
    const out = decideMultiGuessOutcome(
      [p('A', 4), p('B', 4), p('C', 4), p('D', 4), p('E', 4, true)],
      'E'
    );
    expect(out.status).toBe('game_over');
    expect(out.winnerIds).toEqual(['E']);
  });

  it('six players: two crackers at fewest guesses draw, others lose', () => {
    const out = decideMultiGuessOutcome(
      [p('A', 5, true), p('B', 5), p('C', 5, true), p('D', 5), p('E', 5), p('F', 5)],
      'F'
    );
    expect(out.status).toBe('game_over');
    expect(out.winnerIds).toEqual(['A', 'C']);
  });
});
