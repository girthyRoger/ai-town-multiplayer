// The rooms of the buildings that players put up (epic town-beo). Each is a pocket of the town's own grid, as those of the
// map's buildings are (areas.ts), in a slot of its own further east. A slot is taken as a building is finished, kept in
// its row, and free again when it goes. What a room is like is generated with the map (data/rooms.js, `npm run map`),
// which also checks that rooms in neighbouring slots are out of sight and hearing of each other.

import * as rooms from '../../data/rooms.js';
import type { Spot } from './fittings';

/** A room as it is laid out, each cell counted from its top left one. */
export type Layout = {
  w: number;
  h: number;
  /** Where one arrives, and the way out; an upper floor has neither, but for its stairs. */
  entry?: number[];
  exit?: number[];
  /** The stairs to the building's other floor: their cells, and where one comes out of them on this one. */
  stairs?: { cells: number[][]; end: number[] };
  /** `[x][y]`: its picture, a tile of the map's atlas for each cell; -1: none. */
  tiles: number[][];
  /** The cells where one can walk, while nothing is fitted there. */
  floor: number[][];
  spots: Spot[];
};
export type LayoutId = keyof typeof rooms.layouts;
export const LAYOUTS: Record<LayoutId, Layout> = rooms.layouts as Record<LayoutId, Layout>;

/** The layer of the map's background that rooms are drawn in, and the colour the page draws around them. */
export const ROOM_LAYER = rooms.roomlayer;
export const ROOM_VOID = rooms.roomvoid;

/** The top left cell of a slot. */
export const slotCorner = (slot: number) => ({ x: rooms.roomsx + rooms.slotwidth * Math.floor(slot / rooms.slotshigh), y: rooms.slotheight * (slot % rooms.slotshigh) });

/** The cells of a room in a slot, as an area has them: x0, y0, x1, y1. */
export function roomRect(slot: number, { w, h }: Layout): [number, number, number, number] {
  const { x, y } = slotCorner(slot);
  return [x, y, x + w - 1, y + h - 1];
}

/** The lowest slot that no building has, for either of its floors. */
export function freeSlot(placed: Iterable<{ room?: number; upper?: number }>): number {
  const taken = new Set([...placed].flatMap((p) => [p.room, p.upper]));
  let slot = 0;
  while (taken.has(slot)) slot++;
  return slot;
}
