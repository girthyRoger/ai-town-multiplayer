// Players are named to players by name, never by engine id (town-j75). A town played through the
// player commands (convex/town.ts) and the real engine (Game), saved to an in-memory database:
// everything the players are told, in look, events, command results and refusals, is checked.
import { accept, decline, invite, leaveConversation, listen, look, move, say } from './town';
import { namesNotAllowed } from './testing';
import { Game } from './aiTown/game';
import { SERVED_CONTRACTS } from './contract';
import { hashSecret } from './util/signIn';
import { memoryDb } from './util/memoryDb.forTests';
import { TOWN_EDITION } from './aiTown/edition';

const contract = SERVED_CONTRACTS[0];
const SIZE = 20;
const RAW_ID = /\bp:\d+/;
// Fields that hold ids for the CLI to match on, never shown as text.
const ID_FIELDS = new Set(['playerId', 'id', 'conversationId', 'thingId', 'author', 'worldId']);

// Every string a player could be shown, with where it is (ids in ID_FIELDS left out).
function texts(value: unknown, path = ''): Array<[string, string]> {
  if (typeof value === 'string') return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => texts(v, `${path}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value)
      .filter(([key]) => !ID_FIELDS.has(key))
      .flatMap(([key, v]) => texts(v, `${path}.${key}`));
  }
  return [];
}

test('a host is told which characters have names that are not allowed any more', async () => {
  const { db } = memoryDb();
  for (const name of ['Rosa', 'The town', '-f', 'town quit', 'Someone']) await db.insert('characters', { owner: 'sam@example.com', name });
  const found = await (namesNotAllowed as any)._handler({ db }, {});
  expect(found.map((c: any) => c.name)).toEqual(['The town', '-f', 'town quit', 'Someone']);
  expect(found[0]).toEqual({ name: 'The town', owner: 'sam@example.com', why: expect.stringMatching(/^Name must not be "The town"/) });
});

// Tess, Theo, Rosa and Wren are CLI players on an open 20 x 20 map. Wren's name was never stored,
// so nobody can be told it.
async function town() {
  const { db, rows } = memoryDb();
  const engineId = await db.insert('engines', { running: true, generationNumber: 0 });
  const empty = () => Array.from({ length: SIZE }, () => Array(SIZE).fill(-1));
  const start = { Tess: [1, 10], Theo: [14, 10], Rosa: [17, 10], Wren: [19, 19] } as const;
  const players: any[] = [];
  const descriptions: any[] = [];
  let n = 1;
  for (const [name, [x, y]] of Object.entries(start)) {
    const character = await db.insert('characters', { owner: 'sam@example.com', name });
    await db.insert('sessions', {
      characterId: character,
      accessHash: await hashSecret(`tat_${name}`),
      accessExpires: 8.64e15,
      refreshHash: `unused-${name}`,
      refreshExpires: 8.64e15,
    });
    const id = `p:${n++}`;
    players.push({ id, human: character, hunger: { value: 100 }, lastInput: 0, position: { x, y }, facing: { dx: 1, dy: 0 }, speed: 0 });
    if (name !== 'Wren') descriptions.push({ playerId: id, name, description: `${name} is a player`, character: 'f1' });
  }
  const game = new Game({ _id: engineId, _creationTime: 0, generationNumber: 0, running: true } as any, 'world' as any, {
    world: { nextId: 100, players, conversations: [], agents: [] },
    playerDescriptions: descriptions as any,
    agentDescriptions: [],
    worldMap: { width: SIZE, height: SIZE, tileSetUrl: '', tileSetDimX: 32, tileSetDimY: 32, tileDim: 32, bgTiles: [empty()], objectTiles: [empty()], animatedSprites: [] },
  });
  await db.insert('worlds', { _id: 'world', ...game.world.serialize() });
  for (const d of descriptions) await db.insert('playerDescriptions', { worldId: 'world', ...d });
  await db.insert('worldStatus', { worldId: 'world', engineId, isDefault: true, lastViewed: Date.now(), status: 'running', edition: TOWN_EDITION });

  // Everything the players were told, to check at the end.
  const told: Array<[string, unknown]> = [];
  let now = 1000;
  const save = () => Game.saveDiff({ db } as any, 'world' as any, game.takeDiff());
  // The engine: takes in the inputs sent since its last step, then runs for `seconds`.
  const step = async (seconds = 1) => {
    const engine = await db.get(engineId);
    for (const input of rows('inputs').filter((i) => i.number > (engine.processedInputNumber ?? -1))) {
      try {
        game.handleInput(now, input.name, input.args);
      } catch {
        // An input the engine refuses: its error is the engine's, not shown to players.
      }
      await db.patch(engineId, { processedInputNumber: input.number });
    }
    await save();
    for (let s = 0; s < seconds; s++) {
      game.beginStep(now);
      for (let i = 0; i < 10; i++) game.tick((now += 100));
      await save();
    }
  };
  // A command as `name`; a refusal is kept as what the player is told.
  const as = async (name: string, fn: any, args: object = {}) => {
    try {
      const result = await fn._handler({ db }, { token: `tat_${name}`, contract, ...args });
      told.push([`${name} ${fn === look ? 'look' : 'command'}`, result]);
      return result;
    } catch (e: any) {
      told.push([`${name} refused`, e.data ?? e.message]);
      return { refused: e.data ?? e.message };
    }
  };
  const idOf = (name: string) => players[Object.keys(start).indexOf(name)].id;
  const walking = (name: string) => !!game.world.players.get(idOf(name) as any)?.pathfinding;
  const walk = async (name: string, x: number, y: number) => {
    await as(name, move, { x, y });
    do await step(); while (walking(name));
  };
  // What each player is told now: their look and their new events (`town listen -f`).
  const lookAll = async () => {
    for (const name of Object.keys(start)) await as(name, look);
  };
  const events = async (name: string) => {
    const r = await as(name, listen, { listener: `l-${name}`, follow: true });
    await as(name, listen, { listener: `l-${name}`, follow: true, done: true, after: r.upTo, afterWorld: 'world' });
    return r.events as any[];
  };
  return { told, step, as, walk, lookAll, events };
}

describe('players are named, never by id (town-j75)', () => {
  test('inviting, walking over, talking, coming into and going out of view, and a player whose name is unknown', async () => {
    const t = await town();
    const heard: Record<string, any[]> = { Tess: [], Theo: [], Rosa: [], Wren: [] };
    const listenAll = async () => {
      for (const name of Object.keys(heard)) heard[name].push(...(await t.events(name)));
    };
    // Who a player sees in `look`, and what they are doing with whom.
    const sees = async (name: string) =>
      (await t.as(name, look)).players.map((p: any) => `${p.name} ${p.status} ${p.withName ?? ''}`.trim());
    // How Tess is told about someone coming into view: who, and who they are with.
    const cameIntoView = () =>
      heard.Tess.filter((e) => e.kind === 'inView').map((e) => `${e.with.name} ${e.status} ${e.withName ?? ''}`.trim());

    // Theo invites Rosa and walks up to her; Tess comes near enough to see Theo but not Rosa.
    await t.as('Theo', invite, { name: 'Rosa' });
    await t.step(4);
    await t.walk('Tess', 4, 10);
    await t.lookAll();
    await listenAll();
    expect(cameIntoView()).toEqual(['Theo invited someone']);

    // Rosa accepts: walking over to each other, then talking, while Tess comes nearer and sees both.
    await t.as('Rosa', accept);
    await t.step(0);
    expect(await sees('Tess')).toEqual(['Theo accepted someone']);
    expect(await sees('Wren')).toEqual(['Rosa accepted Theo', 'Theo accepted Rosa']);
    expect(await sees('Theo')).toContain('Rosa accepted you');
    await t.walk('Tess', 6, 10);
    await t.lookAll();
    await t.step(5);
    await t.as('Theo', say, { text: 'Hello Rosa!' });
    await t.as('Rosa', say, { text: 'Hi Theo.' });
    await t.step();
    await t.lookAll();
    await listenAll();
    // Tess, while they talk: the refusal names Theo's partner, whom she can see.
    expect((await t.as('Tess', invite, { name: 'Theo' })).refused).toBe(
      "Your invite to Theo wasn't sent: Theo is already in a conversation with Rosa.",
    );

    // Tess walks out of view and back.
    await t.walk('Tess', 0, 10);
    await t.walk('Tess', 6, 10);
    await t.lookAll();
    await listenAll();
    // Theo, the nearer, first: talking with someone, as Rosa is not in view yet; then Rosa.
    expect(cameIntoView().slice(-2)).toEqual(['Theo talking someone', 'Rosa talking Theo']);

    // Wren, whose name nobody can be told, comes into view and invites Tess, who declines.
    await t.walk('Wren', 6, 14);
    await t.as('Wren', invite, { name: 'Tess' });
    await t.step();
    await t.lookAll();
    expect((await t.as('Tess', look)).invites.map((i: any) => i.with.name)).toEqual(['someone']);
    expect((await t.as('Tess', decline)).name).toBe('someone');
    await t.as('Theo', leaveConversation, { message: 'Bye!' });
    await t.step(2);
    await t.lookAll();
    await listenAll();
    expect(cameIntoView().slice(-1)).toEqual(['someone free']);
    expect(heard.Tess.filter((e) => e.kind === 'invited' || e.kind === 'ended').map((e) => e.with.name)).toEqual([
      'someone',
    ]);

    // The scenario told the players about invites, walking over and talking.
    const kinds = new Set(Object.values(heard).flat().map((e) => e.kind));
    expect([...kinds].sort()).toEqual(
      expect.arrayContaining(['accepted', 'invited', 'inView', 'message', 'outOfView', 'partnerLeft', 'talking']),
    );
    // Nothing anyone was told names a player by id.
    const leaks = t.told.flatMap(([who, value]) =>
      texts(value)
        .filter(([, s]) => RAW_ID.test(s))
        .map(([path, s]) => `${who}${path}: ${s}`),
    );
    expect(leaks).toEqual([]);
    // Real work: the engine plays all of it.
  }, 60_000);
});
