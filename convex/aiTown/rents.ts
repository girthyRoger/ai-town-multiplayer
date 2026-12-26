// Renting (town-0jt.3): some things are used for a fee, paid to the town for one town day, each player for themselves.
// `rent` pays it within reach, for what is left of the day; it takes no time. Who has paid is kept by character, the kind
// of thing and the town day, so that when morning comes nobody has, and nothing has to be cleared. What was begun
// before then runs to its end: the fee is asked for as work begins, and not again.
//
// The rules here work on plain data, as in buyers.ts, so the engine and the player API (which answers before the
// engine has applied the command) decide in the same way. The command is in rentCommands.ts.
import { Infer, v } from 'convex/values';
import type { Actor } from './actor';
import { Clock, timeOfDay } from './clock';
import { coinsText } from './chapter';
import { thingsInReach } from './containers';
import { WINDMILL } from './crafting';
import { OVEN } from './fires';
import type { ThingDef } from './things';

/** Every kind of thing with a fee: the coins for a town day, and the command it is for. Another is a row here. */
export const RENTS: Record<string, { price: number; use: string }> = {
  [WINDMILL]: { price: 2, use: 'mill' },
  [OVEN]: { price: 4, use: 'bake' },
};
export const isRented = (kind: string) => Object.hasOwn(RENTS, kind);

// Who (`characters` id) has paid for which kind of thing on one town day (`day`, from 1); on any other day nobody has.
export const rentsValidator = v.object({ day: v.number(), paid: v.array(v.object({ character: v.string(), thing: v.string() })) });
export type Rents = Infer<typeof rentsValidator>;

/** What has been paid today, by the town's clock. */
const paidToday = (rents: Rents | undefined, clock: Clock | undefined): Rents['paid'] => (rents?.day === timeOfDay(clock).day ? rents.paid : []);

/** What a plan is refused with for want of a fee. */
export type Unpaid = { ok: false; reason: 'unpaid'; kind: string; price: number };
/** What someone still has to pay today to use a kind of thing; undefined: nothing. */
export type FeeDue = (kind: string) => Unpaid | undefined;
export function feesDue({ rents, clock }: { rents?: Rents; clock?: Clock }, character: string | undefined): FeeDue {
  const paid = paidToday(rents, clock);
  return (kind) =>
    !isRented(kind) || paid.some((p) => p.character === character && p.thing === kind) ? undefined : { ok: false, reason: 'unpaid', kind, price: RENTS[kind].price };
}

export type RentPlan =
  | { ok: true; kind: string; price: number }
  // Why not: nothing in reach has a fee; all that has is paid for today; too few coins.
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'paid'; kind: string }
  | { ok: false; reason: 'coins'; kind: string; price: number; coins: number };

/** What paying would do: for the nearest thing within reach whose fee they still owe today. */
export function planRent(things: ThingDef[], feeDue: FeeDue, who: Actor): RentPlan {
  const kinds = thingsInReach(things, who, isRented).map((t) => t.kind);
  if (!kinds.length) return { ok: false, reason: 'none' };
  const kind = kinds.find(feeDue);
  if (!kind) return { ok: false, reason: 'paid', kind: kinds[0] };
  const { price } = RENTS[kind];
  const { coins = 0 } = who;
  return coins < price ? { ok: false, reason: 'coins', kind, price, coins } : { ok: true, kind, price };
}

/** Does it: the coins are the town's, and it is noted who has paid. */
export function applyRent(world: { rents?: Rents; clock?: Clock }, who: Actor, { kind, price }: RentPlan & { ok: true }) {
  who.coins = (who.coins ?? 0) - price;
  world.rents = { day: timeOfDay(world.clock).day, paid: [...paidToday(world.rents, world.clock), { character: who.human!, thing: kind }] };
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** "You paid 4 coins. You can bake here until morning." */
export const rentedText = ({ kind, price }: { kind: string; price: number }) => `You paid ${coinsText(price)}. You can ${RENTS[kind].use} here until morning.`;

const byTheDay = (kind: string) => `The ${kind} is rented by the day`;
/** Why work at a thing is refused for want of its fee. `canPay`: whether their CLI knows how to pay it. */
export const unpaidText = ({ kind, price }: { kind: string; price: number }, canPay = true) =>
  canPay ? `${byTheDay(kind)}: town rent, ${coinsText(price)}.` : `${byTheDay(kind)}, and paying for it needs a newer town CLI. Update the town CLI.`;

export function rentRefusal(plan: RentPlan & { ok: false }): string {
  switch (plan.reason) {
    case 'none':
      return "There's nothing to rent within reach.";
    case 'paid':
      return `You have paid for the ${plan.kind} today. You can ${RENTS[plan.kind].use} here until morning.`;
    case 'coins':
      return `The ${plan.kind} costs ${coinsText(plan.price)} a day, and you have ${plan.coins ? `only ${coinsText(plan.coins)}` : 'none'}.`;
  }
}

/** A thing with a fee as a player sees it: the fee, and whether they have paid for today; of nobody else. */
export type RentView = { price: number; paid: boolean; text: string };
export function rentView(kind: string, feeDue: FeeDue): RentView {
  const { price, use } = RENTS[kind];
  const paid = !feeDue(kind);
  return { price, paid, text: `${coinsText(price)} a day to ${use} here. You have ${paid ? 'paid until morning' : 'not paid for today'}.` };
}
