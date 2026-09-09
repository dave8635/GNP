export function calculateScore(secret: string, guess: string): { number: number; position: number } {
  let numberScore = 0;
  let positionScore = 0;

  for (let i = 0; i < 4; i++) {
    const guessChar = guess[i];
    if (secret[i] === guessChar) {
      positionScore++;
      numberScore++;
    } else if (secret.includes(guessChar)) {
      numberScore++;
    }
  }

  return { number: numberScore, position: positionScore };
}
