import { describe, it, expect } from 'vitest';
import { calculateScore } from '../lib/game/scoring';
import { isValidSecret, validateGuess } from '../lib/game/validation';

describe('Game Scoring', () => {
  it('calculates completely wrong guess', () => {
    const result = calculateScore('1865', '2790');
    expect(result).toEqual({ number: 0, position: 0 });
  });

  it('calculates four correct digits in wrong positions', () => {
    const result = calculateScore('1865', '5681');
    expect(result).toEqual({ number: 4, position: 0 });
  });

  it('calculates partial match (3 number, 2 position)', () => {
    const result = calculateScore('1865', '1968');
    expect(result).toEqual({ number: 3, position: 2 });
  });

  it('calculates exactly one correct position', () => {
    const result = calculateScore('1865', '1234');
    expect(result).toEqual({ number: 1, position: 1 });
  });

  it('calculates all four correct (win)', () => {
    const result = calculateScore('1865', '1865');
    expect(result).toEqual({ number: 4, position: 4 });
  });

  it('handles leading zero in secret and guess', () => {
    const result = calculateScore('0186', '0168');
    expect(result).toEqual({ number: 4, position: 2 });
  });
});

describe('Game Validation', () => {
  it('validates secret correctly', () => {
    expect(isValidSecret('1865')).toBe(true);
    expect(isValidSecret('0186')).toBe(true);
    expect(isValidSecret('1123')).toBe(false);
    expect(isValidSecret('186')).toBe(false);
    expect(isValidSecret('18652')).toBe(false);
    expect(isValidSecret('abcd')).toBe(false);
  });

  it('validates guess correctly', () => {
    expect(validateGuess('1865')).toEqual({ isValid: true });
    expect(validateGuess('1123').isValid).toBe(false);
    expect(validateGuess('1123').error).toBe('Each digit can only be used once');
    expect(validateGuess('123').isValid).toBe(false);
    expect(validateGuess('123').error).toBe('Must be exactly 4 digits');
    expect(validateGuess('abcd').isValid).toBe(false);
    expect(validateGuess('abcd').error).toBe('Must contain only numbers');
  });
});
