// The command that begins a meal, declared as command.ts says: at a berry bush within reach (town-3xm.2), or of one of
// FOODS (foods.ts), carried or lying within reach (town-ryd.6). The player API refuses first, with the reason and what else
// there is to eat; the engine's refusal covers what changed in between.
// A meal goes on through a talk, and may be begun in one (town-eno.25), but not on the way over to one.
import { v } from 'convex/values';
import { Town, command } from './command';
import { FOODS, isFilling, isFood } from './foods';
import { withinReach } from './reach';
import { Helpless, helpless } from './rest';
import { BREAD } from './stacks';
import { foodNear } from './tableFood';
import { ThingDef, berriesOf } from './things';
import { PutDown, putDownWork, standStill } from './work';

type EatArgs = { playerId: string; thingId?: string; food?: string };
export type EatPlan =
  | { ok: true; bush: ThingDef }
  | { ok: true; food: string }
  | { ok: false; reason: 'noHunger' | Helpless | 'lifting' | 'meeting' | 'noFood' | 'none' | 'notThere' | 'bare' | 'taken' | 'full' };

function planEat(town: Town, { playerId, thingId, food = BREAD }: EatArgs): EatPlan {
  const no = (reason: (EatPlan & { ok: false })['reason']): EatPlan => ({ ok: false, reason });
  const who = town.playerOf(playerId);
  if (!who?.hunger) return no('noHunger');
  const out = helpless(who) ?? (who.lifting === undefined ? undefined : 'lifting');
  if (out) return no(out);
  if (town.meeting(playerId)) return no('meeting');
  const full = (who.hunger.value ?? 0) >= 100;
  if (thingId === undefined) {
    if (!isFood(food)) return no('noFood');
    if (!foodNear(town.world, town.things, who, food)) return no('none');
    return full && isFilling(food) ? no('full') : { ok: true, food };
  }
  const bush = town.things.find((t) => t.id === thingId);
  if (!bush || !withinReach(who.position, bush)) return no('notThere');
  if (berriesOf(town.world.things, bush.id) <= 0) return no('bare');
  if ([...town.players()].some((p) => p.id !== playerId && p.eating?.thingId === bush.id)) return no('taken');
  return full ? no('full') : { ok: true, bush };
}

/** As the engine has always said it. */
function errorOf({ playerId, thingId, food = BREAD }: EatArgs, reason: (EatPlan & { ok: false })['reason']): string {
  switch (reason) {
    case 'noHunger':
      return `No player with hunger: ${playerId}`;
    case 'fainted':
    case 'asleep':
    case 'collapsed':
    case 'lifting':
      return `Can't eat while ${reason}`;
    case 'meeting':
      return `Can't eat while one of the two is walking over to talk`;
    case 'noFood':
      return `${food} is no food`;
    case 'none':
      return `No ${food} to eat`;
    case 'notThere':
      return `Not next to ${thingId}`;
    case 'bare':
      return `${thingId} is bare`;
    case 'taken':
      return `Someone else is eating at ${thingId}`;
    case 'full':
      return 'Already full';
  }
}

export const eatCommands = {
  eat: command({
    // `food`: bread if it is not said; `label`: the bush as the player is told it, or that food; `because`: their reason (town-a4x.4).
    args: { playerId: v.string(), thingId: v.optional(v.string()), food: v.optional(v.string()), label: v.optional(v.string()), because: v.optional(v.string()) },
    plan: planEat,
    apply: (town, { playerId, label, because }, plan) => {
      const who = town.playerOf(playerId)!;
      standStill(who);
      const was: PutDown = { ...putDownWork(who, { stacks: town.world.stacks, canLie: town.canLie }) };
      // Bread is what is eaten when it is not said, as in what was saved before there was any other.
      who.eating = 'bush' in plan ? { thingId: plan.bush.id } : { breadLeft: FOODS[plan.food].ms, ...(plan.food === BREAD ? {} : { food: plan.food }) };
      who.commitment = { kind: 'eat', since: town.now, ...(label ? { label } : {}), ...(because ? { because } : {}) };
      return Object.keys(was).length ? [{ what: 'putDown', playerId, was }] : [];
    },
    error: (args, { reason }) => errorOf(args, reason),
  }),
};
