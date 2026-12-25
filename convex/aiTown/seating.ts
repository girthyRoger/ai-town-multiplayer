// Sitting (town-7lw.1): the kinds of thing one can sit at, a row each in SEATING_KINDS, and who sits
// where. `sit` works on any thing whose kind has a row. Chairs are cells of the thing, blocked like any
// furniture, so only who sits there is ever on them.
//
// A seated player is awake: they can talk, eat and carry. Whatever takes them off the chair (a walk, a
// door, sleep, `town stop`) first puts them on the floor beside it (Player.standUp). Who sits where is
// read from the players, so a chair is free as soon as its player has left it or the town.
import { Infer, v } from 'convex/values';
import { Point, point } from '../util/types';
import { DRAUGHTS_CONTRACT } from '../contract';
import { leftTable } from './draughts';
import type { Game } from './game';
import type { ThingDef } from './things';

export const DRAUGHTS_TABLE = 'draughts table';

export const seatValidator = v.object({
  thingId: v.string(),
  // The thing's kind, a key of SEATING_KINDS.
  kind: v.string(),
  // Which of its chairs, by its row's order.
  chair: v.number(),
  // The floor beside it: where they get up to, and put down what they carry.
  beside: point,
});
export type Seat = Infer<typeof seatValidator>;
type Sitter = { id: string; seat?: Seat };
type Chair = { position: Point; facing: { dx: number; dy: number } };
type Table = Pick<ThingDef, 'id' | 'kind' | 'cells'>;

/** Why a seat is given up: its player got up, left the town, died, or the map no longer has it there. */
export type SeatLeft = 'left' | 'gone' | 'died' | 'moved';

export type SeatingKind = {
  // Its chairs, from its cells: where each stands, and which way someone on it faces.
  chairs: (cells: ThingDef['cells']) => Chair[];
  // What someone who only sits there is doing.
  activity: string;
  // What is told of it, from the names of who sits there ("you" first).
  text: (names: string[]) => string;
  // The first contract that is told of it.
  contract: string;
  // What giving up the seat does, beyond getting up.
  onLeave?: (game: Game, player: { id: string }, how: SeatLeft) => void;
};

/** A chair at either end of a row or column of cells, facing the other. */
function acrossFromEachOther(cells: ThingDef['cells']): Chair[] {
  const [[ax, ay], [bx, by]] = [cells[0], cells[cells.length - 1]];
  const [dx, dy] = [Math.sign(bx - ax), Math.sign(by - ay)];
  // `|| 0`: never -0.
  return [
    { position: { x: ax, y: ay }, facing: { dx, dy } },
    { position: { x: bx, y: by }, facing: { dx: -dx || 0, dy: -dy || 0 } },
  ];
}

export const SEATING_KINDS: Record<string, SeatingKind> = {
  [DRAUGHTS_TABLE]: {
    chairs: acrossFromEachOther,
    activity: 'sitting at the draughts table',
    text: tableText,
    contract: DRAUGHTS_CONTRACT,
    onLeave: (game, player, how) => leftTable(game, player, how),
  },
};
export const isSeating = (kind: string) => Object.hasOwn(SEATING_KINDS, kind);

/** A chair of a table: its cell, and which way someone on it faces. Undefined when it has no such chair. */
export const chairAt = (table: Pick<Table, 'kind' | 'cells'>, chair: number): Chair | undefined =>
  SEATING_KINDS[table.kind]?.chairs(table.cells)[chair];

/** Who sits at a table, by chair; undefined where a chair is free. */
export function sittersAt<P extends Sitter>(players: Iterable<P>, table: Table): Array<P | undefined> {
  const seated = [...players].filter((p) => p.seat?.thingId === table.id);
  return SEATING_KINDS[table.kind].chairs(table.cells).map((_, chair) => seated.find((p) => p.seat!.chair === chair));
}

/** The free chair nearest `from`, or undefined when all are taken. */
export function freeChair(table: Table, sitters: unknown[], from: Point): number | undefined {
  const chairs = SEATING_KINDS[table.kind].chairs(table.cells);
  const away = (chair: number) => Math.hypot(chairs[chair].position.x - from.x, chairs[chair].position.y - from.y);
  return [...chairs.keys()].filter((chair) => !sitters[chair]).sort((a, b) => away(a) - away(b))[0];
}

/** At the same table: they talk across it, without getting up. */
export const tablemates = (a: { seat?: Seat }, b: { seat?: Seat }) => !!a.seat && a.seat.thingId === b.seat?.thingId;

function tableText(names: string[]): string {
  if (names.length === 0) return 'a table for two; nobody is playing';
  const you = names[0] === 'you';
  if (names.length === 1) return `${names[0]} ${you ? 'are' : 'is'} seated; one chair is free`;
  return `${names.join(' and ')} are seated`;
}
