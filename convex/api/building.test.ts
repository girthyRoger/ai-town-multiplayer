// What the player API answers and shows of building (town-beo.3, town-beo.4, town-p59.7, town-b4k.11), with the engine taking the
// commands in. The rules are tested in aiTown/raising.test.ts.
import { jest } from '@jest/globals';
import { PIECE_MS } from '../aiTown/building';
import { RELEASED_CONTRACT } from '../aiTown/busySpot.forTests';
import { DAY_MS } from '../aiTown/clock';
import { TOWN_EDITION } from '../aiTown/edition';
import { Game } from '../aiTown/game';
import { makeMap } from '../aiTown/coinsTown.forTests';
import { parseShape } from '../aiTown/cells';
import type { PlacedRow } from '../aiTown/placed';
import { TREE_REGROW_MS } from '../aiTown/trees';
import { SERVED_CONTRACTS } from '../contract';
import { build, cook, listen, look, moveTo, put, takeDown } from '../town';
import { memoryDb } from '../util/memoryDb.forTests';
import { hashSecret } from '../util/signIn';

const NEWEST = SERVED_CONTRACTS[0];
const NOW = 1_800_000_000_000;
beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

const MALLET = { belt: [{ kind: 'mallet', count: 1 }] };
const wood = (count: number) => ({ carrying: { kind: 'wood', count } });
const site = (kind: string, brought: Record<string, number>, more: Partial<PlacedRow> = {}): PlacedRow =>
  ({ id: `${kind.replaceAll(' ', '-')}:4,4`, kind, x: 4, y: 4, site: { brought: Object.entries(brought).map(([k, count]) => ({ kind: k, count })), done: 0 }, idleFor: 0, asOf: 0, ...more });

/** Open grass, `size` cells each way; Bram stands at (3, 5) and Rosa at (3, 7). */
async function grass({ bram = {}, rosa = {}, placed = [], size = 20 }: { bram?: object; rosa?: object; placed?: PlacedRow[]; size?: number } = {}) {
  const layer = (fill: number) => Array.from({ length: size }, () => Array(size).fill(fill));
  const { db, rows } = memoryDb();
  const people = [['Bram', { x: 3, y: 5 }, bram], ['Rosa', { x: 3, y: 7 }, rosa]] as const;
  const players = [];
  const characters: Record<string, string> = {};
  for (const [i, [name, position, own]] of people.entries()) {
    const character = await db.insert('characters', { owner: 'sam@example.com', name, character: 'f1' });
    characters[name] = character;
    await db.insert('sessions', { characterId: character, accessHash: await hashSecret(`tat_${name}`), accessExpires: 8.64e15, refreshHash: name, refreshExpires: 8.64e15 });
    players.push({ id: `p:${i + 1}`, human: character, lastInput: NOW, position, facing: { dx: 1, dy: 0 }, speed: 0, hunger: { value: 90 }, energy: { value: 90 }, ...own });
  }
  const engineId = await db.insert('engines', { running: true, generationNumber: 0, currentTime: NOW });
  const worldId = await db.insert('worlds', { nextId: 100, players, conversations: [], agents: [], clock: { time: 0 } });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: NOW, status: 'running', edition: TOWN_EDITION });
  await db.insert('maps', { worldId, ...makeMap([]), width: size, height: size, bgTiles: [layer(1)], objectTiles: [layer(-1)] });
  for (const row of placed) await db.insert('placed', { worldId, ...row, ...(row.owner ? { owner: { ...row.owner, character: characters[row.owner.name] } } : {}) });
  for (const [i, [name]] of people.entries()) await db.insert('playerDescriptions', { worldId, playerId: `p:${i + 1}`, name, description: '', character: 'f1' });
  const as = (name: string, fn: any, args: object = {}, contract = NEWEST) => fn._handler({ db }, { token: `tat_${name}`, contract, ...args });
  const refused = (name: string, fn: any, args: object = {}, contract = NEWEST) => as(name, fn, args, contract).then((r: any) => ({ done: r }), (e: any) => e.data);
  /** The engine takes in what was sent, and `ms` of game time passes; `moved`: who is somewhere else by the end of it. */
  const engine = async (ms = 0, moved: Record<string, { x: number; y: number }> = {}) => {
    const { engine: doc, gameState } = await Game.load(db as any, worldId, 0);
    const game = new Game(doc, worldId, gameState);
    game.beginStep(NOW);
    game.tick(NOW);
    for (const input of rows('inputs').filter((i) => i.number > (doc.processedInputNumber ?? -1))) {
      try {
        game.handleInput(NOW, input.name, input.args);
      } catch {
        // It tells the player so itself (`notDone`).
      }
    }
    for (let past = 0; past < ms; past += 500) game.tick(NOW + past + 500);
    for (const [id, position] of Object.entries(moved)) game.world.players.get(id as any)!.position = position;
    await Game.saveDiff({ db } as any, worldId, game.takeDiff());
    await db.patch(engineId, { processedInputNumber: Math.max(-1, ...rows('inputs').map((i) => i.number)), currentTime: NOW });
  };
  /** What someone is told since they last asked. */
  const heard = async (name: string, contract = NEWEST) => {
    const listener = name;
    const { events, upTo, worldId: afterWorld } = await as(name, listen, { listener, follow: false, observe: true }, contract);
    await as(name, listen, { listener, follow: false, observe: true, done: true, after: upTo, afterWorld }, contract);
    return events as any[];
  };
  const thing = async (name: string, kind: string, contract = NEWEST) => (await as(name, look, {}, contract)).things.find((t: any) => t.kind === kind);
  return { db, rows, as, refused, engine, heard, thing };
}

describe('placing a building (town-beo.3)', () => {
  const SMITHY = { kind: 'smithy', x: 4, y: 4 };

  test('asked, it says what the building would cover and where its door would be, and changes nothing', async () => {
    const t = await grass();
    const answer = await t.as('Bram', build, SMITHY);
    expect(answer).toMatchObject({ did: 'asked', kind: 'smithy', x: 4, y: 4, where: '4-9: 4-8', door: '9: 5-6', front: { x: 5, y: 10 } });
    expect(answer.text).toContain('4-9: 4-8');
    expect(answer.text).toContain('town build smithy 4 4 --confirm');
    // What it takes is in the book.
    expect(answer.text).not.toMatch(/60|log|wood/);
    expect(t.rows('inputs')).toEqual([]);
  });

  test('confirmed, the ground is held as a site of theirs, and all are told whose it is', async () => {
    const t = await grass();
    expect(await t.as('Bram', build, { ...SMITHY, confirm: true })).toMatchObject({ did: 'held', id: 'smithy:4,4', text: expect.stringContaining('marked as your building site') });
    // Another who asks before the engine has taken it in is refused already.
    expect(await t.refused('Rosa', build, { ...SMITHY, y: 6, confirm: true })).toMatch(/^A smithy can't stand there: .*6-9: 4-8 is Bram's building site \(a smithy\)/);
    await t.engine();
    expect(await t.thing('Bram', 'building site')).toMatchObject({ state: 'marked', text: 'Your building site (a smithy): nothing brought yet. It wants more.', actions: ['take down'] });
    expect(await t.thing('Rosa', 'building site')).toMatchObject({ text: "Bram's building site (a smithy): nothing brought yet. It wants more.", actions: [] });
  });

  test('where a tree stands it is refused, and the ground is not told as open; once it is felled it is both, until the site is there, and the stump is told no more (town-beo)', async () => {
    const t = await grass({ size: 12 });
    const tree = { id: 'tree:5,6', kind: 'tree', cells: [[5, 5], [6, 5], [5, 6], [6, 6]] };
    const [map] = t.rows('maps');
    const objectTiles = structuredClone(map.objectTiles);
    for (const [x, y] of tree.cells) objectTiles[0][x][y] = 0;
    await t.db.patch(map._id, { objectTiles, things: [tree] });
    const isOpen = async () => (await t.as('Bram', look)).open.some((piece: string) => parseShape(piece)!.some(([x, y]) => x === 5 && y === 5));
    expect(await t.refused('Bram', build, { ...SMITHY, confirm: true })).toBe("A smithy can't stand there: 5-6: 5-6 is a tree.");
    expect(await isOpen()).toBe(false);
    await t.db.patch(t.rows('worlds')[0]._id, { things: [{ id: tree.id, felledFor: 1 }] });
    expect([await isOpen(), !!(await t.thing('Bram', 'stump'))]).toEqual([true, true]);
    expect(await t.as('Bram', build, { ...SMITHY, confirm: true })).toMatchObject({ did: 'held' });
    // It would have been a tree again by now.
    await t.engine(1000);
    expect([await isOpen(), await t.thing('Bram', 'stump'), await t.thing('Bram', 'tree')]).toEqual([false, undefined, undefined]);
    expect(t.rows('worlds')[0].things).toEqual([{ id: tree.id, felledFor: TREE_REGROW_MS }]);
  });

  test('a refusal says why: no such building, no place named, too far to see, over the edge', async () => {
    const t = await grass();
    expect(await t.refused('Bram', build, { kind: 'castle', x: 4, y: 4 })).toMatch(/^"castle" is nothing you can build\. You can build a campfire, a workbench/);
    expect(await t.refused('Bram', build, { kind: 'smithy' })).toMatch(/town build smithy <x> <y>/);
    expect(await t.refused('Bram', build, { kind: 'smithy', x: 4 })).toMatch(/x and y/);
    expect(await t.refused('Bram', build, { kind: 'smithy', x: 14, y: 14 })).toBe("You can't see (14, 14) from here. Go nearer, and choose a place in view.");
    expect(await t.refused('Bram', build, { kind: 'smithy', x: 0, y: 4 })).toMatch(/would not be all in the town/);
    expect(await t.refused('Bram', build)).toMatch(/^There's no building site within reach, and none in view\.$/);
    expect(await t.refused('Bram', takeDown)).toMatch(/^There's nothing of yours to take down within reach/);
  });
});

describe('raising it (town-beo.4)', () => {
  const BRAMS = { owner: { character: '', name: 'Bram' } };

  test('anyone puts in what they carry, and is told what is there, never how much it takes', async () => {
    const t = await grass({ rosa: wood(15), placed: [site('smithy', { wood: 9 }, BRAMS)] });
    expect((await t.thing('Rosa', 'building site')).actions).toEqual(['put building site']);
    const answer = await t.as('Rosa', put);
    expect(answer).toMatchObject({ kind: 'wood', put: 15, into: 'building site', state: 'marked', holding: null, text: "Bram's building site (a smithy): 24 wood brought, none worked in. It wants more." });
    await t.engine();
    expect((await t.thing('Rosa', 'building site')).text).toBe(answer.text);
  });

  test('beside a fire too, wood is offered to each by its name, and put into the one that is named; an older CLI is told of the fire alone', async () => {
    const both = () => grass({ bram: wood(9), placed: [site('smithy', {}, BRAMS), site('fire pit', {}, { id: 'fire-pit:2,5', x: 2, y: 5, site: undefined })] });
    const t = await both();
    expect((await t.thing('Bram', 'fire pit')).actions).toEqual(['put campfire']);
    expect((await t.thing('Bram', 'building site')).actions).toEqual(['put building site', 'take down']);
    expect(await t.refused('Bram', put)).toMatch(/Say which: town put campfire, town put building site\.$|Say which: town put building site, town put campfire\.$/);
    expect(await t.as('Bram', put, { kind: 'building site', count: 4 })).toMatchObject({ into: 'building site', put: 4 });
    expect(await t.as('Bram', put, { kind: 'campfire', count: 1 })).toMatchObject({ into: 'campfire', put: 1, state: 'lit' });
    const old = await both();
    expect((await old.thing('Bram', 'fire pit', RELEASED_CONTRACT)).actions).toEqual(['put']);
    expect(await old.as('Bram', put, {}, RELEASED_CONTRACT)).toMatchObject({ into: 'fire pit', put: 5 });
  });

  test('what it has no use for is refused in the same words, whether it never takes it or has all it needs', async () => {
    const t = await grass({ bram: { carrying: { kind: 'wheat', count: 2 } }, rosa: wood(3), placed: [site('smithy', { wood: 60 }, BRAMS)] });
    expect(await t.refused('Bram', put)).toMatch(/^The building site has no use for wheat\./);
    expect(await t.refused('Rosa', put, { kind: 'building site' })).toMatch(/^The building site has no use for wood\./);
  });

  test('work needs a hammer on the belt; begun, they are told so, and as they are at it', async () => {
    const t = await grass({ bram: MALLET, placed: [site('smithy', { wood: 9 }, BRAMS)] });
    expect(await t.refused('Rosa', build)).toMatch(/built with a hammer/);
    expect((await t.thing('Bram', 'building site')).actions).toEqual(['build', 'take down']);
    expect(await t.as('Bram', build, { because: 'I want a forge' })).toMatchObject({ did: 'working', already: false, id: 'smithy:4,4', text: 'You begin to work on your smithy.' });
    expect(await t.as('Bram', build)).toMatchObject({ did: 'working', already: true });
    await t.engine(2 * PIECE_MS + 1000);
    expect((await t.thing('Rosa', 'building site')).text).toBe("Bram's building site (a smithy): 9 wood brought, 2 worked in. It wants more.");
  });

  test('the owner takes the site down; another is refused', async () => {
    const t = await grass({ placed: [site('smithy', { wood: 9 }, BRAMS)] });
    expect(await t.refused('Rosa', takeDown)).toBe("This is Bram's building site, and only Bram can take it down.");
    expect(await t.as('Bram', takeDown)).toMatchObject({ did: 'taken down', text: expect.stringContaining('All that was brought lies there') });
    await t.engine();
    expect([await t.thing('Bram', 'building site'), (await t.thing('Bram', 'wood')).count]).toEqual([undefined, 9]);
  });
});

describe('with bare hands (town-b4k.11, town-p59.7)', () => {
  test('a campfire is begun beside them with the logs they carry, stands, and is lit by another log', async () => {
    const t = await grass({ bram: wood(4) });
    await t.heard('Bram');
    expect(await t.as('Bram', build, { kind: 'campfire' })).toMatchObject({ did: 'working', x: 3, y: 4, text: 'You put down 3 wood at (3, 4) and begin to build a campfire.' });
    await t.engine(3 * PIECE_MS + 1000);
    const worked = (await t.heard('Bram')).find((e) => e.kind === 'worked');
    expect(worked).toMatchObject({ doing: 'building', thing: 'fire pit', reason: 'done', text: expect.stringContaining('It is not lit') });
    expect(await t.thing('Bram', 'fire pit')).toMatchObject({ state: 'out', actions: ['put'] });
    expect(await t.as('Bram', put)).toMatchObject({ into: 'campfire', put: 1, state: 'lit' });
  });

  test('with no logs the ground is held, for anyone to bring them', async () => {
    const t = await grass();
    expect(await t.as('Bram', build, { kind: 'workbench', x: 4, y: 5 })).toMatchObject({ did: 'held', id: 'workbench:4,5', x: 4, y: 5 });
    await t.engine();
    // Beside one that is being built already, it is that which they work on.
    expect(await t.refused('Bram', build, { kind: 'workbench' })).toMatch(/nothing to work in here now/);
  });

  test('no place in reach: it says what one needs; a named cell has to be next to them', async () => {
    const t = await grass({ bram: wood(3), placed: [site('smithy', {}, { x: 4, y: 3, id: 'smithy:4,3' }), site('fire pit', {}, { x: 2, y: 5, id: 'fire-pit:2,5' })] });
    expect(await t.refused('Bram', build, { kind: 'workbench' })).toMatch(/no place within reach for a workbench: it needs open grass/);
    expect(await t.refused('Bram', build, { kind: 'workbench', x: 3, y: 12 })).toMatch(/\(3, 12\) is not next to you/);
  });
});

describe('a campfire by the name it has (town-b4k.12)', () => {
  const far = { bram: { ...wood(1), position: { x: 9, y: 5 } }, placed: [site('fire pit', {}, { site: undefined })] };
  test('move walks to a campfire, and says so', async () => {
    const t = await grass(far);
    expect(await t.as('Bram', moveTo, { target: 'campfire' })).toMatchObject({ kind: 'thing', name: 'a campfire' });
    await t.engine();
    expect((await t.as('Bram', look)).me.doing.text).toMatch(/^walking to the campfire/);
    const old = await grass(far);
    expect(await old.as('Bram', moveTo, { target: 'fire pit' }, RELEASED_CONTRACT)).toMatchObject({ kind: 'thing', name: 'a fire pit' });
    await old.engine();
    expect((await old.as('Bram', look, {}, RELEASED_CONTRACT)).me.doing.text).toMatch(/^walking to the fire pit/);
  });

  test('and with none in view, or one that was a moment ago', async () => {
    const none = await grass();
    expect([await none.refused('Bram', moveTo, { target: 'campfire' }), await none.refused('Bram', moveTo, { target: 'fire pit' }, RELEASED_CONTRACT)]).toEqual(["You can't see a campfire from here.", "You can't see a fire pit from here."]);
    const lately = [{ what: 'thing', id: 'fire-pit:18,18', kind: 'fire pit', cells: [[18, 18]], at: NOW - 3000 }];
    const t = await grass({ bram: { lately } });
    expect(await t.as('Bram', moveTo, { target: 'campfire' })).toMatchObject({ name: 'the campfire you saw 3 seconds ago' });
    expect(await t.as('Bram', moveTo, { target: 'fire pit' }, RELEASED_CONTRACT)).toMatchObject({ name: 'the fire pit you saw 3 seconds ago' });
  });
});

describe('a CLI from before there was building (contract 0.4.17)', () => {
  const lit = { state: { burnsFor: DAY_MS } };

  test('knows a campfire as the fire pit it had, and cooks on it', async () => {
    const t = await grass({ bram: { carrying: { kind: 'raw fish', count: 1 } }, placed: [site('fire pit', {}, { site: undefined, ...lit })] });
    expect(await t.thing('Bram', 'fire pit', RELEASED_CONTRACT)).toMatchObject({ state: 'lit', actions: expect.arrayContaining(['cook raw fish']) });
    await t.as('Bram', cook, {}, RELEASED_CONTRACT);
    await t.engine(1000);
    expect((await t.db.query('worlds').first()).players[0].crafting).toMatchObject({ doing: 'cooking', thingId: 'fire-pit:4,4' });
  });

  test('has the word it had for one that is out, where a newer one is told of a campfire', async () => {
    const t = await grass({ bram: { carrying: { kind: 'raw fish', count: 1 } }, placed: [site('fire pit', {}, { site: undefined })] });
    expect([await t.refused('Bram', cook), await t.refused('Bram', cook, {}, RELEASED_CONTRACT)]).toEqual([expect.stringMatching(/^This campfire is not lit/), expect.stringMatching(/^This fire pit is not lit/)]);
  });

  test('is told nothing of a site or a workbench, puts nothing into one, and has no command for them', async () => {
    const t = await grass({ bram: wood(4), placed: [site('smithy', {}, { owner: { character: '', name: 'Rosa' } })] });
    const before = await (await grass({ bram: wood(4) })).as('Bram', look, {}, RELEASED_CONTRACT);
    const seen = await t.as('Bram', look, {}, RELEASED_CONTRACT);
    expect(seen.things).toEqual(before.things);
    const without = await grass({ bram: wood(4) });
    expect(await t.refused('Bram', put, {}, RELEASED_CONTRACT)).toBe(await without.refused('Bram', put, {}, RELEASED_CONTRACT));
    expect(await t.refused('Bram', put, { kind: 'building site' }, RELEASED_CONTRACT)).toMatch(/is nothing you can put things into/);
    for (const [fn, args] of [[build, { kind: 'campfire' }], [takeDown, {}]] as const) expect(await t.refused('Bram', fn, args, RELEASED_CONTRACT)).toMatch(/newer town CLI/);
    expect(t.rows('inputs')).toEqual([]);
  });

  test.each([[NEWEST, ['building site', 'smithy']], [RELEASED_CONTRACT, []]])('is not told that a site or a building has come into view: on %s, %j', async (contract, told) => {
    const owner = { character: '', name: 'Bram' };
    const t = await grass({ size: 60, rosa: { position: { x: 55, y: 55 } }, placed: [site('smithy', {}, { owner }), site('smithy', {}, { owner, id: 'smithy:4,12', y: 12, site: undefined })] });
    await t.heard('Rosa', contract);
    await t.engine(100, { 'p:2': { x: 11, y: 10 } });
    const seen = (await t.heard('Rosa', contract)).filter((e) => e.kind === 'seen').map((e) => e.text).join(' ');
    expect(['building site', 'smithy'].filter((kind) => seen.includes(kind))).toEqual(told);
  });

  test.each([[NEWEST, ['worked', 'built']], [RELEASED_CONTRACT, []]])('is not told that a building of theirs is finished: on %s, %j', async (contract, told) => {
    const t = await grass({ bram: MALLET, placed: [site('smithy', { wood: 60 }, { owner: { character: '', name: 'Bram' }, site: { brought: [{ kind: 'wood', count: 60 }], done: 59 } })] });
    await t.heard('Bram', contract);
    await t.as('Bram', build);
    await t.engine(PIECE_MS + 1000);
    const kinds = (await t.heard('Bram', contract)).map((e) => e.kind);
    expect(kinds.filter((k) => ['worked', 'built'].includes(k))).toEqual(told);
  });
});
