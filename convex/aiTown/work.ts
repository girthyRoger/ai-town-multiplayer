// Putting down what one is at (town-8lk.1): eating, work on the soil or at a thing, and a walk. The rules here
// work on plain data, as in stacks.ts, so that a command that starts something (fishing.ts) can do it in the
// engine and in the player API's replay alike. Telling the end is the engine's (`Player.tellAte`, `tellWorked`).
import type { Actor } from './actor';
import { WORK_COMMITMENTS } from './commitment';
import { workOf } from './crafting';

/** The work someone was at. */
export type Worked = Pick<Actor, 'tilling' | 'farming' | 'crafting'>;
/** What someone was at when they began something else. */
export type PutDown = Worked & Pick<Actor, 'eating'>;

/** Stops where they are: no walk, and no account of why the last one ended. */
export function standStill(who: Pick<Actor, 'pathfinding' | 'lastStop' | 'speed'>) {
  delete who.pathfinding;
  delete who.lastStop;
  who.speed = 0;
}

/** Ends their eating; what it was, or undefined. */
export function putDownFood(who: Actor): Actor['eating'] {
  const { eating } = who;
  if (!eating) return undefined;
  delete who.eating;
  if (who.commitment?.kind === 'eat') delete who.commitment;
  return eating;
}

/** Ends their work; what it was, or undefined. */
export function putDownWork(who: Actor): Worked | undefined {
  const work = workOf(who);
  if (!work) return undefined;
  const { tilling, farming, crafting } = who;
  delete who.tilling;
  delete who.farming;
  delete who.crafting;
  if (who.commitment?.kind === WORK_COMMITMENTS[work]) delete who.commitment;
  return { ...(tilling ? { tilling } : {}), ...(farming ? { farming } : {}), ...(crafting ? { crafting } : {}) };
}
