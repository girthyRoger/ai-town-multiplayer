// Sitting at the draughts table (town-7lw.1): a table with a chair on either side of it, players left
// and right (data/map/objects.json). Its cells run from one chair to the other, table in between, and
// are blocked like any furniture, so only who sits there is ever on them.
//
// A seated player is awake: they can talk, eat and carry. Whatever takes them off the chair (a walk, a
// door, sleep, `town stop`) first puts them on the floor beside it (Player.standUp). Who sits where is
// read from the players, so a chair is free as soon as its player has left it or the town.
import { Infer, v } from 'convex/values';
import { Point, point } from '../util/types';
import type { ThingDef } from './things';

export const DRAUGHTS_TABLE = 'draughts table';

export const seatValidator = v.object({
  thingId: v.string(),
  // Which chair: 0 on the left, facing right; 1 on the right, facing left.
  chair: v.number(),
  // The floor beside it: where they get up to, and put down what they carry.
  beside: point,
});
export type Seat = Infer<typeof seatValidator>;
type Sitter = { id: string; seat?: Seat };

export const CHAIRS = [0, 1];

/** The cell of a chair, and which way someone on it faces: the table. */
export function chairAt(table: Pick<ThingDef, 'cells'>, chair: number): { position: Point; facing: { dx: number; dy: number } } {
  const [x, y] = chair === 0 ? table.cells[0] : table.cells[table.cells.length - 1];
  return { position: { x, y }, facing: { dx: chair === 0 ? 1 : -1, dy: 0 } };
}

/** Who sits at a table, by chair; undefined where a chair is free. */
export function sittersAt<P extends Sitter>(players: Iterable<P>, tableId: string): Array<P | undefined> {
  const seated = [...players].filter((p) => p.seat?.thingId === tableId);
  return CHAIRS.map((chair) => seated.find((p) => p.seat!.chair === chair));
}

/** The free chair nearest `from`, or undefined when both are taken. */
export function freeChair(table: Pick<ThingDef, 'cells'>, sitters: unknown[], from: Point): number | undefined {
  const away = (chair: number) => {
    const { x, y } = chairAt(table, chair).position;
    return Math.hypot(x - from.x, y - from.y);
  };
  return CHAIRS.filter((chair) => !sitters[chair]).sort((a, b) => away(a) - away(b))[0];
}

/** At the same table: they talk across it, without getting up. */
export const tablemates = (a: { seat?: Seat }, b: { seat?: Seat }) => !!a.seat && a.seat.thingId === b.seat?.thingId;

/** What is told of a table, from the names of who sits at it. */
export function tableText(names: string[]): string {
  if (names.length === 0) return 'a table for two; nobody is playing';
  const you = names[0] === 'you';
  if (names.length === 1) return `${names[0]} ${you ? 'are' : 'is'} seated; one chair is free`;
  return `${names.join(' and ')} are seated`;
}
