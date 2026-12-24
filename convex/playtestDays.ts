// The playtest report by town day (town-3fb.10): what the town's own log (LogData, aiTown/eventLog.ts)
// says of each character and of the town, for playtestReport.ts. Plain functions on the history's rows.

import type { Doc } from './_generated/dataModel';
import type { LogData } from './aiTown/eventLog';
import { BUYERS } from './aiTown/buyers';
import type { Share } from './aiTown/putBy';
import type { End, Side } from './aiTown/trades';

type Row = LogData & { day?: number };
type DayEnded = Row & { kind: 'dayEnded' };

/** One town day, or as much of it as is in the window: `whole` when both its ends are. */
export type TownDay = { day: number; from: number; to: number; whole: boolean; coins?: DayEnded['coins']; rows: Row[] };

const LOG_KINDS: Record<LogData['kind'], true> = {
  sold: true,
  saleRefused: true,
  traded: true,
  offerEnded: true,
  debtMade: true,
  debtPaid: true,
  debtMoved: true,
  collected: true,
  keptLost: true,
  storePut: true,
  storeTaken: true,
  boardRead: true,
  putDown: true,
  pickedUp: true,
  loafBaked: true,
  dayEnded: true,
};

/**
 * The town days in a window, oldest first. One ends where the log says so (`dayEnded`), so a clock moved or
 * started again by a host makes no mistake of it. The last is left out while nothing says which day it is.
 */
export function townDays(events: Array<Pick<Doc<'gameEvents'>, 'at' | 'kind' | 'data'>>, from: number, to: number): TownDay[] {
  const days: TownDay[] = [];
  let now: { day?: number; from: number; began: boolean; rows: Row[] } = { from, began: false, rows: [] };
  const close = (at: number, ended?: DayEnded) => {
    if (now.day !== undefined) days.push({ day: now.day, from: now.from, to: at, whole: now.began && !!ended, ...(ended ? { coins: ended.coins } : {}), rows: now.rows });
  };
  for (const { at, kind, data } of events) {
    if (!Object.hasOwn(LOG_KINDS, kind)) continue;
    const row = data as Row;
    now.day ??= row.day;
    if (row.kind === 'dayEnded') {
      close(at, row);
      now = { day: row.next, from: at, began: true, rows: [] };
    } else now.rows.push(row);
  }
  close(to);
  return days;
}

/** For each good a buyer buys: how many it bought, and the share of the day gone when it wanted no more, or null. */
export const limitsReached = ({ rows }: TownDay) =>
  Object.entries(BUYERS).flatMap(([buyer, { buys }]) =>
    Object.keys(buys).map((good) => {
      const sales = rows.flatMap((r) => (r.kind === 'sold' && r.buyer === buyer && r.what === good ? [r] : []));
      return { buyer, good, bought: sales.reduce((n, s) => n + s.count, 0), reached: sales.find((s) => s.left === 0)?.gone ?? null };
    }),
  );

type Counts = Record<string, number>;
const add = (counts: Counts, key: string, n: number) => void (counts[key] = (counts[key] ?? 0) + n);
type NameOf = (character: string | undefined) => string;

/** One character's day: what they earned, and what passed between them and the others. */
export function characterDay({ day, coins, rows }: TownDay, me: string, nameOf: NameOf) {
  const earned: Counts = {};
  const sales = { refused: 0, cutShort: 0 };
  // How their offers ended, and how those made to them did.
  const offersMade: Counts = { count: 0, accepted: 0, declined: 0 };
  const offersReceived: Counts = { count: 0, accepted: 0, declined: 0 };
  const trades: Record<string, { count: number; gave: Counts; got: Counts }> = {};
  const store = { uses: 0, put: {} as Counts, taken: {} as Counts };
  let boardReadings = 0;
  const tookFromOthers = { stacks: 0, from: {} as Record<string, Counts> };
  const loaves = { baked: 0, fromOthersFlour: 0, flourOf: {} as Counts };
  const ofOthers = (shares: Share[]) => shares.filter((s) => s.character !== undefined && s.character !== me);

  const offer = (characters: string[], how: End['how']) => {
    for (const [i, offers] of [offersMade, offersReceived].entries()) {
      if (characters[i] !== me) continue;
      add(offers, 'count', 1);
      add(offers, how, 1);
    }
  };
  const handed = (counts: Counts, side: Side) => side.forEach((item) => add(counts, item.what, item.count));

  for (const r of rows) {
    if (r.kind === 'offerEnded') offer(r.characters, r.end.how);
    else if (r.kind === 'traded') {
      offer(r.characters, 'accepted');
      const mine = r.characters.indexOf(me);
      if (mine < 0) continue;
      const other = (trades[nameOf(r.characters[1 - mine])] ??= { count: 0, gave: {}, got: {} });
      other.count += 1;
      handed(other.gave, mine === 0 ? r.gave : r.got);
      handed(other.got, mine === 0 ? r.got : r.gave);
    } else if (r.kind === 'dayEnded' || 'debt' in r || r.character !== me) continue;
    else if (r.kind === 'sold') {
      add(earned, r.what, r.coins);
      if (r.unsold) sales.cutShort += 1;
    } else if (r.kind === 'saleRefused') sales.refused += 1;
    else if (r.kind === 'storePut' || r.kind === 'storeTaken') {
      store.uses += 1;
      add(r.kind === 'storePut' ? store.put : store.taken, r.what, r.count);
    } else if (r.kind === 'boardRead') boardReadings += 1;
    else if (r.kind === 'pickedUp') {
      const others = ofOthers(r.from);
      if (others.length) tookFromOthers.stacks += 1;
      for (const s of others) add((tookFromOthers.from[nameOf(s.character)] ??= {}), r.what, s.count);
    } else if (r.kind === 'loafBaked') {
      loaves.baked += r.count;
      for (const s of ofOthers(r.flour)) {
        loaves.fromOthersFlour += s.count;
        add(loaves.flourOf, nameOf(s.character), s.count);
      }
    }
  }
  return {
    day,
    // At its end; null while it is not over, or for one who had never been in the town.
    coins: coins?.find((c) => c.character === me)?.coins ?? null,
    earned,
    sales,
    offersMade,
    offersReceived,
    trades,
    store,
    boardReadings,
    tookFromOthers,
    loaves,
  };
}
