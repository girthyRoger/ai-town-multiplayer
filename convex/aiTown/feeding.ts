// Feeding someone who has collapsed (body.ts), as they can't eat by themselves: anyone beside them gives them one of a food (foods.ts) that the helper holds, or
// that they carry themselves. It is eaten at once, and is a meal of theirs in every way: it fills them, leaves its feeling and wears as any. They alone are told.
// Nobody on their feet is fed.
import { v } from 'convex/values';
import type { Actor } from './actor';
import { Town, answeredAtOnce, handsOf } from './command';
import { FOODS, isFilling, isFood } from './foods';
import { type Meter, fill } from './needs';
import { eatFood } from './stacks';
import { canReach } from './lifting';

type Hands = Extract<ReturnType<typeof handsOf>, { ok: false }>;
/** `own`: it is what they carry themselves. */
export type FeedPlan = { ok: true; food: string; own?: true } | Hands | { ok: false; reason: 'gone' | 'standing' | 'apart' | 'noFood' | 'full' };

/** The food that someone would be fed: of a kind, or of any; what the helper holds before what they carry themselves. */
function foodOf(who: Actor, them: Actor, food: string | undefined, own: boolean | undefined): { food: string; own?: true } | undefined {
  const held = (by: Actor) => (by.carrying && isFood(by.carrying.kind) && (food === undefined || by.carrying.kind === food) ? by.carrying.kind : undefined);
  const [mine, theirs] = [own ? undefined : held(who), own === false ? undefined : held(them)];
  return mine ? { food: mine } : theirs ? { food: theirs, own: true } : undefined;
}

/** Someone fed someone: what is told of it, and to whom, is in happenings.ts. */
export type FeedHappened = { what: 'fed'; by: string; playerId: string; food: string; own?: true };

export const feedingCommands = {
  feed: answeredAtOnce({
    // `own`: whether it is out of the arms of who is fed; absent: as it comes.
    args: { playerId: v.string(), other: v.string(), food: v.optional(v.string()), own: v.optional(v.boolean()) },
    plan: (town: Town, { playerId, other, food, own }): FeedPlan => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      const them = town.playerOf(other);
      if (!them?.hunger || other === playerId) return { ok: false, reason: 'gone' };
      if (!them.collapsed) return { ok: false, reason: 'standing' };
      if (!canReach(hands.who, them)) return { ok: false, reason: 'apart' };
      const found = foodOf(hands.who, them, food, own);
      if (!found) return { ok: false, reason: 'noFood' };
      return isFilling(found.food) && (them.hunger.value ?? 0) >= 100 ? { ok: false, reason: 'full' } : { ok: true, ...found };
    },
    apply: (town, { playerId, other }, { food, own }) => {
      const them = town.playerOf(other)!;
      eatFood(new Map(), own ? them : town.playerOf(playerId)!, food);
      them.hunger = { ...them.hunger };
      fill(them.hunger as Meter, FOODS[food].fills);
      return [{ what: 'fed', by: playerId, playerId: other, food, ...(own ? { own } : {}) }];
    },
    refusal: ({ other, food }, { reason }, town) => feedRefusal({ reason }, town.nameOf(other), food),
  }),
};

export const fedText = (name: string, food: string, own?: boolean) => `You feed ${name} ${FOODS[food].one}${own ? ' that they carry' : ''}.`;
/** As who was fed is told it. */
export const wasFedText = (by: string, food: string, state: string, own?: boolean) =>
  `${by} fed you ${FOODS[food]?.one ?? food}${own ? ' that you carry' : ''}.${isFilling(food) ? ` You are ${state === 'fine' ? 'no longer hungry' : `still ${state}`}.` : ''}`;

export function feedRefusal({ reason }: { reason: string }, name: string, food?: string): string {
  switch (reason as 'gone' | 'standing' | 'apart' | 'noFood' | 'full') {
    case 'gone':
      return `${name} is not here any more.`;
    case 'standing':
      return `${name} has not collapsed, and can eat by themselves.`;
    case 'apart':
      return `You are not next to ${name}: town move ${name}.`;
    case 'noFood':
      return food === undefined ? `You hold nothing that can be eaten, and neither does ${name}.` : `You hold no ${food}, and neither does ${name}.`;
    case 'full':
      return `${name} is full.`;
  }
}
