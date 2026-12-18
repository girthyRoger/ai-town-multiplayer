// Things (town-3xm, the things pattern): objects in the world that players act on, found by kind
// ("berry bush"), never by a name of their own. The map defines where they are (data/town-map.js
// `things`, from data/map/objects.json); their state (a bush's berries) lives in the world.
//
// Berry bushes (town-3xm.2): a full bush holds one meal, enough to take a player from empty to full.
// Next to a bush with berries, `eat` fills the meter over EAT_FILL_MS of game time, taking the berries
// it eats from the bush. Eating stops when the player is full, the bush is bare, they move, stop,
// start a conversation or leave. A bare bush regrows all its berries REGROW_MS after it went bare.
// One player eats at a bush at a time.

import { Infer, v } from 'convex/values';
import { Point } from '../util/types';
import type { Place } from './worldMap';
import { compassDirection, Direction, nearestCell, sightRange } from './vision';

export const BERRY_BUSH = 'berry bush';
// Berries in a full bush, in meter points: one meal from empty to full.
export const BUSH_MEAL = 100;
// Game time to fill the meter from 0 to 100 while eating.
export const EAT_FILL_MS = 20_000;
// Game time from a bush going bare to its berries being back.
export const REGROW_MS = 10 * 60_000;
// How tall a bush counts as, for how far away it can be seen (vision.ts, sightRange).
const BUSH_HEIGHT = 1;

// Where a thing is: from the map.
export const thingDef = v.object({
  id: v.string(),
  kind: v.string(),
  cells: v.array(v.array(v.number())),
  // The id of the place it is said to be by, set in the map when that is not simply the nearest
  // one (town-hld.42: the copse bush stands a cell nearer the pond).
  near: v.optional(v.string()),
});
export type ThingDef = Infer<typeof thingDef>;

// A thing's state in the world. Only bushes that are not full have one.
export const thingState = v.object({
  id: v.string(),
  berries: v.number(),
  // Game time left until a bare bush regrows.
  bareFor: v.optional(v.number()),
});
export type ThingState = Infer<typeof thingState>;

// What a player is eating at.
export const eatingValidator = v.object({ thingId: v.string() });
export type Eating = Infer<typeof eatingValidator>;

export type StopEatingReason = 'full' | 'bare' | 'moved' | 'stopped' | 'talking';

export function berriesOf(states: Map<string, ThingState>, id: string): number {
  return states.get(id)?.berries ?? BUSH_MEAL;
}

/** On or next to (8 neighbours) one of the thing's cells. */
export function withinReach(position: Point, thing: ThingDef): boolean {
  const x = Math.round(position.x);
  const y = Math.round(position.y);
  return thing.cells.some(([cx, cy]) => Math.abs(cx - x) <= 1 && Math.abs(cy - y) <= 1);
}

function asPlace(thing: ThingDef): Place {
  return { id: thing.id, name: thing.kind, classId: '', description: '', height: BUSH_HEIGHT, blocksSight: false, cells: thing.cells };
}

export function thingRange(thing: ThingDef): number {
  return sightRange(BUSH_HEIGHT, thing.cells.length);
}

/** The thing's cell nearest `from`, and the distance to it. */
export function thingDistance(thing: ThingDef, from: Point) {
  return nearestCell(asPlace(thing), from);
}

/** The named place nearest the thing ("by the copse"). */
export function placeBy(thing: ThingDef, places: Place[]): { id: string; name: string } | null {
  const named = thing.near && places.find((p) => p.id === thing.near);
  if (named) return { id: named.id, name: named.name };
  let best: { place: Place; d: number } | null = null;
  for (const place of places) {
    for (const [x, y] of thing.cells) {
      const d = nearestCell(place, { x, y }).distance;
      if (!best || d < best.d) best = { place, d };
    }
  }
  return best && { id: best.place.id, name: best.place.name };
}

export type ThingInView = {
  id: string;
  kind: string;
  // A bush: whether it has berries.
  state: 'berries' | 'bare';
  // Someone eating at it: "you", their name, or "someone" out of view.
  eatenBy?: string;
  distance: number;
  direction: Direction | null;
  nearest: Point;
  near: { id: string; name: string } | null;
  // What can be done there now (the verbs: eat).
  actions: string[];
  cells: number[][];
};

/** The things `from` can see, nearest first. */
export function thingsInView(opts: {
  from: Point;
  meId?: string;
  things: ThingDef[];
  states: Map<string, ThingState>;
  places: Place[];
  eaterOf: (thingId: string) => string | undefined;
  nameOf: (playerId: string) => string;
  canSeePlayer: (playerId: string) => boolean;
}): ThingInView[] {
  const out: ThingInView[] = [];
  for (const thing of opts.things) {
    const { cell, distance: d } = thingDistance(thing, opts.from);
    if (!(d <= thingRange(thing))) continue;
    const berries = berriesOf(opts.states, thing.id) > 0;
    const eater = opts.eaterOf(thing.id);
    const eatenBy =
      eater === undefined
        ? undefined
        : eater === opts.meId
          ? 'you'
          : opts.canSeePlayer(eater)
            ? opts.nameOf(eater)
            : 'someone';
    out.push({
      id: thing.id,
      kind: thing.kind,
      state: berries ? 'berries' : 'bare',
      ...(eatenBy ? { eatenBy } : {}),
      distance: Math.round(d * 100) / 100,
      direction: compassDirection(opts.from, cell),
      nearest: cell,
      near: placeBy(thing, opts.places),
      actions: berries && (eater === undefined || eater === opts.meId) ? ['eat'] : [],
      cells: thing.cells,
    });
  }
  out.sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id));
  return out;
}

/** "a berry bush 4 cells north-west, by the copse" */
export function describeThing(t: ThingInView): string {
  const cells = Math.round(t.distance);
  const where = cells === 0 || !t.direction ? 'right here' : `${cells} cell${cells === 1 ? '' : 's'} ${t.direction}`;
  return `a ${t.kind} ${where}${t.near ? `, by ${t.near.name}` : ''}`;
}

/** Is `query` a kind of thing ("berry bush", "the berry bushes", "bush")? Returns the kind. */
export function kindOf(query: string): string | null {
  const q = query.trim().toLowerCase().replace(/^(a|an|the)\s+/, '').replace(/\s+/g, ' ');
  return ['berry bush', 'berry bushes', 'bush', 'bushes', 'berries'].includes(q) ? BERRY_BUSH : null;
}
