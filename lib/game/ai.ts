export function generateSecret(): string {
  const digits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  for (let i = digits.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [digits[i], digits[j]] = [digits[j], digits[i]];
  }
  return digits.slice(0, 4).join('');
}

export function calculateClues(guess: string, secret: string): { numberScore: number, positionScore: number } {
  let numberScore = 0;
  let positionScore = 0;
  
  for (let i = 0; i < 4; i++) {
    if (guess[i] === secret[i]) {
      positionScore++;
      numberScore++;
    } else if (secret.includes(guess[i])) {
      numberScore++;
    }
  }
  return { numberScore, positionScore };
}

// Generate all possible 4 unique digit combinations
let _allCombinations: string[] | null = null;
function getAllCombinations() {
  if (_allCombinations) return _allCombinations;
  const digits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const res: string[] = [];
  
  for (let i = 0; i < 10; i++) {
    for (let j = 0; j < 10; j++) {
      if (j === i) continue;
      for (let k = 0; k < 10; k++) {
        if (k === i || k === j) continue;
        for (let l = 0; l < 10; l++) {
          if (l === i || l === j || l === k) continue;
          res.push(`${digits[i]}${digits[j]}${digits[k]}${digits[l]}`);
        }
      }
    }
  }
  _allCombinations = res;
  return res;
}

export interface GuessRecord {
  guess: string;
  numberScore: number;
  positionScore: number;
}

export function generateGuess(
  previousGuesses: GuessRecord[],
  difficulty: 'easy' | 'hard' = 'hard'
): string {
  const allCombos = getAllCombinations();
  
  if (difficulty === 'easy' || previousGuesses.length === 0) {
    // Just pick a random one that hasn't been guessed
    const guessedSet = new Set(previousGuesses.map(g => g.guess));
    const available = allCombos.filter(c => !guessedSet.has(c));
    return available[Math.floor(Math.random() * available.length)];
  }
  
  // Hard mode: filter combinations based on previous clues
  let possible = allCombos;
  for (const prev of previousGuesses) {
    possible = possible.filter(combo => {
      const clues = calculateClues(prev.guess, combo);
      return clues.numberScore === prev.numberScore && clues.positionScore === prev.positionScore;
    });
  }
  
  if (possible.length > 0) {
    return possible[Math.floor(Math.random() * possible.length)];
  }
  
  // Fallback if filtering is empty (e.g. invalid state)
  const guessedSet = new Set(previousGuesses.map(g => g.guess));
  const available = allCombos.filter(c => !guessedSet.has(c));
  return available.length > 0 ? available[Math.floor(Math.random() * available.length)] : generateSecret();
}
