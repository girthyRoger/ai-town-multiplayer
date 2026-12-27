// What is saved in tables of its own says how it stood as of a moment, and time is passed as it is read (town-8lk.18).
import { PLACED, SOIL_BLOCKS, byKey, changedRows, passedBlock, passedPlaced } from './asOf';
import { DAY_MS } from './clock';
import { FIRES, FIRE_PIT } from './fires';
import type { PlacedRow } from './placed';
import { CROPS, Cell, FALLOW_LASTS_MS, Plot, SOIL_LASTS_MS, Who, plotOf, reap, sow, tilled } from './soil';
import { SoilBlock, blocksOf } from './soilBlocks';
import { STACK_KINDS } from './stacks';

const ROSA: Who = { character: 'characters:1', name: 'Rosa' };
/** Every state a cell can be in: each empty one, and of each crop every other, at each of its stages and half used up. */
const CELLS: Cell[] = [
  tilled(),
  { is: 'bare', left: 1 },
  reap(),
  ...Object.entries(CROPS).flatMap(([crop, { stages, ripensMs, waterLastsMs, withersMs }]): Cell[] => [
    sow(crop),
    { is: 'ripe', crop },
    ...stages.slice(0, -1).flatMap(({ from }): Cell[] => [
      { is: 'growing', crop, age: from * ripensMs, water: waterLastsMs, by: ROSA },
      { is: 'growing', crop, age: from * ripensMs, water: waterLastsMs / 2 },
      { is: 'dry', crop, age: from * ripensMs, left: withersMs, by: ROSA },
      { is: 'dry', crop, age: from * ripensMs, left: withersMs / 2 },
    ]),
  ]),
];
const field = CELLS.map((cell, i): Plot => plotOf(i % 8, Math.floor(i / 8), cell, i % 3 ? ROSA : undefined));
const FIELD: SoilBlock = { block: '0,0', plots: field, asOf: 5 * DAY_MS };

const COOKED = { kind: 'cooked fish', count: 3, age: 1000.5 };
const PIT: PlacedRow = { id: 'fire-pit:3,4', kind: FIRE_PIT, x: 3, y: 4, idleFor: 700, state: { burnsFor: FIRES[FIRE_PIT].logMs * 2, water: 2, holds: [{ kind: 'potato', count: 1 }] }, asOf: 5 * DAY_MS };
const CHEST: PlacedRow = {
  id: 'chest:9,9', kind: 'chest', x: 9, y: 9, area: 'house:5,5', owner: ROSA, idleFor: 0, asOf: 5 * DAY_MS,
  stored: { character: ROSA.character, items: [{ kind: 'bread', count: 2 }, { kind: 'wheat', count: 9 }, COOKED] },
};
const SITE: PlacedRow = { id: 'smithy:5,5', kind: 'smithy', x: 5, y: 5, owner: ROSA, idleFor: 9, usedDay: 3, price: 2, site: { brought: [{ kind: 'wood', count: 7 }], done: 4 }, asOf: 5 * DAY_MS };

const changedSoil = (was: SoilBlock[], now: SoilBlock[]) => changedRows(SOIL_BLOCKS, byKey(SOIL_BLOCKS, was), byKey(SOIL_BLOCKS, now));
const changedThings = (was: PlacedRow[], now: PlacedRow[]) => changedRows(PLACED, byKey(PLACED, was), byKey(PLACED, now));
const NOTHING = { put: [], gone: [] };

describe('time passing over a row', () => {
  // Those at which something ends among them, and a little to either side.
  const ENDS = [SOIL_LASTS_MS, FALLOW_LASTS_MS, FIRES[FIRE_PIT].logMs, STACK_KINDS.bread.keepsMs!, ...Object.values(CROPS).flatMap((c) => [c.ripensMs, c.waterLastsMs, c.withersMs, c.waterLastsMs + c.withersMs])];
  const TIMES = [0, 16, 1000, 0.3 * DAY_MS, 40 * DAY_MS, ...ENDS.flatMap((ms) => [ms - 16, ms, ms + 16])];

  // Of two kinds that spoil in one time that passes, which was first is not known: they are told in another order, and no more.
  const inOneOrder = (row: PlacedRow): PlacedRow => (row.stored?.spoiled ? { ...row, stored: { ...row.stored, spoiled: [...row.stored.spoiled].sort((a, b) => a.kind.localeCompare(b.kind)) } } : row);

  test('it composes: a then b is a and b at once, for every state and crop and whatever is placed', () => {
    const differ: object[] = [];
    const compare = (a: number, b: number, changes: { put: object[]; gone: string[] }) => changes.put.length + changes.gone.length && differ.push({ a, b, ...changes });
    for (const a of TIMES) {
      for (const b of TIMES) {
        compare(a, b, changedSoil([passedBlock(FIELD, a + b)], [passedBlock(passedBlock(FIELD, a), b)]));
        for (const row of [PIT, CHEST, SITE]) {
          const [atOnce, inTwo] = [passedPlaced(row, a + b), passedPlaced(passedPlaced(row, a), b)].map(inOneOrder);
          compare(a, b, changedThings([atOnce], [inTwo]));
        }
      }
    }
    expect(differ).toEqual([]);
  });

  test('a cell that has turned to grass is left out, and what is placed grows idle, burns down and ages', () => {
    expect(passedBlock(FIELD, 1).plots).toHaveLength(FIELD.plots.length - 1);
    const later = passedPlaced(PIT, FIRES[FIRE_PIT].logMs);
    expect(later).toEqual({ ...PIT, idleFor: 700 + FIRES[FIRE_PIT].logMs, state: { ...PIT.state, burnsFor: FIRES[FIRE_PIT].logMs }, asOf: PIT.asOf + FIRES[FIRE_PIT].logMs });
    expect(passedPlaced(PIT, 40 * DAY_MS).state).toEqual({ water: 2, holds: PIT.state!.holds });
    expect(passedPlaced(CHEST, 1000).stored!.items).toEqual([{ kind: 'bread', count: 2, age: 1000 }, { kind: 'wheat', count: 9 }, { ...COOKED, age: 2000.5 }]);
    // What has spoiled is still to be told to whose it was.
    expect(passedPlaced(CHEST, 40 * DAY_MS).stored).toEqual({ character: ROSA.character, items: [{ kind: 'wheat', count: 9 }], spoiled: [{ kind: 'bread', count: 2 }, { kind: 'cooked fish', count: 3 }] });
  });

  test('less than no time is none: a host has set the clock back', () => {
    expect(passedBlock(FIELD, -DAY_MS)).toEqual(FIELD);
    for (const row of [PIT, CHEST, SITE]) expect(passedPlaced(row, -DAY_MS)).toEqual(row);
  });

  test('the row it is passed for stays as it was', () => {
    const before = structuredClone([FIELD, PIT, CHEST, SITE]);
    passedBlock(FIELD, DAY_MS);
    for (const row of [PIT, CHEST, SITE]) passedPlaced(row, DAY_MS).site?.brought.pop();
    expect([FIELD, PIT, CHEST, SITE]).toEqual(before);
  });
});

describe('which rows are written', () => {
  const HOUR = DAY_MS / 24;

  test('none for time alone, though it was counted in ticks', () => {
    let [soil, things] = [FIELD, [PIT, CHEST, SITE]];
    for (let ms = 0; ms < 60_000; ms += 16.1) {
      soil = passedBlock(soil, 16.1);
      things = things.map((r) => passedPlaced(r, 16.1));
    }
    expect([changedSoil([FIELD], [soil]), changedThings([PIT, CHEST, SITE], things)]).toEqual([NOTHING, NOTHING]);
  });

  test('one that is new, one that differs from what time made of it, and one whose thing is gone', () => {
    const later = passedPlaced(PIT, HOUR);
    const used = { ...later, idleFor: 0 };
    expect(changedThings([PIT, SITE], [used, passedPlaced(CHEST, HOUR)])).toEqual({ put: [used, passedPlaced(CHEST, HOUR)], gone: [SITE.id] });
    // The clock went on by an hour that did not pass over the soil.
    expect(changedSoil([FIELD], [{ ...FIELD, asOf: FIELD.asOf + HOUR }]).put).toHaveLength(1);
  });

  test('the smallest change of anything but a duration is one', () => {
    const changes: PlacedRow[] = [
      { ...SITE, price: 3 },
      { ...SITE, price: undefined },
      { ...SITE, site: { ...SITE.site!, done: 4.5 } },
      { ...SITE, site: { done: 4, brought: [{ kind: 'wood', count: 8 }] } },
      { ...SITE, site: undefined },
      { ...SITE, room: 0 },
    ];
    for (const row of changes) expect(changedThings([SITE], [row]).put).toEqual([row]);
    expect(changedThings([PIT], [{ ...PIT, state: { ...PIT.state, water: 1.5 } }]).put).toHaveLength(1);
    const [first, ...others] = FIELD.plots;
    for (const plots of [others, [{ ...first, owner: { ...ROSA, name: 'Bo' } }, ...others], [{ ...first, cell: sow('wheat') }, ...others]]) expect(changedSoil([FIELD], [{ ...FIELD, plots }]).put).toHaveLength(1);
  });

  test('a square whose soil has all turned to grass is written no more, but taken away', () => {
    const [row] = blocksOf([plotOf(1, 1, tilled())], 0);
    expect(changedSoil([row], blocksOf([], 2 * DAY_MS))).toEqual({ put: [], gone: ['0,0'] });
  });
});

test('soil is saved by squares of 8 by 8, its cells in the same order whichever was tilled first', () => {
  const plots = [plotOf(8, 7, tilled()), plotOf(7, 8, tilled()), plotOf(0, 0, tilled()), plotOf(33, 17, tilled()), plotOf(3, 0, tilled()), plotOf(1, 7, tilled())];
  const rows = byKey(SOIL_BLOCKS, blocksOf(plots, 9));
  expect([...rows.values()].map((r) => [r.block, r.asOf, r.plots.map((p) => [p.x, p.y])]).sort()).toEqual([
    ['0,0', 9, [[0, 0], [3, 0], [1, 7]]],
    ['0,1', 9, [[7, 8]]],
    ['1,0', 9, [[8, 7]]],
    ['4,2', 9, [[33, 17]]],
  ]);
  expect(changedSoil([...rows.values()], blocksOf([...plots].reverse(), 9))).toEqual(NOTHING);
});
