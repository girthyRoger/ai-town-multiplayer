// The soil and what is placed, through the engine and the database: loaded, worked on, saved in rows of their own (town-8lk.18).
import { getConvexSize } from 'convex/values';
import { placedNow } from '../world';
import { memoryDb } from '../util/memoryDb.forTests';
import { MAX_HUMAN_PLAYERS } from '../constants';
import { DAY_MS, timeOfDay } from './clock';
import { TOWN_EDITION } from './edition';
import { makeMap } from './coinsTown.forTests';
import { FIRES, FIRE_PIT } from './fires';
import { Game } from './game';
import { loadRows } from './rows';
import type { PlacedRow } from './placed';
import type { SerializedPlayer } from './player';
import { CROPS, Plot, plotId, plotOf, sow, tilled } from './soil';
import { plotIn } from './soil.forTests';
import { blocksOf } from './soilBlocks';
import { STACK_KINDS, stackId, stackLimit } from './stacks';
import { ENTRIES_A_ROW, storedRows } from './stored';
import { Store, allStored, setAllStored, setStored } from './stores';
import { addTo, takeFrom } from './tally';
import { worn } from './toolTown.forTests';
import type { SerializedWorld } from './world';

const TICK = 16;
const START = 3 * DAY_MS + 1000;

/** A town in a database, whose engine is loaded from it and saves to it. */
async function townOf({ plots = [], placed = [], stored = [], world = {} }: { plots?: Plot[]; placed?: PlacedRow[]; stored?: Store[]; world?: Partial<SerializedWorld> & { soil?: object[] } }) {
  const { db, rows } = memoryDb();
  const engineId = await db.insert('engines', { running: true, generationNumber: 0, currentTime: 0 });
  const worldId = await db.insert('worlds', { nextId: 100, players: [], conversations: [], agents: [], clock: { time: START }, ...world });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: 0, status: 'running', edition: TOWN_EDITION });
  await db.insert('maps', { worldId, ...makeMap() });
  for (const row of blocksOf(plots, START)) await db.insert('soilBlocks', { worldId, ...row });
  for (const row of placed) await db.insert('placed', { worldId, ...row });
  for (const row of storedRows(stored, START)) await db.insert('stored', { worldId, ...row });
  let now = 0;
  const load = async () => {
    const { engine, gameState } = await Game.load(db as any, worldId, 0);
    return new Game({ ...engine, currentTime: now }, worldId, gameState);
  };
  const pass = (game: Game, ms: number, by = TICK) => {
    for (const end = now + ms; now < end; ) game.tick((now += by));
  };
  /** Saves, and answers with the rows it wrote and took away. */
  const save = async (game: Game) => {
    const diff = game.takeDiff();
    await Game.saveDiff({ db } as any, worldId, diff);
    const keys = (c?: { put: object[]; gone: string[] }) => c && { put: c.put.map((r: any) => r.block ?? r.id), gone: c.gone };
    return { soil: keys(diff.soil), placed: keys(diff.placed), stored: keys(diff.stored) };
  };
  return { db, rows, worldId, load, pass, save };
}
const NOTHING = { soil: undefined, placed: undefined, stored: undefined };

const STATES = ['bare', 'sown', 'sprouting', 'growing', 'tall and green', 'turning gold', 'ripe'] as const;
/** A field with a row for each state wheat can be in, watered and not. */
const FIELD = STATES.flatMap((state, y) => Array.from({ length: 10 }, (_, x) => plotIn(x, y, state, 'wheat', x % 2 ? 'characters:1' : undefined, 'Rosa')));
const PIT: PlacedRow = { id: 'fire-pit:3,14', kind: FIRE_PIT, x: 3, y: 14, idleFor: 700, state: { burnsFor: FIRES[FIRE_PIT].logMs }, asOf: START };
const CHEST: PlacedRow = { id: 'chest:9,19', kind: 'chest', x: 9, y: 19, idleFor: 0, asOf: START };
const IN_CHEST: Store = { store: CHEST.id, character: 'characters:1', items: [{ kind: 'bread', count: 2, age: 7 }] };
const CHEST_ROW = `${CHEST.id}|characters:1`;

/** All that the tables hold, as a game has it, with the durations to the millisecond. */
const standing = ({ world }: Game) => JSON.parse(JSON.stringify(world.rows(), (_, x) => (typeof x === 'number' ? Math.round(x) : x)));

test('a town that is saved, loaded and goes on is the one that only went on, and time alone writes no row', async () => {
  const start = { plots: FIELD, placed: [PIT, CHEST], stored: [IN_CHEST] };
  const [often, never] = [await townOf(start), await townOf(start)];
  const saved = structuredClone(often.rows('soilBlocks'));
  const written = [];
  for (let i = 0; i < 30; i++) {
    const game = await often.load();
    often.pass(game, 1008);
    written.push(await often.save(game));
  }
  expect(written).toEqual(Array(30).fill(NOTHING));
  const game = await never.load();
  never.pass(game, 30 * 1008);
  expect(standing(await often.load())).toEqual(standing(game));
  expect(often.rows('soilBlocks')).toEqual(saved);
});

test('the engine writes only the rows that something happened to, and one that has come to nothing goes', async () => {
  const t = await townOf({ plots: [...FIELD, plotOf(17, 17, { is: 'bare', left: 500 })], placed: [PIT, CHEST], stored: [IN_CHEST] });
  const game = await t.load();
  t.pass(game, 1008);
  game.world.soil.set(plotId(9, 15), plotOf(9, 15, tilled()));
  game.world.soil.get(plotId(1, 1))!.cell = sow('potato');
  game.world.placed.get(PIT.id)!.price = 3;
  game.world.placed.delete(CHEST.id);
  game.world.stores.clear();
  expect(await t.save(game)).toEqual({ soil: { put: ['0,0', '1,1'], gone: ['2,2'] }, placed: { put: [PIT.id], gone: [CHEST.id] }, stored: { put: [], gone: [CHEST_ROW] } });
  expect(await t.save(game)).toEqual(NOTHING);
  expect(t.rows('soilBlocks').map((r) => [r.block, r.asOf - START]).sort()).toEqual([['0,0', 1008], ['1,0', 0], ['1,1', 1008]]);
  expect(t.rows('placed')).toMatchObject([{ id: PIT.id, price: 3, idleFor: 0, state: { burnsFor: PIT.state!.burnsFor! - 1008 }, asOf: START + 1008 }]);
  expect(standing(await t.load())).toEqual(standing(game));
});

test('buildings are saved as they are put up and taken down, and loaded they are the same, with their rooms, names and fittings', async () => {
  const t = await townOf({});
  const owner = { character: 'characters:1', name: 'Rosa' };
  const place = (game: Game, args: object) => game.handleInput(0, 'setPlaced', { kind: 'bakery', y: 2, owner, ...args } as any);
  let game = await t.load();
  const same = async () => {
    await t.save(game);
    const loaded = await t.load();
    expect(standing(loaded)).toEqual(standing(game));
    expect(loaded.worldMap.objectTiles).toEqual(game.worldMap.objectTiles);
    const seen = ({ worldMap: { things, places, areas } }: Game) => [things, places, areas].map((all) => [...all].sort((a, b) => (a.id < b.id ? -1 : 1)));
    expect(seen(loaded)).toEqual(seen(game));
    game = loaded;
  };
  place(game, { x: 2 });
  place(game, { x: 8 });
  place(game, { kind: 'smithy', x: 2, y: 10, site: true });
  await same();
  const names = () => game.worldMap.places.map((p) => p.name).filter((name) => name.includes("Rosa's")).sort();
  expect(names()).toEqual(["Rosa's bakery", "Rosa's building site (a smithy)", "Rosa's second bakery"]);
  expect(await t.save(game)).toEqual(NOTHING);
  place(game, { x: 2, gone: true });
  await same();
  expect(names()).toEqual(["Rosa's building site (a smithy)", "Rosa's second bakery"]);
  expect(game.world.placed.get('bakery:8,2')).toMatchObject({ room: 2, upper: 3 });
  // All that is left of the first in the table are the rows of the others.
  expect(t.rows('placed').every((r) => r.area !== 'bakery:2,2' && r.id !== 'bakery:2,2')).toBe(true);
});

test('what is in a placed thing is saved with its row, what is stored in it in rows of their own, and neither in the world', async () => {
  const things = [{ id: 'barrel:1', water: 3 }];
  const stores = [{ store: 'chest', character: 'characters:2', items: [{ kind: 'wheat', count: 1 }] }];
  const t = await townOf({ placed: [PIT, CHEST], stored: [IN_CHEST], world: { things, stores } });
  const game = await t.load();
  expect([[...game.world.things.keys()], [...game.world.stores.values()].map((s) => s.store)]).toEqual([['barrel:1', PIT.id], ['chest', CHEST.id]]);
  // Its fire goes out: a thing that is as it was put down has no state.
  game.world.things.delete(PIT.id);
  await t.save(game);
  expect(t.rows('worlds')[0]).toMatchObject({ things, stores });
  expect(t.rows('placed').find((r) => r.id === PIT.id)).not.toHaveProperty('state');
  // Whoever watches is not shown what someone keeps.
  const shown = await (placedNow as any)._handler({ db: t.db }, { worldId: t.worldId });
  expect(JSON.stringify(shown)).not.toMatch(/bread|worldId|_id/);
  expect(shown.map((r: PlacedRow) => r.id).sort()).toEqual([CHEST.id, PIT.id]);
});

test('whoever watches sees until when a bed is let, and not to whom', async () => {
  const bed: PlacedRow = { id: 'bed:9,9', kind: 'bed', x: 9, y: 9, price: 3, guest: { character: 'characters:2', until: 500 }, idleFor: 0, asOf: 0 };
  const t = await townOf({ placed: [bed] });
  const [shown] = await (placedNow as any)._handler({ db: t.db }, { worldId: t.worldId });
  expect(shown).toMatchObject({ id: bed.id, price: 3, letUntil: 500 });
  expect(JSON.stringify(shown)).not.toMatch(/guest|characters:2/);
});

describe('what is stored in what players put up', () => {
  const MALLETS = Array.from({ length: 5000 }, (_, n) => ({ kind: 'mallet', count: 1, wear: n % 100 }));

  test('of several characters in one store, each has their own again, and what one takes out writes no other row', async () => {
    const [ann, bo] = ['characters:1', 'characters:2'].map((character): Store => ({ store: CHEST.id, character, items: [{ kind: 'wheat', count: 3 }, { kind: 'flour', count: 9 }] }));
    const t = await townOf({ placed: [CHEST], stored: [ann, bo] });
    const game = await t.load();
    expect([...game.world.stores.values()]).toEqual([ann, bo]);
    setStored(game.world.stores, CHEST.id, bo.character, 'wheat', { kind: 'wheat', count: 1 });
    expect(await t.save(game)).toEqual({ ...NOTHING, stored: { put: [`${CHEST.id}|characters:2`], gone: [] } });
    expect(standing(await t.load()).stored).toEqual(expect.arrayContaining(standing(game).stored));
    expect((await t.load()).world.stores.size).toBe(2);
  });

  test('a chest without limit: thousands that do not join are rows of a small size, of which only those that changed are written', async () => {
    const t = await townOf({ placed: [CHEST], stored: [{ ...IN_CHEST, items: [...IN_CHEST.items, ...MALLETS] }] });
    const rows = t.rows('stored');
    expect(rows).toHaveLength(1 + MALLETS.length / ENTRIES_A_ROW);
    expect(Math.max(...rows.map((r) => r.items.length))).toBe(ENTRIES_A_ROW);
    expect(Math.max(...rows.map((r) => getConvexSize(r)))).toBeLessThan(32 * 1024);
    const game = await t.load();
    const chest = [...game.world.stores.values()][0];
    expect(chest.items).toHaveLength(MALLETS.length + 1);
    t.pass(game, 1008, 252);
    expect(await t.save(game)).toEqual(NOTHING);
    // One more goes to the end, one is taken from there.
    const items = [...game.world.stores.values()][0].items;
    game.world.stores.set(`${CHEST.id}|characters:1`, { ...chest, items: [...items, { kind: 'mallet', count: 1 }] });
    expect(await t.save(game)).toEqual({ ...NOTHING, stored: { put: [`${CHEST.id}|characters:1|mallet|10`], gone: [] } });
    game.world.stores.set(`${CHEST.id}|characters:1`, { ...chest, items });
    expect(await t.save(game)).toEqual({ ...NOTHING, stored: { put: [], gone: [`${CHEST.id}|characters:1|mallet|10`] } });
  });

  test('several tools of a kind in one chest: each is as worn as it was once it is saved and loaded, taken out, and as the chest is taken down', async () => {
    const axe = (wear: number) => ({ kind: 'wooden axe', count: 1, wear });
    // More than a row of them, the least worn in the middle, and more than the ground of the town has cells for.
    const axes = Array.from({ length: ENTRIES_A_ROW + 100 }, (_, n) => axe(5 + ((n * 7) % 90)));
    const t = await townOf({ placed: [CHEST], stored: [{ ...IN_CHEST, items: [...axes, ...IN_CHEST.items] }] });
    const { character } = IN_CHEST;
    let game = await t.load();
    const inChest = () => allStored(game.world.stores, CHEST.id, character);
    const again = async () => {
      await t.save(game);
      game = await t.load();
    };

    setAllStored(game.world.stores, CHEST.id, character, addTo(addTo(inChest(), axe(1)), axe(3)));
    await again();
    const { taken, left } = takeFrom(inChest(), 'wooden axe', 1);
    expect(taken).toEqual([axe(1)]);
    setAllStored(game.world.stores, CHEST.id, character, left);
    await again();
    const all = worn([...axes, axe(3)]);
    expect(worn(inChest())).toEqual(all);

    game.handleInput(0, 'setPlaced', { kind: 'chest', x: CHEST.x, y: CHEST.y, gone: true } as any);
    await again();
    expect(t.rows('stored')).toEqual([]);
    // They went with it: none lies there, or is kept in the world document.
    const { stacks, kept, stores } = game.world;
    expect([worn([...stacks.values()]), kept.size, stores.size]).toEqual([[], 0, 0]);
  });

  test('all of it goes at once with one look into the table for each store', async () => {
    const t = await townOf({ placed: [CHEST], stored: [{ ...IN_CHEST, items: MALLETS }] });
    const game = await t.load();
    game.world.stores.clear();
    const looks: string[] = [];
    const query = t.db.query;
    t.db.query = (table: string) => (looks.push(table), query(table));
    expect((await t.save(game)).stored!.gone).toHaveLength(MALLETS.length / ENTRIES_A_ROW);
    expect(looks.filter((table) => table === 'stored')).toHaveLength(1);
    expect(t.rows('stored')).toEqual([]);
  });
});

describe('a host moves the clock, and no time passes over the soil', () => {
  test.each<[string, string, object]>([
    ['on to the night', 'setClock', { phase: 'night' }],
    ['on to the next day', 'startDay', {}],
    ['back to the first morning', 'startDay', { first: true }],
  ])('%s: the rows are written once, and hold', async (_, name, args) => {
    const t = await townOf({ plots: FIELD, placed: [PIT] });
    const game = await t.load();
    t.pass(game, 1008);
    await t.save(game);
    const before = standing(game);
    game.handleInput(1, name as any, args as any);
    // The first save may come before the clock has gone on at all.
    const [first, second] = [await t.save(game), (t.pass(game, 1008), await t.save(game))];
    expect([first, second].filter((s) => s.soil).length).toBe(1);
    expect([first, second].filter((s) => s.placed).length).toBe(1);
    t.pass(game, 1008);
    expect(await t.save(game)).toEqual(NOTHING);
    const cells = (s: typeof before) => s.soil.flatMap((b: any) => b.plots.map((p: Plot) => p.cell.is));
    expect(cells(standing(game))).toEqual(cells(before));
    expect(standing(await t.load())).toEqual(standing(game));
    expect(t.rows('soilBlocks').every((r) => r.asOf <= t.rows('worlds')[0].clock.time)).toBe(true);
  });
});

test('the rows are read once for a world document, however often they are asked for', async () => {
  const t = await townOf({ plots: FIELD, placed: [PIT] });
  const read: string[] = [];
  const db = { query: (table: string) => (read.push(table), t.db.query(table)) } as any;
  const world = await t.db.get(t.worldId);
  const rows = await loadRows(db, world);
  expect((await loadRows(db, world)).placed).toBe(rows.placed);
  // What is stored in it is nothing that every request reads.
  expect(read.sort()).toEqual(['counters', 'placed', 'soilBlocks']);
  // Another function, which read the world for itself, reads them for itself.
  expect(await loadRows(db, await t.db.get(t.worldId))).toEqual(rows);
  expect(read).toHaveLength(6);
});

test('soil that the release before saved in the world document is read by nobody, and gone with the first save', async () => {
  const t = await townOf({ world: { soil: FIELD } });
  const game = await t.load();
  expect(game.world.soil.size).toBe(0);
  await t.save(game);
  expect(t.rows('worlds')[0]).not.toHaveProperty('soil');
});

describe('the world document stays far from the 1 MiB it can hold', () => {
  const KIB = 1024;
  // As the backend counts it, the fields it adds left out.
  const sizeOf = (doc: object) => getConvexSize(JSON.parse(JSON.stringify(doc)));

  test('on a worst day: as many players as can be, all at something, and 600 stacks', async () => {
    const kinds = Object.keys(STACK_KINDS);
    const goods = kinds.filter((k) => k !== 'water').map((kind) => ({ kind, count: 10 * stackLimit(kind), age: 1234567.5 }));
    const who = (i: number) => `k17characterswithlongids${String(i).padStart(8, '0')}`;
    const players = Array.from({ length: MAX_HUMAN_PLAYERS }, (_, i): SerializedPlayer => ({
      id: `p:${i}`, human: who(i), lastInput: 1.7e12, position: { x: i + 0.5, y: 1 }, facing: { dx: 1, dy: 0 }, speed: 0.75, coins: 999,
      hunger: { value: 51.5, level: 1 }, social: { value: 51.5, level: 1 }, energy: { value: 51.5, level: 1 }, body: { conditions: [{ kind: 'hypothermia', severity: 51.5, stage: 1 }] },
      mood: { feelings: [{ kind: 'sleptOnGround', left: 9e6 }, { kind: 'malnourished' }], level: 0 },
      carrying: { kind: 'bread', count: 5, age: 1234567.5 }, books: ['farming', 'cooking'],
      commitment: { kind: 'walk', label: '(34, 12)', since: 1.7e12, because: 'x'.repeat(120) },
      pathfinding: { destination: { x: 1, y: 1 }, started: 1.7e12, state: { kind: 'moving', path: Array.from({ length: 60 }, (__, s) => [s, 1, 1, 0, 1.7e12 + s]) } },
      lately: Array.from({ length: 30 }, (__, n) => ({ what: 'thing' as const, id: `tree:${n},${n}`, name: 'tree', label: 'the tree by the copse', cells: [[n, n], [n, n + 1]], at: 1.7e12 })) as SerializedPlayer['lately'],
    }));
    const stacks = Array.from({ length: 600 }, (_, i) => ({ id: stackId(i % 60, Math.floor(i / 60)), kind: kinds[i % kinds.length], count: 9, x: i % 60, y: Math.floor(i / 60), age: 1234567.5 }));
    const debts = Array.from({ length: 100 }, (_, i) => ({ number: i, owes: { character: who(1), name: 'Rosa' }, owed: { character: who(2), name: 'Rowan' }, what: 'pumpkin pie', count: 5, left: 5, by: 3, made: 1, offer: `offer ${i}`, state: 'outstanding' as const }));
    const world = { players, stacks, debts, stores: players.map((p) => ({ store: 'chest', character: p.human!, items: goods })) };
    const { world: saved } = (await (await townOf({ world })).load()).takeDiff();
    expect([saved.players.length, saved.stacks!.length]).toEqual([MAX_HUMAN_PLAYERS, 600]);
    expect(sizeOf(saved)).toBeLessThan(256 * KIB);
  });

  // At some 124 bytes a cell, about as many filled the world document while soil was in it: a few more, and no save worked.
  test('with 8,000 tilled cells, which load, grow and are saved in their own rows', async () => {
    const across = 100;
    const plots = Array.from({ length: 8000 }, (_, i) => plotIn(i % across, Math.floor(i / across), STATES[i % STATES.length], 'wheat', 'k17characterswithlongids00000001', 'Rosa'));
    const t = await townOf({ plots });
    const game = await t.load();
    expect(game.world.soil.size).toBe(8000);
    t.pass(game, 1008, 252);
    expect(await t.save(game)).toEqual(NOTHING);
    // All of it changes at once.
    for (const plot of game.world.soil.values()) plot.cell = sow('pumpkin');
    const { soil } = await t.save(game);
    expect(soil!.put).toHaveLength(Math.ceil(across / 8) * 10);
    const again = await t.load();
    expect([again.world.soil.size, [...again.world.soil.values()].every((p) => p.cell.is === 'sown' && p.cell.left === CROPS.pumpkin.withersMs)]).toEqual([8000, true]);
    expect(sizeOf(t.rows('worlds')[0])).toBeLessThan(KIB);
    expect(Math.max(...t.rows('soilBlocks').map(sizeOf))).toBeLessThan(16 * KIB);
    expect(timeOfDay(again.world.clock).day).toBe(4);
  });
});
