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
  for (let i = 0; ; i++) {
    try {
      return await call();
    } catch (e) {
      if (e instanceof ConvexError || i >= waits.length) throw e;
      console.warn(`${what} failed (${(e as Error).message?.split('\n')[0]}); trying again`);
      await sleep(waits[i]);
    }
  }
}
