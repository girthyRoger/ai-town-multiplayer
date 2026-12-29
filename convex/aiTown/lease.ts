// How long a listener's hold lasts unless it is renewed (town-c3a). In a file of its own so that
// convex/news.ts can use it without loading the event log.
export const LISTENER_LEASE = 6_000;

type Lease = {
  _id: any;
  listener: string;
  follow: boolean;
  expires: number;
  delivered: number;
  paused?: { listener: string; since: number; seen: number };
};
type Db = { patch: (id: any, fields: object) => Promise<unknown>; insert: (table: any, doc: any) => Promise<unknown> };

/**
 * What a listener's `listen` with `renew` or `done` does to its own hold when it has nothing to read (eventLog.ts,
 * `listen`), for a CLI that says so with a small call instead (news.ts, town-v4u.13). `after`: the last event it has
 * shown. `done`: it lets go, and a watch that stepped aside for it has delivery back; `timedOut`: it gave up waiting
 * without a wake, which is logged. Answers false for a hold that is not this listener's: it asks `listen` then.
 * game.test.ts holds the two together.
 */
export async function keepOrLetGo(
  db: Db,
  lease: Lease | null,
  at: { worldId: any; player: string },
  args: { listener: string; after?: number; done?: boolean; timedOut?: boolean },
  now: number,
): Promise<boolean> {
  if (!lease) return false;
  if (lease.listener !== args.listener) {
    // A watch that stepped aside says it is still there.
    if (!args.done && lease.paused?.listener === args.listener) {
      if (now - lease.paused.seen > LISTENER_LEASE / 2) await db.patch(lease._id, { paused: { ...lease.paused, seen: now } });
      return true;
    }
    return false;
  }
  const delivered = Math.max(args.after ?? 0, lease.delivered);
  if (args.done) {
    const { paused } = lease;
    const handBack = !lease.follow && paused && paused.seen > now - LISTENER_LEASE;
    await db.patch(
      lease._id,
      handBack
        ? { listener: paused.listener, follow: true, since: paused.since, expires: now + LISTENER_LEASE, delivered, pausable: true, paused: undefined }
        : { expires: 0, delivered },
    );
    if (args.timedOut) await db.insert('wakeLog', { worldId: at.worldId, player: at.player, kind: 'timeout', at: now, reasons: [], events: 0, size: 0 });
    return true;
  }
  if (lease.expires === 0) return false;
  if (delivered !== lease.delivered || lease.expires - now < LISTENER_LEASE / 2) await db.patch(lease._id, { expires: now + LISTENER_LEASE, delivered });
  return true;
}
