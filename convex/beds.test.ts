// A night in somebody's bed (town-mzt.3): its owner asks a price, anyone pays it and sleeps there, the coins go to the owner, and
// look and the board tell a newcomer of it.
import { jest } from '@jest/globals';
import { RELEASED_CONTRACT } from './aiTown/busySpot.forTests';
import { DAY_MS, PHASES } from './aiTown/clock';
import { BEDS, BY, HOUSE, NEWEST, NOW, homesTown } from './aiTown/homesTown.forTests';
import { listen, log, look, price, read, rent, sleep } from './town';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

const [BED, OTHER] = BEDS;
const MORNING = PHASES[0].ms;
const DUSK = DAY_MS - PHASES[3].ms - 60_000;
const tired = { energy: { value: 15 } };
type Town = Parameters<typeof homesTown>[0];
const town = (more: Town = {}) => homesTown({ bram: { at: BY.beds[0], coins: 1 }, rosa: { at: BY.beds[0], coins: 20, ...tired }, fitted: [{ id: BED, price: 5 }], world: { clock: { time: DUSK } }, ...more });
const NIGHT = "It is yours, and nobody else's, until you have slept in it or the next morning is over.";

test('its owner asks any price for a night, or none, and only the owner', async () => {
  const t = await town({ fitted: [{ id: BED }] });
  expect(await t.thing('Rosa', BED)).toMatchObject({ text: "Bram's bed. Bram lets nobody else sleep in it.", actions: [] });
  expect(await t.refused('Rosa', rent)).toBe("That is Bram's bed, and Bram lets nobody else use it.");
  expect(await t.refused('Rosa', price, { coins: 1 })).toBe("That is Bram's bed. Only Bram sets a price for it.");
  expect(await t.as('Bram', price, { coins: 500 })).toMatchObject({ kind: 'bed', price: 500, text: 'You ask 500 coins for a night in your bed. Next to it, town rent pays it.' });
  // At once, and as the engine has taken it in.
  for (let i = 0; i < 2; i++) {
    expect(await t.thing('Bram', BED)).toMatchObject({ price: 500, text: 'Your bed. Others pay you 500 coins for a night in it.', actions: ['sleep', 'grab bed', 'price'] });
    expect(await t.refused('Rosa', rent)).toBe('The bed costs 500 coins a night, and you have only 20 coins.');
    await t.engine();
  }
  expect(await t.as('Bram', price)).toMatchObject({ price: null, text: 'Nobody else may sleep in your bed now. Whoever has paid for the night still may.' });
});

test('whoever pays has it for the night and sleeps there; the owner has the coins, and not the bed', async () => {
  const t = await town();
  expect(await t.thing('Rosa', BED)).toMatchObject({ rent: { price: 5, paid: false, text: '5 coins a night, not paid' }, text: "Bram's bed. It is to let, for 5 coins a night.", actions: ['rent'] });
  expect(await t.as('Rosa', rent)).toMatchObject({ did: 'rented', kind: 'bed', paid: 5, coins: 15, text: `You paid 5 coins for a night in the bed. ${NIGHT}` });
  await t.change('Bram', tired);
  // At once, and as the engine has taken it in.
  for (let i = 0; i < 2; i++) {
    expect(await t.thing('Rosa', BED)).toMatchObject({ rent: { paid: true }, text: `Bram's bed. ${NIGHT}`, actions: ['sleep'] });
    expect(await t.thing('Bram', BED)).toMatchObject({ text: expect.stringMatching(/Somebody has paid for this night, and has it until they have slept in it\.$/), actions: ['price'] });
    expect(await t.refused('Rosa', rent)).toBe(`You have paid for the bed. ${NIGHT}`);
    await t.engine();
  }
  expect([(await t.me('Bram')).coins, (await t.me('Rosa')).coins]).toEqual([6, 15]);
  // Its owner lies down on the floor, in the answer and in the engine.
  expect(await t.as('Bram', sleep)).toMatchObject({ on: 'ground' });
  expect(await t.as('Rosa', sleep)).toMatchObject({ on: 'bed' });
  await t.engine();
  expect([(await t.me('Bram')).sleep.on, (await t.me('Rosa')).sleep.thingId]).toEqual(['ground', BED]);
});

test('whoever is told that they sleep in the bed does so in that one or not at all, and is told if not', async () => {
  const walksOn: Array<[string, (t: Awaited<ReturnType<typeof town>>) => Promise<unknown>, string]> = [
    ['none', (t) => t.change('Rosa', { position: BY.middle }), 'The bed is not within your reach.'],
    // Another bed of hers for the night is not taken in its place.
    ['none', (t) => t.change('Rosa', { position: BY.beds[1] }), 'The bed is not within your reach.'],
    ['taken', (t) => t.change('Bram', { sleep: { on: 'bed', thingId: BED, since: NOW } }), 'The bed is not free for you.'],
  ];
  for (const [reason, change, why] of walksOn) {
    const t = await town({ fitted: [{ id: BED, price: 5 }, { id: OTHER, price: 5 }] });
    const other = t.rows('placed').find((r) => r.id === OTHER);
    await t.db.patch(other._id, { guest: { character: t.characters.Rosa, until: 2 * DAY_MS } });
    await t.as('Rosa', rent);
    await t.engine();
    expect(await t.as('Rosa', sleep)).toMatchObject({ on: 'bed' });
    expect(t.rows('inputs').at(-1)).toMatchObject({ name: 'sleep', args: { at: BED } });
    await t.heard('Rosa');
    await change(t);
    await t.engine();
    expect((await t.me('Rosa')).sleep).toBeUndefined();
    expect((await t.heard('Rosa')).filter((e) => e.kind === 'notDone')).toMatchObject([{ command: 'sleep', reason, text: `You did not sleep after all. Why, at the time: ${why}` }]);
    // The night is still theirs.
    expect(t.rows('placed').find((r) => r.id === BED).guest).toMatchObject({ character: t.characters.Rosa });
  }
  const onGround = await town({ rosa: { at: BY.middle, ...tired } });
  expect(await onGround.as('Rosa', sleep)).toMatchObject({ on: 'ground' });
  expect(onGround.rows('inputs').at(-1).args).not.toHaveProperty('at');
});

test('nobody else can pay for a night that is paid for, or for a bed that someone is asleep in', async () => {
  const paid = await town({ rosa: { at: BY.beds[0], coins: 20 } });
  await paid.db.patch(paid.rows('placed').find((r) => r.id === BED)._id, { guest: { character: 'someone', until: 2 * DAY_MS } });
  expect(await paid.refused('Rosa', rent)).toBe('Somebody else has the bed for the night.');
  expect(await paid.thing('Rosa', BED)).toMatchObject({ text: "Bram's bed. Somebody else has it for the night.", actions: [] });
  const asleep = await town({ bram: { at: BY.beds[0], ...tired } });
  await asleep.as('Bram', sleep);
  for (let i = 0; i < 2; i++) {
    expect(await asleep.refused('Rosa', rent)).toBe('Somebody else has the bed for the night.');
    await asleep.engine();
  }
});

test('the night is over once they have slept it out, or when the next morning is', async () => {
  const guest = (t: Awaited<ReturnType<typeof town>>) => t.rows('placed').find((r) => r.id === BED).guest;
  const slept = await town();
  await slept.as('Rosa', rent);
  await slept.as('Rosa', sleep);
  await slept.engine();
  expect(guest(slept)).toEqual({ character: slept.characters.Rosa, coins: 5, until: DAY_MS + MORNING });
  // Morning comes, and they are rested.
  await slept.db.patch(slept.worldId, { clock: { time: DAY_MS + 1 } });
  await slept.change('Rosa', { energy: { value: 99.99 } });
  await slept.engine(5000);
  expect((await slept.me('Rosa')).sleep).toBeUndefined();
  expect(guest(slept)).toBeUndefined();
  expect(await slept.thing('Bram', BED)).toMatchObject({ actions: ['sleep', 'grab bed', 'price'] });

  const late = await town();
  await late.as('Rosa', rent);
  await late.engine();
  await late.db.patch(late.worldId, { clock: { time: DAY_MS + MORNING - 1 } });
  expect(await late.thing('Rosa', BED)).toMatchObject({ actions: ['sleep'] });
  await late.db.patch(late.worldId, { clock: { time: DAY_MS + MORNING } });
  expect(await late.thing('Rosa', BED)).toMatchObject({ actions: ['rent'] });
  expect(await late.thing('Bram', BED)).toMatchObject({ text: 'Your bed. Others pay you 5 coins for a night in it.' });
});

test('an owner who is away has the coins kept for them', async () => {
  const t = await town();
  await t.db.patch(t.worldId, { players: (await t.db.get(t.worldId)).players.filter((p: any) => p.human !== t.characters.Bram) });
  await t.as('Rosa', rent);
  await t.engine();
  expect((await t.db.get(t.worldId)).kept).toMatchObject([{ character: t.characters.Bram, coins: { count: 5 }, news: [{ news: 'takings', for: 'night', coins: 5 }] }]);
  // Told as they come back, to a CLI that knows of it.
  await t.db.patch(t.characters.Bram as any, { contract: NEWEST });
  await t.engine(0, (game) => game.handleInput(NOW, 'join', { name: 'Bram', character: 'f1', description: '', tokenIdentifier: t.characters.Bram, deals: true, takings: true }));
  expect((await t.heard('Bram')).filter((e) => e.kind === 'takings')).toMatchObject([{ for: 'night', coins: 5, text: 'While you were away, others paid you 5 coins for nights under your roof.' }]);
});

test('an owner in the town is told once, of all of it together, with what they are told next: it does not wake them', async () => {
  const t = await town({ bram: { at: BY.middle }, fitted: [{ id: BED, price: 5 }, { id: OTHER, price: 7 }] });
  await t.db.patch(t.characters.Bram as any, { contract: NEWEST });
  await t.change('Bram', { ...tired, knowsTakings: true });
  await t.as('Bram', sleep);
  // As they begin to listen.
  await t.heard('Bram');
  await t.as('Rosa', rent);
  await t.engine();
  await t.change('Rosa', { position: BY.beds[1] });
  await t.as('Rosa', rent);
  await t.engine();
  expect(await t.heard('Bram')).toEqual([]);
  const next = async () => {
    const { events, upTo, worldId: afterWorld } = await t.as('Bram', listen, { listener: 'act', follow: false });
    await t.as('Bram', listen, { listener: 'act', follow: false, done: true, after: upTo, afterWorld });
    return events.filter((e: any) => e.kind === 'takings');
  };
  const line = { for: 'night', coins: 12, there: true, text: 'Others paid you 12 coins for nights under your roof.' };
  expect(await next()).toMatchObject([line]);
  expect(await next()).toEqual([]);
  // And in their log, likewise.
  expect((await t.as('Bram', log)).events.filter((e: any) => e.kind === 'takings')).toMatchObject([line]);
});

test('what an owner was paid waits for a CLI that can tell them, whether they were away or there', async () => {
  const takings = async (t: Awaited<ReturnType<typeof town>>, contract?: string) => (await t.heard('Bram', contract)).filter((e) => e.kind === 'takings');
  const waiting = async (t: Awaited<ReturnType<typeof town>>) => (await t.db.get(t.worldId)).kept?.[0]?.news;
  const news = [{ news: 'takings', for: 'night', coins: 5 }];
  const t = await town();
  await t.db.patch(t.characters.Bram as any, { contract: RELEASED_CONTRACT });
  await t.as('Rosa', rent);
  await t.engine();
  expect([await takings(t, RELEASED_CONTRACT), await waiting(t)]).toEqual([[], news]);
  await t.engine();
  expect([await takings(t, RELEASED_CONTRACT), await waiting(t)]).toEqual([[], news]);
  // It is a newer one now: the engine takes that in, and they are told.
  await takings(t);
  await t.engine();
  expect(await waiting(t)).toBeUndefined();
  expect(await takings(t)).toMatchObject([{ for: 'night', coins: 5 }]);
});

const BOARD = { id: 'board:1', kind: 'board', cells: [[9, 12]] };
test('a newcomer finds it from look and from the board, with the way to its door', async () => {
  const t = await town({ rosa: { outside: true, at: { x: 8, y: 12 }, coins: 20 }, things: [BOARD] });
  const onBoard = async (contract?: string) => (await t.as('Rosa', read, {}, contract)).sections.find((s: any) => s.kind === 'beds');
  expect(await t.thing('Rosa', HOUSE)).toMatchObject({ text: "Bram's house: a bed to let in a plain home, free now, 5 coins a night. Its door is at (7, 10)." });
  expect(await onBoard()).toEqual({
    kind: 'beds', text: 'Beds to let, paid with town rent next to the bed:', lines: ["Bram's house, its door at (7, 10): a bed to let in a plain home, free now, 5 coins a night"], beds: [{ owner: 'Bram', price: 5, beds: 1, free: 1, x: 7, y: 10, home: 'plain' }],
  });
  expect(await onBoard(RELEASED_CONTRACT)).toBeUndefined();
  // Two of them, and none.
  const bed = t.rows('placed').find((r) => r.id === BED);
  const { _id, _creationTime, ...row } = bed;
  const [x, y] = OTHER.split(':')[1].split(',').map(Number);
  await t.db.insert('placed', { ...row, id: OTHER, x, y, price: 3 });
  expect((await t.thing('Rosa', HOUSE)).text).toMatch(/^Bram's house: 2 beds to let in a plain home, all free now, from 3 coins a night\./);
  expect((await onBoard()).lines).toEqual(["Bram's house, its door at (7, 10): 2 beds to let in a plain home, all free now, from 3 coins a night"]);
  for (const r of t.rows('placed').filter((p) => p.kind === 'bed')) await t.db.patch(r._id, { price: undefined });
  expect((await t.thing('Rosa', HOUSE)).text).toMatch(/^Bram's house\. /);
  expect(await onBoard()).toBeUndefined();
});

test('the board and the house itself tell how many of the beds to let are free (town-eno.23)', async () => {
  const outside = { outside: true, at: { x: 8, y: 12 }, coins: 20 };
  const t = await town({ bram: { at: BY.beds[0], sleep: { on: 'bed', thingId: BED, since: DUSK } }, rosa: outside, things: [BOARD], fitted: [{ id: BED, price: 5 }, { id: OTHER, price: 7 }] });
  const onBoard = async () => (await t.as('Rosa', read)).sections.find((s: any) => s.kind === 'beds')?.lines;
  expect([await onBoard(), (await t.thing('Rosa', HOUSE)).text]).toEqual([["Bram's house, its door at (7, 10): 2 beds to let in a plain home, 1 free now, 7 coins a night"], "Bram's house: 2 beds to let in a plain home, 1 free now, 7 coins a night. Its door is at (7, 10)."]);
  await t.db.patch(t.rows('placed').find((r) => r.id === OTHER)._id, { guest: { character: 'someone', until: 2 * DAY_MS } });
  expect(await onBoard()).toEqual(["Bram's house, its door at (7, 10): 2 beds to let in a plain home, none free now, from 5 coins a night"]);
});

test("a CLI from before houses is told that another's bed is taken where it can neither pay for it nor sleep in it", async () => {
  const state = async (more: Town, name = 'Rosa') => (await (await town(more)).thing(name, BED, RELEASED_CONTRACT)).state;
  expect(await state({ fitted: [{ id: BED }] })).toBe('taken');
  expect(await state({ fitted: [{ id: BED }] }, 'Bram')).toBe('free');
  expect(await state({ fitted: [{ id: BED, price: 5 }] })).toBe('free');
  const paid = await town();
  await paid.db.patch(paid.rows('placed').find((r) => r.id === BED)._id, { guest: { character: 'someone', until: 2 * DAY_MS } });
  for (const name of ['Rosa', 'Bram']) expect((await paid.thing(name, BED, RELEASED_CONTRACT)).state).toBe('taken');
  // A newer one is told in words.
  expect(await paid.thing('Rosa', BED)).toMatchObject({ state: 'free', text: "Bram's bed. Somebody else has it for the night." });
});

test('a CLI from before houses can pay for a bed and sleep in it', async () => {
  const t = await town();
  expect(await t.thing('Rosa', BED, RELEASED_CONTRACT)).toEqual(expect.objectContaining({ kind: 'bed', state: 'free', rent: { price: 5, paid: false, text: '5 coins a night, not paid' }, actions: ['rent'] }));
  await t.as('Rosa', rent, {}, RELEASED_CONTRACT);
  expect(await t.as('Rosa', sleep, {}, RELEASED_CONTRACT)).toMatchObject({ on: 'bed' });
  expect((await t.as('Rosa', look, {}, RELEASED_CONTRACT)).things.some((x: any) => x.id === HOUSE)).toBe(false);
});
