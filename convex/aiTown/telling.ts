// Where something is, in the words a CLI is told it (epic town-zy8): one that knows the ground (contract 0.4.18), by its
// cells (cells.ts); an older one, by how far off it is and which way. What `look` sends of all that is in view is in
// groundView.ts.
import { GROUND_CONTRACT, knows } from '../contract';
import { distance } from '../util/geometry';
import type { Point } from '../util/types';
import { areaName } from './areas';
import { BUILDS } from './builds';
import { Cells, cellText, keyed, whereText } from './cells';
import { FIRE_PIT } from './fires';
import { aThing } from './names';
import { hasFront, withinReach } from './reach';
import type { ThingDef } from './things';
import { tileProps, topTile } from './tileClasses';
import { kindFor } from './toldKinds';
import { Direction, className, compassDirection } from './vision';
import type { SerializedWorldMap, WorldMap } from './worldMap';

export const knowsGround = (contract: string | undefined) => knows(contract, GROUND_CONTRACT);

/** What a kind of thing is called: a fire pit is a campfire, now that players make them (town-b4k); to an older CLI, the kind it is told it is (toldKinds.ts). */
export const kindName = (contract: string | undefined, kind: string) => (kind === FIRE_PIT && knowsGround(contract) ? BUILDS[FIRE_PIT].names[0] : kindFor(contract, kind) ?? kind);

/**
 * What is on a cell, as a player would call it: `thing`, if one is (`thingsByCell`, farming.ts), or else the ground. "the east
 * house", "a campfire", "the pond"; undefined: ground there is no word for.
 */
export function whatIsAt({ places = [], bgTiles }: Pick<SerializedWorldMap, 'places' | 'bgTiles'>, x: number, y: number, thing: ThingDef | undefined): string | undefined {
  // A building is a place too, and has its name.
  if (thing) return places.find((p) => p.id === thing.id)?.name ?? aThing(kindName(GROUND_CONTRACT, thing.kind));
  const { classId } = tileProps(topTile({ bgTiles }, x, y)) ?? {};
  if (!classId) return undefined;
  // The place it is part of, if that is of such cells: "the pond", but not the meadow for flowers in it.
  const place = places.find((p) => p.classId === classId && p.cells.some(([cx, cy]) => cx === x && cy === y));
  return place?.name ?? className(classId);
}

const cellsAway = (n: number) => `${n} cell${n === 1 ? '' : 's'}`;

type Away = { distance: number; direction: Direction | null; near: { name: string } | null };
/** "4 cells north-west, by the copse" */
export function whereIs(t: Away): string {
  const cells = Math.round(t.distance);
  const where = cells === 0 || !t.direction ? 'right here' : `${cellsAway(cells)} ${t.direction}`;
  return `${where}${t.near ? `, by ${t.near.name}` : ''}`;
}

/** "at (30, 16)", "at 25: 36-38"; to an older CLI, `whereIs`. */
export const whereTold = (contract: string | undefined, t: Away & { cells: Cells }) => (knowsGround(contract) ? `at ${keyed(whereText(t.cells))}` : whereIs(t));

/** What someone stands in front of, by its name: a thing that is used from there alone, or a building, at its door, or its stairs, inside (town-zy8.8). */
export function inFrontOf({ things, areas }: Pick<WorldMap, 'things' | 'areas'>, at: Point): string | undefined {
  const thing = things.find((t) => (t.leads || hasFront(t.kind)) && withinReach(at, t));
  return thing && (thing.leads && !thing.area ? areaName(areas, thing.leads) : `the ${thing.kind}`);
}

/** Someone is not within reach: "Bram is at (41, 21), 2 cells away: too far to trade." */
export function tooFar(contract: string | undefined, me: Point, name: string, at: Point, to: string): string {
  const away = distance(me, at);
  return knowsGround(contract)
    ? `${name} is at ${cellText(at)}, ${cellsAway(Math.round(away))} away: too far to ${to}.`
    : `${name} is ${whereIs({ distance: away, direction: compassDirection(me, at), near: null })}: too far away to ${to}.`;
}
