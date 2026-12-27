// SPIKE (FND-0): a throwaway prototype of "the map as it is now" (TECH-DESIGN A3, A4.3, A4.4) and of `openPatches` (A4.2).
import { areaAt } from './areas';
import { DOOR } from './things';
import type { ThingDef, ThingState } from './things';
import { tileProps, topTile } from './tileClasses';
import { openedTiles } from './trees';
import type { AreaDef, Place, SerializedWorldMap } from './worldMap';

export type Placed = { id: string; kind: string; x: number; y: number; site?: true; room?: number };

/** A blocked cell. 0, as the generator writes: the page draws the object layer too, and 0 is the atlas's empty tile. */
export const CLOSED = 0;
export const ROOMS_X = 120;
const SLOT = { w: 22, h: 24 };
export const slotCorner = (slot: number) => ({ x: ROOMS_X + SLOT.w * Math.floor(slot / 2), y: SLOT.h * (slot % 2) });

export type RoomTemplate = { w: number; h: number; void?: string; bg: number[][][]; objects: number[][][]; things: ThingDef[]; entry: number[]; exit: number[] };

/** The room of a building of the committed map, as data/rooms.js would hold it: everything from its own corner. */
export function templateOf(map: SerializedWorldMap, areaId: string): RoomTemplate {
  const { rect: [x0, y0, x1, y1], void: dark } = map.areas!.find((a) => a.id === areaId)!;
  const cut = (layers: number[][][]) => layers.map((l) => l.slice(x0, x1 + 1).map((c) => c.slice(y0, y1 + 1)));
  const things = map.things!.filter((t) => t.area === areaId);
  const out = things.find((t) => t.kind === DOOR)!;
  const [ex, ey] = map.things!.find((t) => t.leads === areaId)!.to!;
  return {
    w: x1 - x0 + 1, h: y1 - y0 + 1, void: dark, bg: cut(map.bgTiles), objects: cut(map.objectTiles),
    things: things.filter((t) => t !== out).map((t) => ({ ...t, cells: t.cells.map(([x, y]) => [x - x0, y - y0]) })),
    entry: [ex - x0, ey - y0], exit: [out.cells[0][0] - x0, out.cells[0][1] - y0],
  };
}

type BuildRow = { size: [number, number]; door?: number[]; room?: string };
export const BUILDS: Record<string, BuildRow> = {
  smithy: { size: [5, 6], door: [1, 2], room: 'bakery' },
  house: { size: [5, 7], door: [3], room: 'west-house' },
  'fire pit': { size: [1, 1] },
};
export function footprint({ kind, x, y }: Pick<Placed, 'kind' | 'x' | 'y'>): number[][] {
  const [w, h] = BUILDS[kind].size;
  return Array.from({ length: w * h }, (_, i) => [x + (i % w), y + Math.floor(i / w)]);
}

/** Layers with some cells closed: only the outer arrays and the columns that differ are new. */
function closedTiles(layers: number[][][], cells: number[][]): number[][][] {
  if (!cells.length) return layers;
  const [first, ...rest] = layers;
  const next = [...first];
  const copied = new Set<number>();
  for (const [x, y] of cells) {
    if (!copied.has(x)) next[x] = [...next[x]];
    copied.add(x);
    next[x][y] = CLOSED;
  }
  return [next, ...rest];
}

/** Layers made wide enough for the rooms. Every column with no room in it is one and the same. */
function withRooms(layers: number[][][], rooms: Array<{ slot: number; tiles: number[][][] }>, height: number, width: number, empty: number) {
  return layers.map((layer, l) => {
    const nothing: number[] = Array(height).fill(empty);
    const next = [...layer];
    while (next.length < width) next.push(nothing);
    for (const { slot, tiles } of rooms) {
      const { x: x0, y: y0 } = slotCorner(slot);
      tiles[l].forEach((column, dx) => {
        const was = next[x0 + dx];
        const into = was === nothing ? (next[x0 + dx] = [...nothing]) : was;
        column.forEach((tile, dy) => (into[y0 + dy] = tile));
      });
    }
    return next;
  });
}

/** The committed map, with what is placed on it joined in. Pure: what does not differ is the committed map's own. */
export function mapNow(map: SerializedWorldMap, placed: Map<string, Placed>, states: Map<string, ThingState>, templates: Record<string, RoomTemplate> = {}): SerializedWorldMap {
  const opened = openedTiles(map.objectTiles, map.things ?? [], states);
  if (!placed.size) return opened === map.objectTiles ? map : { ...map, objectTiles: opened };
  const things = [...(map.things ?? [])];
  const places: Place[] = [...(map.places ?? [])];
  const areas: AreaDef[] = [...(map.areas ?? [])];
  const closed: number[][] = [];
  const rooms: Array<{ slot: number; template: RoomTemplate }> = [];
  for (const p of placed.values()) {
    const cells = footprint(p);
    const { size: [, h], door, room } = BUILDS[p.kind];
    things.push({ id: p.id, kind: p.site ? 'building site' : p.kind, cells });
    if (p.site) continue;
    closed.push(...cells);
    if (!door) continue;
    places.push({ id: p.id, name: p.id, classId: 'building.house', description: '', height: 4, blocksSight: true, cells });
    if (p.room === undefined || !room) continue;
    const template = templates[room];
    rooms.push({ slot: p.room, template });
    const { x: x0, y: y0 } = slotCorner(p.room);
    const at = ([x, y]: number[]) => [x0 + x, y0 + y];
    const step = door.map((dx) => [p.x + dx, p.y + h - 1]);
    areas.push({ id: p.id, name: p.id, rect: [x0, y0, x0 + template.w - 1, y0 + template.h - 1], void: template.void });
    things.push({ id: `door:${p.id}:in`, kind: DOOR, cells: step, to: at(template.entry), leads: p.id });
    things.push({ id: `door:${p.id}:out`, kind: DOOR, cells: [at(template.exit)], to: [step[0][0], step[0][1] + 1], area: p.id });
    for (const t of template.things) things.push({ ...t, id: `${t.id}@${p.id}`, cells: t.cells.map(at), area: p.id });
  }
  const objectTiles = closedTiles(opened, closed);
  if (!rooms.length) return { ...map, things, places, areas, objectTiles };
  const width = Math.max(map.width, ...rooms.map(({ slot, template }) => slotCorner(slot).x + template.w));
  return {
    ...map, things, places, areas, width,
    objectTiles: withRooms(objectTiles, rooms.map(({ slot, template }) => ({ slot, tiles: template.objects })), map.height, width, CLOSED),
    bgTiles: withRooms(map.bgTiles, rooms.map(({ slot, template }) => ({ slot, tiles: template.bg })), map.height, width, -1),
  };
}

// --- openPatches -----------------------------------------------------------------------------------------------------

type Box = { x0: number; y0: number; x1: number; y1: number };
type GroundMap = Pick<SerializedWorldMap, 'width' | 'height' | 'bgTiles' | 'objectTiles' | 'things' | 'areas' | 'townWidth'>;
export const SMALLEST: [number, number] = [5, 6];

/** `bad`: 1 where a building can't cover the cell, 2 where the cell can't be in a ring either. */
export function badCells(map: GroundMap, box: Box, soil: ReadonlySet<string>, problem?: (x: number, y: number) => boolean): Uint8Array {
  const [w, h] = [box.x1 - box.x0 + 1, box.y1 - box.y0 + 1];
  const bad = new Uint8Array(w * h);
  const town = map.townWidth ?? map.width;
  for (let x = box.x0; x <= box.x1; x++)
    for (let y = box.y0; y <= box.y1; y++) {
      const i = (x - box.x0) * h + y - box.y0;
      if (x < 0 || y < 0 || x >= town || y >= map.height || map.objectTiles.some((l) => l[x][y] !== -1)) bad[i] = 3;
      else if (soil.has(`soil:${x},${y}`) || (problem ? problem(x, y) : tileProps(topTile(map, x, y))?.classId !== 'ground.grass')) bad[i] = 1;
    }
  for (const { cells } of map.things ?? [])
    for (const [x, y] of cells) if (x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1) bad[(x - box.x0) * h + y - box.y0] = 3;
  return bad;
}

/** The corners in a view where a building of a size fits, its ring included. */
export function fittingCorners(map: GroundMap, view: Box, soil: ReadonlySet<string> = new Set(), [w, h] = SMALLEST, problem?: (x: number, y: number) => boolean): number[][] {
  const box = { x0: view.x0 - 1, y0: view.y0 - 1, x1: view.x1 + w, y1: view.y1 + h };
  const bad = badCells(map, box, soil, problem);
  const [W, H] = [box.x1 - box.x0 + 1, box.y1 - box.y0 + 1];
  const table = (bit: number) => {
    const sums = new Int32Array((W + 1) * (H + 1));
    for (let x = 0; x < W; x++)
      for (let y = 0; y < H; y++)
        sums[(x + 1) * (H + 1) + y + 1] = (bad[x * H + y] & bit ? 1 : 0) + sums[x * (H + 1) + y + 1] + sums[(x + 1) * (H + 1) + y] - sums[x * (H + 1) + y];
    return (x: number, y: number, dw: number, dh: number) =>
      sums[(x + dw) * (H + 1) + y + dh] - sums[x * (H + 1) + y + dh] - sums[(x + dw) * (H + 1) + y] + sums[x * (H + 1) + y];
  };
  const [cover, ring] = [table(1), table(2)];
  const out: number[][] = [];
  for (let x = view.x0; x <= view.x1; x++)
    for (let y = view.y0; y <= view.y1; y++) {
      const [bx, by] = [x - box.x0, y - box.y0];
      if (cover(bx, by, w, h) === 0 && ring(bx - 1, by - 1, w + 2, h + 2) === 0) out.push([x, y]);
    }
  return out;
}

/** Up to four of the largest rectangles of the cells some fitting building would cover. */
export function openPatches(map: GroundMap, view: Box, soil?: ReadonlySet<string>, problem?: (x: number, y: number) => boolean): Box[] {
  const [w, h] = SMALLEST;
  const [W, H] = [view.x1 - view.x0 + w, view.y1 - view.y0 + h];
  const open = new Uint8Array(W * H);
  for (const [x, y] of fittingCorners(map, view, soil, SMALLEST, problem))
    for (let dx = 0; dx < w; dx++) open.fill(1, (x - view.x0 + dx) * H + y - view.y0, (x - view.x0 + dx) * H + y - view.y0 + h);
  const patches: Box[] = [];
  while (patches.length < 4) {
    let best: { area: number; box: Box } | undefined;
    const run = new Int32Array(H);
    for (let x = 0; x < W; x++) {
      for (let y = 0; y < H; y++) run[y] = open[x * H + y] ? run[y] + 1 : 0;
      for (let y = 0; y < H; y++) {
        let wide = Infinity;
        for (let y1 = y; y1 < H && (wide = Math.min(wide, run[y1])) >= w; y1++) {
          const area = wide * (y1 - y + 1);
          if (y1 - y + 1 >= h && area > (best?.area ?? 0)) best = { area, box: { x0: x - wide + 1, y0: y, x1: x, y1 } };
        }
      }
    }
    if (!best) break;
    const { box: b } = best;
    for (let x = b.x0; x <= b.x1; x++) open.fill(0, x * H + b.y0, x * H + b.y1 + 1);
    patches.push({ x0: b.x0 + view.x0, y0: b.y0 + view.y0, x1: b.x1 + view.x0, y1: b.y1 + view.y0 });
  }
  return patches;
}

export const isInRoom = (map: SerializedWorldMap, x: number, y: number) => !!areaAt(map.areas, { x, y });

/** For the test of the caches: what must not be done. */
export function closedInPlace(layers: number[][][], cells: number[][]) {
  for (const [x, y] of cells) layers[0][x][y] = CLOSED;
}
