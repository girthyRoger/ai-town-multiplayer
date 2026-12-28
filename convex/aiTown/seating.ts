// Sitting (town-7lw.1): the kinds of thing one can sit at, a row each in SEATING_KINDS, and who sits
// where. `sit` works on any thing whose kind has a row. The chairs of the draughts table are cells of it; those of a table in
// a house are furniture of their own, which come and go (`seats`, mapNow.ts). Either way their cells are blocked, so only who
// sits there is ever on them.
//
// A seated player is awake: they can talk, eat and carry. Whatever takes them off the chair (a walk, a
// door, sleep, `town stop`) first puts them on the floor beside it (Player.standUp). Who sits where is
// read from the players, so a chair is free as soon as its player has left it or the town.
import { Infer, v } from 'convex/values';
import { Point, point } from '../util/types';
import { DRAUGHTS_CONTRACT, TABLE_CONTRACT } from '../contract';
import { leftTable } from './draughts';
import { TABLE } from './furniture';
import { listNames } from './names';
import type { Game } from './game';
import { withinReach } from './reach';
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
  // The cells of a table that company gathers round: who stands beside it is near enough to talk with who sits there. Absent: they are not.
  table: v.optional(v.array(v.array(v.number()))),
});
export type Seat = Infer<typeof seatValidator>;
type Sitter = { id: string; seat?: Seat };
type Chair = { position: Point; facing: { dx: number; dy: number } };
type Table = Pick<ThingDef, 'id' | 'kind' | 'cells' | 'seats'>;

/** Why a seat is given up: its player got up, left the town, died, or the map no longer has it there. */
export type SeatLeft = 'left' | 'gone' | 'died' | 'moved';

export type SeatingKind = {
  // Its chairs: where each stands, and which way someone on it faces. Undefined: the place for one, with none there now.
  chairs: (table: Pick<Table, 'cells' | 'seats'>) => Array<Chair | undefined>;
  // What someone who only sits there is doing.
  activity: string;
  // What is told of it, from the names of who sits there ("you" first), and how many chairs are free.
  text: (names: string[], free: number) => string;
  // The first contract that is told of it, or, of a piece of furniture, that can sit there.
  contract: string;
  // Company gathers round it: nobody gets up from it to talk, and who stands beside it talks with them (`Seat.table`).
  gathers?: true;
  // What giving up the seat does, beyond getting up.
  onLeave?: (game: Game, player: { id: string }, how: SeatLeft) => void;
};

/** A chair at either end of a row or column of cells, facing the other. */
function acrossFromEachOther({ cells }: Pick<Table, 'cells'>): Chair[] {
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
  [TABLE]: {
    chairs: ({ seats = [] }) => seats.map((seat) => (seat ? { position: { x: seat.x, y: seat.y }, facing: { dx: seat.dx, dy: seat.dy } } : undefined)),
    activity: 'sitting at a table',
    text: companyText,
    contract: TABLE_CONTRACT,
    gathers: true,
  },
};
export const isSeating = (kind: string) => Object.hasOwn(SEATING_KINDS, kind);

/** A chair of a table: its cell, and which way someone on it faces. Undefined when it has no such chair. */
export const chairAt = (table: Omit<Table, 'id'>, chair: number): Chair | undefined => SEATING_KINDS[table.kind]?.chairs(table)[chair];
/** Where the chairs at a table stand, however many there are. */
export const chairsAt = (table: Omit<Table, 'id'>): Chair[] => SEATING_KINDS[table.kind]?.chairs(table).flatMap((c) => c ?? []) ?? [];

/** Who sits at a table, by chair; undefined where nobody does. */
export function sittersAt<P extends Sitter>(players: Iterable<P>, table: Table): Array<P | undefined> {
  const seated = [...players].filter((p) => p.seat?.thingId === table.id);
  return SEATING_KINDS[table.kind].chairs(table).map((_, chair) => seated.find((p) => p.seat!.chair === chair));
}

/** The free chairs of a table, by number, the nearest to `from` first. */
export function freeChairs(table: Table, sitters: unknown[], from: Point): number[] {
  const away = ({ position }: Chair) => Math.hypot(position.x - from.x, position.y - from.y);
  return SEATING_KINDS[table.kind]
    .chairs(table)
    .flatMap((at, chair) => (at && !sitters[chair] ? [{ chair, away: away(at) }] : []))
    .sort((a, b) => a.away - b.away)
    .map(({ chair }) => chair);
}
/** The free chair nearest `from`, or undefined when all are taken. */
export const freeChair = (table: Table, sitters: unknown[], from: Point): number | undefined => freeChairs(table, sitters, from)[0];

/** At the same table: they talk across it, without getting up. */
export const tablemates = (a: { seat?: Seat }, b: { seat?: Seat }) => !!a.seat && a.seat.thingId === b.seat?.thingId;

type Stands = { seat?: Seat; position: Point };
/** One sits at a table that company gathers round, and the other stands beside it: near enough to talk. */
export const besideTable = (a: Stands, b: Stands) => [[a, b], [b, a]].some(([sits, stands]) => !!sits.seat?.table && !stands.seat && withinReach(stands.position, { kind: sits.seat.kind, cells: sits.seat.table }));
/** Whether they stay on their chair for a talk that the other can walk over to. */
export const keepsSeat = ({ seat }: { seat?: Seat }) => !!seat?.table;

function companyText(names: string[], free: number): string {
  const chairs = free === 1 ? '1 chair is free' : `${free} chairs are free`;
  if (!names.length) return free ? `nobody sits there; ${chairs}` : 'it has no chairs';
  return `${listNames(names)} ${names.length > 1 || names[0] === 'you' ? 'sit' : 'sits'} there; ${free ? chairs : 'no chair is free'}`;
}

function tableText(names: string[]): string {
  if (names.length === 0) return 'a table for two; nobody is playing';
  const you = names[0] === 'you';
  if (names.length === 1) return `${names[0]} ${you ? 'are' : 'is'} seated; one chair is free`;
  return `${names.join(' and ')} are seated`;
}
