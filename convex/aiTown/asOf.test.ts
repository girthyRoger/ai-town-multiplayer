// What is saved in tables of its own says how it stood as of a moment, and time is passed as it is read (town-8lk.18).
import { PLACED, SOIL_BLOCKS, STORED, byKey, changedRows, passedBlock, passedPlaced, passedStored } from './asOf';
import { DAY_MS } from './clock';
import { FIRES, FIRE_PIT } from './fires';
import { PlacedRow, unpack } from './placed';
import { CROPS, Cell, FALLOW_LASTS_MS, Plot, SOIL_LASTS_MS, Who, plotOf, reap, sow, tilled } from './soil';
import { SoilBlock, blocksOf } from './soilBlocks';
import { STACK_KINDS } from './stacks';
import { ENTRIES_A_ROW, StoredRow, storedRows, storesOfRows } from './stored';
import type { Store } from './stores';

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
const CHEST: Store = { store: 'chest:9,9', character: ROSA.character, items: [{ kind: 'bread', count: 2 }, { kind: 'wheat', count: 9 }, COOKED] };
const IN_CHEST = storedRows([CHEST], 5 * DAY_MS);
const SITE: PlacedRow = { id: 'smithy:5,5', kind: 'smithy', x: 5, y: 5, owner: ROSA, idleFor: 9, usedDay: 3, price: 2, site: { brought: [{ kind: 'wood', count: 7 }], done: 4 }, asOf: 5 * DAY_MS };

const changedSoil = (was: SoilBlock[], now: SoilBlock[]) => changedRows(SOIL_BLOCKS, byKey(SOIL_BLOCKS, was), byKey(SOIL_BLOCKS, now));
const changedThings = (was: PlacedRow[], now: PlacedRow[]) => changedRows(PLACED, byKey(PLACED, was), byKey(PLACED, now));
const changedGoods = (was: StoredRow[], now: StoredRow[]) => changedRows(STORED, byKey(STORED, was), byKey(STORED, now));
const NOTHING = { put: [], gone: [] };

describe('time passing over a row', () => {
  // Those at which something ends among them, and a little to either side.
  const ENDS = [SOIL_LASTS_MS, FALLOW_LASTS_MS, FIRES[FIRE_PIT].logMs, STACK_KINDS.bread.keepsMs!, ...Object.values(CROPS).flatMap((c) => [c.ripensMs, c.waterLastsMs, c.withersMs, c.waterLastsMs + c.withersMs])];
  const TIMES = [0, 16, 1000, 0.3 * DAY_MS, 40 * DAY_MS, ...ENDS.flatMap((ms) => [ms - 16, ms, ms + 16])];

  // Of two kinds that spoil in one time that passes, which was first is not known: they are told in another order, and no more.
  const inOneOrder = (row: StoredRow): StoredRow => (row.spoiled ? { ...row, spoiled: [...row.spoiled].sort((a, b) => a.kind.localeCompare(b.kind)) } : row);

  test('it composes: a then b is a and b at once, for every state and crop, whatever is placed and all that is stored in it', () => {
    const differ: object[] = [];
    const compare = (a: number, b: number, changes: { put: object[]; gone: string[] }) => changes.put.length + changes.gone.length && differ.push({ a, b, ...changes });
    for (const a of TIMES) {
      for (const b of TIMES) {
        compare(a, b, changedSoil([passedBlock(FIELD, a + b)], [passedBlock(passedBlock(FIELD, a), b)]));
        for (const row of [PIT, SITE]) compare(a, b, changedThings([passedPlaced(row, a + b)], [passedPlaced(passedPlaced(row, a), b)]));
        for (const row of IN_CHEST) {
          const [atOnce, inTwo] = [passedStored(row, a + b), passedStored(passedStored(row, a), b)].map(inOneOrder);
          compare(a, b, changedGoods([atOnce], [inTwo]));
        }
      }
    }
    expect(differ).toEqual([]);
  });

  test('a cell that has turned to grass is left out; what is placed grows idle and burns down; what is stored in it ages', () => {
    expect(passedBlock(FIELD, 1).plots).toHaveLength(FIELD.plots.length - 1);
    const later = passedPlaced(PIT, FIRES[FIRE_PIT].logMs);
    expect(later).toEqual({ ...PIT, idleFor: 700 + FIRES[FIRE_PIT].logMs, state: { ...PIT.state, burnsFor: FIRES[FIRE_PIT].logMs }, asOf: PIT.asOf + FIRES[FIRE_PIT].logMs });
    expect(passedPlaced(PIT, 40 * DAY_MS).state).toEqual({ water: 2, holds: PIT.state!.holds });
    const after = (ms: number) => storesOfRows(IN_CHEST.map((r) => passedStored(r, ms)));
    expect(after(1000)).toEqual([{ ...CHEST, items: [{ kind: 'bread', count: 2, age: 1000 }, { kind: 'wheat', count: 9 }, { ...COOKED, age: 2000.5 }] }]);
    // What has spoiled is still to be told to whose it was.
    expect(after(40 * DAY_MS)).toEqual([{ ...CHEST, items: [{ kind: 'wheat', count: 9 }], spoiled: [{ kind: 'bread', count: 2 }, { kind: 'cooked fish', count: 3 }] }]);
  });

  test('less than no time is none: a host has set the clock back', () => {
    expect(passedBlock(FIELD, -DAY_MS)).toEqual(FIELD);
    for (const row of [PIT, SITE]) expect(passedPlaced(row, -DAY_MS)).toEqual(row);
    for (const row of IN_CHEST) expect(passedStored(row, -DAY_MS)).toEqual(row);
  });

  test('the row it is passed for stays as it was', () => {
    const before = structuredClone([FIELD, PIT, SITE, IN_CHEST]);
    passedBlock(FIELD, DAY_MS);
    for (const row of [PIT, SITE]) passedPlaced(row, DAY_MS);
    for (const row of IN_CHEST) passedStored(row, DAY_MS);
    // What the rules work on is a copy of it all.
    unpack([PIT, SITE]).placed.get(SITE.id)!.site!.brought.pop();
    expect([FIELD, PIT, SITE, IN_CHEST]).toEqual(before);
  });
});

describe('which rows are written', () => {
  const HOUR = DAY_MS / 24;

  test('none for time alone, though it was counted in ticks', () => {
    let [soil, things, goods] = [FIELD, [PIT, SITE], IN_CHEST];
    for (let ms = 0; ms < 60_000; ms += 16.1) {
      soil = passedBlock(soil, 16.1);
      things = things.map((r) => passedPlaced(r, 16.1));
      goods = goods.map((r) => passedStored(r, 16.1));
    }
    expect([changedSoil([FIELD], [soil]), changedThings([PIT, SITE], things), changedGoods(IN_CHEST, goods)]).toEqual([NOTHING, NOTHING, NOTHING]);
  });

  test('one that is new, one that differs from what time made of it, and one whose thing is gone', () => {
    const later = passedPlaced(PIT, HOUR);
    const used = { ...later, idleFor: 0 };
    const other = { ...later, id: 'fire-pit:9,9', x: 9, y: 9 };
    expect(changedThings([PIT, SITE], [used, other])).toEqual({ put: [used, other], gone: [SITE.id] });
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

describe('what is stored in what players put up', () => {
  const mallets = Array.from({ length: 3 * ENTRIES_A_ROW + 1 }, (_, n) => ({ kind: 'mallet', count: 1, wear: n % 100 }));

  test('is a row for each character in each store, and all of it is there again', () => {
    const BO = { ...CHEST, character: 'characters:2', items: [{ kind: 'bread', count: 1 }], spoiled: [{ kind: 'bread', count: 4 }, { kind: 'raw fish', count: 2 }] };
    const rows = storedRows([CHEST, BO], 9);
    expect(rows.map((r) => r.id)).toEqual(['chest:9,9|characters:1', 'chest:9,9|characters:2']);
    expect(storesOfRows(rows)).toEqual([CHEST, BO]);
  });

  test('of a kind whose every one is an entry, there are as many rows as it takes, read back in their order', () => {
    const rows = storedRows([{ ...CHEST, items: [...CHEST.items, ...mallets] }], 9);
    expect(rows.map((r) => [r.id.split('|').slice(2).join(), r.items.length])).toEqual([['', 3], ['mallet,0', ENTRIES_A_ROW], ['mallet,1', ENTRIES_A_ROW], ['mallet,2', ENTRIES_A_ROW], ['mallet,3', 1]]);
    const [{ items }] = storesOfRows([...rows].reverse());
    expect(items.filter((i) => i.kind === 'mallet')).toEqual(mallets);
    expect(items).toHaveLength(CHEST.items.length + mallets.length);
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
