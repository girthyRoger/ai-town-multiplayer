// A host starts the town again (`testing:startAgain`, town-3fb): who people are is kept, and the rest is as new.
import { getFunctionName } from 'convex/server';
import { Game, saveWorld } from './aiTown/game';
import { SERVED_CONTRACTS } from './contract';
import { loadInputs } from './engine/queries';
import init from './init';
import schema from './schema';
import { STARTING_AGAIN, clearBefore, startAgain, startChapter, startedAgain } from './testing';
import { character, join, listen, look, remember, say, sell, sellOrRefuse } from './town';
import { memoryDb } from './util/memoryDb.forTests';
import { hashSecret } from './util/signIn';

const contract = SERVED_CONTRACTS[0];
const TABLES = Object.keys(schema.tables);
const KEPT = TABLES.filter((t) => STARTING_AGAIN[t as keyof typeof STARTING_AGAIN] === 'kept');
const CLEARED = TABLES.filter((t) => !KEPT.includes(t));
// Those a new world has a row in.
const MADE_ANEW = ['engines', 'maps', 'worldStatus', 'worlds'];

/** A deployment with its functions run as the backend runs them: what is scheduled waits for `background`. */
async function deployment() {
  const { db, rows } = memoryDb();
  const FUNCTIONS: Record<string, any> = { 'testing:clearBefore': clearBefore, init };
  let queue: Array<[string, object]> = [];
  const scheduler = { runAfter: async (_ms: number, fn: any, args: object) => void queue.push([getFunctionName(fn), args]) };
  const ctx: any = {
    db,
    scheduler,
    runMutation: async (ref: any, args: object) => run(getFunctionName(ref) === 'town:sellOrRefuse' ? sellOrRefuse : saveWorld, args),
    runQuery: async (_ref: unknown, args: object) => run(loadInputs, args),
  };
  const run = (fn: any, args: object = {}): any => fn._handler(ctx, args);
  /** One scheduled function, of those that are not the engine's; false: there is none. */
  const next = async () => {
    const i = queue.findIndex(([name]) => FUNCTIONS[name]);
    if (i < 0) return false;
    const [[name, args]] = queue.splice(i, 1);
    await run(FUNCTIONS[name], args);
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
  const step = async () => (await loaded()).runStep(ctx as any, (clock += 1000));
  const signUp = async (name: string, more: object = {}) => {
    const id = await db.insert('characters', { owner: `${name}@example.com`, name, ...more });
    await db.insert('sessions', { characterId: id, accessHash: await hashSecret(`tat_${name}`), accessExpires: 8.64e15, refreshHash: `refresh ${name}`, refreshExpires: 8.64e15 });
    return id;
  };
  const as = (name: string, fn: any, args: object = {}) => fn._handler(ctx, { token: `tat_${name}`, contract, ...args });
  const refused = (name: string, fn: any, args: object = {}) => as(name, fn, args).then(() => 'answered', (e: any) => e.data);
  const heard = async (name: string) => (await as(name, listen, { listener: name, follow: false })).events.map((e: any) => e.kind);
  return { db, rows, run, next, background, loaded, step, signUp, as, refused, heard };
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
  for (let i = 0; i < 200; i++) await t.db.insert('gameEvents', { worldId: world._id, at: i, kind: 'chapter', players: [], to: [], data: {} });
  for (const table of TABLES) if (!t.rows(table).length) await t.db.insert(table, { of: 'before' });
  return { ...t, tess, theo };
}

test('every table of the schema is kept or cleared, and those kept are who may play and what is not of the town', () => {
  expect(Object.keys(STARTING_AGAIN).sort()).toEqual([...TABLES].sort());
  expect(KEPT.sort()).toEqual(['accessListSync', 'approvedEmails', 'characters', 'codeAttempts', 'embeddingsCache', 'formKeys', 'hostLog', 'music', 'pairings', 'retiredRefreshTokens', 'sessions']);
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
  expect(t.rows('worlds')[0].chapter).toMatchObject({ days: 168 });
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
