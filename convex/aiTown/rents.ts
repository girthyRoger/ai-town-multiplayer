// Renting (town-0jt.3, town-r1r.4): some things are used for a fee, for what is left of the town day, each player for themselves.
// What the town has itself has a fee by its kind, which is the town's. What stands in a building of somebody's is its owner's
// to use, and others' only at the price that its owner asks for it (`price`), which is the owner's; with none, nobody else's.
//
// `rent` pays it within reach; it takes no time. Who has paid is kept by character, the thing and the town day, so that when
// morning comes nobody has, and nothing has to be cleared. What was begun before then runs to its end: the fee is asked for as
// work begins, and not again. Whoever has paid is let in until morning, whatever its owner asks by then.
//
// `lettingTo` says all of it of one thing and one character, and `feesDue` what is in the way of their using it: every plan of
// work at a thing asks that, and no other rule says who may.
//
// The rules here work on plain data, as in buyers.ts, so the engine and the player API (which answers before the
// engine has applied the command) decide in the same way. The commands are in rentCommands.ts.
import { Infer, v } from 'convex/values';
import type { Actor } from './actor';
import { Clock, timeOfDay } from './clock';
import { coinsText } from './chapter';
import { thingsInReach } from './containers';
import { WINDMILL } from './crafting';
import { OVEN } from './fires';
import { guestOf } from './guests';
import { ANVIL, FURNACE, MILLSTONE, SAW_BENCH } from './fittings';
import { LEAN_TO, STRAW_BED } from './builds';
import { FURNITURE, isBed } from './furniture';
import { capital } from './names';
import { Allowing, isBrought, isBroughtByLeave } from './permissions';
import type { Placed } from './placed';
import { canBeSleptIn } from './shelter';
import type { Owner } from './soil';
import type { ThingDef, ThingState } from './things';
import { wornOutAt } from './upkeep';
import { wornOutText } from './wear';

/** Every kind of thing that is let, and the command it is for. Another is a row here. */
export const USE_OF: Record<string, string> = { [WINDMILL]: 'mill', [OVEN]: 'bake', [MILLSTONE]: 'mill', [FURNACE]: 'smelt', [ANVIL]: 'forge', [SAW_BENCH]: 'saw', [LEAN_TO]: 'sleep', ...Object.fromEntries(Object.keys(FURNITURE).filter(isBed).map((kind) => [kind, 'sleep'])) };
/** What is paid for the night, by one guest (guests.ts), and not for the day. */
export const isByNight = (kind: string) => isBed(kind) || kind === LEAN_TO;
export const isRented = (kind: string) => Object.hasOwn(USE_OF, kind);
/** What the town asks for the use of its own, by kind; of any other it asks nothing. */
export const RENTS: Record<string, { price: number; use: string }> = {
  [WINDMILL]: { price: 2, use: USE_OF[WINDMILL] },
  [OVEN]: { price: 4, use: USE_OF[OVEN] },
};

// Who (`characters` id) has paid on one town day (`day`, from 1), and for what: a kind of thing of the town's, or the id of what
// somebody put up; on any other day nobody has. `coins`: what they paid its owner, who gives it back as it is taken down (refunds.ts).
export const rentsValidator = v.object({ day: v.number(), paid: v.array(v.object({ character: v.string(), thing: v.string(), coins: v.optional(v.number()) })) });
export type Rents = Infer<typeof rentsValidator>;

/** What has been paid today, by the town's clock. */
export const paidToday = (rents: Rents | undefined, clock: Clock | undefined): Rents['paid'] => (rents?.day === timeOfDay(clock).day ? rents.paid : []);

/** Whose something is that was put up: of what stands in a building, the building's owner. undefined: nobody's. */
export const ownerOf = (placed: ReadonlyMap<string, Placed>, { owner, area }: Placed): Owner | undefined => owner ?? (area === undefined ? undefined : placed.get(area)?.owner);

type Thing = Pick<ThingDef, 'id' | 'kind'> & Partial<Pick<ThingDef, 'area' | 'near'>>;
type WornOut = NonNullable<ReturnType<typeof wornOutAt>>;
/**
 * How a thing stands to one character. `owner`: absent, the town's. `mine`: they are its owner. `price`: what others pay for a day;
 * absent: they are not let in. `paid`: they have, for today; `what`: what that is noted for (`feePaidFor`).
 * `noLeave`: it is their own, in another's building whose owner lets them have it there no longer.
 * `taken`: of a bed, somebody else has paid for this night. `noStraw`: of a lean-to, there is nothing in it to sleep on, so nobody pays for it now. `wornOut`: of what one works at, nothing can be made there now, so nobody pays for it.
 */
export type Letting = { owner?: Owner; price?: number; taken?: true; noStraw?: true; wornOut?: WornOut } & ({ mine: true; noLeave?: true } | { mine?: undefined; paid?: true; what: string });
/** undefined: it is for anyone, and costs nothing. */
export type LettingOf = (thing: Thing) => Letting | undefined;
/** What it goes by. `placed`: what players put up; absent: nothing. */
type Lets = { rents?: Rents; clock?: Clock; placed?: ReadonlyMap<string, Placed>; things?: ReadonlyMap<string, ThingState> } & Partial<Allowing>;

/** What a day is paid for: something that was put up by itself, and all of a kind of the town's. */
export const feePaidFor = ({ id, kind }: Thing, placed: ReadonlyMap<string, Placed> | undefined) => (placed?.has(id) ? id : kind);

export function lettingTo({ rents, clock, placed, things, allowed, jobs }: Lets, character: string | undefined): LettingOf {
  const paid = paidToday(rents, clock);
  return (thing) => {
    if (!isRented(thing.kind)) return undefined;
    const put = placed?.get(thing.id);
    const owner = put && ownerOf(placed!, put);
    const price = put ? put.price : RENTS[thing.kind]?.price;
    if (put ? !owner : price === undefined) return undefined;
    const noStraw = put?.kind === LEAN_TO && !canBeSleptIn(placed!, thing) ? { noStraw: true as const } : {};
    const asks = { ...(owner ? { owner } : {}), ...(price === undefined ? {} : { price }), ...noStraw };
    const guest = put && isByNight(thing.kind) ? guestOf(put, clock) : undefined;
    const taken = guest !== undefined && guest !== character ? { taken: true as const } : {};
    if (owner && owner.character === character) return { ...asks, ...taken, mine: true, ...(allowed && jobs && isBrought(put!) && !isBroughtByLeave({ placed: placed!, allowed, jobs }, put!) ? { noLeave: true } : {}) };
    const what = feePaidFor(thing, placed);
    if (isByNight(thing.kind)) return { ...asks, ...taken, what, ...(guest !== undefined && guest === character ? { paid: true } : {}) };
    const wornOut = put && things && wornOutAt(things, thing);
    return { ...asks, what, ...(wornOut ? { wornOut } : {}), ...(paid.some((p) => p.character === character && p.thing === what) ? { paid: true } : {}) };
  };
}

/** Whether someone may sleep in a bed now: its guest for the night, else its owner; one of the town's, or nobody's, is for anyone. A straw bed out in the open is let to nobody. */
export const maySleepBy = (letting: Letting | undefined): boolean => !letting || (letting.mine ? !letting.taken : !!letting.paid);
export function maySleepIn(town: Lets, bed: Thing, { human }: Pick<Actor, 'human'>): boolean {
  if (bed.kind !== STRAW_BED) return maySleepBy(lettingTo(town, human)(bed));
  const owner = town.placed?.get(bed.id)?.owner;
  return !owner || owner.character === human;
}

/** What a plan is refused with for want of a fee. */
export type Unpaid = { ok: false; reason: 'unpaid'; kind: string; price: number; owner?: Owner };
/** And where its owner lets nobody else use it. */
export type NotLet = { ok: false; reason: 'notLet'; kind: string; owner: Owner };
/** What is in the way of someone using a thing today; undefined: nothing. */
export type FeeDue = (thing: Thing) => Unpaid | NotLet | undefined;
export const dueOf =
  (lettingOf: LettingOf): FeeDue =>
  (thing) => {
    const letting = lettingOf(thing);
    if (!letting || letting.mine || letting.paid) return undefined;
    const { owner, price } = letting;
    const { kind } = thing;
    return price === undefined ? { ok: false, reason: 'notLet', kind, owner: owner! } : { ok: false, reason: 'unpaid', kind, price, ...(owner ? { owner } : {}) };
  };
/** May this character use this thing, and what does it cost them. */
export const feesDue = (town: Lets, character: string | undefined): FeeDue => dueOf(lettingTo(town, character));

export type RentPlan =
  // `thing`: what is paid for (`feePaidFor`).
  | { ok: true; kind: string; price: number; thing: string; owner?: Owner }
  // Why not: nothing in reach has a fee; all that has is paid for today; its owner lets nobody in; too few coins.
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'paid'; kind: string }
  // Of a bed: another has paid for the night, or is asleep in it.
  | { ok: false; reason: 'taken'; kind: string }
  // Of a lean-to: there is nothing in it to sleep on.
  | { ok: false; reason: 'noStraw'; kind: string }
  // Nothing can be made there now.
  | { ok: false; reason: 'wornOut'; kind: string; of: WornOut }
  | NotLet
  | { ok: false; reason: 'coins'; kind: string; price: number; coins: number }
  // It is asked more for by now than they were told.
  | { ok: false; reason: 'dearer'; kind: string; price: number };

type SleeperIn = (id: string) => unknown;
/** What others let within reach, the nearest first, and how each stands to who asks. */
const letInReach = (things: ThingDef[], lettingOf: LettingOf, who: Actor, sleeperIn: SleeperIn) =>
  thingsInReach(things, who, isRented).flatMap((thing) => {
    const letting = lettingOf(thing);
    return letting && !letting.mine ? [{ thing, ...letting, ...(sleeperIn(thing.id) ? { taken: true as const } : {}) }] : [];
  });
/** Whether its fee is still to be paid. */
const isDue = ({ paid, taken, price, noStraw, wornOut }: { paid?: true; taken?: true; price?: number; noStraw?: true; wornOut?: WornOut }) => !paid && !taken && !noStraw && !wornOut && price !== undefined;
/** The kinds of what they could pay for within reach: of more than one, they say which (town-r1r.4). */
export const kindsToRent = (things: ThingDef[], lettingOf: LettingOf, who: Actor, sleeperIn: SleeperIn): string[] => [
  ...new Set(letInReach(things, lettingOf, who, sleeperIn).filter(isDue).map(({ thing }) => thing.kind)),
];

/** What paying would do: for the nearest thing within reach whose fee they still owe today. `sleeperIn`: who is asleep in a bed. `told`: the price they know of, which is the most that they pay. */
export function planRent(things: ThingDef[], lettingOf: LettingOf, who: Actor, sleeperIn: SleeperIn = () => undefined, told = Infinity): RentPlan {
  const others = letInReach(things, lettingOf, who, sleeperIn);
  if (!others.length) return { ok: false, reason: 'none' };
  const due = others.find(isDue);
  if (!due) {
    const paid = others.find((t) => t.paid);
    if (!paid && others.some((t) => t.taken)) return { ok: false, reason: 'taken', kind: others.find((t) => t.taken)!.thing.kind };
    const bare = others.find((t) => t.noStraw && t.price !== undefined);
    if (!paid && bare) return { ok: false, reason: 'noStraw', kind: bare.thing.kind };
    const worn = others.find((t) => t.wornOut && t.price !== undefined);
    if (!paid && worn) return { ok: false, reason: 'wornOut', kind: worn.thing.kind, of: worn.wornOut! };
    return paid ? { ok: false, reason: 'paid', kind: paid.thing.kind } : { ok: false, reason: 'notLet', kind: others[0].thing.kind, owner: others[0].owner! };
  }
  const { owner, what: thing } = due;
  const [{ kind }, price] = [due.thing, due.price!];
  const { coins = 0 } = who;
  if (price > told) return { ok: false, reason: 'dearer', kind, price };
  return coins < price ? { ok: false, reason: 'coins', kind, price, coins } : { ok: true, kind, price, thing, ...(owner ? { owner } : {}) };
}

/** It is noted who has paid. Where the coins go is rentCommands.ts's. */
export function notePaid(world: { rents?: Rents; clock?: Clock }, character: string, thing: string, coins?: number) {
  world.rents = { day: timeOfDay(world.clock).day, paid: [...paidToday(world.rents, world.clock), { character, thing, ...(coins ? { coins } : {}) }] };
}

export type PricePlan =
  // `price`: absent, nobody else is let in from now on.
  | { ok: true; id: string; kind: string; price?: number }
  // Why not: nothing in reach is let; it is nobody's, or another's; it is no price.
  | { ok: false; reason: 'none' | 'nobodys' | 'badPrice' }
  // It stands in another's building, whose owner lets them have it there no longer.
  | { ok: false; reason: 'noLeave'; kind: string }
  | { ok: false; reason: 'notYours'; kind: string; owner: Owner };

/** Whether something can be asked for: whole coins, and one at least. An owner sets any price (town-mzt.4). */
export const isPrice = (price: number) => Number.isSafeInteger(price) && price >= 1;

/** What setting the price of the nearest thing within reach that is theirs would do. */
export function planPrice(things: ThingDef[], lettingOf: LettingOf, who: Actor, price?: number): PricePlan {
  const reach = thingsInReach(things, who, isRented);
  if (!reach.length) return { ok: false, reason: 'none' };
  const mine = reach.find((t) => lettingOf(t)?.mine);
  if (!mine) {
    const other = reach.find((t) => lettingOf(t)?.owner);
    return other ? { ok: false, reason: 'notYours', kind: other.kind, owner: lettingOf(other)!.owner! } : { ok: false, reason: 'nobodys' };
  }
  const letting = lettingOf(mine);
  if (letting?.mine && letting.noLeave) return { ok: false, reason: 'noLeave', kind: mine.kind };
  if (price !== undefined && !isPrice(price)) return { ok: false, reason: 'badPrice' };
  return { ok: true, id: mine.id, kind: mine.kind, ...(price === undefined ? {} : { price }) };
}

/** Does it: what others have paid for today stays paid. */
export function applyPrice(placed: Map<string, Placed>, { id, price }: PricePlan & { ok: true }) {
  const { price: _, ...thing } = placed.get(id)!;
  placed.set(id, { ...thing, ...(price === undefined ? {} : { price }) });
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const per = (kind: string) => (isByNight(kind) ? 'night' : 'day');
/** Until when a guest has a bed. */
const THE_NIGHT = 'It is yours, and nobody else\'s, until you have slept in it or the next morning is over.';

/** "You paid 4 coins. You can bake here until morning." */
export const rentedText = ({ kind, price }: { kind: string; price: number }) => isByNight(kind) ? `You paid ${coinsText(price)} for a night in the ${kind}. ${THE_NIGHT}` : `You paid ${coinsText(price)}. You can ${USE_OF[kind]} here until morning.`;

/** "Bram's anvil", as another player is told of it. */
const theirs = (kind: string, { name }: Owner) => `${name}'s ${kind}`;
const byTheDay = (kind: string, owner?: Owner) => `${owner ? capital(theirs(kind, owner)) : `The ${kind}`} is rented by the day`;
/** Why work at a thing is refused for want of its fee, or as its owner lets nobody in. `canPay`: whether their CLI knows how to pay it. */
export const unpaidText = (due: Pick<Unpaid, 'reason' | 'kind' | 'price' | 'owner'> | NotLet, canPay = true) =>
  due.reason === 'notLet'
    ? `That is ${theirs(due.kind, due.owner)}, and ${due.owner.name} lets nobody else use it.`
    : canPay
      ? `${byTheDay(due.kind, due.owner)}: town rent, ${coinsText(due.price)}.`
      : `${byTheDay(due.kind, due.owner)}, and paying for it needs a newer town CLI. Update the town CLI.`;

/** `kind`: what they said they would rent. */
export function rentRefusal(plan: RentPlan & { ok: false }, kind?: string): string {
  switch (plan.reason) {
    case 'none':
      return kind === undefined ? "There's nothing to rent within reach." : `There's no ${kind} to rent within reach.`;
    case 'taken':
      return `Somebody else has the ${plan.kind} for the night.`;
    case 'noStraw':
      return `There is no straw in the ${plan.kind} to sleep on, so nobody pays for a night in it now.`;
    case 'paid':
      return isByNight(plan.kind) ? `You have paid for the ${plan.kind}. ${THE_NIGHT}` : `You have paid for the ${plan.kind} today. You can ${USE_OF[plan.kind]} here until morning.`;
    case 'notLet':
      return unpaidText(plan);
    case 'wornOut':
      return wornOutText(plan.of, plan.kind);
    case 'dearer':
      return `The ${plan.kind} costs ${coinsText(plan.price)} a ${per(plan.kind)} now.`;
    case 'coins':
      return `The ${plan.kind} costs ${coinsText(plan.price)} a ${per(plan.kind)}, and you have ${plan.coins ? `only ${coinsText(plan.coins)}` : 'none'}.`;
  }
}

/** To an owner who has set a price: "You ask 3 coins a day for the use of your anvil." */
export const pricedText = ({ kind, price }: { kind: string; price?: number }) =>
  isByNight(kind)
    ? price === undefined ? `Nobody else may sleep in your ${kind} now. Whoever has paid for the night still may.` : `You ask ${coinsText(price)} for a night in your ${kind}. Next to it, town rent pays it.`
    : price === undefined ? `Nobody else may use your ${kind} now. Whoever has paid for today may until morning.` : `You ask ${coinsText(price)} a day for the use of your ${kind}. Next to it, town rent pays it.`;

export function priceRefusal(plan: PricePlan & { ok: false }): string {
  switch (plan.reason) {
    case 'none':
      return "There's nothing within reach that can be let.";
    case 'nobodys':
      return 'What is within reach is not yours to let.';
    case 'notYours':
      return `That is ${theirs(plan.kind, plan.owner)}. Only ${plan.owner.name} sets a price for it.`;
    case 'noLeave':
      return `Your ${plan.kind} stands in another's building, and you can let it only while its owner lets you place furniture there.`;
    case 'badPrice':
      return 'A price is a whole number of coins, 1 or more. town price none lets nobody else use it.';
  }
}

/** A thing with a fee as a player sees it: the fee, and whether they have paid for today; of nobody else. `text`: "4 coins a day, not paid for today". */
export type RentView = { price: number; paid: boolean; text: string };
/** Of a bed: who sleeps in it, and what a night costs. */
function bedView(kind: string, letting: Letting): { rent?: RentView; price?: number; text: string } {
  const { owner, price, taken, noStraw } = letting;
  if (letting.mine) {
    const others = price === undefined ? 'Nobody else may sleep in it.' : `Others pay you ${coinsText(price)} for a night in it.`;
    return { ...(price === undefined ? {} : { price }), text: `Your ${kind}. ${others}${taken ? ' Somebody has paid for this night, and has it until they have slept in it.' : ''}` };
  }
  const { paid = false } = letting;
  const whose = `${capital(theirs(kind, owner!))}.`;
  if (paid) return { ...(price === undefined ? {} : { rent: { price, paid, text: `${coinsText(price)} a night, paid` } }), text: `${whose} ${THE_NIGHT}` };
  // What there is in it is told by itself (`tellShelter`).
  if (noStraw) return { text: whose };
  if (taken) return { text: `${whose} Somebody else has it for the night.` };
  return price === undefined ? { text: `${whose} ${owner!.name} lets nobody else sleep in it.` } : { rent: { price, paid, text: `${coinsText(price)} a night, not paid` }, text: `${whose} It is to let, for ${coinsText(price)} a night.` };
}
/** What a player is told of a thing that is let or could be: `rent`, what they pay for it; `price`, what they ask, if it is theirs; and in words, whose it is. */
export function lettingView(kind: string, letting: Letting): { rent?: RentView; price?: number; text?: string } {
  const { owner, price } = letting;
  if (isByNight(kind)) return bedView(kind, letting);
  if (letting.mine) return { ...(price === undefined ? {} : { price }), text: `It is yours. ${price === undefined ? 'Nobody else may use it.' : `Others pay you ${coinsText(price)} a day to use it.`}` };
  const { paid = false } = letting;
  const rent = price === undefined ? {} : { rent: { price, paid, text: `${coinsText(price)} a day, ${paid ? '' : 'not '}paid for today` } };
  if (!owner) return rent;
  return { ...rent, text: `${capital(theirs(kind, owner))}.${price === undefined && !paid ? ` ${owner.name} lets nobody else use it.` : ''}` };
}
