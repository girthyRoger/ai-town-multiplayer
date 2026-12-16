// Helpers for player sign-in (convex/auth.ts, bead town-3e9), kept free of Convex server imports so
// they can be unit tested.
//
// A CLI signs in like `gh auth login`: it starts a pairing and keeps its secret device code, shows
// the human a short user code, and polls. The human approves on the sign-in page (behind Cloudflare
// Access's email PIN) for one of their characters. The CLI then holds a session: an access token
// for player calls (1 hour) and a refresh token that renews it (rotated on every use, lapses after
// 30 days unused). Only hashes of codes and tokens are stored.

import { hashToken } from './playerToken';

export const ACCESS_TOKEN_TTL = 60 * 60 * 1000;
export const REFRESH_TOKEN_TTL = 30 * 24 * 60 * 60 * 1000;
export const PAIRING_TTL = 10 * 60 * 1000;
export const POLL_INTERVAL_SECONDS = 3;
// A refresh token presented again within this long after it was rotated is taken as two processes
// of the same CLI renewing at once (the caller retries with the newer one it saved), not as theft.
export const REFRESH_RACE_WINDOW = 60 * 1000;
export const MAX_CHARACTERS_PER_PERSON = 3;
// Wrong user codes one person may enter per window before the page refuses for a while.
export const MAX_CODE_ATTEMPTS = 10;
export const CODE_ATTEMPT_WINDOW = 10 * 60 * 1000;
// Live pairings at once, so the public start endpoint cannot fill the database.
export const MAX_PENDING_PAIRINGS = 200;

export const ACCESS_PREFIX = 'tat_';
export const REFRESH_PREFIX = 'trt_';
export const DEVICE_PREFIX = 'tdc_';

// No vowels (no words), no look-alikes (0/O, 1/I/L, 5/S, 2/Z, 8/B).
export const USER_CODE_ALPHABET = 'CDFGHJKMNPQRTVWXY34679';
export const USER_CODE_LENGTH = 8;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Only call these where randomness is real (an action or HTTP action): Convex seeds randomness
// deterministically inside queries and mutations.
export function randomSecret(prefix: string): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return prefix + toHex(bytes);
}

export function randomUserCode(): string {
  const out: string[] = [];
  const n = USER_CODE_ALPHABET.length;
  // Rejection sampling keeps every letter equally likely.
  const limit = 256 - (256 % n);
  while (out.length < USER_CODE_LENGTH) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < limit && out.length < USER_CODE_LENGTH) out.push(USER_CODE_ALPHABET[b % n]);
    }
  }
  return out.join('');
}

// "kxwt-4fpr", "KXWT 4FPR" -> "KXWT4FPR"; null if it cannot be a user code.
export function normalizeUserCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  if (code.length !== USER_CODE_LENGTH) return null;
  for (const ch of code) if (!USER_CODE_ALPHABET.includes(ch)) return null;
  return code;
}

export const displayUserCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

export const hashSecret = hashToken;

// A plausible email address, lower-cased; null if not one. Cloudflare Access decides who really
// owns it (the PIN goes to that inbox).
export function normalizeEmail(input: string): string | null {
  const email = input.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@<>"'`,;]+@[^\s@<>"'`,;]+\.[^\s@<>"'`,;]+$/.test(email)) return null;
  return email;
}

// HOST_EMAILS: the deployment's comma-separated host addresses (set with `npx convex env set`).
export function hostEmails(env: string | undefined): string[] {
  return (env ?? '')
    .split(',')
    .map((e) => normalizeEmail(e))
    .filter((e): e is string => !!e);
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
