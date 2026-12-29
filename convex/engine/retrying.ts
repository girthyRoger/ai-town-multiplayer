import { ConvexError } from 'convex/values';
import { sleep } from '../util/sleep';

// How long to wait before each further try of a call the engine makes to the database.
export const RETRY_WAITS = [250, 500, 1000];

/**
 * A call the engine makes to the database, tried again when the server fails on it (town-v4u.11): a busy server
 * can take a query or a save past its one-second limit, and such a call is undone as a whole, so the same call can
 * be made again. What the town itself refuses (a ConvexError: the engine was stopped, or another has taken over)
 * is not tried again.
 */
export async function retrying<T>(what: string, call: () => Promise<T>, waits = RETRY_WAITS): Promise<T> {
  let first: string | undefined;
  for (let i = 0; ; i++) {
    try {
      const value = await call();
      if (first !== undefined) troubles.push({ at: Date.now(), kind: 'retried', what, error: first, tries: i + 1 });
      return value;
    } catch (e) {
      if (e instanceof ConvexError) throw e;
      first ??= errorLine(e);
      if (i >= waits.length) {
        troubles.push({ at: Date.now(), kind: 'gaveUp', what, error: errorLine(e), tries: i + 1 });
        throw e;
      }
      console.warn(`${what} failed (${errorLine(e)}); trying again`);
      await sleep(waits[i]);
    }
  }
}

/** The first line of an error, cut short: what is kept of it in the engine's record. */
export const errorLine = (e: unknown) =>
  String((e as Error)?.message ?? e)
    .split('\n')
    .map((l) => l.replace(/^\[Request ID: [^\]]*\]\s*(Server Error)?/, '').trim())
    .find((l) => l)
    ?.slice(0, 300) ?? 'no message';

// A call that had to be made again, or was given up: kept here until the engine can write it down (`engineLog`,
// aiTown/main.ts), since the moment it happens is the moment the database is slow.
export type Trouble = { at: number; kind: 'retried' | 'gaveUp'; what: string; error: string; tries: number };
export const troubles: Trouble[] = [];
