// Where something is, in the words a CLI is told it (epic town-zy8): one that knows the ground (contract 0.4.18), by its
// cells (cells.ts); an older one, by how far off it is and which way. What `look` sends of all that is in view is in
// groundView.ts.
import { GROUND_CONTRACT, knows } from '../contract';
import { distance } from '../util/geometry';
import type { Point } from '../util/types';
import { BUILDS } from './builds';
import { Cells, cellText, whereText } from './cells';
import { FIRE_PIT } from './fires';
import { Direction, compassDirection } from './vision';

export const knowsGround = (contract: string | undefined) => knows(contract, GROUND_CONTRACT);

/** What a kind of thing is called: a fire pit is a campfire, now that players make them (town-b4k). */
export const kindName = (contract: string | undefined, kind: string) => (kind === FIRE_PIT && knowsGround(contract) ? BUILDS[FIRE_PIT].names[0] : kind);

const cellsAway = (n: number) => `${n} cell${n === 1 ? '' : 's'}`;

type Away = { distance: number; direction: Direction | null; near: { name: string } | null };
/** "4 cells north-west, by the copse" */
export function whereIs(t: Away): string {
  const cells = Math.round(t.distance);
  const where = cells === 0 || !t.direction ? 'right here' : `${cellsAway(cells)} ${t.direction}`;
  return `${where}${t.near ? `, by ${t.near.name}` : ''}`;
}

/** "at (30, 16)", "at 25: 36-38"; to an older CLI, `whereIs`. */
export const whereTold = (contract: string | undefined, t: Away & { cells: Cells }) => (knowsGround(contract) ? `at ${whereText(t.cells)}` : whereIs(t));

/** Someone is not within reach: "Bram is at (41, 21), 2 cells away: too far to trade." */
export function tooFar(contract: string | undefined, me: Point, name: string, at: Point, to: string): string {
  const away = distance(me, at);
  return knowsGround(contract)
    ? `${name} is at ${cellText(at)}, ${cellsAway(Math.round(away))} away: too far to ${to}.`
    : `${name} is ${whereIs({ distance: away, direction: compassDirection(me, at), near: null })}: too far away to ${to}.`;
}
