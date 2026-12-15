import { randomInt } from 'crypto';

// No look-alike characters (0/O, 1/l/I): the password is read from an email and retyped.
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '!@#$%&*?';
const ALL = UPPER + LOWER + DIGITS + SYMBOLS;

const pick = (chars: string): string => chars[randomInt(chars.length)];

/** Mot de passe temporaire aléatoire (CSPRNG) : au moins une majuscule, une minuscule, un chiffre, un symbole. */
export function generateTemporaryPassword(length = 12): string {
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS), pick(SYMBOLS)];
  while (chars.length < length) chars.push(pick(ALL));
  // Fisher-Yates : les 4 caractères imposés ne restent pas en tête.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
