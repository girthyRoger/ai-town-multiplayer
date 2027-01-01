// What people do with the visiting merchant and with treats (town-3fb.18), declared as command.ts says; none takes any time. A candy is eaten
// as any food is (eating.ts). What a treat does to those who share it follows in happenings.ts.
import { v } from 'convex/values';
import type { Point } from '../util/types';
import type { Actor } from './actor';
import { NoRoom, Taking, roomFor, take, taking } from './belt';
import { Town, answeredAtOnce, doer, NoHands, handsOf } from './command';
import { TreatWare, nextVisit, standsAt } from './merchant';
import { MERCHANT, standOn } from './merchantPlace';
import { buyTreatRefusal, giveRefusal, pourRefusal } from './merchantWords';
import { distance } from '../util/geometry';
import { withinReach } from './reach';
import { helpless } from './rest';
import type { Carrying } from './stacks';
import { handsReach } from './trades';
import { POT_OF_TEA, TEA_FOR, WRAPPED_GIFT, isStaple } from './treats';

type OutCold = { ok: false; reason: NoHands };

export type BuyTreatPlan =
  | ({ ok: true; kind: string; /** Of one. */ price: number; count: number; left: number } & Taking)
  // Why not: the merchant is not in the town, or walks, or stands out of reach; there is none left; they have had theirs; it costs more
  // than they were told, or than they have; or there is no room in their arms.
  | { ok: false; reason: 'notHere'; next?: number }
  | { ok: false; reason: 'walking'; leaving: boolean; next?: number }
  | { ok: false; reason: 'notNear'; at: Point }
  | { ok: false; reason: 'soldOut'; kind: string; next?: number }
  | { ok: false; reason: 'had'; kind: string }
  | { ok: false; reason: 'dearer'; kind: string; price: number }
  | { ok: false; reason: 'coins'; kind: string; price: number; coins: number; count: number }
  | { ok: false; reason: 'tooMany'; kind: string; count: number; there: number; holds: boolean }
  | NoRoom
  | OutCold;

/** Whether someone is next to the merchant, who stands and sells. */
export const besideMerchant = (at: Point | undefined, who: Pick<Actor, 'position' | 'inside'>) => !!at && !who.inside && withinReach(who.position, { kind: MERCHANT, cells: standOn(at).slice(0, 1).map((c) => [...c]) });

/** What buying one of a kind would do. `told`: the price that they know of, which is the most that they pay. */
export function planBuyTreat({ world }: Pick<Town, 'world'>, who: Actor, kind: string, told = Infinity, count = 1): BuyTreatPlan {
  const { visit } = world.merchant ?? {};
  const nextTime = nextVisit(world);
  const next = nextTime === undefined ? {} : { next: nextTime };
  if (!visit) return { ok: false, reason: 'notHere', ...next };
  const at = standsAt(world);
  if (!at) return { ok: false, reason: 'walking', leaving: visit.state === 'leaving', ...next };
  if (!besideMerchant(at, who)) return { ok: false, reason: 'notNear', at };
  const ware = visit.wares.find((w) => w.kind === kind);
  if (ware && !isStaple(kind) && ware.buyers.includes(who.human!)) return { ok: false, reason: 'had', kind };
  if (!ware?.left) return { ok: false, reason: 'soldOut', kind, ...next };
  const { price } = ware;
  if (price > told) return { ok: false, reason: 'dearer', kind, price };
  const { coins = 0 } = who;
  if (price * count > coins) return { ok: false, reason: 'coins', kind, price, coins, count };
  const room = roomFor(who, kind);
  if (!room.ok) return room;
  const most = Math.min(ware.left, room.room);
  if (count > most) return { ok: false, reason: 'tooMany', kind, count, there: most, holds: most < ware.left };
  return { ok: true, kind, price, count, left: ware.left - count, ...taking(who, { kind, count }, room.onto) };
}
/** Does it: the coins leave the town. */
export function applyBuyTreat({ world }: Pick<Town, 'world'>, who: Actor, plan: BuyTreatPlan & { ok: true }) {
  const merchant = world.merchant!;
  const visit = merchant.visit!;
  const sold = (w: TreatWare): TreatWare => (w.kind === plan.kind ? { ...w, left: plan.left, buyers: [...w.buyers, who.human!] } : w);
  // Not changed in place: in the player API's replay it is the saved world's.
  world.merchant = { ...merchant, visit: { ...visit, wares: visit.wares.map(sold) } };
  who.coins = (who.coins ?? 0) - plan.price * plan.count;
  take(who, plan);
}

const oneLess = ({ kind, count, ...rest }: Carrying): Carrying | undefined => (count > 1 ? { kind, count: count - 1, ...rest } : undefined);
/** One of what they carry is used up. */
function useUp(who: Actor) {
  const left = who.carrying && oneLess(who.carrying);
  if (left) who.carrying = left;
  else delete who.carrying;
}

/** `with`: the others, the nearest first, at most as many as the pot is for. */
export type PourPlan = { ok: true; with: string[] } | { ok: false; reason: 'noTea' | 'alone' } | OutCold;
export function planPour(town: Pick<Town, 'playerOf' | 'players' | 'talkOf'>, playerId: string): PourPlan {
  const hands = handsOf(town as Town, playerId);
  if (!hands.ok) return hands;
  const { who } = hands;
  if (who.carrying?.kind !== POT_OF_TEA) return { ok: false, reason: 'noTea' };
  const others = [...town.players()]
    .filter((p) => p.id !== playerId && p.human && !helpless(p) && town.talkOf(playerId, p.id) !== undefined)
    .sort((a, b) => distance(a.position, who.position) - distance(b.position, who.position));
  return others.length ? { ok: true, with: others.slice(0, TEA_FOR - 1).map((p) => p.id) } : { ok: false, reason: 'alone' };
}

export type GivePlan =
  | { ok: true }
  // Why not: they carry no gift; the other has left the town, is no CLI player, is out cold, or is not near enough.
  | { ok: false; reason: 'noGift' | 'gone' | 'cannot' | 'theyAreOut' | 'apart' }
  | OutCold;
export function planGive(town: Pick<Town, 'playerOf'>, playerId: string, to: string): GivePlan {
  const hands = handsOf(town as Town, playerId);
  if (!hands.ok) return hands;
  if (hands.who.carrying?.kind !== WRAPPED_GIFT) return { ok: false, reason: 'noGift' };
  const them = town.playerOf(to);
  if (!them) return { ok: false, reason: 'gone' };
  if (!them.human || to === playerId) return { ok: false, reason: 'cannot' };
  if (helpless(them)) return { ok: false, reason: 'theyAreOut' };
  return handsReach(hands.who, them) ? { ok: true } : { ok: false, reason: 'apart' };
}

/** A treat was shared: `by`, who poured or gave it, and the others. */
export type TreatHappened = { what: 'teaPoured'; by: string; with: string[] } | { what: 'giftGiven'; by: string; to: string };

export const merchantCommands = {
  // One of a kind from the merchant; `price`: what they were told it costs.
  buyTreat: answeredAtOnce({
    args: { playerId: v.string(), kind: v.string(), price: v.number(), count: v.optional(v.number()) },
    plan: (town, { playerId, kind, price, count }): BuyTreatPlan => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planBuyTreat(town, hands.who, kind, price, count) : hands;
    },
    apply: (town, { playerId }, plan) => applyBuyTreat(town, town.playerOf(playerId)!, plan),
    applied: (game, { playerId }, { kind, price, count }) => game.log({ kind: 'treatBought', ...doer(game, playerId), what: kind, coins: price * count, ...(count === 1 ? {} : { count }) }),
    refusal: (_, plan) => buyTreatRefusal(plan),
  }),
  // The tea they carry, among those they talk with.
  pourTea: answeredAtOnce({
    args: { playerId: v.string() },
    plan: (town, { playerId }) => planPour(town, playerId),
    apply: (town, { playerId }, plan): TreatHappened[] => {
      useUp(town.playerOf(playerId)!);
      return [{ what: 'teaPoured', by: playerId, with: plan.with }];
    },
    applied: (game, { playerId }, plan) => game.log({ kind: 'treatShared', ...doer(game, playerId), what: POT_OF_TEA, with: plan.with.map((id) => doer(game, id).character) }),
    refusal: (_, plan) => pourRefusal(plan),
  }),
  // The gift they carry, to someone who opens it at once.
  giveGift: answeredAtOnce({
    args: { playerId: v.string(), to: v.string() },
    plan: (town, { playerId, to }) => planGive(town, playerId, to),
    apply: (town, { playerId, to }): TreatHappened[] => {
      useUp(town.playerOf(playerId)!);
      return [{ what: 'giftGiven', by: playerId, to }];
    },
    applied: (game, { playerId, to }) => game.log({ kind: 'treatShared', ...doer(game, playerId), what: WRAPPED_GIFT, with: [doer(game, to).character] }),
    refusal: ({ to }, plan, town) => giveRefusal(plan, town.nameOf(to)),
  }),
};
