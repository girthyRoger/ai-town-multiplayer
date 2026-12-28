// The fire of a house (town-mzt.7): it comes with the house and stays, and does all that a campfire does, by the same rules.
import { jest } from '@jest/globals';
import { RELEASED_CONTRACT } from './aiTown/busySpot.forTests';
import { DAY_MS } from './aiTown/clock';
import { CONTAINERS } from './aiTown/containers';
import { FIRES, FIREPLACE, FIRE_PIT, worksAs } from './aiTown/fires';
import { BEDS, BY, HEARTH, HOUSE, NEWEST, NOW, homesTown, inRoom } from './aiTown/homesTown.forTests';
import { LAPSES_AFTER } from './aiTown/building';
import { cook, listen, look, moveTo, put, sleep } from './town';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

const OLD = RELEASED_CONTRACT;
const wood = (count: number) => ({ carrying: { kind: 'wood', count } });
const LOG = DAY_MS / 4;

test('it burns as long, holds as much and takes the same as a campfire', () => {
  expect(FIRES[FIREPLACE].logMs).toBe(FIRES[FIRE_PIT].logMs);
  expect(CONTAINERS[FIREPLACE]).toEqual(CONTAINERS[FIRE_PIT]);
  expect([worksAs(FIREPLACE), worksAs(FIRE_PIT), worksAs('oven')]).toEqual([FIRE_PIT, FIRE_PIT, 'oven']);
});

test('anyone in the house lights it with wood, and roasts fish and potatoes at it', async () => {
  const t = await homesTown({ rosa: { at: BY.hearth, ...wood(2) }, bram: { at: inRoom(5, 5), carrying: { kind: 'raw fish', count: 2 } } });
  expect(await t.thing('Rosa', HEARTH)).toMatchObject({ kind: 'fireplace', state: 'out', actions: ['put'] });
  expect(await t.refused('Bram', cook)).toBe('This fireplace is not lit: there is no wood in it.');
  expect(await t.as('Rosa', put)).toMatchObject({ kind: 'wood', put: 2, into: 'fireplace', state: 'lit', burns: 'up to half a day' });
  // Before the engine has taken it in, and after.
  expect(await t.thing('Bram', HEARTH)).toMatchObject({ state: 'lit', actions: ['cook raw fish'] });
  expect(await t.as('Bram', cook)).toMatchObject({ food: 'cooked fish', already: false });
  await t.engine(3 * 60_000);
  expect((await t.me('Bram')).carrying).toMatchObject({ kind: 'cooked fish', count: 2 });
  // A potato is made of what lies in it, one at a time.
  await t.change('Rosa', { carrying: { kind: 'potato', count: 3 } });
  expect(await t.as('Rosa', put, { kind: 'hearth' })).toMatchObject({ into: 'fireplace', holds: ['potato'] });
  expect(await t.as('Rosa', cook, { food: 'baked potato', count: 1 })).toMatchObject({ food: 'baked potato' });
  await t.engine();
  expect(await t.refused('Bram', cook, { food: 'baked potato' })).toBe('Rosa is cooking at this fireplace.');
  await t.engine(60_000);
  expect((await t.me('Rosa')).carrying).toMatchObject({ kind: 'baked potato', count: 1 });
});

test('what is said of it calls it a fireplace', async () => {
  const t = await homesTown({ rosa: { at: BY.hearth, ...wood(1) }, bram: { at: inRoom(7, 8), carrying: { kind: 'raw fish', count: 1 } }, states: [{ id: HEARTH, burnsFor: 5 * LOG }] });
  expect(await t.refused('Rosa', put)).toBe("Nothing within reach has room for more wood.");
  expect(await t.refused('Rosa', cook, { food: 'pumpkin soup' })).toBe("You can't cook pumpkin soup at this fireplace: it wants another fire.");
  expect(await t.refused('Rosa', cook)).toBe("There's nothing to cook here now: not in this fireplace, and not in your arms. The book \"The Hearth and Oven Cookbook\" (cooking), at the bookshelf in the public house, tells what can be cooked, and of what.");
  expect(await t.refused('Bram', cook)).toMatch(/^There's no campfire within reach\. Nearest: a fireplace at /);
  expect(await t.as('Bram', moveTo, { target: 'hearth' })).toMatchObject({ kind: 'thing', thingId: HEARTH });
  const { wake } = await t.as('Bram', listen, { listener: 'x', follow: false, observe: true });
  expect(wake.effects).toContainEqual(expect.stringMatching(/^A fireplace burns wood, for anyone to use: /));
});

test('it stays when it goes out, and for as long as nobody lights it', async () => {
  const t = await homesTown({ states: [{ id: HEARTH, burnsFor: 1000 }] });
  await t.engine(2000);
  expect(await t.thing('Bram', HEARTH)).toMatchObject({ state: 'out' });
  await t.db.patch(t.rows('placed').find((r) => r.id === HEARTH)._id, { idleFor: 5 * LAPSES_AFTER });
  await t.engine(2000);
  expect(await t.thing('Bram', HEARTH)).toMatchObject({ kind: 'fireplace', state: 'out' });
});

test.each(BEDS)('who sleeps in the bed %s by it, while it is lit, sleeps by a fire', async (id) => {
  for (const burnsFor of [LOG, 0]) {
    const at = BY.beds[BEDS.indexOf(id)];
    const t = await homesTown({ bram: { at, energy: { value: 20 } }, fitted: [{ id }], ...(burnsFor ? { states: [{ id: HEARTH, burnsFor }] } : {}) });
    expect(await t.as('Bram', sleep)).toMatchObject({ on: 'bed' });
    await t.engine();
    const { sleep: asleep } = await t.me('Bram');
    expect([asleep.on, asleep.thingId, asleep.byFire]).toEqual(['bed', id, burnsFor ? true : undefined]);
  }
});

test('a night in a bed by it lifts the mood by both, and by the home that it is', async () => {
  const t = await homesTown({ bram: { at: BY.beds[0], energy: { value: 20 }, mood: { feelings: [], level: 0 } }, fitted: [{ id: BEDS[0] }], states: [{ id: HEARTH, burnsFor: LOG }] });
  await t.as('Bram', sleep);
  await t.engine();
  await t.change('Bram', { energy: { value: 99.99 } });
  await t.engine(5000);
  const { sleep: asleep, mood } = await t.me('Bram');
  expect(asleep).toBeUndefined();
  expect(mood.feelings.map((f: any) => f.kind).sort()).toEqual(['plainHome', 'sleptByFire', 'sleptInBed']);
});

describe('a CLI from before houses is told that it is the fire pit it knows', () => {
  const PIT = { id: HEARTH, kind: FIRE_PIT, area: HOUSE, cells: [Object.values(inRoom(5, 4)), Object.values(inRoom(6, 4))] };
  const asOfAPit = { without: [HEARTH], things: [PIT] };
  type Scene = Parameters<typeof homesTown>[0];
  type Town = Awaited<ReturnType<typeof homesTown>>;
  test.each<[string, Scene, (t: Town) => Promise<unknown>]>([
    ['look', { rosa: { at: BY.hearth } }, (t) => t.as('Rosa', look, {}, OLD)],
    ['look, with wood, by a lit one', { rosa: { at: BY.hearth, ...wood(1) }, states: [{ id: HEARTH, burnsFor: LOG }] }, (t) => t.as('Rosa', look, {}, OLD)],
    ['put', { rosa: { at: BY.hearth, ...wood(7) } }, (t) => t.as('Rosa', put, {}, OLD)],
    ['put fire pit', { rosa: { at: BY.hearth, ...wood(2) } }, (t) => t.as('Rosa', put, { kind: 'fire pit', count: 1 }, OLD)],
    ['put fireplace', { rosa: { at: BY.hearth, ...wood(2) } }, (t) => t.refused('Rosa', put, { kind: 'dresser' }, OLD)],
    ['put, with no room', { rosa: { at: BY.hearth, ...wood(2) }, states: [{ id: HEARTH, burnsFor: 5 * LOG }] }, (t) => t.refused('Rosa', put, {}, OLD)],
    ['cook, out', { rosa: { at: BY.hearth, carrying: { kind: 'raw fish', count: 1 } } }, (t) => t.refused('Rosa', cook, {}, OLD)],
    ['cook, lit', { rosa: { at: BY.hearth, carrying: { kind: 'raw fish', count: 1 } }, states: [{ id: HEARTH, burnsFor: LOG }] }, (t) => t.as('Rosa', cook, {}, OLD)],
    ['cook, out of reach', { rosa: { at: BY.middle, carrying: { kind: 'raw fish', count: 1 } } }, (t) => t.refused('Rosa', cook, {}, OLD)],
    ['move fire pit', { rosa: { at: BY.middle } }, (t) => t.as('Rosa', moveTo, { target: 'fire pit' }, OLD)],
    ['its first time in view', {}, (t) => t.heard('Rosa', OLD)],
  ])('%s: word for word', async (_, scene, ask) => {
    const said = JSON.stringify(await ask(await homesTown(scene)));
    expect(said).toBe(JSON.stringify(await ask(await homesTown({ ...scene, ...asOfAPit }))));
    expect(said.replaceAll(HEARTH, '')).not.toMatch(/fireplace|hearth/i);
    expect(said).not.toContain('error');
  });

  test('to one that knows houses the two are not alike', async () => {
    const kinds = async (scene: Scene) => (await (await homesTown(scene)).as('Bram', look, {}, NEWEST)).things.map((t: any) => t.kind);
    expect(await kinds({})).toContain('fireplace');
    expect(await kinds(asOfAPit)).toContain('fire pit');
  });
});
