// Fishing (town-8lk.1). The map has fishing spots at the water; a player standing on one, with nothing in their
// arms but raw fish, can `fish`. It is an activity as baking is (crafting.ts): one fish after another into their
// arms, until they walk, stop, talk, faint or fall asleep, or carry all the raw fish they can. One player
// fishes at a spot at a time. The water never runs out, and no tool is needed.
//
// When the next fish is caught is chance, and the engine's steps and the player API's replay of a command must
// come to the same. So the player API draws a number once, `seed`, and sends it with the command; each time is
// worked out from it, and leaves the number for the next (`nextCatch`).
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which answers before the
// engine has applied the command) decide in the same way. The command itself is in fishingCommands.ts.

import type { Actor } from './actor';
import { thingsInReach } from './containers';
import type { Crafting } from './crafting';
import { FISHING_SPOT } from './reach';
import { Carrying, RAW_FISH, stackLimit, together } from './stacks';
import type { ThingDef } from './things';

export { FISHING_SPOT };

const MINUTE = 60_000;
/** Game time to a catch: a bell curve, held to `least` and `most`. */
export const CATCH = { mean: 10 * MINUTE, deviation: 3 * MINUTE, least: 2 * MINUTE, most: 15 * MINUTE };

/** A number from 0 up to 1 out of a seed, and the seed after it (mulberry32). */
function chance(seed: number): { value: number; seed: number } {
  const next = (seed + 0x6d2b79f5) >>> 0;
  let t = Math.imul(next ^ (next >>> 15), next | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { value: ((t ^ (t >>> 14)) >>> 0) / 2 ** 32, seed: next };
}
/** A seed, of a number from 0 up to 1. */
export const seedOf = (random: number) => Math.floor(random * 2 ** 32);

/** The game time until the next fish, and the seed for the one after it. */
export function nextCatch(seed: number): { left: number; seed: number } {
  const a = chance(seed);
  const b = chance(a.seed);
  // Box and Muller's way from two even draws to one from a bell curve. `1 -`, as the logarithm of 0 is none.
  const bell = Math.sqrt(-2 * Math.log(1 - a.value)) * Math.cos(2 * Math.PI * b.value);
  const time = Math.round(CATCH.mean + bell * CATCH.deviation);
  return { left: Math.min(CATCH.most, Math.max(CATCH.least, time)), seed: b.seed };
}

/** Why the arms can't take another raw fish. */
const noRoom = (carrying: Carrying | undefined) =>
  !carrying ? undefined : carrying.kind !== RAW_FISH ? ('otherKind' as const) : carrying.count >= stackLimit(RAW_FISH) ? ('full' as const) : undefined;

/** Who of these is fishing at a spot, if anyone. */
export const fisherAt = <P extends { crafting?: Crafting }>(players: Iterable<P>, thingId: string): P | undefined =>
  [...players].find((p) => p.crafting?.doing === 'fishing' && p.crafting.thingId === thingId);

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
  const problem = noRoom(who.carrying);
  return problem ? { ok: false, reason: problem, holding: who.carrying! } : { ok: true, thing };
}

type Fishing = Crafting & { doing: 'fishing' };
/** Fishes on for `dt` of game time. Returns why it is over, or undefined while it goes on. */
export function workFish(things: ThingDef[], who: Actor, work: Fishing, dt: number): 'gone' | 'armsFull' | 'otherKind' | undefined {
  if (!thingsInReach(things, who, (kind) => kind === FISHING_SPOT).some((t) => t.id === work.thingId)) return 'gone';
  for (let time = dt; ; ) {
    const problem = noRoom(who.carrying);
    if (problem) return problem === 'full' ? 'armsFull' : problem;
    if (time < work.left) {
      work.left -= time;
      return undefined;
    }
    time -= work.left;
    who.carrying = together(RAW_FISH, (who.carrying?.count ?? 0) + 1, who.carrying?.age);
    work.done += 1;
    Object.assign(work, nextCatch(work.seed));
  }
}
