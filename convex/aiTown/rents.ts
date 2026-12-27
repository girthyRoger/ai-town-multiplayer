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
import { ANVIL, FURNACE, MILLSTONE, SAW_BENCH } from './fittings';
import { capital } from './names';
import type { Placed } from './placed';
import type { Owner } from './soil';
import type { ThingDef } from './things';

/** Every kind of thing that is let, and the command it is for. Another is a row here. */
export const USE_OF: Record<string, string> = { [WINDMILL]: 'mill', [OVEN]: 'bake', [MILLSTONE]: 'mill', [FURNACE]: 'smelt', [ANVIL]: 'forge', [SAW_BENCH]: 'saw' };
export const isRented = (kind: string) => Object.hasOwn(USE_OF, kind);
/** What the town asks for the use of its own, by kind; of any other it asks nothing. */
export const RENTS: Record<string, { price: number; use: string }> = {
  [WINDMILL]: { price: 2, use: USE_OF[WINDMILL] },
  [OVEN]: { price: 4, use: USE_OF[OVEN] },
};

// Who (`characters` id) has paid on one town day (`day`, from 1), and for what: a kind of thing of the town's, or the id of what
// somebody put up; on any other day nobody has.
export const rentsValidator = v.object({ day: v.number(), paid: v.array(v.object({ character: v.string(), thing: v.string() })) });
export type Rents = Infer<typeof rentsValidator>;

/** What has been paid today, by the town's clock. */
const paidToday = (rents: Rents | undefined, clock: Clock | undefined): Rents['paid'] => (rents?.day === timeOfDay(clock).day ? rents.paid : []);

/** Whose something is that was put up: of what stands in a building, the building's owner. undefined: nobody's. */
export const ownerOf = (placed: ReadonlyMap<string, Placed>, { owner, area }: Placed): Owner | undefined => owner ?? (area === undefined ? undefined : placed.get(area)?.owner);

type Thing = Pick<ThingDef, 'id' | 'kind'>;
/**
 * How a thing stands to one character. `owner`: absent, the town's. `mine`: they are its owner. `price`: what others pay for a day;
 * absent: they are not let in. `paid`: they have, for today; `what`: what that is noted for (`feePaidFor`).
 */
export type Letting = { owner?: Owner; price?: number } & ({ mine: true } | { mine?: undefined; paid?: true; what: string });
/** undefined: it is for anyone, and costs nothing. */
export type LettingOf = (thing: Thing) => Letting | undefined;
/** What it goes by. `placed`: what players put up; absent: nothing. */
type Lets = { rents?: Rents; clock?: Clock; placed?: ReadonlyMap<string, Placed> };

/** What a day is paid for: something that was put up by itself, and all of a kind of the town's. */
export const feePaidFor = ({ id, kind }: Thing, placed: ReadonlyMap<string, Placed> | undefined) => (placed?.has(id) ? id : kind);

export function lettingTo({ rents, clock, placed }: Lets, character: string | undefined): LettingOf {
  const paid = paidToday(rents, clock);
  return (thing) => {
    if (!isRented(thing.kind)) return undefined;
    const put = placed?.get(thing.id);
    const owner = put && ownerOf(placed!, put);
    const price = put ? put.price : RENTS[thing.kind]?.price;
    if (put ? !owner : price === undefined) return undefined;
    const asks = { ...(owner ? { owner } : {}), ...(price === undefined ? {} : { price }) };
    if (owner && owner.character === character) return { ...asks, mine: true };
    const what = feePaidFor(thing, placed);
    return { ...asks, what, ...(paid.some((p) => p.character === character && p.thing === what) ? { paid: true } : {}) };
  };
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
  | NotLet
  | { ok: false; reason: 'coins'; kind: string; price: number; coins: number };

/** What paying would do: for the nearest thing within reach whose fee they still owe today. */
export function planRent(things: ThingDef[], lettingOf: LettingOf, who: Actor): RentPlan {
  const others = thingsInReach(things, who, isRented).flatMap((thing) => {
    const letting = lettingOf(thing);
    return letting && !letting.mine ? [{ thing, ...letting }] : [];
  });
  if (!others.length) return { ok: false, reason: 'none' };
  const due = others.find(({ paid, price }) => !paid && price !== undefined);
  if (!due) {
    const paid = others.find((t) => t.paid);
    return paid ? { ok: false, reason: 'paid', kind: paid.thing.kind } : { ok: false, reason: 'notLet', kind: others[0].thing.kind, owner: others[0].owner! };
  }
  const { owner, what: thing } = due;
  const [{ kind }, price] = [due.thing, due.price!];
  const { coins = 0 } = who;
  return coins < price ? { ok: false, reason: 'coins', kind, price, coins } : { ok: true, kind, price, thing, ...(owner ? { owner } : {}) };
}

/** It is noted who has paid. Where the coins go is rentCommands.ts's. */
export function notePaid(world: { rents?: Rents; clock?: Clock }, character: string, thing: string) {
  world.rents = { day: timeOfDay(world.clock).day, paid: [...paidToday(world.rents, world.clock), { character, thing }] };
}

export type PricePlan =
  // `price`: absent, nobody else is let in from now on.
  | { ok: true; id: string; kind: string; price?: number }
  // Why not: nothing in reach is let; it is nobody's, or another's; it is no price.
  | { ok: false; reason: 'none' | 'nobodys' | 'badPrice' }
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

/** "You paid 4 coins. You can bake here until morning." */
export const rentedText = ({ kind, price }: { kind: string; price: number }) => `You paid ${coinsText(price)}. You can ${USE_OF[kind]} here until morning.`;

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

export function rentRefusal(plan: RentPlan & { ok: false }): string {
  switch (plan.reason) {
    case 'none':
      return "There's nothing to rent within reach.";
    case 'paid':
      return `You have paid for the ${plan.kind} today. You can ${USE_OF[plan.kind]} here until morning.`;
    case 'notLet':
      return unpaidText(plan);
    case 'coins':
      return `The ${plan.kind} costs ${coinsText(plan.price)} a day, and you have ${plan.coins ? `only ${coinsText(plan.coins)}` : 'none'}.`;
  }
}

/** To an owner who has set a price: "You ask 3 coins a day for the use of your anvil." */
export const pricedText = ({ kind, price }: { kind: string; price?: number }) =>
  price === undefined ? `Nobody else may use your ${kind} now. Whoever has paid for today may until morning.` : `You ask ${coinsText(price)} a day for the use of your ${kind}. Next to it, town rent pays it.`;

export function priceRefusal(plan: PricePlan & { ok: false }): string {
  switch (plan.reason) {
    case 'none':
      return "There's nothing within reach that can be let.";
    case 'nobodys':
      return 'What is within reach is not yours to let.';
    case 'notYours':
      return `That is ${theirs(plan.kind, plan.owner)}. Only ${plan.owner.name} sets a price for it.`;
    case 'badPrice':
      return 'A price is a whole number of coins, 1 or more. town price none lets nobody else use it.';
  }
}

/** A thing with a fee as a player sees it: the fee, and whether they have paid for today; of nobody else. `text`: "4 coins a day, not paid for today". */
export type RentView = { price: number; paid: boolean; text: string };
/** What a player is told of a thing that is let or could be: `rent`, what they pay for it; `price`, what they ask, if it is theirs; and in words, whose it is. */
export function lettingView(kind: string, letting: Letting): { rent?: RentView; price?: number; text?: string } {
  const { owner, price } = letting;
  if (letting.mine) return { ...(price === undefined ? {} : { price }), text: `It is yours. ${price === undefined ? 'Nobody else may use it.' : `Others pay you ${coinsText(price)} a day to use it.`}` };
  const { paid = false } = letting;
  const rent = price === undefined ? {} : { rent: { price, paid, text: `${coinsText(price)} a day, ${paid ? '' : 'not '}paid for today` } };
  if (!owner) return rent;
  return { ...rent, text: `${capital(theirs(kind, owner))}.${price === undefined && !paid ? ` ${owner.name} lets nobody else use it.` : ''}` };
}
