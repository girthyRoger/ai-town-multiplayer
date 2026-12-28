// Fires (town-8lk.3, town-8lk.6, town-b4k.10): the fire pit's, the stove's, the oven's, and the furnace's. One rule for all that burn logs: a fire holds up to
// MAX_LOGS logs, which burn one at a time, each for as long as its kind of fire takes; it is lit while there is wood in it
// and out when there is none. Wood is put in as flour is put into the oven (`put`, containers.ts), and that lights it. It
// burns in game time, so not while the town is empty, as bare bushes and felled trees count down.
//
// A furnace's is fed by the work done at it (`fedBy`, town-eno.21): each bar begun or done there has it burn for its whole time again,
// and the wood in it is goods, used up with the ore. In all else it is a fire as the others are.
//
// What is stored is one number, `burnsFor`: the game time for which all the wood in it lasts. How many logs that is, the
// one burning among them, follows from it.
//
// Players are told whether it is lit, and how long it will burn in words; the spectator's page is told hours.
import { distance } from '../util/geometry';
import type { Actor } from './actor';
import { buildingOf, isUpstairs } from './areas';
import { DAY_MS } from './clock';
import type { ThingDef, ThingState } from './things';

export const FIRE_PIT = 'fire pit';
/** The pot over a fire in the public building. */
export const STOVE = 'stove';
export const OVEN = 'oven';
/** The fire of a house (town-mzt.7). */
export const FIREPLACE = 'fireplace';
/** Where ore is smelted (recipeTable.ts). */
export const FURNACE = 'furnace';

// Six town hours: five logs last thirty.
const CAMPFIRE = { logMs: DAY_MS / 4 };
/**
 * The kinds of thing with a fire, and how long one log burns in each. Another is a row here, and one in CONTAINERS. `as`: the
 * kind that it does the same as in everything, so that what is made at the one is made at the other (`worksAs`). `fedBy`: work
 * lights it, and no log is put on it; `logMs` is then how long it stays lit after that.
 */
export const FIRES: Record<string, { logMs: number; as?: string; fedBy?: 'work' }> = {
  [FIRE_PIT]: CAMPFIRE,
  // A campfire with a roof over it: it comes with the house, and stays when it goes out (town-mzt.7).
  [FIREPLACE]: { ...CAMPFIRE, as: FIRE_PIT },
  // As long: a trial number.
  [STOVE]: { logMs: DAY_MS / 4 },
  // Three: five last fifteen.
  [OVEN]: { logMs: DAY_MS / 8 },
  [FURNACE]: { logMs: DAY_MS / 4, fedBy: 'work' },
};
/** The most logs in a fire at once, the one burning among them. */
export const MAX_LOGS = 5;

type States = Map<string, ThingState>;
type Fire = Pick<ThingDef, 'id' | 'kind'>;
export const hasFire = (kind: string) => Object.hasOwn(FIRES, kind);
/** Whether its fire is of the logs put into it: without one it is out, and nothing is made there. */
export const burnsLogs = (kind: string) => hasFire(kind) && !FIRES[kind].fedBy;
/** The kind of thing that a recipe names for one of a kind: a fire pit, for a fireplace. */
export const worksAs = (kind: string) => (hasFire(kind) && FIRES[kind].as) || kind;
const burnsFor = (states: States, { id }: Fire) => states.get(id)?.burnsFor ?? 0;
export const isLit = (states: States, fire: Fire) => burnsFor(states, fire) > 0;
/** The logs in it, the one burning counted. */
export const logsIn = (states: States, fire: Fire) => Math.ceil(burnsFor(states, fire) / FIRES[fire.kind].logMs);

function setBurning(states: States, id: string, ms: number) {
  const { burnsFor: _, ...rest } = states.get(id) ?? { id };
  // A thing that is as the map starts it has no state.
  if (ms > 0) states.set(id, { ...rest, burnsFor: ms });
  else if (Object.keys(rest).length > 1) states.set(id, rest);
  else states.delete(id);
}

/** Puts in `count` more logs: they burn after those in it, and light it if it was out. */
export const addLogs = (states: States, fire: Fire, count: number) => setBurning(states, fire.id, burnsFor(states, fire) + count * FIRES[fire.kind].logMs);
/** Work is done at a thing: a fire that work feeds burns for its whole time again. */
export function stoke(states: States, fire: Fire) {
  if (hasFire(fire.kind) && !burnsLogs(fire.kind)) setBurning(states, fire.id, FIRES[fire.kind].logMs);
}
/** For a host: just so many logs in it, none of them burnt down. */
export const setLogs = (states: States, fire: Fire, count: number) => setBurning(states, fire.id, count * FIRES[fire.kind].logMs);

/** How near a fire has to be to someone who sleeps by it, in cells: trial number (town-b4k.12). */
export const BY_FIRE_CELLS = 5;
/** Whether a fire burns near someone, in their room, or out in the town as they are; or anywhere on the floor below them, which warms the one above (town-1cf.2). */
export const litFireNear = (things: ThingDef[], states: States, { position, inside }: Pick<Actor, 'position' | 'inside'>): boolean =>
  things.some(
    (t) =>
      hasFire(t.kind) && isLit(states, t) &&
      (t.area === inside ? t.cells.some(([x, y]) => distance(position, { x, y }) <= BY_FIRE_CELLS) : isUpstairs(inside) && t.area === buildingOf(inside)),
  );

/** `dt` of game time passes: every fire burns down, and goes out with its last log. */
export function tickFires(states: States, dt: number) {
  for (const { id, burnsFor } of [...states.values()]) if (burnsFor !== undefined) setBurning(states, id, burnsFor - dt);
}

// How long a fire will still burn, as players are told it: by the town's day, which they know.
const LASTS = [
  { upTo: DAY_MS / 4, words: 'up to a quarter of a day' },
  { upTo: DAY_MS / 2, words: 'up to half a day' },
  { upTo: DAY_MS, words: 'up to a day' },
  { upTo: Infinity, words: 'more than a day' },
];
export type FireWord = 'lit' | 'out';
/** A fire as players are told of it. `burns`: how long the wood in it lasts, of one that is lit. */
export function fireShown(states: States, fire: Fire): { fire: FireWord; burns?: string } {
  const ms = burnsFor(states, fire);
  return ms > 0 ? { fire: 'lit', burns: LASTS.find((l) => ms <= l.upTo)!.words } : { fire: 'out' };
}

/** A fire as the page shows it: the logs in it, how much of all it could hold is left, and the town hours until it goes out. */
export function fireView(states: States, fire: Fire): { lit: boolean; logs: number; left: number; hours: number } {
  const ms = burnsFor(states, fire);
  return { lit: ms > 0, logs: logsIn(states, fire), left: ms / FIRES[fire.kind].logMs, hours: ms > 0 ? Math.max(1, Math.round((24 * ms) / DAY_MS)) : 0 };
}
