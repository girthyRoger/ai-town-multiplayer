// Where something can be built (town-beo): the one rule, and the open ground told by it.
import { BUILDS, footprint } from './builds';
import { groundProblem } from './farming';
import type { Box } from './cells';
import { GroundTown, ROOM_FOR, misfitText, misfits, openPatches } from './ground';
import { countReads } from './countReads.forTests';
import { inMainArea } from './mapRefresh';
import { mapNow } from './mapNow';
import { makeMap } from './coinsTown.forTests';
import { LOTS, TOWN, map, standing } from './placedTown.forTests';
import { plotIn } from './soil.forTests';
import { TILE_CLASS } from '../../data/tileClasses';
import { FLOWERS } from './tileClasses';
import { isTree } from './trees';

const NONE = new Map();
const [LOT] = LOTS;
const bare: GroundTown = { map, soil: NONE };
const fits = (kind: string, x: number, y: number, on = bare) => !misfits(kind, { x, y }, on).length;
const cornersIn = ({ x0, y0, x1, y1 }: Box, [w, h]: number[]) => {
  const out: Array<{ x: number; y: number }> = [];
  for (let x = x0; x + w - 1 <= x1; x++) for (let y = y0; y + h - 1 <= y1; y++) out.push({ x, y });
  return out;
};

test('it fits on open grass; not over the town\'s edge, nor with its gap over it', () => {
  const plain: GroundTown = { map: makeMap(), soil: NONE };
  expect(misfits('smithy', { x: 1, y: 1 }, plain)).toEqual([]);
  expect(misfits('smithy', { x: 14, y: 13 }, plain)).toEqual([]);
  for (const [x, y] of [[0, 1], [1, 0], [15, 13], [14, 14], [-3, 5]]) expect(misfits('smithy', { x, y }, plain)).toEqual([{ why: 'edge' }]);
  // The rooms are in the same grid, and no part of the town.
  expect(misfits('fire pit', { x: map.townWidth! + 2, y: 5 }, bare)).toEqual([{ why: 'edge' }]);
});

test('soil under it is in the way, and whose it is is told; soil in the gap is not', () => {
  const soil = new Map([plotIn(5, 5, 'bare', 'wheat', 'human p:1'), plotIn(6, 5, 'bare', 'wheat', 'human p:1')].map((p) => [p.id, p]));
  const on = { map: makeMap(), soil };
  const found = misfits('smithy', { x: 4, y: 4 }, on);
  expect(found).toEqual([{ why: 'taken', cells: [[5, 5], [6, 5]], by: expect.stringContaining('field') }]);
  expect(misfits('smithy', { x: 7, y: 4 }, on)).toEqual([]);
});

test('a thing in the gap breaks it, also one that can be walked on; two buildings may share a gap', () => {
  const on = { map: makeMap([{ id: 'barrel:1', kind: 'barrel', cells: [[9, 6]] }]), soil: NONE };
  expect(misfits('smithy', { x: 4, y: 4 }, on)).toEqual([{ why: 'ring', cells: [[9, 6]], by: 'a barrel' }]);
  expect(misfits('smithy', { x: 3, y: 4 }, on)).toEqual([]);
  const site = { map: mapNow(makeMap(), standing({ kind: 'smithy', x: 2, y: 2, site: { brought: [], done: 0 } }), NONE), soil: NONE };
  expect(misfits('smithy', { x: 7, y: 2 }, site)).toEqual([{ why: 'ring', cells: [2, 3, 4, 5, 6, 7].map((y) => [6, y]), by: "Bram's building site (a smithy)" }]);
  expect(misfits('smithy', { x: 8, y: 2 }, site)).toEqual([]);
  expect(misfitText('smithy', misfits('smithy', { x: 6, y: 2 }, site))).toMatch(/^A smithy can't stand there: .+ is Bram's building site \(a smithy\); the gap round it is broken at .+ by Bram's building site \(a smithy\)\.$/);
});

test('what is on a building\'s doorstep is the building, and no door', () => {
  const on = { map: mapNow(makeMap(), standing({ kind: 'bakery', x: 2, y: 2 }), NONE), soil: NONE };
  expect(new Set(misfits('smithy', { x: 2, y: 3 }, on).map((m) => 'by' in m && m.by))).toEqual(new Set(["Bram's bakery"]));
});

test('flowers are not in the way, and still are where soil is to be; the bank of a stream is in the way, with flowers on it too', () => {
  const tileOf = (is: string) => Number(Object.entries(TILE_CLASS).find(([, c]) => c === is)![0]);
  const plain = makeMap();
  const over = plain.bgTiles[0].map((column) => column.map(() => -1));
  over[5][5] = over[12][5] = tileOf(FLOWERS);
  const ground = plain.bgTiles[0].map((column) => [...column]);
  ground[12][5] = tileOf('ground.bank');
  const on: GroundTown = { map: { ...plain, bgTiles: [ground, over] }, soil: NONE };
  expect(misfits('smithy', { x: 4, y: 4 }, on)).toEqual([]);
  expect(groundProblem(on.map, 5, 5)).toEqual({ reason: 'notGrass', classId: FLOWERS });
  expect(misfits('smithy', { x: 11, y: 4 }, on)).toMatchObject([{ why: 'taken', cells: [[12, 5]] }]);
});

describe('ground cleared of trees', () => {
  const tree = { id: 'tree:9,6', kind: 'tree', cells: [[9, 5], [10, 5], [9, 6], [10, 6]] as Array<[number, number]> };
  const wood = makeMap([tree]);
  const states = new Map([[tree.id, { id: tree.id, felledFor: 5 }]]);
  const on = (...built: Parameters<typeof standing>): GroundTown => ({ map: mapNow(wood, standing(...built), states), soil: NONE });
  const over = { x: 6, y: 4 };
  const beside = { x: 4, y: 4 };

  test('a tree that stands is in the way, under a building and in the gap round it; one that is felled is in neither', () => {
    const uncut = { map: wood, soil: NONE };
    expect(misfits('smithy', over, uncut)).toEqual([{ why: 'taken', cells: tree.cells, by: 'a tree' }]);
    expect(misfits('smithy', beside, uncut)).toEqual([{ why: 'ring', cells: [[9, 5], [9, 6]], by: 'a tree' }]);
    for (const corner of [over, beside]) expect(misfits('smithy', corner, on())).toEqual([]);
  });

  test('once something is being built on it, that is in the way of all else, and is what is told of, not the stump', () => {
    for (const site of [{ brought: [], done: 0 }, undefined]) {
      const taken = on({ kind: 'mill', x: 6, y: 4, site });
      const found = misfits('smithy', { x: 9, y: 4 }, taken);
      expect(new Set(found.map((m) => 'by' in m && m.by))).toEqual(new Set([site ? "Bram's building site (a mill)" : "Bram's mill"]));
      // The upper rows of a mill close nothing.
      expect(misfits('fire pit', { x: 10, y: 5 }, taken)).toContainEqual(expect.objectContaining({ why: 'taken', cells: [[10, 5]] }));
    }
  });

  test('nothing can be tilled there, nor on what is left of a stump that something was built over', () => {
    const { map: now } = on({ kind: 'fire pit', x: 9, y: 5 });
    expect([[9, 5], [10, 5], [9, 6]].map(([x, y]) => groundProblem(now, x, y))).toEqual([{ reason: 'thing', kind: 'fire pit' }, { reason: 'thing', kind: 'tree' }, { reason: 'thing', kind: 'tree' }]);
  });
});

test('wherever a building fits, it closes no way: all that could be reached in the town can be, but its own cells', () => {
  const cells = cornersIn(TOWN, [1, 1]);
  const before = cells.filter((c) => inMainArea(map, c));
  const corners = cornersIn(TOWN, BUILDS.smithy.size).filter(({ x, y }) => fits('smithy', x, y));
  expect(corners.length).toBeGreaterThan(50);
  for (const corner of corners.filter((_, i) => i % 4 === 0)) {
    const own = new Set(footprint({ kind: 'smithy', ...corner }).map(([x, y]) => `${x},${y}`));
    const after = mapNow(map, standing({ kind: 'smithy', ...corner }), NONE);
    expect(before.filter((c) => !own.has(`${c.x},${c.y}`) && !inMainArea(after, c))).toEqual([]);
  }
});

test('whether it fits is found by going through the things once', () => {
  for (const { x, y } of LOTS) {
    const { counted, reads } = countReads(map);
    misfits('house', { x, y }, { map: counted, soil: NONE });
    expect(reads().things).toBe(map.things!.length);
  }
});

describe('the open ground told of', () => {
  const kind = 'smithy';
  expect(BUILDS[kind].size).toEqual(ROOM_FOR);
  const soil = new Map(cornersIn({ x0: LOT.x, y0: LOT.y, x1: LOT.x + 2, y1: LOT.y + 1 }, [1, 1]).map(({ x, y }) => plotIn(x, y, 'bare', 'wheat', 'human p:1')).map((p) => [p.id, p]));
  const built = mapNow(map, standing({ kind, ...LOTS[1] }, { kind: 'house', ...LOTS[2], site: { brought: [], done: 0 } }), NONE);
  const trees = map.things!.filter(isTree);
  const felled = (ids: string[]) => new Map(ids.map((id) => [id, { id, felledFor: 5 }]));
  const cleared = mapNow(map, NONE, felled(trees.map((t) => t.id)));
  // Every other tree felled, and what stands or is being built where some of them were.
  const thinned = mapNow(map, standing({ kind, x: 44, y: 9 }, { kind: 'house', x: 37, y: 10, site: { brought: [], done: 0 } }), felled(trees.filter((_, i) => i % 2).map((t) => t.id)));
  const views = [TOWN, ...LOTS.map(({ x, y }) => ({ x0: x - 12, y0: y - 12, x1: x + 12, y1: y + 12 })), { x0: -5, y0: -5, x1: 19, y1: 19 }, { x0: TOWN.x1 - 9, y0: TOWN.y1 - 9, x1: TOWN.x1 + 15, y1: TOWN.y1 + 15 }];

  test.each([['the bare town', bare], ['with soil', { map, soil }], ['with buildings', { map: built, soil: NONE }], ['with every tree felled', { map: cleared, soil }], ['with half of the trees felled, and buildings where they were', { map: thinned, soil }]])('%s: a building fits anywhere in each piece, by the same rule as when it is begun; none is told where none fits', (_what, on) => {
    for (const view of views) {
      const patches = openPatches(view, on);
      expect(patches.length).toBeLessThanOrEqual(4);
      for (const patch of patches) {
        const corners = cornersIn(patch, ROOM_FOR);
        expect(corners.length).toBeGreaterThan(0);
        expect(corners.filter(({ x, y }) => !fits(kind, x, y, on))).toEqual([]);
      }
      const inView = cornersIn({ ...view, x1: view.x1 + ROOM_FOR[0] - 1, y1: view.y1 + ROOM_FOR[1] - 1 }, ROOM_FOR);
      expect(patches.length > 0).toBe(inView.some(({ x, y }) => fits(kind, x, y, on)));
    }
  });

  test('of the whole town, no corner with room for one is left out, and none is told besides: 163 (farmMap.test.ts holds eleven workshops at once to them)', () => {
    const told = cornersIn(TOWN, [1, 1]).filter(({ x, y }) => openPatches({ x0: x, y0: y, x1: x, y1: y }, bare).length);
    expect(told).toEqual(cornersIn(TOWN, [1, 1]).filter(({ x, y }) => fits(kind, x, y)));
    expect(told).toHaveLength(163);
  });

  test('the largest comes first, and no two share a cell', () => {
    const patches = openPatches(TOWN, bare);
    const sizes = patches.map(({ x0, y0, x1, y1 }) => (x1 - x0 + 1) * (y1 - y0 + 1));
    expect(patches).toHaveLength(4);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    const cells = patches.flatMap((p) => cornersIn(p, [1, 1]).map(({ x, y }) => `${x},${y}`));
    expect(new Set(cells).size).toBe(cells.length);
  });

  test('is found by looking at each cell once, and going through the things once', () => {
    for (const { x0, y0, x1, y1 } of views) {
      const { counted, reads } = countReads(built);
      openPatches({ x0, y0, x1, y1 }, { map: counted, soil });
      const cells = (x1 - x0 + 2 + ROOM_FOR[0]) * (y1 - y0 + 2 + ROOM_FOR[1]);
      expect(reads().cells).toBeLessThanOrEqual(cells * (built.objectTiles.length + built.bgTiles.length));
      expect(reads().most).toBe(1);
      expect(reads().things).toBe(built.things!.length);
    }
  });
});
