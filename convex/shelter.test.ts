// Rough shelter (town-4rn.19): a straw bed made with bare hands, and a lean-to over it, from the ground being free to a night that
// somebody else pays for, through the player API and the engine.
import { jest } from '@jest/globals';
import { PIECE_MS } from './aiTown/building';
import { RELEASED_CONTRACT } from './aiTown/busySpot.forTests';
import { DAY_MS, PHASES } from './aiTown/clock';
import type { PlacedRow } from './aiTown/placed';
import { NEWEST, NOW, grass, wood } from './api/grass.forTests';
import { build, look, price, put, read, rent, sleep, takeDown } from './town';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

const DUSK = DAY_MS - PHASES[3].ms;
const BEFORE = '0.4.19';
const STRAW = 'straw-bed:3,6';
const LEAN_TO = 'lean-to:3,6';
const AT = { x: 3, y: 6 };
const BRAMS = { owner: { character: '', name: 'Bram' } };
const row = (kind: string, more: Partial<PlacedRow> = {}): PlacedRow => ({ id: `${kind.replaceAll(' ', '-')}:3,6`, kind, ...AT, idleFor: 0, asOf: 0, ...more });
const straw = (more: Partial<PlacedRow> = {}) => row('straw bed', { ...BRAMS, ...more });
/** A lean-to of Bram's, with straw in it. */
const leanTo = (more: Partial<PlacedRow> = {}) => [row('lean-to', { ...BRAMS, ...more }), row('straw bed', { area: LEAN_TO })];
const tired = { energy: { value: 15 }, mood: { feelings: [] } };
const wheat = (count: number) => ({ carrying: { kind: 'wheat', count } });

/** Bram stands north of the straw and Rosa south of it, both in reach. */
async function town(...args: Parameters<typeof grass>) {
  const t = await grass(...args);
  const world = () => t.rows('worlds')[0];
  const change = (name: string, to: object) => t.db.patch(world()._id, { players: world().players.map((p: any) => (p.id === (name === 'Bram' ? 'p:1' : 'p:2') ? { ...p, ...to } : p)) });
  const me = (name: string) => world().players.find((p: any) => p.id === (name === 'Bram' ? 'p:1' : 'p:2'));
  const at = (time: number) => t.db.patch(world()._id, { clock: { time } });
  const placed = (id: string) => t.rows('placed').find((r) => r.id === id);
  /** They lie down at the dusk of a day, sleep all they can, and wake as the next morning comes. */
  const night = async (name: string, day: number) => {
    await at(day * DAY_MS + DUSK);
    await change(name, { energy: { value: 15 }, hunger: { value: 90 } });
    const lay = await t.as(name, sleep);
    await t.engine(500);
    await change(name, { energy: { value: 99 - (lay.on === 'bed' ? 0 : lay.on === 'ground' ? 39.001 : lay.on === 'lean-to' ? 9.001 : 19.001) } });
    await at((day + 1) * DAY_MS - 1000);
    await t.engine(5000);
    return lay;
  };
  return { ...t, change, me, at, placed, night };
}

test('a straw bed is made of five wheat with bare hands, on free ground; with too little, the site says for nothing what it takes', async () => {
  const t = await town({ bram: wheat(6), rosa: wheat(1) });
  expect(await t.as('Bram', build, { kind: 'straw bed', ...AT })).toMatchObject({ did: 'working', id: STRAW, where: '6: 3-4', text: 'You put down 5 wheat at (3, 6) and begin to build a straw bed.' });
  await t.engine(5 * PIECE_MS + 1000);
  expect(await t.thing('Bram', 'straw bed')).toMatchObject({ name: 'your straw bed', state: 'free', text: 'Your straw bed.', actions: ['sleep', 'build lean-to', 'take down'] });
  expect(t.me('Bram')).toMatchObject({ position: { x: 3, y: 5 }, carrying: { kind: 'wheat', count: 1 } });
  // With no cell named it goes beside them, not under their feet.
  await t.change('Rosa', { position: { x: 12, y: 12 } });
  expect(await t.as('Rosa', build, { kind: 'straw' })).toMatchObject({ did: 'working', x: 11, y: 11 });
  await t.engine(PIECE_MS + 1000);
  expect((await t.thing('Rosa', 'building site')).text).toBe('Your building site (a straw bed): 1 wheat brought, 1 worked in. It wants more. A straw bed is built of 5 wheat, with bare hands.');
});

test('it is its maker\'s to sleep on; a night there rests to 80, and neither lowers nor lifts the spirits', async () => {
  const t = await town({ bram: tired, rosa: tired, placed: [straw()] });
  expect(await t.thing('Rosa', 'straw bed')).toMatchObject({ text: "Bram's straw bed: only Bram sleeps on it.", actions: [] });
  expect(await t.as('Rosa', sleep)).toMatchObject({ on: 'ground' });
  await t.heard('Bram');
  expect(await t.night('Bram', 0)).toMatchObject({ on: 'straw bed', where: 'on a straw bed' });
  expect(t.me('Bram').sleep).toBeUndefined();
  expect(t.me('Bram').energy.value).toBeCloseTo(80, 0);
  expect(t.me('Bram').mood.feelings).toEqual([]);
  expect((await t.heard('Bram')).find((e) => e.kind === 'wokeUp').text).toBe('You wake up mostly rested, as far as a straw bed rests you. It is morning.');
});

test('a lit fire near lifts the spirits there too', async () => {
  const fire = row('fire pit', { id: 'fire-pit:6,5', x: 6, y: 5, state: { burnsFor: 10 * DAY_MS } });
  const t = await town({ bram: tired, placed: [straw(), fire] });
  await t.night('Bram', 0);
  expect(t.me('Bram').mood.feelings.map((f: any) => f.kind)).toEqual(['sleptByFire']);
});

test('the straw is gone after five nights, naps of the same day aside, and its owner is told', async () => {
  const t = await town({ bram: tired, placed: [straw()] });
  // Up again in the same evening: it is one night.
  await t.at(DUSK);
  await t.as('Bram', sleep);
  await t.engine(500);
  await t.change('Bram', { sleep: undefined, position: { x: 3, y: 5 } });
  for (const day of [0, 1, 2, 3]) await t.night('Bram', day);
  expect(await t.thing('Bram', 'straw bed')).toMatchObject({ text: 'Your straw bed. The straw is nearly worn out.' });
  await t.heard('Bram');
  expect(await t.night('Bram', 4)).toMatchObject({ on: 'straw bed' });
  expect([t.placed(STRAW), await t.thing('Bram', 'straw bed'), await t.thing('Bram', 'wheat')]).toEqual([undefined, undefined, undefined]);
  expect((await t.heard('Bram')).find((e) => e.kind === 'lapsed')).toMatchObject({ now: 'wornOut', text: 'Your straw bed is worn out, and nothing is left of it.' });
});

describe('a lean-to', () => {
  test('goes over a straw bed of their own, of twenty wood, and whoever is asleep there sleeps on in it', async () => {
    const t = await town({ bram: wood(20), rosa: wood(20), placed: [straw()] });
    expect(await t.refused('Rosa', build, { kind: 'lean-to' })).toBe("There's no straw bed of yours within reach for a lean-to to go over. A straw bed is built of 5 wheat, with bare hands.");
    expect(await t.refused('Rosa', build, { kind: 'lean-to', ...AT })).toBe("That straw bed is Bram's, and only Bram can have a lean-to built there.");
    expect(await t.refused('Rosa', build, { kind: 'lean-to', x: 3, y: 8 })).toBe('A lean-to goes over a straw bed, and there is none at (3, 8). A straw bed is built of 5 wheat, with bare hands.');
    expect(await t.as('Bram', build, { kind: 'lean-to' })).toMatchObject({ did: 'working', id: LEAN_TO });
    await t.engine(PIECE_MS + 1000);
    // While he sleeps, another does the last of it.
    const site = t.placed(LEAN_TO);
    await t.db.patch(site._id, { site: { ...site.site, done: 19 } });
    await t.change('Bram', { crafting: undefined, ...tired });
    expect(await t.as('Bram', sleep)).toMatchObject({ on: 'straw bed' });
    await t.engine();
    await t.as('Rosa', build);
    await t.engine(PIECE_MS + 1000);
    expect(t.me('Bram').sleep).toMatchObject({ on: 'lean-to', thingId: LEAN_TO });
    expect(await t.thing('Rosa', 'lean-to')).toMatchObject({ name: "Bram's lean-to", state: 'taken', sleeper: 'Bram' });
    expect([await t.thing('Rosa', 'straw bed'), t.placed(STRAW).area]).toEqual([undefined, LEAN_TO]);
  });

  test('rests to 90 with straw in it, and stays when that is worn out; then one sleeps on the ground there, until new straw is laid', async () => {
    const [roof, laid] = leanTo({ price: 3 });
    const t = await town({ bram: tired, placed: [roof, { ...laid, state: { wear: 80 } }] });
    await t.heard('Bram');
    expect(await t.night('Bram', 0)).toMatchObject({ on: 'lean-to', where: 'in a lean-to' });
    expect(t.me('Bram').energy.value).toBeCloseTo(90, 0);
    expect(t.me('Bram').mood.feelings).toEqual([]);
    expect((await t.heard('Bram')).find((e) => e.kind === 'lapsed').text).toBe('The straw in your lean-to is worn out, and nothing is left of it. The lean-to stands, and new straw can be laid in it.');
    expect(await t.thing('Bram', 'lean-to')).toMatchObject({ state: 'no straw', text: 'Your lean-to. Others pay you 3 coins for a night in it. There is no straw in it: whoever sleeps there sleeps on the ground.', price: 3, actions: ['build straw bed', 'take down', 'price'] });
    expect(await t.refused('Rosa', rent)).toBe('There is no straw in the lean-to to sleep on, so nobody pays for a night in it now.');
    expect(await t.night('Bram', 1)).toMatchObject({ on: 'ground' });
    await t.change('Bram', wheat(5));
    expect(await t.as('Bram', build, { kind: 'straw bed' })).toMatchObject({ did: 'working', id: STRAW });
    // Low spirits after a night on the ground make him slow.
    await t.engine(8 * PIECE_MS);
    // The price is as it was.
    expect(await t.thing('Bram', 'lean-to')).toMatchObject({ state: 'free', price: 3 });
    expect(await t.night('Bram', 2)).toMatchObject({ on: 'lean-to' });
  });

  test('is let by the night as a bed is: listed on the board, paid to its owner, and the guest\'s alone; its owner sleeps there free', async () => {
    const board = { id: 'board:1', kind: 'board', cells: [[2, 7]] };
    const t = await town({ bram: { ...tired, coins: 0 }, rosa: { ...tired, coins: 9 }, placed: leanTo() });
    await t.db.patch(t.rows('maps')[0]._id, { things: [board] });
    await t.at(DUSK);
    expect(await t.thing('Bram', 'lean-to')).toMatchObject({ text: 'Your lean-to. Nobody else may sleep in it.', actions: ['sleep', 'take down', 'price'] });
    expect(await t.as('Bram', price, { coins: 4 })).toMatchObject({ kind: 'lean-to', price: 4, text: 'You ask 4 coins for a night in your lean-to. Next to it, town rent pays it.' });
    await t.engine();
    expect((await t.as('Rosa', read)).sections.find((s: any) => s.kind === 'beds')).toMatchObject({ lines: ["Bram's lean-to at (3, 6): a bed to let, free now, 4 coins a night"], beds: [{ owner: 'Bram', price: 4, beds: 1, free: 1, ...AT, what: 'lean-to' }] });
    expect(await t.thing('Rosa', 'lean-to')).toMatchObject({ rent: { price: 4, paid: false }, text: "Bram's lean-to. It is to let, for 4 coins a night.", actions: ['rent'] });
    expect(await t.as('Rosa', rent, { kind: 'lean-to' })).toMatchObject({ kind: 'lean-to', paid: 4, coins: 5 });
    await t.engine();
    expect(t.me('Bram').coins).toBe(4);
    expect(await t.refused('Bram', takeDown)).toMatch(/can't be taken down until it is empty\. Still there: a bed that somebody has paid for tonight/);
    expect(await t.as('Bram', sleep)).toMatchObject({ on: 'ground' });
    expect(await t.night('Rosa', 0)).toMatchObject({ on: 'lean-to' });
    expect(t.placed(LEAN_TO).guest).toBeUndefined();
    await t.change('Bram', { sleep: undefined });
    expect(await t.night('Bram', 1)).toMatchObject({ on: 'lean-to' });
  });
});

test('left alone, straw is for anyone after three days, and a lean-to after seven, with nothing asked for it any more', async () => {
  const far = { position: { x: 15, y: 15 } };
  const t = await town({ bram: far, rosa: { ...tired, ...far }, placed: [straw({ idleFor: 3 * DAY_MS - 100 })] });
  await t.engine(1000);
  await t.change('Rosa', { position: { x: 3, y: 7 } });
  expect(await t.as('Rosa', sleep)).toMatchObject({ on: 'straw bed' });
  const u = await town({ bram: far, rosa: { ...tired, ...far }, placed: leanTo({ price: 3, idleFor: 7 * DAY_MS - 100 }) });
  await u.engine(1000);
  await u.change('Rosa', { position: { x: 3, y: 7 } });
  expect(await u.thing('Rosa', 'lean-to')).toMatchObject({ text: "A lean-to that is nobody's: anyone may sleep in it, and anyone may take it down.", actions: ['sleep', 'take down'] });
  expect(await u.as('Rosa', takeDown)).toMatchObject({ kind: 'lean-to' });
  await u.engine();
  expect([u.rows('placed'), (await u.thing('Rosa', 'wood')).count]).toEqual([[], 10]);
});

test('nobody takes down what somebody else sleeps in', async () => {
  const [roof, laid] = leanTo();
  const { owner: _, ...nobodys } = roof;
  const t = await town({ rosa: tired, placed: [nobodys, laid] });
  await t.as('Rosa', sleep);
  await t.engine();
  expect(await t.refused('Bram', takeDown)).toBe("Someone sleeps or works there: the lean-to can't be taken down now.");
});

test('an older CLI is told that both are beds, sleeps in them and pays for them so, and is sent to a newer one to build them', async () => {
  const t = await town({ bram: { ...tired, ...wheat(5) }, rosa: { ...tired, coins: 9 }, placed: leanTo({ price: 4 }) });
  expect(await t.thing('Rosa', 'bed', BEFORE)).toMatchObject({ name: "Bram's lean-to", state: 'free', actions: ['rent'] });
  expect(await t.as('Rosa', rent, { kind: 'bed' }, BEFORE)).toMatchObject({ kind: 'bed', paid: 4 });
  expect(await t.as('Rosa', sleep, {}, BEFORE)).toMatchObject({ on: 'bed', where: 'in a lean-to' });
  await t.engine();
  expect((await t.as('Rosa', look, {}, BEFORE)).me).toMatchObject({ asleep: true, sleepingOn: 'bed' });
  expect((await t.as('Rosa', look, {}, NEWEST)).me).toMatchObject({ sleepingOn: 'lean-to' });
  expect(await t.refused('Bram', build, { kind: 'straw bed' }, BEFORE)).toBe('Building a straw bed needs a newer town CLI. Update the town CLI.');
  // Of a place without straw it is told as of a bed that is no use to it; and one from before houses, so of another's.
  const bare = await town({ placed: [leanTo()[0]] });
  expect(await bare.thing('Bram', 'bed', BEFORE)).toMatchObject({ state: 'taken' });
  expect(await bare.thing('Bram', 'bed', RELEASED_CONTRACT)).toMatchObject({ kind: 'bed', state: 'taken' });
});

test('straw for a new bed is brought by anyone, to a site in the lean-to', async () => {
  const t = await town({ rosa: wheat(5), placed: [leanTo()[0]] });
  expect(await t.as('Bram', build, { kind: 'straw bed' })).toMatchObject({ did: 'held', id: STRAW });
  await t.engine();
  expect(await t.as('Rosa', put, { kind: 'building site' })).toMatchObject({ put: 5 });
  await t.as('Rosa', build);
  await t.engine(5 * PIECE_MS + 1000);
  expect(await t.thing('Bram', 'lean-to')).toMatchObject({ state: 'free', actions: ['sleep', 'take down', 'price'] });
});
