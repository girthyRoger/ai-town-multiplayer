// The town starts again: for a host (`testing:startAgain`, town-3fb), when who people are is kept and the rest is as new;
// and by itself, when a server first runs a new edition of the town (town-b4k.15).
import { jest } from '@jest/globals';
import { getFunctionName } from 'convex/server';
import { EDITION_KEEPS, STARTING_AGAIN, TOWN_EDITION, isOldEdition } from './aiTown/edition';
import { Game, saveWorld } from './aiTown/game';
import { SERVED_CONTRACTS } from './contract';
import { loadInputs } from './engine/queries';
import init from './init';
import { queueRefresh } from './map';
import schema from './schema';
import { clearBatch } from './startAgain';
import { kick, startAgain, startChapter, startedAgain } from './testing';
import { character, join, listen, look, remember, say, sell, sellOrRefuse } from './town';
import { accepts } from './util/accepts.forTests';
import savedByMain from './util/fixtures/world-0.18.2.json';
import { DELETE_MAX_BYTES } from './util/deleteBatch';
import { memoryDb } from './util/memoryDb.forTests';
import { hashSecret } from './util/signIn';
import { restartDeadWorlds } from './world';

// Each test makes a whole town on the map of now, and runs its engine: seconds of work, on a machine that does much else.
jest.setTimeout(60_000);

const contract = SERVED_CONTRACTS[0];
const TABLES = Object.keys(schema.tables);
const KEPT = TABLES.filter((t) => STARTING_AGAIN[t as keyof typeof STARTING_AGAIN] === 'kept');
const CLEARED = TABLES.filter((t) => !KEPT.includes(t));
// Those a new world has a row in.
const MADE_ANEW = ['engines', 'maps', 'worldStatus', 'worlds'];

/** A deployment with its functions run as the backend runs them: what is scheduled is a job, and waits for `background`. */
async function deployment() {
  const { db, rows } = memoryDb();
  const FUNCTIONS: Record<string, any> = { 'startAgain:clearBatch': clearBatch };
  const jobs = () => rows('_scheduled_functions').filter((j) => j.state.kind === 'pending' && FUNCTIONS[j.name]);
  const scheduler = { runAfter: async (_ms: number, fn: any, args: object) => await db.insert('_scheduled_functions', { name: getFunctionName(fn), args, state: { kind: 'pending' } }) };
  const ctx: any = {
    db,
    scheduler,
    runMutation: async (ref: any, args: object) => run(getFunctionName(ref) === 'town:sellOrRefuse' ? sellOrRefuse : saveWorld, args),
    runQuery: async (_ref: unknown, args: object) => run(loadInputs, args),
  };
  const run = (fn: any, args: object = {}): any => fn._handler(ctx, args);
  /** One scheduled function, of those that are not the engine's; false: there is none. */
  const next = async () => {
    const [job] = jobs();
    if (!job) return false;
    await run(FUNCTIONS[job.name], job.args);
    await db.patch(job._id, { state: { kind: 'success' } });
    return true;
  };
  const background = async () => {
    let batches = 0;
    while (await next()) batches++;
    return batches;
  };
  const loaded = async () => {
    const [{ worldId, engineId }] = rows('worldStatus');
    const { engine, gameState } = await Game.load(db as any, worldId, (await db.get(engineId)).generationNumber);
    return new Game(engine, worldId, gameState);
  };
  let clock = Date.now();
  // Never behind the time inputs are stamped with, however slowly this runs.
  const step = async () => (await loaded()).runStep(ctx as any, (clock = Math.max(clock, Date.now()) + 1000));
  const signUp = async (name: string, more: object = {}) => {
    const id = await db.insert('characters', { owner: `${name}@example.com`, name, ...more });
    await db.insert('sessions', { characterId: id, accessHash: await hashSecret(`tat_${name}`), accessExpires: 8.64e15, refreshHash: `refresh ${name}`, refreshExpires: 8.64e15 });
    return id;
  };
  const as = (name: string, fn: any, args: object = {}) => fn._handler(ctx, { token: `tat_${name}`, contract, ...args });
  const refused = (name: string, fn: any, args: object = {}) => as(name, fn, args).then(() => 'answered', (e: any) => e.data);
  const heard = async (name: string) => (await as(name, listen, { listener: name, follow: false })).events.map((e: any) => e.kind);
  return { db, rows, run, jobs, next, background, loaded, step, signUp, as, refused, heard };
}

const CONFIRM = { confirm: 'clear the town' };

/** A town with a chapter running and a past: Tess in it, Theo away, and rows in every table. */
async function lived() {
  const t = await deployment();
  await t.run(init, { numAgents: 0 });
  const theo = await t.signUp('Theo', {
    persona: 'A baker.', character: 'f4', coins: 40, chapter: { id: 5 }, hunger: { value: 3, level: 2 }, social: { value: 3, level: 2 }, energy: { value: 3, level: 2 }, health: { value: 3, level: 2 },
    mood: { feelings: [] }, contract: '0.4.4', lastPlayed: 7, startedAt: 7, timeInTown: 9_000_000, visitStartedAt: 8,
  });
  const tess = await t.signUp('Tess');
  await t.as('Tess', join, { persona: 'A miller.', character: 'f2' });
  await t.step();
  await t.run(startChapter);
  await t.as('Tess', remember, { text: 'The mill is by the river.' });
  await t.step();
  const [world] = t.rows('worlds');
  await t.db.patch(world._id, { players: world.players.map((p: any) => ({ ...p, coins: 12, carrying: { kind: 'wheat', count: 4 } })), stores: [{ store: 'chest', character: tess, items: [{ kind: 'wheat', count: 9 }] }] });
  // More than a batch of one, and something in every other.
  const large = 'x'.repeat(DELETE_MAX_BYTES / 7);
  for (let i = 0; i < 9; i++) await t.db.insert('gameEvents', { worldId: world._id, at: i, kind: 'chapter', players: [], to: [], data: { large } });
  for (const table of TABLES) if (table !== 'clearings' && !t.rows(table).length) await t.db.insert(table, { of: 'before' });
  return { ...t, tess, theo };
}

test('every table of the schema is kept or cleared, and those kept are who may play and what is not of the town', () => {
  expect(Object.keys(STARTING_AGAIN).sort()).toEqual([...TABLES].sort());
  expect(KEPT.sort()).toEqual(['accessListSync', 'approvedEmails', 'characters', 'clearings', 'codeAttempts', 'embeddingsCache', 'formKeys', 'hostLog', 'music', 'pairings', 'retiredRefreshTokens', 'sessions']);
});

test('what is kept is untouched, what is cleared is empty, and there is a new world on the map of now, with no chapter', async () => {
  const t = await lived();
  const kept = Object.fromEntries(KEPT.map((table) => [table, structuredClone(t.rows(table))]));
  const [oldWorld] = t.rows('worlds');
  expect(await t.run(startAgain, { ...CONFIRM, withPlayers: true })).toEqual({ status: 'queued', characters: 2, playersTakenOut: 1 });
  expect(await t.run(startedAgain)).toEqual({ done: false });
  // Several batches, each its own transaction.
  expect(await t.background()).toBeGreaterThan(3);
  expect(await t.run(startedAgain)).toEqual({ done: true, since: expect.any(String) });

  for (const table of KEPT.filter((k) => k !== 'characters')) expect([table, t.rows(table)]).toEqual([table, kept[table]]);
  for (const table of CLEARED) expect([table, t.rows(table).length]).toEqual([table, MADE_ANEW.includes(table) ? 1 : 0]);
  // Each character as one is made, with nothing of what they had.
  const made = ({ _id, _creationTime }: any) => ({ _id, _creationTime });
  expect(t.rows('characters')).toEqual([
    { ...made(kept.characters[0]), owner: 'Theo@example.com', name: 'Theo', persona: 'A baker.', character: 'f4' },
    { ...made(kept.characters[1]), owner: 'Tess@example.com', name: 'Tess', persona: 'A miller.', character: 'f2' },
  ]);

  const [world] = t.rows('worlds');
  expect(world._id).not.toBe(oldWorld._id);
  expect(world).toMatchObject({ players: [], agents: [], conversations: [] });
  expect(world).not.toHaveProperty('chapter');
  expect(t.rows('maps')[0].things.map((x: any) => x.kind)).toEqual(expect.arrayContaining(['stand', 'board', 'chest']));
});

test('a kept sign-in enters with its character as a new arrival does', async () => {
  const t = await lived();
  const arrive = async (name: string) => {
    await t.as(name, join);
    await t.step();
    const { me } = await t.as(name, look);
    const { startedAt, ...self } = await t.as(name, character);
    return { me: { ...me, name: '', playerId: '', position: null, needs: null }, self: { ...self, name: '', description: '', timeInTown: 0, social: null, energy: null }, since: startedAt, heard: await t.heard(name) };
  };
  await t.run(startAgain, { ...CONFIRM, withPlayers: true });
  await t.background();
  // A character made since, who has never been anywhere.
  await t.signUp('Nova', { character: 'f7' });
  const before = Date.now();
  const nova = await arrive('Nova');
  for (const name of ['Tess', 'Theo']) {
    const kept = await arrive(name);
    expect({ ...kept, since: 0, heard: [] }).toEqual({ ...nova, since: 0, heard: [] });
    // Their start in the town is this one.
    expect(kept.since).toBeGreaterThanOrEqual(before);
    // Nothing from before, and no chapter: only who is about now.
    expect(kept.heard.filter((k: string) => !['inView', 'activityChanged'].includes(k))).toEqual([]);
    expect(kept.me).toMatchObject({ inWorld: true, coins: 0, standing: { coins: 0, chapter: null } });
    expect(kept.me).not.toHaveProperty('carrying');
  }
  expect((await t.as('Theo', character)).description).toBe('A baker.');
  expect(t.rows('playerDescriptions').map((d) => [d.name, d.character])).toEqual([['Nova', 'f7'], ['Tess', 'f2'], ['Theo', 'f4']]);
  // What is explained once is explained again.
  expect(t.rows('habituation').filter((h) => h.stimulus.startsWith('effect:'))).toEqual([]);
  // And a chapter can begin.
  await t.run(startChapter);
  await t.step();
  expect(t.rows('worlds')[0].chapter).toMatchObject({ days: 168, score: 'goodDays' });
});

test('a CLI that was in the town is told plainly: while it is cleared, and once there is a new one', async () => {
  const t = await lived();
  await t.run(startAgain, { ...CONFIRM, withPlayers: true });
  const COMMANDS = [[look, {}], [sell, {}], [say, { text: 'Hello?' }], [listen, { listener: 'x', follow: true }], [join, {}]] as const;
  for (const [fn, args] of COMMANDS) expect(await t.refused('Tess', fn, args)).toBe('The town has not been set up yet');
  await t.background();
  expect(await t.refused('Tess', say, { text: 'Hello?' })).toBe('You are not in the town; join first');
  expect((await t.as('Tess', look)).me).toEqual({ name: 'Tess', inWorld: false, moving: false, commitments: { open: 0, shown: [], trust: 'untrusted' } });
  // A stream that goes on from where it was: nothing to tell, and its player is out of the town.
  expect(await t.as('Tess', listen, { listener: 'x', follow: true, after: 40, afterWorld: 'worlds:old' })).toMatchObject({ status: 'ok', events: [], inWorld: false });
  await t.as('Tess', join);
  await t.step();
  expect((await t.as('Tess', look)).me.inWorld).toBe(true);
});

test('a step of the engine that was under way saves nothing', async () => {
  const t = await lived();
  const game = await t.loaded();
  await t.run(startAgain, { ...CONFIRM, withPlayers: true });
  const saving = game.runStep({ runQuery: async () => [], runMutation: async (_ref: unknown, args: object) => t.run(saveWorld, args) } as any, Date.now() + 1);
  await expect(saving).rejects.toMatchObject({ data: { kind: 'engineNotRunning' } });
  expect(t.rows('worlds')).toEqual([]);
});

test('refused while a CLI player is in the town, unless the host says so; and it asks for its words', async () => {
  const t = await lived();
  const count = () => TABLES.map((table) => [table, t.rows(table).length]);
  const before = count();
  await expect(t.run(startAgain, CONFIRM)).rejects.toThrow('1 CLI player(s) are still in the town: have them leave first (town quit), or pass "withPlayers":true');
  expect(count()).toEqual(before);
  expect(t.rows('engines')[0].running).toBe(true);
  // The backend checks arguments before the function runs.
  const args = JSON.parse((startAgain as any).exportArgs());
  expect(args.value.confirm).toEqual({ fieldType: { type: 'literal', value: 'clear the town' }, optional: false });
  expect(args.value.withPlayers.optional).toBe(true);
});

test('run again, it is harmless: after the first, while the first is still clearing, and on a deployment with no world', async () => {
  const t = await lived();
  await t.run(startAgain, { ...CONFIRM, withPlayers: true });
  await t.next();
  // A second one, while the first has not finished; then both go on.
  expect(await t.run(startAgain, CONFIRM)).toMatchObject({ characters: 2, playersTakenOut: 0 });
  await t.background();
  for (const table of CLEARED) expect([table, t.rows(table).length]).toEqual([table, MADE_ANEW.includes(table) ? 1 : 0]);
  const characters = structuredClone(t.rows('characters'));
  await t.run(startAgain, CONFIRM);
  await t.background();
  for (const table of MADE_ANEW) expect(t.rows(table)).toHaveLength(1);
  expect(t.rows('characters')).toEqual(characters);
  expect(t.rows('sessions')).toHaveLength(2);

  const empty = await deployment();
  await empty.run(startAgain, CONFIRM);
  await empty.background();
  expect(await empty.run(startedAgain)).toMatchObject({ done: true });
});

describe('a new edition of the town (town-b4k.15)', () => {
  const OLD = TOWN_EDITION - 1;
  /** The same town, as a server finds it that runs a later edition; with what its characters have of their own. */
  async function livedBefore() {
    const t = await lived();
    await t.db.patch(t.rows('worldStatus')[0]._id, { edition: OLD });
    const [world] = t.rows('worlds');
    await t.db.patch(world._id, { nextId: 40, players: world.players.map((p: any) => ({ ...p, books: ['On bread'] })) });
    await t.db.patch(t.theo, { books: ['On fish'] });
    return t;
  }
  const OWN = EDITION_KEEPS.tables.filter((table) => table !== 'townClocks');
  const isNew = (t: Awaited<ReturnType<typeof deployment>>) => {
    for (const table of MADE_ANEW) expect([table, t.rows(table).length]).toEqual([table, 1]);
    expect(t.rows('worldStatus')[0]).toMatchObject({ edition: TOWN_EDITION, isDefault: true, status: 'running' });
    expect(t.rows('clearings')).toEqual([]);
    // One chapter is on its way, and no more.
    expect(t.rows('inputs').map((i) => i.name)).toEqual(['startChapter']);
  };
  let log: jest.SpiedFunction<typeof console.log>;
  let warn: jest.SpiedFunction<typeof console.log>;
  beforeEach(() => {
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  test.each([['the check of every minute', restartDeadWorlds], ['init', init]])('%s clears the town of an earlier edition but for what is the characters\' own, and a new chapter begins', async (_, first) => {
    const t = await livedBefore();
    const kept = Object.fromEntries([...KEPT, ...OWN].map((table) => [table, structuredClone(t.rows(table))]));
    await t.run(first as any);
    expect(await t.run(startedAgain)).toEqual({ done: false });
    expect(log.mock.calls.flat().join('\n')).toContain(`The town was of edition ${OLD}, and this server runs ${TOWN_EDITION}`);
    await t.background();

    isNew(t);
    expect(await t.run(startedAgain)).toMatchObject({ done: true });
    for (const table of [...KEPT, ...OWN].filter((k) => k !== 'characters')) expect([table, t.rows(table)]).toEqual([table, kept[table]]);
    for (const table of CLEARED.filter((c) => !EDITION_KEEPS.tables.includes(c as any) && ![...MADE_ANEW, 'inputs'].includes(c))) expect([table, t.rows(table)]).toEqual([table, []]);
    // Theo's books as he left with them, and those Tess had in the town; and nothing else of what they had.
    expect(t.rows('characters').map(({ _id, _creationTime, ...c }) => c)).toEqual([
      { owner: 'Theo@example.com', name: 'Theo', persona: 'A baker.', character: 'f4', books: ['On fish'] },
      { owner: 'Tess@example.com', name: 'Tess', persona: 'A miller.', character: 'f2', books: ['On bread'] },
    ]);
    // Tess's time in the town stopped as she was taken out of it.
    expect(t.rows('townClocks')).toMatchObject([{ player: t.tess, banked: expect.any(Number) }]);
    expect(t.rows('townClocks')[0].since).toBeUndefined();

    await t.step();
    const [world] = t.rows('worlds');
    expect(world).toMatchObject({ chapter: { firstDay: 1, days: 168 }, players: [] });
    // No player or conversation is given an id that someone still remembers another by.
    expect(world.nextId).toBe(40);
  });

  test('a player is told so while it is cleared, and that it takes a minute; a host\'s own clearing is no new edition (the end-to-end run, A-2)', async () => {
    const t = await livedBefore();
    await t.run(restartDeadWorlds);
    await t.next();
    for (const [fn, args] of [[look, {}], [listen, { listener: 'x', follow: true }], [join, {}]] as const) expect(await t.refused('Tess', fn, args)).toBe('The town is being made anew for a new edition: try again in a minute.');
    await t.background();
    expect((await t.as('Tess', look)).me.inWorld).toBe(false);
  });

  test('it happens once, however often it is looked for', async () => {
    const t = await livedBefore();
    const look = async () => {
      await t.run(restartDeadWorlds);
      await t.run(init, { numAgents: 0 });
    };
    await look();
    const batches = t.jobs().length;
    await look();
    expect(t.jobs()).toHaveLength(batches);
    while (await t.next()) await look();
    isNew(t);
    const [{ worldId }] = t.rows('worldStatus');
    await t.step();
    await look();
    expect(t.jobs()).toEqual([]);
    expect(t.rows('worldStatus')[0].worldId).toBe(worldId);
    expect(t.rows('worlds')[0].chapter).toMatchObject({ days: 168 });
    expect(warn).not.toHaveBeenCalled();
  });

  test('a town of this edition is left as it is, and so is a server that has none', async () => {
    const t = await lived();
    const before = JSON.stringify(TABLES.map((table) => t.rows(table)));
    await t.run(restartDeadWorlds);
    expect(JSON.stringify(TABLES.map((table) => t.rows(table)))).toBe(before);

    const empty = await deployment();
    await empty.run(restartDeadWorlds);
    expect(TABLES.flatMap((table) => empty.rows(table))).toEqual([]);
    // The first world of a new server: no chapter begins by itself in it.
    await empty.run(init, { numAgents: 0 });
    expect(empty.rows('worldStatus')).toMatchObject([{ edition: TOWN_EDITION }]);
    expect(empty.rows('inputs')).toEqual([]);
    expect(await empty.run(queueRefresh)).toEqual({ status: 'unchanged' });
  });

  test.each([['the check of every minute', restartDeadWorlds], ['init', init]])('clearing that stopped halfway goes on where it was, by %s, and there is no new town until it is done', async (_, first) => {
    const t = await livedBefore();
    await t.run(restartDeadWorlds);
    for (let i = 0; i < 5; i++) await t.next();
    // What the batches ran on is gone: a deploy without their function, or one that failed.
    for (const [i, job] of t.jobs().entries()) await (i % 2 ? t.db.delete(job._id) : t.db.patch(job._id, { state: { kind: 'failed' } }));
    expect(await t.background()).toBe(0);
    const left = t.rows('clearings').length;
    expect(left).toBeGreaterThan(1);

    await t.run(first as any);
    expect(t.rows('worldStatus')).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(left);
    await t.background();
    isNew(t);
    expect(t.rows('gameEvents')).toEqual([]);
  });

  test('a batch that is run twice, or late, does no harm', async () => {
    const t = await livedBefore();
    await t.run(restartDeadWorlds);
    const first = t.jobs();
    while (t.jobs().length) {
      const [{ args }] = t.jobs();
      await t.next();
      await t.run(clearBatch, args);
    }
    isNew(t);
    for (const { args } of first) await t.run(clearBatch, args);
    isNew(t);
  });

  test('a host who starts the town again meanwhile: all is cleared that either would, and the chapter still begins', async () => {
    const t = await livedBefore();
    await t.run(restartDeadWorlds);
    await t.next();
    await t.run(startAgain, CONFIRM);
    await t.background();
    isNew(t);
    for (const table of EDITION_KEEPS.tables) expect([table, t.rows(table)]).toEqual([table, []]);
  });

  test('no rule of now runs on a town of an earlier edition, and players are told there is none yet', async () => {
    const t = await livedBefore();
    await expect(t.loaded()).rejects.toMatchObject({ data: { kind: 'engineNotRunning' } });
    for (const [fn, args] of [[look, {}], [say, { text: 'Hello?' }], [join, {}]] as const) expect(await t.refused('Tess', fn, args)).toBe('The town has not been set up yet');
    expect(await t.run(startedAgain)).toEqual({ done: false });
    // What a host runs just then goes with that town, or says that there is none.
    await t.run(queueRefresh);
    await t.run(kick);
    await t.run(restartDeadWorlds);
    await expect(t.run(kick)).rejects.toThrow('No default world found');
    await expect(t.run(queueRefresh)).rejects.toThrow('No default world');
    await t.background();
    isNew(t);
  });

  test('a world put away is no reason to clear the town, and goes with it when there is one', async () => {
    const t = await lived();
    const putAway = await t.db.insert('worldStatus', { ...t.rows('worldStatus')[0], _id: 'worldStatus:away', isDefault: false, edition: OLD });
    await t.run(restartDeadWorlds);
    expect(t.jobs()).toEqual([]);
    await t.db.patch(t.rows('worldStatus').find((w) => w._id !== putAway && w.isDefault)._id, { edition: OLD });
    await t.run(restartDeadWorlds);
    await t.background();
    isNew(t);
  });

  test('a world that server 0.18.2 saved is taken by the schema as it is, and is one of the first edition', () => {
    const { worlds, worldStatus } = schema.tables as any;
    const stored = ({ _id, _creationTime, ...doc }: any) => doc;
    expect(savedByMain.world.soil).toHaveLength(23);
    expect(accepts(worlds.validator, stored(savedByMain.world))).toBe(true);
    expect(accepts(worldStatus.validator, stored(savedByMain.worldStatus))).toBe(true);
    expect(isOldEdition(stored(savedByMain.worldStatus))).toBe(TOWN_EDITION > 1);
  });
});

test('init asked for no built-in characters reads none of the engine\'s inputs, however many there are (town-v4u.14)', async () => {
  const t = await deployment();
  await t.run(init, { numAgents: 0 });
  let read = 0;
  const { query } = t.db;
  (t.db as any).query = (table: string) => (table === 'inputs' && read++, query(table));
  await t.run(init, { numAgents: 0 });
  expect(read).toBe(0);
  // Asked for some, it still looks whether any are on their way, and makes them once.
  await t.run(init, { numAgents: 2 });
  expect([read > 0, t.rows('inputs').filter((i) => i.name === 'createAgent').length]).toEqual([true, 2]);
  await t.run(init, { numAgents: 2 });
  expect(t.rows('inputs').filter((i) => i.name === 'createAgent').length).toBe(2);
});
