// A chest built into a house (town-mzt.2, town-mzt.7; town-8lk.33): its owner's alone, and without limit. What the town's own
// chest does is in aiTown/stores.test.ts and town.test.ts.
import { jest } from '@jest/globals';
import { RELEASED_CONTRACT } from './aiTown/busySpot.forTests';
import { DAY_MS } from './aiTown/clock';
import { BEDS, BY, CHESTS, HOUSE, NEWEST, NOW, homesTown, inRoom } from './aiTown/homesTown.forTests';
import { wrongFields } from './aiTown/validated.forTests';
import { storedFields } from './aiTown/stored';
import { UNUSED } from './aiTown/upkeep';
import { giveUp } from './aiTown/upkeepWork';
import { deposit, sleep, store, trade, withdraw } from './town';
import { storedIn } from './world';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

const [CHEST, OTHER] = CHESTS;
const chest = { fitted: [{ id: CHEST }] };
const atChest = (carrying?: object, more: object = {}) => ({ at: BY.chests[0], ...(carrying ? { carrying } : {}), ...more });
const wheat = (count: number) => ({ kind: 'wheat', count });
const axe = (wear?: number) => ({ kind: 'copper axe', count: 1, ...(wear ? { wear } : {}) });
const TOWN_CHEST = { id: 'chest:1', kind: 'chest', cells: [[10, 14]] };

test('the owner puts in, looks and takes out, answered at once and done by the engine alike, however much there is', async () => {
  const t = await homesTown({ ...chest, bram: atChest(wheat(25)), stored: [{ store: CHEST, who: 'Bram', items: [wheat(4000)] }] });
  expect(await t.thing('Bram', CHEST)).toMatchObject({ kind: 'chest', text: 'Your chest.', actions: ['store', 'deposit', 'withdraw'] });
  expect(await t.as('Bram', store)).toEqual({ kind: 'chest', items: [{ kind: 'wheat', count: 4000, told: '4000 wheat', carries: 'carbs and fibre' }] });
  expect(await t.as('Bram', deposit)).toMatchObject({ kind: 'wheat', deposited: 25, into: 'chest', store: { kind: 'wheat', count: 4025 }, holding: null });
  // Asked again before the engine has taken it in.
  const queued = await t.as('Bram', store);
  expect(queued.items).toMatchObject([{ kind: 'wheat', count: 4025 }]);
  expect(await t.as('Bram', withdraw, { kind: 'wheat', count: 5 })).toMatchObject({ withdrawn: 5, from: 'chest', store: { count: 4020 }, holding: { count: 5 } });
  await t.engine();
  expect(await t.as('Bram', store)).toMatchObject({ items: [{ kind: 'wheat', count: 4020 }] });
  expect((await t.me('Bram')).carrying).toEqual(wheat(5));
  // It is in the table of its own, and nothing of it in the world document.
  expect(t.rows('stored')).toMatchObject([{ store: CHEST, character: t.characters.Bram, items: [wheat(4020)] }]);
  expect((await t.db.get(t.worldId)).stores).toBeUndefined();
  expect(await t.heard('Bram')).toEqual([]);
});

test('tools are kept one by one, each with its wear, and the least worn comes out first', async () => {
  const t = await homesTown({ ...chest, bram: atChest(axe(70)), stored: [{ store: CHEST, who: 'Bram', items: [axe(40), axe(10)] }] });
  expect(await t.as('Bram', deposit)).toMatchObject({ deposited: 1, store: { count: 3 } });
  await t.engine();
  expect(t.rows('stored').flatMap((r) => r.items.map((i: any) => i.wear)).sort()).toEqual([10, 40, 70]);
  await t.as('Bram', withdraw, { kind: 'copper axe' });
  await t.engine();
  expect((await t.me('Bram')).belt).toEqual([axe(10)]);
  expect(t.rows('stored').flatMap((r) => r.items.map((i: any) => i.wear)).sort()).toEqual([40, 70]);
});

test('nobody else opens it: they are told whose it is, and are not led to what they have elsewhere', async () => {
  const t = await homesTown({ ...chest, rosa: atChest(wheat(3)), world: { stores: [] }, stored: [{ store: CHEST, who: 'Bram', items: [wheat(9)] }] });
  await t.db.patch(t.worldId, { stores: [{ store: 'chest', character: t.characters.Rosa, items: [wheat(7)] }] });
  expect(await t.thing('Rosa', CHEST)).toMatchObject({ text: "Bram's chest: only Bram uses it.", actions: [] });
  for (const contract of [NEWEST, RELEASED_CONTRACT]) {
    for (const [fn, args] of [[store, {}], [deposit, {}], [withdraw, { kind: 'wheat' }]] as const) expect(await t.refused('Rosa', fn, args, contract)).toBe("This chest is Bram's, and only Bram uses it.");
  }
  // Nor does the engine let them, of either store.
  await t.engine(0, (game) => {
    for (const s of ['chest', CHEST]) {
      expect(() => game.handleInput(NOW, 'deposit', { playerId: 'p:2', store: s } as any)).toThrow("Can't deposit: noStore");
      expect(() => game.handleInput(NOW, 'withdraw', { playerId: 'p:2', store: s, kind: 'wheat' } as any)).toThrow("Can't withdraw: noStore");
    }
  });
  // And what is Rosa's in the town's chest is not Bram's to reach from here either.
  expect(await t.refused('Bram', store)).toMatch(/^There's no store within reach\. Nearest: a chest at /);
});

test('each chest holds its own, and is not the one of the town', async () => {
  const t = await homesTown({ fitted: [{ id: CHEST }, { id: OTHER }], things: [TOWN_CHEST], bram: { at: BY.chests[1], carrying: wheat(2) }, rosa: { at: { x: 10, y: 13 }, inside: undefined, carrying: wheat(1) }, stored: [{ store: CHEST, who: 'Bram', items: [wheat(5)] }] });
  expect(await t.as('Bram', deposit)).toMatchObject({ store: { count: 2 } });
  expect(await t.as('Rosa', deposit)).toMatchObject({ store: { count: 1, holds: 75 } });
  await t.engine();
  expect(t.rows('stored').map((r) => [r.store, r.items[0].count]).sort()).toEqual([[CHEST, 5], [OTHER, 2]]);
  expect((await t.db.get(t.worldId)).stores).toEqual([{ store: 'chest', character: t.characters.Rosa, items: [wheat(1)] }]);
});

test('what spoils ages in it as in a room, whether anyone reads it or not, and its owner is told beside it', async () => {
  const bread = { kind: 'bread', count: 3, age: 0 };
  const t = await homesTown({ ...chest, bram: atChest(), stored: [{ store: CHEST, who: 'Bram', items: [bread] }] });
  await t.db.patch(t.worldId, { clock: { time: DAY_MS } });
  const [{ freshness }] = (await t.as('Bram', store)).items;
  await t.db.patch(t.worldId, { clock: { time: 40 * DAY_MS } });
  // Somebody used the house the day before: it is not abandoned.
  for (const row of t.rows('placed')) await t.db.patch(row._id, { asOf: 39 * DAY_MS });
  expect([freshness, await t.as('Bram', store)]).toEqual(['fresh', { kind: 'chest', items: [] }]);
  // The house was used the day before.
  for (const row of t.rows('placed')) await t.db.patch(row._id, { asOf: 39 * DAY_MS });
  await t.heard('Bram');
  await t.engine(1000);
  expect(await t.heard('Bram')).toMatchObject([{ kind: 'storeSpoiled', store: 'chest', what: 'bread', count: 3 }]);
});

describe('a trade reaches the chests of both, wherever they stand', () => {
  const both = async (scene: Parameters<typeof homesTown>[0]) => {
    const t = await homesTown({ ...chest, bram: { at: inRoom(6, 7) }, rosa: { at: inRoom(7, 7) }, ...scene });
    for (const name of ['Bram', 'Rosa']) await t.db.patch(t.characters[name] as any, { contract: NEWEST });
    return t;
  };

  test('what is given comes out of the chest, by the answer and by the engine alike', async () => {
    const t = await both({ stored: [{ store: CHEST, who: 'Bram', items: [wheat(500), axe(50), axe(5)] }], rosa: { at: inRoom(7, 7), coins: 9 } });
    await t.as('Bram', trade, { what: 'offer', name: 'Rosa', give: [{ what: 'wheat', count: 20 }], want: [{ what: 'coins', count: 9 }] });
    // Before the engine has the offer.
    expect(await t.as('Rosa', trade, { what: 'accept' })).toMatchObject({ did: 'traded', holding: wheat(20), coins: 0 });
    await t.engine();
    expect([(await t.me('Rosa')).carrying, (await t.me('Bram')).coins]).toEqual([wheat(20), 9]);
    expect(t.rows('stored').flatMap((r) => r.items)).toEqual(expect.arrayContaining([wheat(480), axe(50), axe(5)]));
    await t.as('Bram', trade, { what: 'offer', name: 'Rosa', give: [{ what: 'copper axe', count: 1 }], want: [] });
    expect(await t.as('Rosa', trade, { what: 'accept' })).toMatchObject({ did: 'traded', belt: [{ kind: 'copper axe' }] });
    await t.engine();
    expect((await t.me('Rosa')).belt).toEqual([axe(5)]);
  });

  test('what is got has room there when the arms and the town\'s chest have none', async () => {
    const t = await both({ rosa: { at: inRoom(7, 7), carrying: wheat(20) }, bram: { at: inRoom(6, 7), carrying: { kind: 'flour', count: 1 } } });
    await t.db.patch(t.worldId, { stores: [{ store: 'chest', character: t.characters.Bram, items: [wheat(75)] }] });
    await t.as('Rosa', trade, { what: 'offer', name: 'Bram', give: [{ what: 'wheat', count: 20 }], want: [] });
    expect(await t.as('Bram', trade, { what: 'accept' })).toMatchObject({ did: 'traded', stored: wheat(20) });
    await t.engine();
    expect(t.rows('stored')).toMatchObject([{ store: CHEST, items: [wheat(20)] }]);
  });

  test('what is in a chest of the other is not theirs to offer', async () => {
    const t = await both({ stored: [{ store: CHEST, who: 'Bram', items: [wheat(500)] }] });
    expect(await t.refused('Rosa', trade, { what: 'offer', name: 'Bram', give: [{ what: 'wheat', count: 1 }], want: [] })).toBe('You have no wheat, in your arms or your store.');
  });
});

test('a CLI from before houses uses it as the chest it knows, and is told a number for what it holds', async () => {
  const t = await homesTown({ ...chest, bram: atChest(wheat(3)), stored: [{ store: CHEST, who: 'Bram', items: [wheat(5)] }] });
  expect(await t.thing('Bram', CHEST, RELEASED_CONTRACT)).toMatchObject({ kind: 'chest', actions: ['store', 'deposit', 'withdraw'] });
  expect(await t.thing('Bram', CHEST, RELEASED_CONTRACT)).not.toHaveProperty('text');
  const { items } = await t.as('Bram', store, {}, RELEASED_CONTRACT);
  expect(items).toContainEqual({ kind: 'wheat', count: 5, told: '5 wheat', holds: 1_000_000 });
  for (const { holds } of items) expect(holds).toBe(1_000_000);
  expect(await t.as('Bram', deposit, {}, RELEASED_CONTRACT)).toMatchObject({ into: 'chest', store: { count: 8, holds: 1_000_000 } });
});

test('what is saved is as the table takes it', async () => {
  const t = await homesTown({ ...chest, bram: atChest(wheat(3)) });
  await t.as('Bram', deposit);
  const { diff } = await t.engine();
  expect(diff.stored!.put.flatMap((row) => wrongFields(storedFields, row, 'stored'))).toEqual([]);
});

test('in a house that was abandoned a chest is one store for everyone; in one that is being built nobody has any', async () => {
  const t = await homesTown({ ...chest, bram: { outside: true }, rosa: atChest(wheat(3)), stored: [{ store: CHEST, who: 'Bram', items: [wheat(40)] }] });
  await t.db.patch(t.rows('placed').find((r) => r.kind === 'house')._id, { idleFor: UNUSED.building.ms });
  await t.engine(0, (game) => giveUp(game, HOUSE));
  expect(await t.thing('Rosa', CHEST)).toMatchObject({ text: "A chest that is nobody's now, and for anyone.", actions: ['store', 'deposit', 'withdraw'] });
  // It is told as what it is, not as a store of theirs.
  const called = 'the chest of an abandoned house';
  expect(await t.as('Rosa', deposit)).toMatchObject({ into: 'chest', called, store: { count: 43 } });
  await t.engine();
  expect(await t.as('Rosa', store)).toMatchObject({ kind: 'chest', called, items: [{ kind: 'wheat', count: 43 }] });
  expect(await t.refused('Rosa', withdraw, { kind: 'wheat', count: 44 })).toBe('The chest of an abandoned house has only 43 wheat.');
  expect(await t.refused('Rosa', withdraw, { kind: 'flour' })).toBe("There's no flour in the chest of an abandoned house.");
  expect(await t.as('Rosa', withdraw, { kind: 'wheat', count: 25 })).toMatchObject({ withdrawn: 25, store: { count: 18 }, from: 'chest', called });
  expect(await t.as('Rosa', store, {}, RELEASED_CONTRACT)).not.toHaveProperty('called');

  const site = await homesTown({ fitted: [{ id: CHEST, site: { brought: [], done: 0 } }], bram: atChest(wheat(3)) });
  expect(await site.refused('Bram', deposit)).toMatch(/no store/i);
});

describe('a bed built in is its owner\'s', () => {
  const tired = { energy: { value: 20 } };
  const bed = { fitted: [{ id: BEDS[0] }] };
  test('the owner sleeps in it; another beside it sleeps on the ground, by the answer and by the engine', async () => {
    for (const [name, on] of [['Bram', 'bed'], ['Rosa', 'ground']] as const) {
      const t = await homesTown({ ...bed, [name.toLowerCase()]: { at: BY.beds[0], ...tired } });
      expect(await t.thing(name, BEDS[0])).toMatchObject(name === 'Bram' ? { state: 'free', text: 'Your bed. Nobody else may sleep in it.', actions: ['sleep', 'grab bed', 'price'] } : { state: 'free', text: "Bram's bed. Bram lets nobody else sleep in it.", actions: [] });
      expect(await t.as(name, sleep)).toMatchObject({ on });
      await t.engine();
      expect((await t.me(name)).sleep).toMatchObject({ on });
    }
  });
});

test('the page is told what is in one, as of what is in the chest of the town, with how worn each tool is, and those alike as one', async () => {
  const t = await homesTown({ ...chest, stored: [{ store: CHEST, who: 'Bram', items: [wheat(500), { kind: 'bread', count: 2, age: 0 }, axe(2.2), axe(2.7), axe(90)] }] });
  const page = () => (storedIn as any)._handler({ db: t.db }, { worldId: t.worldId, store: CHEST });
  expect(await page()).toEqual([
    { store: CHEST, name: 'Bram', look: 'f1', playerId: 'p:1', items: [wheat(500), { kind: 'bread', count: 2, freshness: 'fresh' }, { kind: 'copper axe', count: 2, wear: 2 }, { kind: 'copper axe', count: 1, wear: 90 }] },
  ]);
  // As of the clock of the town: what has spoiled since it was saved is gone.
  await t.db.patch(t.worldId, { clock: { time: 40 * DAY_MS } });
  expect((await page())[0].items.map((i: any) => i.kind)).toEqual(['wheat', 'copper axe', 'copper axe']);
  expect(await (storedIn as any)._handler({ db: t.db }, { worldId: t.worldId, store: OTHER })).toEqual([]);
});
