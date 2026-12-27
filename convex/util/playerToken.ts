import { isReserved } from '../aiTown/reservedNames';

// Helpers for the token-authenticated player API in `convex/town.ts`.
// Kept free of Convex server imports so they can be unit tested.

export const TOKEN_PREFIX = 'tok_';
export const TOKEN_BYTES = 32;
// A real token is "tok_" + 64 hex chars; anything much longer is rejected
// without hashing it.
export const MAX_TOKEN_LENGTH = 256;

export const MAX_NAME_LENGTH = 24;
export const MAX_PERSONA_LENGTH = 1000;
export const MAX_MESSAGE_LENGTH = 1000;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Only call this where randomness is real (an action): Convex seeds randomness
// deterministically inside queries and mutations.
export function generateToken(): string {
  const bytes = new Uint8Array(TOKEN_BYTES);
  crypto.getRandomValues(bytes);
  return TOKEN_PREFIX + toHex(bytes);
}

// Hex-encoded SHA-256 of the token. This is what we store and look up by.
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return toHex(new Uint8Array(digest));
}

// Returns an error message, or null if the name is acceptable.
export function validatePlayerName(name: string): string | null {
  if (name.length < 1 || name.length > MAX_NAME_LENGTH) {
    return `Name must be 1-${MAX_NAME_LENGTH} characters`;
  }
  if (!/^[A-Za-z0-9 _-]+$/.test(name)) {
    return 'Name may only contain letters, digits, spaces, "_" and "-"';
  }
  // What the server words tells commands as "town quit", names beside them, and a CLI makes its hints of those (town-b4k).
  if (/^town( |$)/i.test(name)) return 'Name must not be "town" or begin with "town ", as a command does';
  // And after a command, what begins so is an option of it.
  if (name.startsWith('-')) return 'Name must not begin with "-", as an option of a command does';
  if (name.trim() !== name || name.trim().length === 0) {
    return 'Name must not start or end with a space';
  }
  if (isReserved(name)) return `Name must not be "${name}", which is what the town itself calls someone or something`;
  return null;
}

export function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
