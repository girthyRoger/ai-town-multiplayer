// What a player's CLI is answered and told of the visiting merchant and of treats (town-3fb.18, town-3fb.20). The visit itself is in
// aiTown/merchant.test.ts.
import { jest } from '@jest/globals';
import { DAY_MS } from './aiTown/clock';
import { NEWEST, NOW, homesTown } from './aiTown/homesTown.forTests';
import { Visit, waresFor } from './aiTown/merchant';
import { STAIRS_CONTRACT } from './contract';
import { buy, eat, give, look, pour, read } from './town';
import { worldState } from './world';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

const RUNNING = { id: 5, firstDay: 1, days: 168, score: 'goodDays' as const };
const AT = { x: 14, y: 12 };
const visit = (more: Partial<Visit> = {}): Visit => ({ state: 'selling', way: [[17, 12], [16, 12], [15, 12], [14, 12]], walked: 3, walkedFor: 9, at: AT, wares: waresFor(2, []), flute: { left: 9e6, seed: 7 }, ...more });
const NEUTRAL = { mood: { feelings: [], level: 2 as const } };
const carrying = (kind: string, count = 1) => ({ carrying: { kind, count } });
/** Bram beside the merchant with 50 coins, and Rosa next to him, on the seventh day of a chapter; `at`: how the visit is, or none. */
const town = ({ bram = {}, rosa = {}, at = visit(), world = {}, things = [] }: { bram?: object; rosa?: object; at?: Visit | null; world?: object; things?: any[] } = {}) =>
  homesTown({
    bram: { outside: true, at: { x: 13, y: 12 }, coins: 50, ...NEUTRAL, ...bram }, rosa: { outside: true, at: { x: 13, y: 13 }, ...NEUTRAL, ...rosa }, things,
    world: { chapter: RUNNING, clock: { time: 6 * DAY_MS + 60_000 }, merchant: { chapter: 5, been: [], prices: [], ...(at ? { visit: at } : {}) }, ...world },
  });
const TALK = { conversations: [{ id: 'c:50', creator: 'p:1', created: NOW, numMessages: 0, participants: ['p:1', 'p:2'].map((playerId) => ({ playerId, invited: 0, status: { kind: 'participating', started: NOW } })) }] };

test('next to the merchant everything is told with its price, and one of each is bought, at once', async () => {
  const t = await town();
  const merchant = await t.thing('Bram', 'merchant');
  expect(merchant).toMatchObject({ kind: 'merchant', state: 'selling', wares: expect.arrayContaining([{ kind: 'lollipop', price: 10, left: 2 }]), actions: expect.arrayContaining(['buy lollipop', 'buy pot of tea']) });
  expect(merchant.text).toMatch(/^Gideon sells: rock candy, 10 coins \(2 left\); /);
  expect((await t.thing('Rosa', 'merchant')).actions).toEqual([]);
  expect(await t.as('Bram', buy, { what: 'lollipop' })).toMatchObject({ did: 'bought', kind: 'lollipop', from: 'Gideon', paid: 10, left: 1, coins: 40, holding: { kind: 'lollipop' }, text: 'You bought a lollipop from Gideon for 10 coins. town eat lollipop eats it.' });
  expect(await t.refused('Bram', buy, { what: 'lollipops' })).toMatch(/^You have bought a lollipop on this visit/);
  await t.engine();
  expect((await t.me('Bram')).coins).toBe(40);
  expect((await t.thing('Bram', 'merchant')).wares).toContainEqual({ kind: 'lollipop', price: 10, left: 1, bought: true });
  await t.change('Bram', { carrying: undefined });
  expect(await t.refused('Bram', buy, { what: 'chocolate', count: 2 })).toBe('Gideon sells nobody more than one of each on a visit.');
  expect(await t.refused('Rosa', buy, { what: 'candy cane' })).toMatch(/^A candy cane costs 10 coins, and you have 0 coins\./);
  // The page is told of nobody's character.
  const { world } = await (worldState as any)._handler({ db: t.db }, { worldId: t.worldId });
  expect(world.merchant.visit.wares.map((w: any) => w.buyers)).toEqual(world.merchant.visit.wares.map(() => []));
});

test('who comes too late is told when the next visit is; and what others sell at a counter is bought there', async () => {
  const t = await town({ at: null });
  expect(await t.refused('Bram', buy, { what: 'candy cane' })).toBe('Gideon the merchant is not in the town. Gideon the merchant comes next on day 14.');
  const leaving = await town({ at: visit({ state: 'leaving' }) });
  expect(await leaving.refused('Bram', buy, { what: 'candy cane' })).toMatch(/on the way out of the town.* comes next on day 14\.$/);
  const counter = { id: 'counter:12,11', kind: 'counter', cells: [[12, 11]] };
  const shop = await town({ at: null, things: [counter] });
  await shop.db.insert('counters', { worldId: shop.worldId, id: 'x', counter: counter.id, who: { character: shop.characters.Rosa, name: 'Rosa' }, wares: [{ kind: 'candy cane', price: 3, items: [{ kind: 'candy cane', count: 2 }] }], orders: [], waiting: [], asOf: 0 });
  expect(await shop.as('Bram', buy, { what: 'candy cane', count: 2 })).toMatchObject({ from: 'Rosa', paid: 6 });
});

test('a candy is eaten though they are full: it lifts their mood a little, and a second adds nothing', async () => {
  const t = await town({ bram: { hunger: { value: 100 }, ...carrying('lollipop') } });
  expect((await t.as('Bram', look)).me.carrying.actions).toEqual(['eat lollipop']);
  await t.heard('Bram');
  await t.as('Bram', eat, { food: 'lollipop' });
  await t.engine(6000);
  expect(await t.heard('Bram')).toContainEqual(expect.objectContaining({ kind: 'ateFood', text: expect.stringMatching(/lifts your mood a little/) }));
  await t.change('Bram', carrying('chocolate'));
  await t.as('Bram', eat, { food: 'chocolate' });
  await t.engine(6000);
  const second = (await t.heard('Bram')).find((e) => e.kind === 'ateFood');
  expect(second.text).toMatch(/only the strongest you still feel counts/);
  expect(second.text).not.toMatch(/lifts your mood/);
  expect((await t.me('Bram')).hunger.value).toBeLessThanOrEqual(100);
});

test('tea is poured in a conversation, for all in it: each is lifted once, and told with whom', async () => {
  const alone = await town({ bram: carrying('pot of tea') });
  expect(await alone.refused('Bram', pour)).toBe('Tea is poured in a conversation, for those you talk with. You are in none.');
  const t = await town({ bram: carrying('pot of tea'), world: TALK });
  expect((await t.as('Bram', look)).me.carrying.actions).toEqual(['pour tea']);
  await t.heard('Rosa');
  expect(await t.as('Bram', pour)).toMatchObject({ did: 'poured', with: ['Rosa'], text: 'You pour the tea for Rosa and yourself. The pot is empty.' });
  await t.engine();
  const [bram, rosa] = [await t.me('Bram'), await t.me('Rosa')];
  expect([bram.carrying, bram.mood.feelings, rosa.mood.feelings]).toMatchObject([undefined, [{ kind: 'sharedTea', with: ['Rosa'] }], [{ kind: 'sharedTea', with: ['Bram'] }]]);
  expect((await t.heard('Rosa')).filter((e) => e.kind === 'treat')).toMatchObject([{ what: 'tea', text: 'Bram poured a pot of tea for you and themselves, and you drank it together. It lifts your mood somewhat.' }]);
});

test('a wrapped gift can only be given, to someone awake beside them, and lifts both', async () => {
  const t = await town({ bram: carrying('wrapped gift') });
  const seen = await t.as('Bram', look);
  expect(seen.me.carrying.actions).toBeUndefined();
  expect(seen.players.find((p: any) => p.name === 'Rosa').actions).toContain('give');
  expect(await t.refused('Bram', eat, { food: 'wrapped gift' })).toMatch(/wrapped gift/);
  await t.heard('Rosa');
  expect(await t.as('Bram', give, { name: 'Rosa' })).toMatchObject({ did: 'gave', with: 'Rosa' });
  await t.engine();
  expect([(await t.me('Bram')).mood.feelings, (await t.me('Rosa')).mood.feelings]).toMatchObject([[{ kind: 'gaveGift', with: ['Rosa'] }], [{ kind: 'gotGift', with: ['Bram'] }]]);
  expect((await t.heard('Rosa')).filter((e) => e.kind === 'treat')).toMatchObject([{ what: 'got', text: 'Bram gave you a wrapped gift, and you opened it. It lifts your mood somewhat.' }]);
  const asleep = await town({ bram: carrying('wrapped gift'), rosa: { sleep: { on: 'ground', since: 0 }, energy: { value: 5 } } });
  expect(await asleep.refused('Bram', give, { name: 'Rosa' })).toBe('Rosa is asleep.');
});

test('the board says when they come next, and that they are here; a CLI from before is told of none of it', async () => {
  const board = { id: 'board:1', kind: 'board', cells: [[13, 11]] };
  const t = await town({ things: [board] });
  const section = (r: any) => r.sections.find((s: any) => s.kind === 'merchant');
  expect(section(await t.as('Bram', read))).toMatchObject({ here: true, next: 14, lines: [expect.stringMatching(/^Gideon is in the town today, in front of the public house/), 'Gideon the merchant comes next on day 14.'] });
  expect(section(await t.as('Bram', read, {}, STAIRS_CONTRACT))).toBeUndefined();
  expect(await t.thing('Bram', 'merchant', STAIRS_CONTRACT)).toBeUndefined();
  const coins = await town({ things: [board], at: null, world: { chapter: { id: 5, firstDay: 1, days: 168 }, merchant: undefined } });
  expect(section(await coins.as('Bram', read))).toBeUndefined();
  expect(NEWEST).not.toBe(STAIRS_CONTRACT);
});
