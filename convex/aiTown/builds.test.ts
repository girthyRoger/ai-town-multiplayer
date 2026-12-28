// What can be built, and what is fitted into it, as data (town-beo, town-p59): each row fits together with the rest.
import { FURNITURE } from './furniture';
import { TILE_CLASS } from '../../data/tileClasses';
import { ISOLATION } from './areas';
import { BUILDS, closedBy, footprint, isBuild, spotsOf } from './builds';
import { FITTINGS } from './fittings';
import { LAYOUTS, freeSlot, slotCorner } from './rooms';
import { classProps } from './tileClasses';

const at = { x: 10, y: 10 };
const key = ([x, y]: readonly number[]) => `${x},${y}`;
const kinds = Object.keys(BUILDS);

test('what is built out in the town is not what is fitted into a building, and no two are called alike', () => {
  expect(kinds.filter((kind) => kind in FITTINGS)).toEqual([]);
  expect(isBuild('counter')).toBe(false);
  const names = kinds.flatMap((kind) => BUILDS[kind].names);
  expect(new Set(names).size).toBe(names.length);
});

test.each(kinds)('%s: closes cells of its own, and those of its door; a building is of a class that is known', (kind) => {
  const { size: [w, h], closes, door, classId } = BUILDS[kind];
  if (closes) expect([closes.length, new Set(closes.map((row) => row.length))]).toEqual([h, new Set([w])]);
  const closed = new Set(closedBy({ kind, ...at }).map(key));
  expect(closed.size).toBeGreaterThan(0);
  // A door is in a wall, so nobody walks in but through it.
  for (const dx of door ?? []) expect(closed).toContain(key([at.x + dx, at.y + h - 1]));
  if (classId) {
    expect(Object.values(TILE_CLASS)).toContain(classId);
    expect(classProps(classId).height).toBeGreaterThan(1);
  }
});

test('the mill and the house can be walked behind, as they are drawn', () => {
  expect(closedBy({ kind: 'mill', ...at })).toHaveLength(15);
  expect(closedBy({ kind: 'house', ...at })).toHaveLength(30);
  expect(footprint({ kind: 'mill', ...at })).toHaveLength(35);
});

/** What stands at a place: a piece of furniture that goes there, or what comes with the building. */
const inPlace = (goes: string) => Object.keys(FURNITURE).find((kind) => FURNITURE[kind].goes === goes) ?? goes;
test.each(kinds.filter((kind) => BUILDS[kind].classId))('%s: its fittings stand within it, on floor, and leave a way from the door to beside each of them', (kind) => {
  const spots = spotsOf(kind);
  const taken = spots.flatMap((spot) => footprint({ kind: inPlace(spot.kind), x: spot.at[0], y: spot.at[1] }).map(key));
  expect(new Set(taken).size).toBe(taken.length);
  const { room } = BUILDS[kind];
  if (!room) return expect(footprint({ kind, x: 0, y: 0 }).map(key)).toEqual(expect.arrayContaining(taken));
  const { floor, entry, exit } = LAYOUTS[room];
  const cells = new Set(floor.map(key));
  for (const cell of taken) expect(cells).toContain(cell);
  const open = new Set([...cells].filter((cell) => !taken.includes(cell)));
  const reached = new Set([key(entry!)]);
  for (const cell of reached) {
    const [x, y] = cell.split(',').map(Number);
    for (const next of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].map(key)) if (open.has(next)) reached.add(next);
  }
  expect(reached).toContain(key(exit!));
  for (const spot of spots) {
    const beside = footprint({ kind: inPlace(spot.kind), x: spot.at[0], y: spot.at[1] }).flatMap(([x, y]) => [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].map(key));
    expect([spot.kind, beside.some((cell) => reached.has(cell))]).toEqual([spot.kind, true]);
  }
});

test('a room is out of sight and hearing of every other, whichever is in which slot, and of the town and the rooms of the map', () => {
  const layouts = Object.values(LAYOUTS);
  const cellsIn = (slot: number, floor: number[][]) => floor.map(([x, y]) => [x + slotCorner(slot).x, y + slotCorner(slot).y]);
  const gap = (a: number[][], b: number[][]) => Math.min(...a.flatMap(([x, y]) => b.map(([p, q]) => Math.hypot(x - p, y - q))));
  // The slots lie in a grid, so that those next to the first two are as near as any are.
  for (const slot of [0, 1]) {
    for (const other of [0, 1, 2, 3].filter((s) => s !== slot)) {
      for (const a of layouts) for (const b of layouts) expect(gap(cellsIn(slot, a.floor), cellsIn(other, b.floor))).toBeGreaterThan(ISOLATION);
    }
  }
  // The saved map ends at column 85.
  for (const { floor } of layouts) expect(Math.min(...cellsIn(0, floor).map(([x]) => x)) - 85).toBeGreaterThan(ISOLATION);
});

test('a slot is given again once it is free, the lowest first', () => {
  expect(freeSlot([])).toBe(0);
  expect(freeSlot([{ room: 0 }, {}, { room: 1 }, { room: 3 }])).toBe(2);
});
