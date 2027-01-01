// Debts (epic town-g8u): what one character owes another by a day of the chapter, written down by the town as
// they agree to a trade with a side owed. The town records, and collects nothing.
//
// They are kept in the world, by character, so a debt stands while either of the two is away; the next chapter
// starts with none. What one is is in debt.ts, and how it is said in debtWords.ts.
//
// The rules here work on plain data, as in buyers.ts, so the engine and the player API decide in the same way.

import { v } from 'convex/values';
import { chapterId, dayOf } from './chapter';
import type { Actor } from './actor';
import { placesFor, setBelt, takeTool } from './belt';
import { Town, command, NoHands, handsOf } from './command';
import { BoardDebt, CantPay, Debt, DebtChange, DebtState, debtStateValidator } from './debt';
import { debtText } from './debtWords';
import type { Game } from './game';
import { nextNumber } from './jobs';
import { tellNews } from './happenings';
import { atBoard, keepCoins, keepGoods } from './kept';
import { helpless } from './rest';
import { armsHold } from './body';
import { Carrying, freshness, together } from './stacks';
import { countOf, leastWorn } from './tally';
import type { Takings, TookIn } from './takings';
import { isTool } from './tools';
import { worstWord } from './wear';
import { COINS, Offer, handsReach } from './trades';

/** The day of the chapter running; undefined: none is. */
export function chapterToday({ chapterNow, clock }: Pick<Town['world'], 'chapterNow' | 'clock'>): { day: number; days: number } | undefined {
  return chapterNow.state === 'running' ? dayOf(chapterNow, clock) : undefined;
}

export type DebtHappened =
  | { what: 'debtMade'; debt: Debt }
  // `debt`: as it is now; `day`: of the chapter; `otherwise`: whether the one who paid was answered otherwise than it went.
  | { what: 'debtPaid'; debt: Debt; count: number; day: number; through: boolean; otherwise: boolean }
  // It has become what `debt` is now, from `was`.
  | { what: 'debtMoved'; debt: Debt; was: DebtState }
  // One of its two, `by`, did this about a change to it (terms.ts); `was`: as it was before.
  | { what: 'debtChange'; how: DebtChange; debt: Debt; was: Debt; by: DebtSide };
export type DebtSide = NonNullable<Debt['change']>['from'];

// Every legal move of a debt, by what it is now. The last four states are final. Overdue, it is outstanding again once the two agree on a later day.
const MOVES: Record<DebtState, readonly DebtState[]> = { outstanding: ['overdue', 'paid', 'unpaid', 'letGo'], overdue: ['outstanding', 'paidLate', 'unpaid', 'letGo'], paid: [], paidLate: [], unpaid: [], letGo: [] };
/** Whether anything can still be paid on it. */
export const isOpen = (debt: Debt) => MOVES[debt.state].length > 0;

export const keep = (world: Town['world'], debt: Debt) => void (world.debts = world.debts.map((d) => (d.number === debt.number ? debt : d)));

/** A debt becomes `state`: the only way it does. Nothing can be changed any more on one that is over. */
export function move(world: Town['world'], debt: Debt, state: DebtState): { what: 'debtMoved'; debt: Debt; was: DebtState } {
  if (!MOVES[debt.state].includes(state)) throw new Error(`Debt ${debt.number} can't become ${state}: ${debt.state}`);
  const { change, ...rest } = debt;
  const now: Debt = { ...rest, state, ...(change && isOpen({ ...debt, state }) ? { change } : {}) };
  keep(world, now);
  return { what: 'debtMoved', debt: now, was: debt.state };
}

/** An offer is agreed to: each side of it that is owed is written down. */
export function writeDown(town: Pick<Town, 'world' | 'playerOf' | 'nameOf'>, { id, from, to, give, want }: Offer): DebtHappened[] {
  const { world } = town;
  const today = chapterToday(world)!;
  const party = (playerId: string) => ({ character: town.playerOf(playerId)!.human!, name: town.nameOf(playerId) });
  const made = [
    [from, to, give] as const,
    [to, from, want] as const,
  ].flatMap(([owes, owed, side]) =>
    side.flatMap(({ what, count, when }) => (when === 'now' ? [] : [{ owes: party(owes), owed: party(owed), what, count, left: count, by: when.by, made: today.day, offer: id, state: 'outstanding' as const }])),
  );
  return made.map((terms) => {
    const debt: Debt = { number: nextNumber(world), ...terms };
    world.debts = [...world.debts, debt];
    return { what: 'debtMade', debt };
  });
}

/** The debts that are overdue, each by its number and its two, who owes first: for the town's own log. */
export type Overdue = Array<{ debt: number; characters: string[] }>;
export const overdueNow = (debts: Debt[]): Overdue =>
  debts.filter((d) => d.state === 'overdue').map((d) => ({ debt: d.number, characters: [d.owes.character, d.owed.character] }));

/** Another day of the chapter: what was due before `today`, and is not paid, is overdue. */
export const dayComes = (world: Town['world'], today: number): DebtHappened[] =>
  world.debts.filter((d) => d.state === 'outstanding' && d.by !== undefined && d.by < today).map((d) => move(world, d, 'overdue'));

/** The chapter has ended: what is not paid by then is unpaid at its end, whether its day has passed or not. */
export const leftUnpaid = (world: Town['world']): DebtHappened[] => world.debts.filter(isOpen).map((d) => move(world, d, 'unpaid'));

/** What has no day after what has one. */
const byDay = (a: Debt, b: Debt) => (a.by ?? 1e9) - (b.by ?? 1e9);
/**
 * What a character owes and is owed, for their own `look`: the soonest day first. Once the chapter has ended, until
 * another starts, what was left unpaid.
 */
export function debtsView(world: Pick<Town['world'], 'debts' | 'chapterNow' | 'clock'>, character: string | undefined) {
  const today = chapterToday(world);
  return world.debts
    .filter((d) => isOpen(d) || d.state === 'unpaid')
    .filter((d) => d.owes.character === character || d.owed.character === character)
    .sort((a, b) => byDay(a, b) || a.number - b.number)
    .map((d) => {
      const mine = d.owes.character === character;
      const { number, what, count, left, by, made, state, change } = d;
      const asked = change && { mine: (change.from === 'owes') === mine, left: change.left, ...(change.by === undefined ? {} : { by: change.by }) };
      return { number, mine, with: { name: (mine ? d.owed : d.owes).name }, what, count, left, ...(by === undefined ? {} : { by }), made, state, ...(asked ? { change: asked } : {}), text: debtText(d, character!, today?.day) };
    });
}

/**
 * The chapter's debts as the board has them (town-g8u.5): first what is still owed, or was as the chapter ended, the
 * soonest day first, so that what is longest overdue is at the top; then what is paid, the latest first.
 */
export function debtsUp(debts: Debt[]): BoardDebt[] {
  const closed = ({ state }: Pick<Debt, 'state'>) => (state === 'paid' || state === 'paidLate' || state === 'letGo' ? 1 : 0);
  // What is owed for a job is told with it (jobs.ts).
  return debts
    .flatMap(({ by, forJob, ...d }) => (by === undefined || forJob ? [] : [{ ...d, by }]))
    .sort((a, b) => closed(a) - closed(b) || (closed(a) ? (b.paidOn ?? 0) - (a.paidOn ?? 0) || b.number - a.number : a.by - b.by || a.number - b.number))
    .map(({ number, owes, owed, what, count, left, by, state, paidOn }) => ({ number, owes: owes.name, owed: owed.name, what, count, left, by, state, ...(paidOn === undefined ? {} : { paidOn }) }));
}

/** A character has been deleted (town-gko.5): what they have on the board comes down, and their debts and jobs stay on the record under the name they had, and go on as others do. */
export const partyGone = (world: Town['world'], character: string) => {
  const left = <P extends Debt['owes']>(party: P): P => (party.character === character ? { ...party, gone: true } : party);
  world.debts = world.debts.map((d) => ({ ...d, owes: left(d.owes), owed: left(d.owed) }));
  world.posts = world.posts.map((p) => (p.hirer.character === character && p.state === 'up' ? { ...p, state: 'cancelled' } : p));
  world.jobs = world.jobs.map((j) => ({ ...j, hirer: left(j.hirer), worker: left(j.worker) }));
};

// ---------------------------------------------------------------------------
// Paying: into the other's hands (town-g8u.2), or next to the board through the town (town-g8u.3)
// ---------------------------------------------------------------------------

/** The numbers of the debts one character owes another on which anything is still owed; `to` absent: to anyone. */
export const owing = (debts: Debt[], character: string | undefined, to?: string) =>
  debts.filter((d) => isOpen(d) && d.owes.character === character && (to === undefined || d.owed.character === to)).map((d) => d.number);

/** Whether someone's arms can take so many of a kind more; or, of tools, their belt and their arms. */
const canTake = (who: Actor, kind: string, count: number) =>
  isTool(kind) ? count <= placesFor(who) : (!who.carrying || who.carrying.kind === kind) && (who.carrying?.count ?? 0) + count <= armsHold(who, kind);

/** What someone has at hand of what they owe: in their arms, and, of tools, on their belt, the least worn first. */
const atHand = ({ carrying, belt = [] }: Actor, kind: string): Carrying[] => leastWorn([...(carrying ? [carrying] : []), ...(isTool(kind) ? belt : [])].filter((g) => g.kind === kind));

// `through`: the town, as the other is not there to take it.
type PayPlan = { ok: true; debt: Debt; count: number; through: boolean } | { ok: false; reason: NoHands } | ({ ok: false; debt?: Debt } & CantPay);

/** What paying `count` of a debt, or all that is still owed on it, would do. `chapter`: whose debt it is, by its id. */
export function planPay(town: Town, { playerId, chapter, debt: number, count }: { playerId: string; chapter: number; debt: number; count?: number }): PayPlan {
  const hands = handsOf(town, playerId);
  if (!hands.ok) return hands;
  const { who } = hands;
  const { debts, chapterNow } = town.world;
  const debt = chapterNow.state !== 'none' && chapterNow.id === chapter ? debts.find((d) => d.number === number) : undefined;
  if (!debt) return { ok: false, reason: 'noDebt' };
  const cant = (why: CantPay): PayPlan => ({ ok: false, debt, ...why });
  if (debt.owes.character !== who.human) return cant({ reason: debt.owed.character === who.human ? 'owedToYou' : 'notYours' });
  if (debt.state === 'unpaid') return cant({ reason: 'unpaid' });
  if (!isOpen(debt)) return cant({ reason: 'settled' });
  const { what, left } = debt;
  const pays = count ?? left;
  if (pays > left) return cant({ reason: 'tooMany' });
  const { carrying, coins = 0 } = who;
  const has = atHand(who, what);
  if (what === COINS ? coins < pays : countOf(has, what) < pays) {
    const holding = isTool(what) ? { kind: what, count: countOf(has, what) } : carrying && { kind: carrying.kind, count: carrying.count };
    return cant({ reason: 'lacks', ...(what === COINS ? { coins } : holding?.count ? { holding } : {}) });
  }
  if (what !== COINS && freshness(has[0]) === 'stale') return cant({ reason: 'stale' });
  if (worstWord(has.slice(0, pays))) return cant({ reason: 'worn' });
  const why = cantTakeIt(town, who, debt, pays);
  // Into their hands if it can be, and else through the town, next to the board.
  if (why && !atBoard(town.things, who)) return cant({ reason: why });
  return { ok: true, debt, count: pays, through: !!why };
}

/** Why a payment can't be put into the hands of the one it is owed to; undefined: it can. */
function cantTakeIt(town: Town, who: Actor, { what, owed }: Debt, count: number): CantPay['reason'] | undefined {
  const other = playerFor(town, owed.character);
  if (!other || !handsReach(who, other)) return 'apart';
  const out = helpless(other);
  if (out) return ({ asleep: 'otherAsleep', fainted: 'otherFainted', collapsed: 'otherCollapsed' } as const)[out];
  return what === COINS || canTake(other, what, count) ? undefined : 'cantTake';
}

/** The player of a character; undefined: they are not in the town. */
export function playerFor({ players }: Pick<Town, 'players'>, character: string) {
  for (const p of players()) if (p.human === character) return p;
  return undefined;
}

/**
 * Coins for a character, in the town or not: into their purse, or kept until they next come in. That there still is such a
 * character is for the caller to know.
 */
export function payTo({ world, players }: Pick<Town, 'world' | 'players'>, character: string, coins: number) {
  const there = playerFor({ players }, character);
  if (there) there.coins = (there.coins ?? 0) + coins;
  else keepCoins(world.kept, character, chapterId(world.chapterNow), coins);
}

type Dealing = Pick<Town, 'world' | 'players'>;
/** An owner is paid, in the town or away. */
export function payOwner(town: Dealing, character: string, takings: Takings): TookIn[] {
  payTo(town, character, takings.coins);
  return [{ what: 'tookIn', character, takings }];
}

/**
 * Does it: the coins or goods change hands, or the town keeps the goods, and the coins of one who is away; less is
 * owed, and with nothing more owed the debt is paid.
 */
export function applyPay(town: Town, who: Actor, { debt, count, through }: PayPlan & { ok: true }): { debt: Debt; day: number; moved?: DebtHappened } {
  const { world } = town;
  const { what } = debt;
  const other = playerFor(town, debt.owed.character);
  if (what === COINS) {
    who.coins = (who.coins ?? 0) - count;
    if (!debt.owed.gone) payTo(town, debt.owed.character, count);
  } else if (isTool(what)) {
    const given = atHand(who, what).slice(0, count);
    if (who.carrying && given.includes(who.carrying)) delete who.carrying;
    setBelt(who, (who.belt ?? []).filter((tool) => !given.includes(tool)));
    for (const tool of given) {
      if (!through) takeTool(other!, tool);
      else if (!debt.owed.gone) keepGoods(world.kept, debt.owed.character, tool);
    }
  } else {
    const given = who.carrying!;
    if (through) debt.owed.gone || keepGoods(world.kept, debt.owed.character, { ...given, count });
    else other!.carrying = together(what, other!.carrying, { ...given, count });
    if (given.count > count) who.carrying = { ...given, count: given.count - count };
    else delete who.carrying;
  }
  const { day } = chapterToday(world)!;
  const left = debt.left - count;
  // What was asked of it was of what was owed before.
  const { change: _, ...rest } = debt;
  const now: Debt = { ...rest, left, ...(left ? {} : { paidOn: day }) };
  keep(world, now);
  if (left) return { debt: now, day };
  const moved = move(world, now, debt.state === 'overdue' ? 'paidLate' : 'paid');
  return { debt: moved.debt, day, moved };
}

export const debtCommands = {
  pay: command({
    args: {
      playerId: v.string(),
      character: v.string(),
      chapter: v.number(),
      debt: v.number(),
      count: v.number(),
      // What the one who pays was answered: whom and what of, and how it left the debt.
      told: v.object({ to: v.string(), what: v.string(), left: v.number(), state: debtStateValidator, through: v.optional(v.boolean()) }),
    },
    plan: planPay,
    apply: (town, { playerId, count, told }, plan): DebtHappened[] => {
      const { debt, day, moved } = applyPay(town, town.playerOf(playerId)!, plan);
      return [{ what: 'debtPaid', debt, count, day, through: plan.through, otherwise: debt.left !== told.left || debt.state !== told.state || plan.through !== !!told.through }, ...(moved ? [moved] : [])];
    },
    // They were answered that it was made: so they are told that it was not (town-g8u.2).
    refused: (game: Game, { character, debt: number, count, told: { to, what } }, plan) => {
      const { why, left = 0 } = cantPay(plan);
      tellNews(game, character, { news: 'notPaid', number, with: to, what, count, left, why });
    },
  }),
};

/** Why a payment was not made, and what is still owed. */
export function cantPay(plan: PayPlan & { ok: false }): { why: CantPay; left?: number } {
  switch (plan.reason) {
    case 'asleep':
      return { why: { reason: 'youAsleep' } };
    case 'fainted':
      return { why: { reason: 'youFainted' } };
    case 'collapsed':
      return { why: { reason: 'youCollapsed' } };
    case 'lifting':
      return { why: { reason: 'youLift' } };
    case 'noPlayer':
      return { why: { reason: 'youLeft' } };
    default: {
      const { ok: _, debt, ...why } = plan;
      return { why, left: debt?.left };
    }
  }
}
