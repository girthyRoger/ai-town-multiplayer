// The public house of a new town is run-down: open to everyone, but it holds no heat until 30 wood have repaired it, from anyone, in any
// number of goes (aiTown/publicHouse.ts). It says so itself, as it is seen, to whoever is in it and on the board.
import { door, listen, look, moveTo, read, repair } from './town';
import { runDownPublicHouse } from './testing';
import { PIECE_MS } from './aiTown/building';
import { TOWN_EDITION } from './aiTown/edition';
import { Game } from './aiTown/game';
import { runDownState } from './aiTown/publicHouse';
import { SERVED_CONTRACTS } from './contract';
import { createDefaultWorld } from './defaultWorld';
import { defaultWorldMap } from './map';
import { memoryDb } from './util/memoryDb.forTests';
import { hashSecret } from './util/signIn';

const [NEW] = SERVED_CONTRACTS;
const AT_DOOR = { x: 31, y: 24 };
const says = (wanted: number) => `The public house is run-down, and holds no heat until it is repaired. Anyone can repair it from outside with wood and bare hands: 30 in all, ${wanted} still wanted.`;

/** The new town's map, with Ada, Bo and Cy in front of the public house, and Di out of sight of it. `things`: the states of things, a new town's unless given. */
async function town({ things = [runDownState()] as object[], as = {} as Record<string, object> } = {}) {
  const { db, rows } = memoryDb();
  const engineId = await db.insert('engines', { running: true, generationNumber: 0, currentTime: Date.now() });
  const worldId = await db.insert('worlds', { nextId: 100, players: [], conversations: [], agents: [], things });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: Date.now(), status: 'running', edition: TOWN_EDITION });
  await db.insert('maps', { worldId, ...defaultWorldMap() });
  const spots: Record<string, object> = { Ada: AT_DOOR, Bo: { x: 30, y: 24 }, Cy: { x: 32, y: 24 }, Di: { x: 60, y: 44 } };
  const players: any[] = [];
  for (const [i, [name, position]] of Object.entries(spots).entries()) {
    const human = await db.insert('characters', { owner: 'sam@example.com', name, character: 'f1', description: '', contract: NEW, coins: 50, timeInTown: 1 });
    await db.insert('sessions', { characterId: human, accessHash: await hashSecret(`tat_${name}`), accessExpires: 8.64e15, refreshHash: `unused-${name}`, refreshExpires: 8.64e15 });
    const id = `p:${i + 1}`;
    // Nobody is taken out for having been still.
    players.push({ id, human, lastInput: Date.now() + 1e12, position, facing: { dx: 0, dy: -1 }, speed: 0, hunger: { value: 100, level: 0 }, coins: 50, knowsDebts: true, knowsTakings: true, ...as[name] });
    await db.insert('playerDescriptions', { worldId, playerId: id, name, description: '', character: 'f1' });
  }
  await db.patch(worldId, { players });
  const ctx = { db, scheduler: { runAfter: async () => null } };
  const on = (name: string, fn: any, args: object = {}, contract: string = NEW): Promise<any> => fn._handler(ctx, { token: `tat_${name}`, contract, ...args });
  const refused = (name: string, fn: any, args: object = {}, contract: string = NEW) => on(name, fn, args, contract).then(() => 'done', (e: any) => e.data ?? String(e));
  let now = Date.now();
  /** The engine takes in what was sent, and `ms` of game time pass. */
  const run = async (ms = 0) => {
    const { engine, gameState } = await Game.load(db as any, worldId, 0);
    const game = new Game(engine, worldId, gameState);
    const failed: string[] = [];
    for (const input of rows('inputs').filter((i) => i.number > (engine.processedInputNumber ?? -1))) {
      try {
        game.handleInput(now, input.name, input.args);
      } catch (e: any) {
        failed.push(e.message);
      }
    }
    for (let t = 0; t <= ms; t += 1000) game.tick((now += 1000));
    await Game.saveDiff({ db } as any, worldId, game.takeDiff());
    await db.patch(engineId, { currentTime: now, processedInputNumber: Math.max(-1, ...rows('inputs').map((i) => i.number)) });
    return failed;
  };
  const world = () => db.get(worldId) as Promise<any>;
  const player = async (name: string) => (await world()).players.find((p: any) => rows('characters').find((c) => c.name === name)!._id === p.human);
  const patch = async (name: string, fields: object) => {
    const { id } = await player(name);
    await db.patch(worldId, { players: (await world()).players.map((p: any) => (p.id === id ? { ...p, ...fields } : p)) });
  };
  const give = async (name: string, count: number, args: object = {}) => {
    await patch(name, { carrying: { kind: 'wood', count } });
    const reply = await on(name, repair, args);
    await run(count * PIECE_MS + 2000);
    return reply;
  };
  /** What they were told since they last asked. */
  const heard = async (name: string, contract: string = NEW) => (await on(name, listen, { listener: 'test', follow: false, observe: true }, contract)).events as any[];
  const house = async (name = 'Ada') => (await on(name, look)).things.find((x: any) => x.id === 'public-house');
  return { db, rows, worldId, on, refused, run, world, player, patch, give, heard, house };
}

test('a new town starts with it run-down, and with nothing in it worn', async () => {
  const { db } = memoryDb();
  const { worldStatus } = await createDefaultWorld({ db, scheduler: { runAfter: async () => null } } as any);
  expect((await db.get(worldStatus.worldId)).things).toEqual([{ id: 'public-house', wear: 100 }]);
});

test('look says so, with the wood still wanted, and offers the repair to whoever carries wood; so does a look at it, and the board', async () => {
  const t = await town({ as: { Bo: { carrying: { kind: 'wood', count: 3 } } } });
  expect(await t.house()).toMatchObject({ kind: 'public house', text: says(30), inReach: true, actions: [] });
  expect(await t.house()).not.toHaveProperty('wear');
  expect((await t.house('Bo')).actions).toEqual(['repair']);
  expect((await t.on('Ada', look, { about: 'public house' })).about).toMatchObject({ name: 'the public house', text: `A house with a chimney, open to everyone. ${says(30)}` });
  const board = defaultWorldMap().things!.find((x) => x.kind === 'board')!.cells[0];
  await t.patch('Di', { position: { x: board[0], y: board[1] + 1 } });
  const { sections } = await t.on('Di', read);
  expect(sections.find((s: any) => s.kind === 'publicHouse')).toEqual({ kind: 'publicHouse', text: says(30), lines: [] });
});

test('anyone goes in all the same, and is told there that it holds no heat', async () => {
  const t = await town();
  await t.on('Ada', door);
  expect(await t.run()).toEqual([]);
  expect((await t.player('Ada')).inside).toBe('public-house');
  const { me, things } = await t.on('Ada', look);
  expect(me.temperature.text).toBe(`It is 24 °C in here, and 24 °C out in the open. ${says(30)}`);
  // What is in it is there for use.
  expect(things.map((x: any) => x.kind)).toEqual(expect.arrayContaining(['stove', 'chest']));
  expect(await t.on('Ada', moveTo, { target: 'bookshelf' })).toBeTruthy();
});

test('30 wood from anyone repair it, in any number of goes: each is told what is still wanted, and with the last piece all who work on it are done and it is run-down no more', async () => {
  const t = await town();
  expect(await t.refused('Ada', repair)).toBe('The public house is repaired with wood, and you carry none.');
  expect(await t.give('Ada', 5)).toMatchObject({ did: 'repairing', text: 'You begin to repair the public house.' });
  const worked = async (name: string) => (await t.heard(name)).filter((e) => e.kind === 'worked').at(-1).text;
  expect(await worked('Ada')).toBe('You worked 5 wood into the public house: 25 still wanted. You carry no more wood.');
  expect(await t.house()).toMatchObject({ text: says(25) });
  await t.give('Ada', 10);
  await t.give('Bo', 13);
  expect(await t.house()).toMatchObject({ text: says(2) });
  await t.patch('Ada', { carrying: { kind: 'wood', count: 4 } });
  await t.patch('Bo', { carrying: { kind: 'wood', count: 4 } });
  await t.on('Ada', repair);
  await t.on('Bo', repair);
  await t.run(2 * PIECE_MS + 2000);
  expect((await t.world()).things ?? []).toEqual([]);
  expect(await t.house()).toBeUndefined();
  const done = 'it is repaired, and holds the heat of its stove.';
  expect(await worked('Ada')).toContain(done);
  expect(await worked('Bo')).toContain(done);
  expect((await t.player('Ada')).carrying.count + (await t.player('Bo')).carrying.count).toBe(6);
  await t.on('Cy', door);
  await t.run();
  expect((await t.on('Cy', look)).me.temperature.text).toBe('It is 24 °C in here, with no fire lit, and 24 °C out in the open.');
});

test('a town that runs has it as it was until a host has it run down, once', async () => {
  const t = await town({ things: [] });
  expect(await t.house()).toBeUndefined();
  const host = () => (runDownPublicHouse as any)._handler({ db: t.db, scheduler: { runAfter: async () => null } }, {});
  await host();
  await t.run();
  expect(await t.house()).toMatchObject({ text: says(30) });
  await expect(host()).rejects.toThrow('run-down already: 30 wood still wanted');
});
