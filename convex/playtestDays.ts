// The playtest report by town day (town-3fb.10): what the town's own log (LogData, aiTown/eventLog.ts)
// says of each character and of the town, for playtestReport.ts. Plain functions on the history's rows.

import type { Doc } from './_generated/dataModel';
import type { LogData } from './aiTown/eventLog';
import { BUYERS } from './aiTown/buyers';
import { DAY_MS } from './aiTown/clock';
import type { Share } from './aiTown/putBy';
import type { End, Side } from './aiTown/trades';

type Row = LogData & { day?: number };
type DayEnded = Row & { kind: 'dayEnded' };

/** One town day, or as much of it as is in the window: `whole` when both its ends are. */
export type TownDay = { day: number; from: number; to: number; whole: boolean; coins?: DayEnded['coins']; overdue?: DayEnded['overdue']; rows: Row[] };

const LOG_KINDS: Record<LogData['kind'], true> = {
  sold: true,
  saleRefused: true,
  traded: true,
  dealt: true,
  offerEnded: true,
  debtMade: true,
  debtPaid: true,
  debtMoved: true,
  debtChange: true,
  jobMoved: true,
  collected: true,
  keptLost: true,
  storePut: true,
  storeTaken: true,
  rented: true,
  bookBought: true,
  bookRead: true,
  boardRead: true,
  putDown: true,
  pickedUp: true,
  loafBaked: true,
  berriesPicked: true,
  fishCaught: true,
  treeFelled: true,
  woodPut: true,
  fishCooked: true,
  fishEaten: true,
  foodMade: true,
  foodEaten: true,
  death: true,
  unwell: true,
  builtUp: true,
  givenUp: true,
  pulledDown: true,
  furniturePlaced: true,
  furnitureTakenUp: true,
  treatBought: true,
  treatShared: true,
  merchantLeft: true,
  dayEnded: true,
  netWorth: true,
};

/**
 * The town days in a window, oldest first. One ends where the log says so (`dayEnded`), so a clock moved or
 * started again by a host makes no mistake of it. The last is left out while nothing says which day it is.
 */
export function townDays(events: Array<Pick<Doc<'gameEvents'>, 'at' | 'kind' | 'data'>>, from: number, to: number): TownDay[] {
  const days: TownDay[] = [];
  let now: { day?: number; from: number; began: boolean; rows: Row[] } = { from, began: false, rows: [] };
  const close = (at: number, ended?: DayEnded) => {
    if (now.day !== undefined) days.push({ day: now.day, from: now.from, to: at, whole: now.began && !!ended, ...(ended ? { coins: ended.coins, ...(ended.overdue ? { overdue: ended.overdue } : {}) } : {}), rows: now.rows });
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

// Of debts, those where they owe, and those where they are owed.
const sides = () => ({ owing: 0, owed: 0 });
type Sides = ReturnType<typeof sides>;

/**
 * What became of one character's debts in a day (town-g8u.6), and of what the town keeps for them; undefined: nothing
 * did. What the morning that ends a chapter leaves unpaid is of the day that begins with it.
 */
function debtsOfDay({ rows, overdue }: TownDay, me: string) {
  const day = { made: sides(), paidOnTime: sides(), paidLate: sides(), overdueAtEnd: sides(), unpaidAtChapterEnd: sides(), paymentsThroughTown: sides(), collected: { times: 0, goods: {} as Counts }, keptSpoiled: {} as Counts };
  let any = false;
  const tally = (counts: Sides, characters: string[]) => {
    const i = characters.indexOf(me);
    if (i < 0) return;
    any = true;
    counts[i === 0 ? 'owing' : 'owed'] += 1;
  };
  for (const r of rows) {
    if (r.kind === 'debtMade') tally(day.made, r.characters);
    else if (r.kind === 'debtPaid' && r.through) tally(day.paymentsThroughTown, r.characters);
    else if (r.kind === 'debtMoved') {
      if (r.state === 'paid') tally(day.paidOnTime, r.characters);
      if (r.state === 'paidLate') tally(day.paidLate, r.characters);
      if (r.state === 'unpaid') tally(day.unpaidAtChapterEnd, r.characters);
    } else if ((r.kind === 'collected' || r.kind === 'keptLost') && r.character === me) {
      any = true;
      if (r.kind === 'collected') day.collected.times += 1;
      add(r.kind === 'collected' ? day.collected.goods : day.keptSpoiled, r.what, r.count);
    }
  }
  for (const { characters } of overdue ?? []) tally(day.overdueAtEnd, characters);
  return any ? day : undefined;
}

/** One character's day: what they earned, and what passed between them and the others. */
export function characterDay(townDay: TownDay, me: string, nameOf: NameOf) {
  const { day, coins, rows } = townDay;
  const atEnd = coins?.find((c) => c.character === me);
  const debts = debtsOfDay(townDay, me);
  const earned: Counts = {};
  const sales = { refused: 0, cutShort: 0 };
  // How their offers ended, and how those made to them did.
  const offersMade: Counts = { count: 0, accepted: 0, declined: 0 };
  const offersReceived: Counts = { count: 0, accepted: 0, declined: 0 };
  const trades: Record<string, { count: number; gave: Counts; got: Counts }> = {};
  const store = { uses: 0, put: {} as Counts, taken: {} as Counts };
  // Paid to the town for the day's use of things, by kind.
  const fees: Counts = {};
  let boardReadings = 0;
  let fishCaught = 0;
  const cookedFish = { cooked: 0, eaten: 0 };
  // The other foods (town-eno.9), by kind.
  const foods = { made: {} as Counts, eaten: {} as Counts };
  // From the visiting merchant (town-3fb.18): what was bought, what it cost, and what was poured or given away.
  const treats = { bought: {} as Counts, coins: 0, shared: {} as Counts };
  let berriesPicked = 0;
  const trees = { felled: 0, wood: 0 };
  const health = { deaths: 0, weak: 0, dying: 0 };
  // Into fires, by the kind of thing they burn in.
  const woodBurned: Counts = {};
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
    else if (r.kind === 'traded' || r.kind === 'dealt') {
      if (r.kind === 'traded') offer(r.characters, 'accepted');
      const mine = r.characters.indexOf(me);
      if (mine < 0) continue;
      const other = (trades[nameOf(r.characters[1 - mine])] ??= { count: 0, gave: {}, got: {} });
      other.count += 1;
      handed(other.gave, mine === 0 ? r.gave : r.got);
      handed(other.got, mine === 0 ? r.got : r.gave);
    } else if (r.kind === 'dayEnded' || r.kind === 'netWorth' || r.kind === 'merchantLeft' || 'debt' in r || 'job' in r || r.character !== me) continue;
    else if (r.kind === 'sold') {
      add(earned, r.what, r.coins);
      if (r.unsold) sales.cutShort += 1;
    } else if (r.kind === 'saleRefused') sales.refused += 1;
    else if (r.kind === 'storePut' || r.kind === 'storeTaken') {
      store.uses += 1;
      add(r.kind === 'storePut' ? store.put : store.taken, r.what, r.count);
    } else if (r.kind === 'rented') add(fees, r.thing, r.coins);
    else if (r.kind === 'treatBought') {
      add(treats.bought, r.what, r.count ?? 1);
      treats.coins += r.coins;
    } else if (r.kind === 'treatShared') add(treats.shared, r.what, 1);
    else if (r.kind === 'boardRead') boardReadings += 1;
    else if (r.kind === 'fishCaught') fishCaught += r.count;
    else if (r.kind === 'fishCooked') cookedFish.cooked += r.count;
    else if (r.kind === 'fishEaten') cookedFish.eaten += r.count;
    else if (r.kind === 'foodMade') add(foods.made, r.what, r.count);
    else if (r.kind === 'foodEaten') add(foods.eaten, r.what, r.count);
    else if (r.kind === 'berriesPicked') berriesPicked += r.count;
    else if (r.kind === 'treeFelled') {
      trees.felled += 1;
      trees.wood += r.count;
    } else if (r.kind === 'woodPut') {
      add(woodBurned, r.thing, r.count);
    } else if (r.kind === 'death') health.deaths += 1;
    else if (r.kind === 'unwell') health[r.state] += r.ms;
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
  const minutes = (ms: number) => Math.round(ms / 6000) / 10;
  return {
    day,
    // At its end; null while it is not over, or for one who had never been in the town.
    coins: atEnd?.coins ?? null,
    // In parts of days too; only of a chapter that is won by them (town-3fb.17).
    ...(atEnd?.goodTime === undefined ? {} : { goodDays: Math.round((atEnd.goodTime / DAY_MS) * 100) / 100 }),
    // The trade they had that day; only where there are trades (town-3fb.21).
    ...(atEnd?.trade ? { trade: atEnd.trade } : {}),
    earned,
    sales,
    offersMade,
    offersReceived,
    trades,
    store,
    boardReadings,
    tookFromOthers,
    loaves,
    // Absent when nothing came of any.
    ...(Object.keys(fees).length ? { fees } : {}),
    ...(fishCaught ? { fishCaught } : {}),
    ...(cookedFish.cooked || cookedFish.eaten ? { cookedFish } : {}),
    ...(Object.keys({ ...foods.made, ...foods.eaten }).length ? { foods } : {}),
    ...(Object.keys({ ...treats.bought, ...treats.shared }).length ? { treats } : {}),
    ...(berriesPicked ? { berriesPicked } : {}),
    ...(trees.felled ? { trees } : {}),
    ...(Object.keys(woodBurned).length ? { woodBurned } : {}),
    // Deaths, and the minutes of game time they were weak and dying (town-0jt.1); of what still goes on, nothing yet.
    ...(Object.values(health).some(Boolean) ? { health: { deaths: health.deaths, weakMinutes: minutes(health.weak), dyingMinutes: minutes(health.dying) } } : {}),
    ...(debts ? { debts } : {}),
  };
}
