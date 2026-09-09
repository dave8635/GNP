export function isValidSecret(secret: string): boolean {
  if (!/^\d{4}$/.test(secret)) {
    return false;
  }
  const uniqueChars = new Set(secret.split(''));
  return uniqueChars.size === 4;
}

export function validateGuess(guess: string): { isValid: boolean; error?: string } {
  if (guess.length !== 4) {
    return { isValid: false, error: 'Must be exactly 4 digits' };
  }
  if (!/^\d{4}$/.test(guess)) {
    return { isValid: false, error: 'Must contain only numbers' };
  }
  const uniqueChars = new Set(guess.split(''));
  if (uniqueChars.size !== 4) {
    return { isValid: false, error: 'Each digit can only be used once' };
  }
  return { isValid: true };
}
