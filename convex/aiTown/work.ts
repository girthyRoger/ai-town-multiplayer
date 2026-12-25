// Beginning work at a thing, and putting down what one is at (town-8lk.1): eating, work on the soil or at a thing, and a walk. The rules here
// work on plain data, as in stacks.ts, so that a command that starts something (fish, chop, bake, cook) can do it in the
// engine and in the player API's replay alike. Telling the end is the engine's (`Player.tellAte`, `tellWorked`).
import type { Point } from '../util/types';
import type { Actor } from './actor';
import { Ground, OffTheFire, offTheFire } from './recipes';
import type { Town } from './command';
import { WORK_COMMITMENTS } from './commitment';
import { Crafting, workOf } from './crafting';

/** The work someone was at. `off`: what they were cooking that is not done, back with them. */
export type Worked = Pick<Actor, 'tilling' | 'farming' | 'crafting'> & { off?: OffTheFire };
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

/** Ends their work; what it was, or undefined. `ground`: where what they were cooking goes that their arms can't take. */
export function putDownWork(who: Actor, ground: Ground): Worked | undefined {
  const work = workOf(who);
  if (!work) return undefined;
  const { tilling, farming, crafting } = who;
  delete who.tilling;
  delete who.farming;
  delete who.crafting;
  if (who.commitment?.kind === WORK_COMMITMENTS[work]) delete who.commitment;
  const off = offTheFire(ground, who, crafting);
  return { ...(off ? { off } : {}), ...(tilling ? { tilling } : {}), ...(farming ? { farming } : {}), ...(crafting ? { crafting } : {}) };
}

/** What someone was at when they began something else is over, and they are told so (happenings.ts). */
export type WorkHappened = { what: 'putDown'; playerId: string; was: PutDown };

/** Someone begins work at a thing: they stand still, put down what they were at, and turn to `towards`. */
export function beginWork(town: Town, playerId: string, crafting: Crafting, { because, towards }: { because?: string; towards?: Point }): WorkHappened[] {
  const who = town.playerOf(playerId)!;
  standStill(who);
  const eating = putDownFood(who);
  const was: PutDown = { ...(eating ? { eating } : {}), ...putDownWork(who, { stacks: town.world.stacks, canLie: town.canLie }) };
  who.crafting = crafting;
  who.commitment = { kind: WORK_COMMITMENTS[crafting.doing], since: town.now, ...(because ? { because } : {}) };
  const [dx, dy] = towards ? [towards.x - Math.round(who.position.x), towards.y - Math.round(who.position.y)] : [0, 0];
  if (dx || dy) who.facing = { dx: Math.sign(dx), dy: dx ? 0 : Math.sign(dy) };
  return Object.keys(was).length ? [{ what: 'putDown', playerId, was }] : [];
}
