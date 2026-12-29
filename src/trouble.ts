// What has gone wrong on this page, kept in the browser, so that a page that broke while nobody looked can still be asked why: in
// the browser's console, `localStorage['town-trouble']`. It is sent nowhere.
import { SERVER_VERSION } from '../convex/contract.ts';

const KEY = 'town-trouble';
const KEPT = 20;

export type Trouble = {
  /** A request the server failed, a part of the page that could not be drawn, or the picture of the town lost or stopped. */
  kind: 'request' | 'drawing' | 'picture';
  what: string;
  version: string;
  first: string;
  last: string;
  times: number;
  /** How long the page had been open at the last of them, in seconds. */
  openFor: number;
};

/** `now` with one more trouble; the same one again is counted, and the latest come last. */
export function withTrouble(now: Trouble[], { kind, what }: Pick<Trouble, 'kind' | 'what'>, at: Date, openFor: number): Trouble[] {
  // The server gives each failure a number of its own, which would make every one a new kind.
  const plain = what.replace(/\[Request ID: \w+\] ?/g, '').slice(0, 600);
  const same = now.find((t) => t.kind === kind && t.what === plain && t.version === SERVER_VERSION);
  const last = at.toISOString();
  return [
    ...now.filter((t) => t !== same),
    { kind, what: plain, version: SERVER_VERSION, first: same?.first ?? last, last, times: (same?.times ?? 0) + 1, openFor: Math.round(openFor) },
  ].slice(-KEPT);
}

export function noteTrouble(kind: Trouble['kind'], what: string) {
  console.warn(`Town page, ${kind}: ${what}`);
  try {
    const now = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Trouble[];
    localStorage.setItem(KEY, JSON.stringify(withTrouble(now, { kind, what }, new Date(), performance.now() / 1000)));
  } catch {
    // A browser that keeps nothing: the console has it.
  }
}
