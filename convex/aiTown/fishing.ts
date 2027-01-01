// Fishing (town-8lk.1). The map has fishing spots at the water; a player standing on one, with nothing in their
// arms but raw fish, can `fish`. It is an activity as baking is (crafting.ts): one fish after another into their
// arms, until they walk, stop, faint or fall asleep, or carry all the raw fish they can. One player
// fishes at a spot at a time. The water never runs out, and no tool is needed.
//
// When the next fish is caught is chance (chance.ts): each time is worked out from the seed sent with the command,
// and leaves the seed for the next (`nextCatch`).
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which answers before the
// engine has applied the command) decide in the same way. The command itself is in fishingCommands.ts.

import type { Actor } from './actor';
import { chance } from './chance';
import { thingsInReach } from './containers';
import type { Fishing } from './crafting';
import { FISHING_SPOT } from './reach';
import { armsHold } from './body';
import { Carrying, RAW_FISH, together } from './stacks';
import type { ThingDef } from './things';
import { InSpirits, timed } from './workSpeed';

export { FISHING_SPOT };

const MINUTE = 60_000;
/** Game time to a catch, in a neutral mood: a bell curve, held to `least` and `most` (town-8lk.15). */
export const CATCH = { mean: 5 * MINUTE, deviation: 2 * MINUTE, least: 2 * MINUTE, most: 9 * MINUTE };

/** The game time until the next fish, in a neutral mood, and the seed for the one after it. */
export function nextCatch(seed: number): { left: number; seed: number } {
  const a = chance(seed);
  const b = chance(a.seed);
  // Box and Muller's way from two even draws to one from a bell curve. `1 -`, as the logarithm of 0 is none.
  const bell = Math.sqrt(-2 * Math.log(1 - a.value)) * Math.cos(2 * Math.PI * b.value);
  const time = Math.round(CATCH.mean + bell * CATCH.deviation);
  return { left: Math.min(CATCH.most, Math.max(CATCH.least, time)), seed: b.seed };
}

/** The same for someone fishing in the mood they began in (workSpeed.ts): the wait and its limits alike. `wait`: as it is in a neutral one. */
export function waitForFish(seed: number, how: InSpirits) {
  const next = nextCatch(seed);
  return { seed: next.seed, wait: next.left, ...timed(next.left, how) };
}

/** Why the arms can't take another raw fish. */
const noRoom = ({ carrying, ...who }: Pick<Actor, 'carrying' | 'body'>) =>
  !carrying ? undefined : carrying.kind !== RAW_FISH ? ('otherKind' as const) : carrying.count >= armsHold(who, RAW_FISH) ? ('full' as const) : undefined;

export type FishPlan =
  | { ok: true; thing: ThingDef }
  // Why not: no spot where they stand; someone else is fishing there; the arms hold something else, or as much
  // raw fish as they can.
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'taken'; by: string }
  | { ok: false; reason: 'otherKind' | 'full'; holding: Carrying };

/** Whether a player could fish where they stand. `fisherOf`: who else is fishing at a spot. */
export function planFish(things: ThingDef[], who: Actor, fisherOf: (thingId: string) => string | undefined): FishPlan {
  const [thing] = thingsInReach(things, who, (kind) => kind === FISHING_SPOT);
  if (!thing) return { ok: false, reason: 'none' };
  const by = fisherOf(thing.id);
  if (by) return { ok: false, reason: 'taken', by };
  const problem = noRoom(who);
  return problem ? { ok: false, reason: problem, holding: who.carrying! } : { ok: true, thing };
}

/** Fishes on for `dt` of game time. `caught`: a fish is, that took so long at the usual speed. Returns why it is over, or undefined while it goes on. */
export function workFish(things: ThingDef[], who: Actor, work: Fishing, dt: number, caught: (ms: number) => void = () => {}): 'gone' | 'armsFull' | 'otherKind' | undefined {
  if (!thingsInReach(things, who, (kind) => kind === FISHING_SPOT).some((t) => t.id === work.thingId)) return 'gone';
  for (let time = dt; ; ) {
    const problem = noRoom(who);
    if (problem) return problem === 'full' ? 'armsFull' : problem;
    if (time < work.left) {
      work.left -= time;
      return undefined;
    }
    time -= work.left;
    who.carrying = together(RAW_FISH, who.carrying, { count: 1 });
    work.done += 1;
    caught(work.wait ?? CATCH.mean);
    Object.assign(work, waitForFish(work.seed, work));
  }
}
