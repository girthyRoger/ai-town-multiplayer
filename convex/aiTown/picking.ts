// Picking berries (town-eno.9): `pick` takes berries off a bush within reach into the arms, as goods. Like grab it takes
// no time and ends nothing the player is doing. They are half as much each as a full bush holds, so a bush part eaten
// gives fewer; what is too little for one stays on it, for eating there. A bush picked bare regrows as one eaten bare does.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API decide in the same way.

import { v } from 'convex/values';
import type { Actor } from './actor';
import { answeredAtOnce, doer, handsOf } from './command';
import { thingsInReach } from './containers';
import { BERRIES_FILL } from './foods';
import { pickRefusal } from './refusals';
import { armsHold } from './body';
import { BERRIES, Carrying, together } from './stacks';
import { BERRY_BUSH, ThingDef, ThingState, berriesOf, setBerries } from './things';

type States = Map<string, ThingState>;
/** How many can be picked of a bush. */
const onBush = (states: States, id: string) => Math.floor(berriesOf(states, id) / BERRIES_FILL + 1e-6);

export type PickPlan =
  | { ok: true; thing: ThingDef; taken: number; holding: Carrying }
  // Why not: no bush in reach; it is bare; it has too few left to pick; someone else eats at it; more was asked for than it
  // has; the arms hold something else, or as many as they can.
  | { ok: false; reason: 'none' | 'bare' | 'tooFew' }
  | { ok: false; reason: 'taken'; by: string }
  | { ok: false; reason: 'tooMany'; there: Carrying }
  | { ok: false; reason: 'otherKind' | 'full'; holding: Carrying };

/** What a pick would do: all that the nearest bush with berries gives, or `count`, as far as it fits. `eaterAt`: who else eats at one. */
export function planPick(things: ThingDef[], states: States, who: Actor, eaterAt: (thingId: string) => string | undefined, count?: number): PickPlan {
  const reach = thingsInReach(things, who, (kind) => kind === BERRY_BUSH);
  if (!reach.length) return { ok: false, reason: 'none' };
  const bush = reach.find((t) => !eaterAt(t.id) && onBush(states, t.id) > 0);
  if (!bush) {
    const [{ id }] = reach;
    const by = eaterAt(id);
    if (by && berriesOf(states, id) > 0) return { ok: false, reason: 'taken', by };
    return { ok: false, reason: berriesOf(states, id) > 0 ? 'tooFew' : 'bare' };
  }
  const { carrying } = who;
  if (carrying && carrying.kind !== BERRIES) return { ok: false, reason: 'otherKind', holding: carrying };
  const room = armsHold(who, BERRIES) - (carrying?.count ?? 0);
  if (carrying && room <= 0) return { ok: false, reason: 'full', holding: carrying };
  const there = onBush(states, bush.id);
  if (count !== undefined && count > there) return { ok: false, reason: 'tooMany', there: { kind: BERRIES, count: there } };
  const taken = Math.min(count ?? there, room);
  return { ok: true, thing: bush, taken, holding: together(BERRIES, carrying, { count: taken }) };
}

/** Does it: the arms hold more, the bush less. */
export function applyPick(states: States, who: Actor, { thing, taken, holding }: PickPlan & { ok: true }) {
  setBerries(states, thing.id, berriesOf(states, thing.id) - taken * BERRIES_FILL);
  who.carrying = holding;
}

export const pickCommands = {
  pick: answeredAtOnce({
    args: { playerId: v.string(), count: v.optional(v.number()) },
    plan: (town, { playerId, count }) => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      const eaterAt = (id: string) => [...town.players()].find((p) => p.eating?.thingId === id && p.id !== playerId)?.id;
      return planPick(town.things, town.world.things, hands.who, eaterAt, count);
    },
    apply: ({ world, playerOf }, { playerId }, plan) => applyPick(world.things, playerOf(playerId)!, plan),
    applied: (game, { playerId }, { thing, taken }) => game.log({ kind: 'berriesPicked', ...doer(game, playerId), bush: thing.id, count: taken }),
    refusal: (_, plan, town) => pickRefusal(plan, town.nameOf),
  }),
};
