// The stove in the public building (town-b4k.10): soup and stew are made there, and fish and potatoes roasted at a fire on the
// ground. A CLI from before it, on contract 0.4.17, is told that it is the fire pit it knows, and its commands work there.
import { jest } from '@jest/globals';
import { listen, look, moveTo, cook, put, read, repair } from './town';
import { PIECE_MS } from './aiTown/building';
import { RUN_DOWN, STOVE_WORN } from './aiTown/upkeep';
import { createDefaultWorld } from './defaultWorld';
import { RELEASED_CONTRACT } from './aiTown/busySpot.forTests';
import { DAY_MS } from './aiTown/clock';
import { CONTAINERS } from './aiTown/containers';
import { TOWN_EDITION } from './aiTown/edition';
import { Game } from './aiTown/game';
import { RECIPES } from './aiTown/recipeTable';
import type { ThingState } from './aiTown/things';
import { NEW_TOWN_CONTRACT } from './contract';
import { defaultWorldMap } from './map';
import { hashSecret } from './util/signIn';
import { memoryDb } from './util/memoryDb.forTests';

const STOVE = 'stove:public-house:1';
const BY_THE_STOVE = { x: 79, y: 5 };
const LIT = { id: STOVE, burnsFor: DAY_MS };
const OF_SOUP = { water: 2, holds: [{ kind: 'pumpkin', count: 2 }] };

/** Tess and Theo in the public building of the new town, each by the stove, which is as given. `as`: the kind it is. */
async function kitchen({ carrying, stove, as = 'stove', far }: { carrying?: object; stove?: ThingState; as?: string; far?: boolean } = {}) {
  const { db, rows } = memoryDb();
  const engineId = await db.insert('engines', { running: true, generationNumber: 0, currentTime: Date.now() });
  const worldId = await db.insert('worlds', { nextId: 100, players: [], conversations: [], agents: [], things: stove ? [stove] : [] });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: Date.now(), status: 'running', edition: TOWN_EDITION });
  const map = defaultWorldMap();
  await db.insert('maps', { worldId, ...map, things: map.things!.map((t) => (t.id === STOVE ? { ...t, kind: as } : t)) });
  for (const [i, name] of ['Tess', 'Theo'].entries()) {
    const human = await db.insert('characters', { owner: 'sam@example.com', name, character: 'f1', books: ['cooking'] });
    await db.insert('sessions', { characterId: human, accessHash: await hashSecret(`tat_${name}`), accessExpires: 8.64e15, refreshHash: `unused-${name}`, refreshExpires: 8.64e15 });
    const { players } = await db.get(worldId);
    const position = far ? { x: 82, y: 6 } : { x: BY_THE_STOVE.x + i, y: BY_THE_STOVE.y };
    const player = { id: `p:${i + 1}`, human, lastInput: Date.now(), position, facing: { dx: 0, dy: -1 }, speed: 0, inside: 'public-house', hunger: { value: 100, level: 0 }, books: ['cooking'], ...(i === 0 && carrying ? { carrying } : {}) };
    await db.patch(worldId, { players: [...players, player] });
    await db.insert('playerDescriptions', { worldId, playerId: player.id, name, description: '', character: 'f1' });
  }
  const on = (contract: string) => (fn: any, args: object = {}, name = 'Tess') => fn._handler({ db }, { token: `tat_${name}`, contract, ...args });
  const refused = (contract: string) => (fn: any, args: object = {}, name = 'Tess') => on(contract)(fn, args, name).then(() => 'done', (e: any) => e.data ?? String(e));
  const fire = async (contract: string) => (await on(contract)(look)).things.find((t: any) => t.id === STOVE);
  /** The engine takes in what was sent, and `ms` of game time pass. */
  const run = async (ms = 0) => {
    const { engine, gameState } = await Game.load(db as any, worldId, 0);
    const game = new Game(engine, worldId, gameState);
    const now = Date.now();
    for (const input of rows('inputs').filter((i) => i.number > (engine.processedInputNumber ?? -1))) {
      // One that the engine refuses is told to them.
      try {
        game.handleInput(now, input.name, input.args);
      } catch {}
    }
    for (let t = 0; t <= ms; t += 1000) game.tick(now + t);
    await Game.saveDiff({ db } as any, worldId, game.takeDiff());
    await db.patch(engineId, { processedInputNumber: Math.max(-1, ...rows('inputs').map((i) => i.number)) });
  };
  const patch = (fields: object) => db.get(worldId).then(({ players }: any) => db.patch(worldId, { players: players.map((p: any) => (p.id === 'p:1' ? { ...p, ...fields } : p)) }));
  const heard = async (contract: string) => on(contract)(listen, { listener: 'test', follow: false, observe: true });
  return { db, worldId, on, refused, fire, run, patch, heard };
}

const OLD = RELEASED_CONTRACT;
const NEW = NEW_TOWN_CONTRACT;

test('soup and stew are made at the stove, and only fish and potatoes at a fire pit; each takes what is made there, and wood', () => {
  const at = (kind: string) => Object.keys(RECIPES).filter((food) => RECIPES[food].at === kind);
  expect([at('stove'), at('fire pit')]).toEqual([['pumpkin soup', 'fish stew'], ['cooked fish', 'baked potato']]);
  expect(CONTAINERS.stove).toEqual({ pumpkin: 25, water: 25, 'cooked fish': 25, potato: 25, wood: 5 });
  expect(CONTAINERS['fire pit']).toEqual({ potato: 25, wood: 5 });
});

test('it is told as a stove; wood lights it, what is in it is told, and soup is made of that', async () => {
  const t = await kitchen({ carrying: { kind: 'wood', count: 2 }, stove: { id: STOVE, ...OF_SOUP } });
  expect(await t.fire(NEW)).toMatchObject({ kind: 'stove', state: 'out', holds: ['pumpkin', 'water'], actions: ['put'] });
  expect(await t.refused(NEW)(cook, { food: 'pumpkin soup' })).toBe('This stove is not lit: there is no wood in it.');
  expect(await t.on(NEW)(put, { kind: 'stove' })).toMatchObject({ kind: 'wood', put: 2, into: 'stove', state: 'lit', burns: 'up to half a day', holding: null });
  await t.run();
  expect(await t.fire(NEW)).toMatchObject({ state: 'lit', burns: 'up to half a day', actions: ['cook pumpkin soup'] });
  expect(await t.on(NEW)(cook)).toMatchObject({ food: 'pumpkin soup', already: false });
  await t.run(3 * RECIPES['pumpkin soup'].ms);
  expect((await t.on(NEW)(look)).me.carrying).toMatchObject({ kind: 'pumpkin soup', count: 2 });
});

test('what is roasted is not made at it: that is said, of what is named and of what is in the arms', async () => {
  const other = (food: string) => `You can't cook ${food} at this stove: it wants another fire.`;
  const t = await kitchen({ stove: { ...LIT, ...OF_SOUP } });
  for (const food of ['raw fish', 'baked potato']) expect(await t.refused(NEW)(cook, { food })).toBe(other(food));
  await t.patch({ carrying: { kind: 'raw fish', count: 2 } });
  expect(await t.refused(NEW)(cook)).toBe(other('raw fish'));
  const empty = await kitchen({ stove: LIT });
  expect(await empty.refused(NEW)(cook)).toBe("There's nothing to cook here now: not in this stove, and not in your arms. Your copy of \"The Hearth and Oven Cookbook\" (cooking) says what can be cooked, and of what: it is read at the bookshelf in the public house.");
  expect(await empty.refused(NEW)(cook, { food: 'fish stew' })).toBe('What is in this stove does not make fish stew. Your copy of "The Hearth and Oven Cookbook" (cooking) says what to make fish stews of: it is read at the bookshelf in the public house.');
  // And the other way round.
  const pit = await kitchen({ stove: LIT, as: 'fire pit' });
  expect(await pit.refused(NEW)(cook, { food: 'pumpkin soup' })).toBe("You can't cook pumpkin soup at this campfire: it wants another fire.");
  expect(await pit.refused(NEW)(cook)).toBe("There's nothing to cook here now: not in this campfire, and not in your arms. Your copy of \"The Hearth and Oven Cookbook\" (cooking) says what can be cooked, and of what: it is read at the bookshelf in the public house.");
  const away = await kitchen({ far: true });
  expect(await away.refused(NEW)(cook, { food: 'pumpkin soup' })).toBe("There's no stove within reach. Nearest: a stove at 4: 79-80 (rows y: columns x).");
});

describe('a CLI from before it', () => {
  // The same room with a fire pit of the map in its place: what it says of the one it says of the other.
  test.each<[string, Parameters<typeof kitchen>[0], (t: Awaited<ReturnType<typeof kitchen>>) => Promise<unknown>]>([
    ['look, with nothing in it', {}, (t) => t.fire(OLD)],
    ['look, with wood in the arms', { carrying: { kind: 'wood', count: 2 } }, (t) => t.fire(OLD)],
    ['look, lit', { stove: LIT }, (t) => t.fire(OLD)],
    ['put', { carrying: { kind: 'wood', count: 7 } }, (t) => t.on(OLD)(put)],
    ['put fire pit', { carrying: { kind: 'wood', count: 2 } }, (t) => t.on(OLD)(put, { kind: 'fire pit', count: 1 })],
    ['put, with none in reach', { carrying: { kind: 'wood', count: 2 }, far: true }, (t) => t.refused(OLD)(put, { kind: 'campfire' })],
    ['put, with no room', { carrying: { kind: 'wood', count: 2 }, stove: { id: STOVE, burnsFor: (5 * DAY_MS) / 4 } }, (t) => t.refused(OLD)(put, { kind: 'fire pit' })],
    ['put stove', { carrying: { kind: 'wood', count: 2 } }, (t) => t.refused(OLD)(put, { kind: 'stove' })],
    ['move fire pit', { far: true }, (t) => t.on(OLD)(moveTo, { target: 'fire pit' })],
    ['move stove', { far: true }, (t) => t.refused(OLD)(moveTo, { target: 'stove' })],
    ['its first time in view', {}, (t) => t.heard(OLD)],
    ['cook, with nothing in it', { stove: LIT }, (t) => t.refused(OLD)(cook)],
  ])('%s: as of a fire pit', async (_, scene, ask) => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now());
    try {
      const said = JSON.stringify(await ask(await kitchen(scene)));
      expect(said).toBe(JSON.stringify(await ask(await kitchen({ ...scene, as: 'fire pit' }))));
      expect(said.replaceAll(STOVE, '').replace(/"stove\\"|see stove/, '')).not.toMatch(/stove/);
    } finally {
      now.mockRestore();
    }
  });

  test('its cook makes soup there, by what its look offers', async () => {
    const t = await kitchen({ stove: { ...LIT, ...OF_SOUP } });
    expect(await t.fire(OLD)).toMatchObject({ kind: 'fire pit', state: 'lit', holds: ['pumpkin', 'water'], actions: ['cook pumpkin soup'] });
    expect(await t.on(OLD)(cook, { food: 'pumpkin soup' }, 'Theo')).toMatchObject({ food: 'pumpkin soup', already: false });
    await t.run();
    expect(await t.refused(OLD)(cook, { food: 'pumpkin soup' })).toBe('Theo is cooking at this fire pit.');
    await t.run(3 * RECIPES['pumpkin soup'].ms);
    expect((await t.on(OLD)(look, {}, 'Theo')).me.carrying).toMatchObject({ kind: 'pumpkin soup', count: 2 });
  });

  test('every refusal to cook there calls it a fire pit, and says of a fish that a campfire cooks it, which a newer CLI can build', async () => {
    const NO_FISH = 'This fire pit cooks no raw fish: a campfire does, and building one needs a newer town CLI. Update the town CLI.';
    const out = await kitchen({ stove: { id: STOVE, ...OF_SOUP }, carrying: { kind: 'raw fish', count: 2 } });
    expect(await out.refused(OLD)(cook, { food: 'pumpkin soup' })).toBe('This fire pit is not lit: there is no wood in it.');
    expect(await out.refused(OLD)(cook, { food: 'fish stew' })).toBe('This fire pit is not lit: there is no wood in it.');
    for (const args of [{}, { food: 'raw fish' }]) expect(await out.refused(OLD)(cook, args)).toBe(NO_FISH);
    expect(await out.refused('0.4.14')(cook)).toBe(NO_FISH);
    expect(await out.refused(OLD)(cook, { food: 'baked potato' })).toBe('This fire pit cooks no baked potato: a campfire does, and building one needs a newer town CLI. Update the town CLI.');
    // The other way round nothing needs building.
    const pit = await kitchen({ stove: LIT, as: 'fire pit' });
    expect(await pit.refused(OLD)(cook, { food: 'pumpkin soup' })).toBe("You can't cook pumpkin soup at this fire pit: it wants another fire.");
    const lit = await kitchen({ stove: LIT, far: true });
    expect(await lit.refused(OLD)(cook, { food: 'fish stew' })).toBe("There's no fire pit within reach. Nearest: a fire pit 3 cells north-west.");
    // With a fire of the other kind in view, that there is none is not said: it sees one.
    expect(await lit.refused(OLD)(cook, { food: 'baked potato' })).toBe("There's no fire pit within reach.");
    expect(await lit.refused(NEW)(cook, { food: 'baked potato' })).toBe("There's no campfire within reach, and none in view.");
  });

  test('of what it was answered is put in, and then was not, it is told as of a fire pit', async () => {
    const t = await kitchen({ carrying: { kind: 'wood', count: 2 } });
    await t.heard(OLD);
    await t.on(OLD)(put);
    // Someone filled it just before.
    await t.db.patch(t.worldId, { things: [{ id: STOVE, burnsFor: (5 * DAY_MS) / 4 }] });
    await t.run();
    const { events } = await t.heard(OLD);
    expect(events.filter((e: any) => e.kind === 'notDone')).toMatchObject([
      { into: 'fire pit', text: 'You did not put 2 wood into the fire pit after all. Why, at the time: No fire pit within reach has room for more wood.' },
    ]);
    // A newer one is told its name.
    const asNew = (await t.on(NEW)(listen, { listener: 'new', follow: false, observe: true })).events.filter((e: any) => e.kind === 'notDone');
    expect(asNew).toMatchObject([{ text: expect.stringContaining('No stove within reach has room for more wood.') }]);
  });

  test('out in the town again, it finds the one it saw a moment ago by the name it knows', async () => {
    const t = await kitchen();
    const lately = [{ what: 'thing', id: STOVE, kind: 'stove', cells: [[79, 4], [80, 4]], area: 'public-house', at: Date.now() }];
    await t.patch({ inside: undefined, position: { x: 31, y: 25 }, lately });
    expect(await t.on(OLD)(moveTo, { target: 'fire pit' })).toMatchObject({ kind: 'thing', thingId: 'door:public-house:in', name: expect.stringMatching(/^the door to the public house: town door goes through it, on the way to the fire pit you saw /) });
    expect(await t.on(NEW)(moveTo, { target: 'stove' })).toMatchObject({ name: expect.stringContaining('on the way to the stove you saw') });
  });

  test('the cooking book names the fires as each CLI knows them', async () => {
    const t = await kitchen();
    await t.patch({ position: { x: 82, y: 5 } });
    const book = (contract: string) => t.on(contract)(read, { book: 'cooking' }).then((r: any) => JSON.stringify(r));
    expect(await book(NEW)).toMatch(/"At a lit stove","lines":\[[^\]]*"Pumpkin soup: /);
    expect(await book(NEW)).not.toMatch(/fire pit/);
    expect(await book(OLD)).toMatch(/"At a lit fire pit","lines":\[[^\]]*"Pumpkin soup: /);
    expect(await book(OLD)).not.toMatch(/stove/);
  });
});

describe('it wears, and is repaired (town-b4k.10)', () => {
  const worn = (wear: number): ThingState => ({ ...LIT, ...OF_SOUP, wear });

  test('the town starts with it half worn, so that the public building is run-down and soup can be made there', async () => {
    const { db } = memoryDb();
    const { worldStatus } = await createDefaultWorld({ db, scheduler: { runAfter: async () => null } } as any);
    expect((await db.get(worldStatus.worldId)).things).toEqual([{ id: STOVE, wear: 50 }]);
    expect(STOVE_WORN).toBeGreaterThanOrEqual(RUN_DOWN);
    const t = await kitchen({ stove: worn(50) });
    expect(await t.on(NEW)(cook)).toMatchObject({ food: 'pumpkin soup' });
  });

  test('it is told in a word as it is nearly worn out, and to repair it to whoever carries logs', async () => {
    expect((await (await kitchen({ stove: worn(50) })).fire(NEW)).wear).toBeUndefined();
    const t = await kitchen({ stove: worn(80), carrying: { kind: 'wood', count: 2 } });
    expect(await t.fire(NEW)).toMatchObject({ wear: 'nearly worn out', actions: expect.arrayContaining(['repair']) });
  });

  test('worn out it cooks nothing, and says why; with logs anyone repairs it, a tenth by each', async () => {
    const t = await kitchen({ stove: worn(100) });
    expect(await t.refused(NEW)(cook)).toBe('This stove is worn out: it wants repair.');
    expect(await t.refused(NEW)(repair)).toBe('The stove is repaired with logs, and you carry none. The book "From Logs to Lodgings" (building), at the bookshelf in the public house, tells what a stove is repaired with.');
    await t.patch({ carrying: { kind: 'wood', count: 2 } });
    expect(await t.on(NEW)(repair)).toMatchObject({ did: 'repairing', kind: 'stove', text: 'You begin to repair the stove.' });
    await t.run(2 * PIECE_MS + 2000);
    expect((await t.db.get(t.worldId)).things).toMatchObject([{ id: STOVE, wear: 80 }]);
    expect(await t.on(NEW)(cook)).toMatchObject({ food: 'pumpkin soup' });
  });

  test('a CLI from before it is told nothing of that but in the refusal, of the fire pit it knows', async () => {
    const [t, fresh] = [await kitchen({ stove: worn(80), carrying: { kind: 'wood', count: 2 } }), await kitchen({ stove: worn(0), carrying: { kind: 'wood', count: 2 } })];
    expect(await t.fire(OLD)).toEqual(await fresh.fire(OLD));
    expect(await (await kitchen({ stove: worn(100) })).refused(OLD)(cook, { food: 'pumpkin soup' })).toBe('This fire pit is worn out: it wants repair.');
  });
});
