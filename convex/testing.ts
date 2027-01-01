import { Id, TableNames } from './_generated/dataModel';
import { internal } from './_generated/api';
import {
  DatabaseReader,
  MutationCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from './_generated/server';
import { v } from 'convex/values';
import schema from './schema';
import { kickEngine, startEngine, stopEngine } from './aiTown/main';
import { insertInput } from './aiTown/insertInput';
import { fetchEmbedding } from './util/llm';
import { chatCompletion } from './util/llm';
import { startConversationMessage } from './agent/conversation';
import { GameId } from './aiTown/ids';
import { COOKED_FISH, RAW_FISH, STACK_KINDS, WOOD, isOneThing, isStackKind, spills, stackLimit } from './aiTown/stacks';
import { CONTAINERS, capacityOf } from './aiTown/containers';
import { BUYERS, STAND } from './aiTown/buyers';
import { BOARD, BOOKSHELF } from './aiTown/board';
import { CHEST, storeHolds } from './aiTown/stores';
import { groundProblem } from './aiTown/farming';
import { CROPS, soilStateValidator } from './aiTown/soil';
import { groundOf, inMainArea } from './aiTown/mapRefresh';
import { rowsNow } from './aiTown/asOf';
import { BUILDS } from './aiTown/builds';
import { whyNotThere } from './aiTown/ground';
import { loadMap, statesIn } from './aiTown/loadMap';
import { isRunDown, woodWanted } from './aiTown/publicHouse';
import { placedId, unpack } from './aiTown/placed';
import { loadPlaced, loadSoil } from './aiTown/rows';
import { FISHING_SPOT } from './aiTown/reach';
import { isFurniture } from './aiTown/furniture';
import { isTree } from './aiTown/trees';
import { waterEdge } from './aiTown/water';
import { WORN_OUT } from './aiTown/wear';
import { areaAt } from './aiTown/areas';
import { outCold } from './aiTown/rest';
import { cantGive } from './aiTown/mood';
import { WORK_KINDS, isWork } from './aiTown/works';
import { timeOfDay } from './aiTown/clock';
import { EVERY_DAYS } from './aiTown/merchant';
import { CHAPTER_DAYS, USUAL_SCORE, dayOf, loadChapter, scoreValidator } from './aiTown/chapter';
import { HOST_KEEPS, isOldEdition } from './aiTown/edition';
import { humansOf, startTownAgain } from './startAgain';
import { deleteBatch } from './util/deleteBatch';
import { validatePlayerName } from './util/playerToken';

// Clear all of the tables except for the embeddings cache.
const excludedTables: Array<TableNames> = ['embeddingsCache'];

export const wipeAllTables = internalMutation({
  handler: async (ctx) => {
    for (const tableName of Object.keys(schema.tables)) {
      if (excludedTables.includes(tableName as TableNames)) {
        continue;
      }
      await ctx.scheduler.runAfter(0, internal.testing.deletePage, { tableName });
    }
  },
});

// Deletes a table, a batch at a time.
export const deletePage = internalMutation({
  args: { tableName: v.string(), from: v.optional(v.number()) },
  handler: async (ctx, { tableName, from }) => {
    const last = await deleteBatch(ctx.db, tableName as TableNames, { from });
    if (last !== undefined) await ctx.scheduler.runAfter(0, internal.testing.deletePage, { tableName, from: last });
  },
});

export const kick = internalMutation({
  handler: async (ctx) => {
    const { worldStatus } = await getDefaultWorld(ctx.db);
    await kickEngine(ctx, worldStatus.worldId);
  },
});

export const stopAllowed = internalQuery({
  handler: async () => {
    return !process.env.STOP_NOT_ALLOWED;
  },
});

export const stop = internalMutation({
  handler: async (ctx) => {
    if (process.env.STOP_NOT_ALLOWED) throw new Error('Stop not allowed');
    const { worldStatus, engine } = await getDefaultWorld(ctx.db);
    if (worldStatus.status === 'inactive' || worldStatus.status === 'stoppedByDeveloper') {
      if (engine.running) {
        throw new Error(`Engine ${engine._id} isn't stopped?`);
      }
      console.debug(`World ${worldStatus.worldId} is already inactive`);
      return;
    }
    console.log(`Stopping engine ${engine._id}...`);
    await ctx.db.patch(worldStatus._id, { status: 'stoppedByDeveloper' });
    await stopEngine(ctx, worldStatus.worldId);
  },
});

export const resume = internalMutation({
  handler: async (ctx) => {
    const { worldStatus, engine } = await getDefaultWorld(ctx.db);
    if (worldStatus.status === 'running') {
      if (!engine.running) {
        throw new Error(`Engine ${engine._id} isn't running?`);
      }
      console.debug(`World ${worldStatus.worldId} is already running`);
      return;
    }
    console.log(
      `Resuming engine ${engine._id} for world ${worldStatus.worldId} (state: ${worldStatus.status})...`,
    );
    await ctx.db.patch(worldStatus._id, { status: 'running' });
    await startEngine(ctx, worldStatus.worldId);
  },
});

export const archive = internalMutation({
  handler: async (ctx) => {
    const { worldStatus, engine } = await getDefaultWorld(ctx.db);
    if (engine.running) {
      throw new Error(`Engine ${engine._id} is still running!`);
    }
    console.log(`Archiving world ${worldStatus.worldId}...`);
    await ctx.db.patch(worldStatus._id, { isDefault: false });
  },
});

async function getDefaultWorld(db: DatabaseReader) {
  const worldStatus = await db
    .query('worldStatus')
    .filter((q) => q.eq(q.field('isDefault'), true))
    .first();
  if (!worldStatus) {
    throw new Error(
      'No default world found. Initialize one with `npx convex run init` (or `npm run predev`).',
    );
  }
  const engine = await db.get(worldStatus.engineId);
  if (!engine) {
    throw new Error(`Engine ${worldStatus.engineId} not found`);
  }
  return { worldStatus, engine };
}

export const debugCreatePlayers = internalMutation({
  args: {
    numPlayers: v.number(),
  },
  handler: async (ctx, args) => {
    const { worldStatus } = await getDefaultWorld(ctx.db);
    for (let i = 0; i < args.numPlayers; i++) {
      const inputId = await insertInput(ctx, worldStatus.worldId, 'join', {
        name: `Robot${i}`,
        description: `This player is a robot.`,
        character: `f${1 + (i % 8)}`,
      });
    }
  },
});

export const randomPositions = internalMutation({
  handler: async (ctx) => {
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const map = await ctx.db
      .query('maps')
      .withIndex('worldId', (q) => q.eq('worldId', worldStatus.worldId))
      .unique();
    if (!map) {
      throw new Error(`No map for world ${worldStatus.worldId}`);
    }
    const world = await ctx.db.get(worldStatus.worldId);
    if (!world) {
      throw new Error(`No world for world ${worldStatus.worldId}`);
    }
    for (const player of world.players) {
      await insertInput(ctx, world._id, 'moveTo', {
        playerId: player.id,
        destination: {
          x: 1 + Math.floor(Math.random() * ((map.townWidth ?? map.width) - 2)),
          y: 1 + Math.floor(Math.random() * (map.height - 2)),
        },
      });
    }
  },
});

export const testEmbedding = internalAction({
  args: { input: v.string() },
  handler: async (_ctx, args) => {
    return await fetchEmbedding(args.input);
  },
});

export const testCompletion = internalAction({
  args: {},
  handler: async (ctx, args) => {
    return await chatCompletion({
      messages: [
        { content: 'You are helpful', role: 'system' },
        { content: 'Where is pizza?', role: 'user' },
      ],
    });
  },
});

export const testConvo = internalAction({
  args: {},
  handler: async (ctx, args) => {
    const a: any = (await startConversationMessage(
      ctx,
      'm1707m46wmefpejw1k50rqz7856qw3ew' as Id<'worlds'>,
      'c:115' as GameId<'conversations'>,
      'p:0' as GameId<'players'>,
      'p:6' as GameId<'players'>,
    )) as any;
    return await a.readAll();
  },
});

// Development only: set a CLI player's social meter (town-a4x.1), as setHunger.
export const setSocial = internalMutation({
  args: { name: v.string(), value: v.number() },
  handler: async (ctx, args) => {
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const descriptions = await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', worldStatus.worldId))
      .collect();
    const world = await ctx.db.get(worldStatus.worldId);
    const player = world?.players.find(
      (p) => p.human && descriptions.some((d) => d.playerId === p.id && d.name === args.name),
    );
    if (!player) {
      throw new Error(`No player named ${args.name} in the town`);
    }
    await insertInput(ctx, worldStatus.worldId, 'setSocial', { playerId: player.id, value: args.value });
  },
});

// Development only: set a CLI player's hunger meter (town-3xm.1), to see hunger without waiting
// half an hour. 0 is starving, and nothing more. Players can't reach it (internal).
export const setHunger = internalMutation({
  args: { name: v.string(), value: v.number() },
  handler: async (ctx, args) => {
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const descriptions = await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', worldStatus.worldId))
      .collect();
    const world = await ctx.db.get(worldStatus.worldId);
    const player = world?.players.find(
      (p) => p.human && descriptions.some((d) => d.playerId === p.id && d.name === args.name),
    );
    if (!player) {
      throw new Error(`No player named ${args.name} in the town`);
    }
    await insertInput(ctx, worldStatus.worldId, 'setHunger', { playerId: player.id, value: args.value });
  },
});

// For tests and playtests: set a CLI player's coins (town-3fb.2), while they are in the town:
// `npx convex run testing:setCoins '{"name":"Sam","coins":12}'`.
export const setCoins = internalMutation({
  args: { name: v.string(), coins: v.number() },
  handler: async (ctx, { name, coins }) => {
    if (!Number.isInteger(coins) || coins < 0) {
      throw new Error('Coins are a whole number, 0 or more');
    }
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const descriptions = await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', worldStatus.worldId))
      .collect();
    const world = await ctx.db.get(worldStatus.worldId);
    const player = world?.players.find(
      (p) => p.human && descriptions.some((d) => d.playerId === p.id && d.name === name),
    );
    if (!player) {
      throw new Error(`No player named ${name} in the town`);
    }
    await insertInput(ctx, worldStatus.worldId, 'setCoins', { playerId: player.id, coins });
  },
});

// For tests and playtests: as if a CLI player in the town had finished so many more minutes of a kind of work today (WORKS, aiTown/works.ts), which
// counts towards their trade (town-3fb.21), settled as morning comes: `npx convex run testing:addWork '{"name":"Sam","work":"tilling","minutes":30}'`.
export const addWork = internalMutation({
  args: { name: v.string(), work: v.string(), minutes: v.number() },
  handler: async (ctx, { name, work, minutes }) => {
    if (!isWork(work)) throw new Error(`No such work: ${work}. One of: ${WORK_KINDS.join(', ')}`);
    if (!(minutes > 0)) throw new Error('Minutes are a number above 0');
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const { worldId } = worldStatus;
    const named = await ctx.db.query('playerDescriptions').withIndex('worldId', (q) => q.eq('worldId', worldId)).collect();
    const playerId = (await ctx.db.get(worldId))?.players.find((p) => p.human && named.some((d) => d.playerId === p.id && d.name === name))?.id;
    if (!playerId) throw new Error(`No player named ${name} in the town`);
    await insertInput(ctx, worldId, 'addWork', { playerId, work, minutes });
  },
});

// For tests and playtests: how many of a kind the town has bought today (town-3fb.3), in place of what
// it has: `npx convex run testing:setBought '{"kind":"bread","count":10}'`. `buyer`: the stand, unless
// another is named (BUYERS in aiTown/buyers.ts).
export const setBought = internalMutation({
  args: { kind: v.string(), count: v.number(), buyer: v.optional(v.string()) },
  handler: async (ctx, { kind, count, buyer = STAND }) => {
    const buys = BUYERS[buyer]?.buys;
    if (!buys) {
      throw new Error(`No such buyer: ${buyer}. Buyers: ${Object.keys(BUYERS).join(', ')}`);
    }
    if (!buys[kind]) {
      throw new Error(`A ${buyer} does not buy ${kind}. It buys: ${Object.keys(buys).join(', ')}`);
    }
    if (!Number.isInteger(count) || count < 0 || count > buys[kind].limit) {
      throw new Error(`A ${buyer} buys 0 to ${buys[kind].limit} ${kind} a day`);
    }
    const { worldStatus } = await getDefaultWorld(ctx.db);
    await insertInput(ctx, worldStatus.worldId, 'setBought', { buyer, kind, count });
  },
});

// For tests and trials on a map without one: a stand, a chest or a board on one tile out in the town, or
// moved there: `npx convex run testing:placeStand '{"x":30,"y":20}'`, `testing:placeChest`,
// `testing:placeBoard`. The town map has its own of each (town-3fb.9), and there this refuses.
// It blocks its tile. The page draws a chest put there this way; of a stand or a board only the top, and
// only while someone is behind it. The next `map:refresh` takes it away.
type Tile = { x: number; y: number };
async function mapForTrial(ctx: MutationCtx, kind: string) {
  const trial = `${kind}:trial`;
  const { worldStatus } = await getDefaultWorld(ctx.db);
  const { worldId } = worldStatus;
  const doc = await ctx.db
    .query('maps')
    .withIndex('worldId', (q) => q.eq('worldId', worldId))
    .unique();
  if (!doc) {
    throw new Error('The world has no map');
  }
  const { _id, _creationTime, worldId: _worldId, ...map } = doc;
  const others = (map.things ?? []).filter((t) => t.id !== trial);
  if (others.some((t) => t.kind === kind)) {
    throw new Error(`The map has a ${kind} of its own`);
  }
  // Not where players have put something up.
  const now = (await mapOf(ctx.db, worldId))!;
  const isOpen = ({ x, y }: Tile) => [x, y].every(Number.isInteger) && groundOf(now, undefined)(x, y) && inMainArea(now, { x, y });
  return { trial, worldId, map, others, isOpen };
}
async function placeOnTile(ctx: MutationCtx, kind: string, { x, y }: Tile) {
  const { trial, worldId, map, others, isOpen } = await mapForTrial(ctx, kind);
  if (!isOpen({ x, y })) {
    throw new Error(`A ${kind} can't be put on (${x}, ${y}): it is no open ground in the town`);
  }
  const objectTiles = structuredClone(map.objectTiles);
  // Where it stood was open ground.
  const [was] = map.things?.find((t) => t.id === trial)?.cells ?? [];
  if (was) objectTiles[0][was[0]][was[1]] = -1;
  objectTiles[0][x][y] = 0;
  const things = [...others, { id: trial, kind, cells: [[x, y]] }];
  await insertInput(ctx, worldId, 'refreshMap', { map: { ...map, objectTiles, things } });
}
const onTile = { x: v.number(), y: v.number() };
export const placeStand = internalMutation({ args: onTile, handler: (ctx, args) => placeOnTile(ctx, STAND, args) });
export const placeBoard = internalMutation({ args: onTile, handler: (ctx, args) => placeOnTile(ctx, BOARD, args) });
export const placeChest = internalMutation({ args: onTile, handler: (ctx, args) => placeOnTile(ctx, CHEST, args) });
/** The bookshelf (town-0jt.2): one tile, as the others. */
export const placeBookshelf = internalMutation({ args: onTile, handler: (ctx, args) => placeOnTile(ctx, BOOKSHELF, args) });

/** The map as it is now, with what players have put up on it. */
async function mapOf(db: DatabaseReader, worldId: Id<'worlds'>) {
  const world = await db.get(worldId);
  return world && loadMap(db, world);
}

// For tests and playtests (town-beo): something that players build stands on open grass from now on, by the rule that holds for
// theirs: `npx convex run testing:place '{"kind":"smithy","x":30,"y":20,"name":"Sam"}'`; (x, y) is its top left cell. `name`: the
// character whose it is, in the town or not; a fire pit is nobody's. `site`: it is only being built there. `gone`: what
// is there is taken down. A `map:refresh` leaves it.
export const place = internalMutation({
  args: { kind: v.string(), ...onTile, name: v.optional(v.string()), site: v.optional(v.boolean()), gone: v.optional(v.boolean()) },
  handler: async (ctx, { name, ...placed }) => {
    const { kind, x, y, gone } = placed;
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const { worldId } = worldStatus;
    const character = name === undefined ? undefined : (await ctx.db.query('characters').collect()).find((c) => c.name === name);
    if (name !== undefined && !character) {
      throw new Error(`No character named ${name}`);
    }
    const world = await ctx.db.get(worldId);
    const map = await mapOf(ctx.db, worldId);
    if (!world || !map) {
      throw new Error('The world has no map');
    }
    if (gone) {
      if (!map.things?.some((t) => t.id === placedId(kind, x, y))) throw new Error(`There is no ${kind} with its corner on (${x}, ${y})`);
    } else {
      const { soil } = rowsNow({ soil: await loadSoil(ctx.db, world) }, world.clock);
      const whyNot = whyNotThere({ kind, x, y, owned: !!character }, { map, soil }, unpack(await loadPlaced(ctx.db, world)).placed);
      if (whyNot) throw new Error(whyNot);
    }
    await insertInput(ctx, worldId, 'setPlaced', { ...placed, ...(character && BUILDS[kind]?.owned ? { owner: { character: character._id, name: character.name } } : {}) });
  },
});

// For tests and trials on a map without one: a fishing spot (town-8lk.1), or moved there:
// `npx convex run testing:placeFishingSpot '{"x":30,"y":20}'`. It is two tiles of open ground, each next to open
// water: the one named and one beside it. It blocks nothing. The next `map:refresh` takes it away.
export const placeFishingSpot = internalMutation({
  args: onTile,
  handler: async (ctx, { x, y }) => {
    const { trial, worldId, map, others, isOpen } = await mapForTrial(ctx, FISHING_SPOT);
    const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    // Water on one of its four sides, as on the generated map (tools/map/generate.mjs): one faces it.
    const isBank = (cell: Tile) => isOpen(cell) && SIDES.some(([dx, dy]) => waterEdge(map).some((e) => e.x === cell.x + dx && e.y === cell.y + dy));
    if (!isBank({ x, y })) {
      throw new Error(`A ${FISHING_SPOT} can't be put on (${x}, ${y}): it is no open ground in the town next to open water`);
    }
    const beside = SIDES.map(([dx, dy]) => ({ x: x + dx, y: y + dy })).find(isBank);
    if (!beside) {
      throw new Error(`A ${FISHING_SPOT} can't be put on (${x}, ${y}): it needs a second tile like it beside it`);
    }
    const things = [...others, { id: trial, kind: FISHING_SPOT, cells: [[x, y], [beside.x, beside.y]] }];
    await insertInput(ctx, worldId, 'refreshMap', { map: { ...map, things } });
  },
});

// For tests and playtests (town-8lk.2): fell a tree, named by any cell it stands on, or have it stand again:
// `npx convex run testing:setTree '{"x":30,"y":20,"felled":true,"wood":10}'`. `wood`: what it leaves where it stood,
// none if not given. A tree that is so already stays as it is.
export const setTree = internalMutation({
  args: { x: v.number(), y: v.number(), felled: v.boolean(), wood: v.optional(v.number()) },
  handler: async (ctx, { x, y, felled, wood }) => {
    const most = stackLimit(WOOD);
    if (wood !== undefined && !(felled && Number.isInteger(wood) && wood >= 0 && wood <= most)) {
      throw new Error(`A tree that is felled leaves 0 to ${most} wood`);
    }
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const { worldId } = worldStatus;
    const map = await ctx.db
      .query('maps')
      .withIndex('worldId', (q) => q.eq('worldId', worldId))
      .unique();
    const tree = map?.things?.find((t) => isTree(t) && t.cells.some(([cx, cy]) => cx === x && cy === y));
    if (!tree) {
      throw new Error(`No tree stands on (${x}, ${y})`);
    }
    await insertInput(ctx, worldId, 'setTree', { thingId: tree.id, felled, ...(wood === undefined ? {} : { wood }) });
  },
});

// For tests and playtests: what a character has in their store (town-3fb.4), in the town or not:
// `npx convex run testing:setStore '{"name":"Sam","wheat":40,"bread":2}'`. Kinds not named stay as they
// are; 0 takes them out. `age`: that of the bread and the fish, in ms of game time (stacks.ts).
export const setStore = internalMutation({
  args: { name: v.string(), wheat: v.optional(v.number()), flour: v.optional(v.number()), bread: v.optional(v.number()), rawFish: v.optional(v.number()), cookedFish: v.optional(v.number()), wood: v.optional(v.number()), age: v.optional(v.number()) },
  handler: async (ctx, { name, age, rawFish, cookedFish, ...others }) => {
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const character = (await ctx.db.query('characters').collect()).find((c) => c.name === name);
    if (!character) {
      throw new Error(`No character named ${name}`);
    }
    const counts = { ...others, ...(rawFish === undefined ? {} : { [RAW_FISH]: rawFish }), ...(cookedFish === undefined ? {} : { [COOKED_FISH]: cookedFish }) };
    for (const [kind, count] of Object.entries(counts)) {
      const most = storeHolds(CHEST, kind);
      if (!Number.isInteger(count) || count < 0 || count > most) {
        throw new Error(`A store holds 0 to ${most} ${kind}`);
      }
      const old = STACK_KINDS[kind].keepsMs !== undefined && count > 0 && age ? { age } : {};
      await insertInput(ctx, worldStatus.worldId, 'setStore', { store: CHEST, character: character._id, kind, count, ...old });
    }
  },
});

// Development only: set a CLI player's energy (town-4rn.2), as setHunger. 0 makes them fall
// asleep where they stand at the next tick.
export const setEnergy = internalMutation({
  args: { name: v.string(), value: v.number() },
  handler: async (ctx, args) => {
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const descriptions = await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', worldStatus.worldId))
      .collect();
    const world = await ctx.db.get(worldStatus.worldId);
    const player = world?.players.find(
      (p) => p.human && descriptions.some((d) => d.playerId === p.id && d.name === args.name),
    );
    if (!player) {
      throw new Error(`No player named ${args.name} in the town`);
    }
    await insertInput(ctx, worldStatus.worldId, 'setEnergy', { playerId: player.id, value: args.value });
  },
});

// Development only: give a CLI player a condition (aiTown/body.ts), at a severity from 0 (none) to 100: `npx convex run testing:setCondition
// '{"name":"Sam","kind":"hypothermia","severity":60}'`; of frostbite, `where` too, `hands` or `feet`. Minor from 0, moderate from 30, severe from 60, extreme
// from 85, and at 100 hypothermia, starvation, wasting and scurvy kill. It goes on from there as the cold and their hunger have it. Exhaustion, wasting, scurvy
// and a bad stomach are only there in a chapter with nutrition (aiTown/nutrients.ts), and go on rising from there until they eat what they lack.
export const setCondition = internalMutation({
  args: { name: v.string(), kind: v.string(), severity: v.number(), where: v.optional(v.union(v.literal('hands'), v.literal('feet'))) },
  handler: async (ctx, args) => {
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const descriptions = await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', worldStatus.worldId))
      .collect();
    const world = await ctx.db.get(worldStatus.worldId);
    const player = world?.players.find(
      (p) => p.human && descriptions.some((d) => d.playerId === p.id && d.name === args.name),
    );
    if (!player) {
      throw new Error(`No player named ${args.name} in the town`);
    }
    if (!player.body) {
      throw new Error(`${args.name}'s CLI doesn't know about health`);
    }
    await insertInput(ctx, worldStatus.worldId, 'setCondition', { playerId: player.id, condition: args.kind, severity: args.severity, ...(args.where ? { where: args.where } : {}) });
  },
});

// Development only: set how warm a CLI player is (aiTown/cold.ts), as setHunger, while a hard winter is on: `npx convex run
// testing:setWarmth '{"name":"Sam","value":30}'`. Cold at 50 or below, freezing at 25 or below.
export const setWarmth = internalMutation({
  args: { name: v.string(), value: v.number() },
  handler: async (ctx, args) => {
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const descriptions = await ctx.db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', worldStatus.worldId))
      .collect();
    const world = await ctx.db.get(worldStatus.worldId);
    const player = world?.players.find(
      (p) => p.human && descriptions.some((d) => d.playerId === p.id && d.name === args.name),
    );
    if (!player) {
      throw new Error(`No player named ${args.name} in the town`);
    }
    if (!player.body) {
      throw new Error(`${args.name}'s CLI doesn't know about health`);
    }
    await insertInput(ctx, worldStatus.worldId, 'setWarmth', { playerId: player.id, value: args.value });
  },
});

// The player of this name whose CLI knows about mood, for the two tools below.
async function playerWithMood(ctx: MutationCtx, name: string) {
  const { worldStatus } = await getDefaultWorld(ctx.db);
  const { worldId } = worldStatus;
  const descriptions = await ctx.db
    .query('playerDescriptions')
    .withIndex('worldId', (q) => q.eq('worldId', worldId))
    .collect();
  const world = await ctx.db.get(worldId);
  const player = world?.players.find(
    (p) => p.human && descriptions.some((d) => d.playerId === p.id && d.name === name),
  );
  if (!player) {
    throw new Error(`No player named ${name} in the town`);
  }
  if (!player.mood) {
    throw new Error(`${name} has no mood: their CLI is older than it`);
  }
  return { worldId, playerId: player.id };
}

// Development only: give a CLI player a feeling (town-eno.2), or start its time afresh:
// `npx convex run testing:setFeeling '{"name":"Sam","kind":"sleptOnGround"}'`. `left`: the game time
// it has left in ms, instead of its own (FEELINGS in aiTown/mood.ts, which has the kinds). One held
// under a condition can't be given: set the need it comes from (setHunger, setSocial).
export const setFeeling = internalMutation({
  args: { name: v.string(), kind: v.string(), left: v.optional(v.number()) },
  handler: async (ctx, { name, kind, left }) => {
    const problem = cantGive(kind);
    if (problem) {
      throw new Error(problem);
    }
    if (left !== undefined && !(left > 0)) {
      throw new Error('The time left is more than 0 ms');
    }
    const { worldId, playerId } = await playerWithMood(ctx, name);
    await insertInput(ctx, worldId, 'setFeeling', { playerId, kind, ...(left !== undefined ? { left } : {}) });
  },
});

// Development only: take away a CLI player's feelings (town-eno.2). One held under a condition
// comes back at once while it holds.
export const clearFeelings = internalMutation({
  args: { name: v.string() },
  handler: async (ctx, { name }) => {
    const { worldId, playerId } = await playerWithMood(ctx, name);
    await insertInput(ctx, worldId, 'clearFeelings', { playerId });
  },
});

// Development only: what a CLI player is used to (town-eno.20), from 0: the zero point of their mood is half of it.
// `npx convex run testing:setStandard '{"name":"Sam","standard":54,"settled":true}'`. `settled`: their mood is at once where
// their feelings and this take it, and not on its way there.
export const setStandard = internalMutation({
  args: { name: v.string(), standard: v.optional(v.number()), settled: v.optional(v.boolean()) },
  handler: async (ctx, { name, standard, settled }) => {
    if (standard !== undefined && !(standard >= 0 && standard <= 200)) throw new Error('A standard is from 0 to 200');
    const { worldId, playerId } = await playerWithMood(ctx, name);
    await insertInput(ctx, worldId, 'setStandard', { playerId, ...(standard === undefined ? {} : { standard }), ...(settled ? { settled } : {}) });
  },
});

// For tests and playtests (town-ryd.1): put a stack on a tile, or in a CLI player's arms, in place
// of what is there: `npx convex run testing:placeStack '{"kind":"wheat","count":12,"x":30,"y":20}'`,
// or with "name":"Sam" for the tile. `age`, for bread (town-ryd.6) and raw fish: the share of the time it keeps
// that has gone, from 0 (just made) to just under 1 (about to spoil). `wear`, for a tool (town-p59.6): from 0 to under 100; and for furniture (town-eno.28), to 100.
export const placeStack = internalMutation({
  args: {
    kind: v.string(),
    count: v.number(),
    x: v.optional(v.number()),
    y: v.optional(v.number()),
    name: v.optional(v.string()),
    age: v.optional(v.number()),
    wear: v.optional(v.number()),
  },
  handler: async (ctx, { kind, count, x, y, name, age, wear }) => {
    if (!isStackKind(kind)) {
      throw new Error(`No such kind of stack: ${kind}. Kinds: ${Object.keys(STACK_KINDS).join(', ')}`);
    }
    if (!Number.isInteger(count) || count < 1 || count > stackLimit(kind)) {
      throw new Error(`A stack of ${kind} is 1 to ${stackLimit(kind)}`);
    }
    const { keepsMs } = STACK_KINDS[kind];
    if (age !== undefined && (keepsMs === undefined || !(age >= 0 && age < 1))) {
      throw new Error(keepsMs === undefined ? `${kind} never spoils, so it has no age` : 'An age is from 0 to just under 1');
    }
    if (wear !== undefined && !(isOneThing(kind) && wear >= 0 && (wear < WORN_OUT || (wear === WORN_OUT && isFurniture(kind))))) {
      throw new Error(isOneThing(kind) ? `Wear is from 0 to just under ${WORN_OUT}, or of furniture to that` : `${kind} never wears`);
    }
    const stack = { kind, count, ...(age ? { age: age * keepsMs! } : {}), ...(wear ? { wear } : {}) };
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const { worldId } = worldStatus;
    if (name !== undefined) {
      const descriptions = await ctx.db
        .query('playerDescriptions')
        .withIndex('worldId', (q) => q.eq('worldId', worldId))
        .collect();
      const world = await ctx.db.get(worldId);
      const player = world?.players.find(
        (p) => p.human && descriptions.some((d) => d.playerId === p.id && d.name === name),
      );
      if (!player) {
        throw new Error(`No player named ${name} in the town`);
      }
      if (outCold(player)) {
        throw new Error(`${name} is ${outCold(player)} and can't carry`);
      }
      await insertInput(ctx, worldId, 'placeStack', { ...stack, to: { playerId: player.id } });
      return;
    }
    if (x === undefined || y === undefined) {
      throw new Error('Give a tile (x and y) or a player (name)');
    }
    if (spills(kind)) {
      throw new Error(`${kind} can't lie on the ground: give a player (name)`);
    }
    const map = await mapOf(ctx.db, worldId);
    const onGrid = Number.isInteger(x) && Number.isInteger(y);
    if (!map || !onGrid || !groundOf(map, areaAt(map.areas, { x, y })?.id)(x, y)) {
      throw new Error(`Nothing can lie on (${x}, ${y})`);
    }
    await insertInput(ctx, worldId, 'placeStack', { ...stack, to: { x, y } });
  },
});

// For tests and playtests (town-ryd.4, town-ryd.6): how much a barrel or an oven holds, in place of
// what is in it: `npx convex run testing:setContents '{"id":"oven:bakery:1","flour":10,"water":10}'`.
// What is not given stays as it is; 0 empties it. `wood` is the logs in a fire, none of them burnt down (town-8lk.3):
// `npx convex run testing:setContents '{"id":"fire-pit:1","wood":3}'`. `goods`: any other kind that something is made of there
// (town-eno.9): `npx convex run testing:setContents '{"id":"fire-pit:1","goods":[{"kind":"pumpkin","count":2}]}'`.
export const setContents = internalMutation({
  args: { id: v.string(), water: v.optional(v.number()), flour: v.optional(v.number()), wood: v.optional(v.number()), goods: v.optional(v.array(v.object({ kind: v.string(), count: v.number() }))) },
  handler: async (ctx, { id, goods, ...held }) => {
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const { worldId } = worldStatus;
    const map = await mapOf(ctx.db, worldId);
    const holders = (map?.things ?? []).filter((t) => t.kind in CONTAINERS);
    const thing = holders.find((t) => t.id === id);
    if (!thing) {
      throw new Error(`Nothing called ${id} holds anything. What does: ${holders.map((t) => t.id).join(', ')}`);
    }
    for (const [kind, count] of [...Object.entries(held), ...(goods ?? []).map((g) => [g.kind, g.count] as const)]) {
      const most = capacityOf(thing.kind, kind);
      if (count !== undefined && !(Number.isInteger(count) && count >= 0 && count <= most)) {
        throw new Error(`${id} holds ${most ? `0 to ${most}` : 'no'} ${kind}`);
      }
    }
    await insertInput(ctx, worldId, 'setContents', { thingId: id, ...held, ...(goods ? { goods } : {}) });
  },
});

// For tests and playtests (town-ryd.2, town-ryd.3): make a tile soil in a state, or grass again
// ("none"), in place of what is there: `npx convex run testing:setSoil '{"x":30,"y":20,"state":"ripe"}'`.
// With x1 and y1, every tile of the rectangle from (x, y) to (x1, y1) that can be tilled; the others
// are left as they are. `name`: the character whose soil it is, in the town or not (town-8lk.9); without it, nobody's,
// which nobody can plant or harvest. `watered`: whether what grows there was watered just now or waits for water
// (town-8lk.11); without it, a crop was, and one newly sown was not. Returns how many tiles that is.
export const setSoil = internalMutation({
  args: {
    x: v.number(),
    y: v.number(),
    x1: v.optional(v.number()),
    y1: v.optional(v.number()),
    state: soilStateValidator,
    crop: v.optional(v.string()),
    name: v.optional(v.string()),
    watered: v.optional(v.boolean()),
  },
  handler: async (ctx, { x, y, x1 = x, y1 = y, state, crop = 'wheat', name, watered }) => {
    if (!CROPS[crop]) {
      throw new Error(`No such crop: ${crop}. Crops: ${Object.keys(CROPS).join(', ')}`);
    }
    if (![x, y, x1, y1].every(Number.isInteger) || x1 < x || y1 < y) {
      throw new Error('Give whole numbers, with (x, y) the north-west corner and (x1, y1) the south-east one');
    }
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const { worldId } = worldStatus;
    const map = await mapOf(ctx.db, worldId);
    if (!map) {
      throw new Error('The world has no map');
    }
    let tiles = 0;
    for (let cx = x; cx <= x1; cx++) {
      for (let cy = y; cy <= y1; cy++) if (!groundProblem(map, cx, cy)) tiles++;
    }
    if (!tiles) {
      throw new Error(`Nothing from (${x}, ${y}) to (${x1}, ${y1}) is plain grass that can be tilled`);
    }
    const character = name === undefined ? undefined : (await ctx.db.query('characters').collect()).find((c) => c.name === name);
    if (name !== undefined && !character) {
      throw new Error(`No character named ${name}`);
    }
    await insertInput(ctx, worldId, 'setSoil', { x, y, x1, y1, state, crop, ...(watered === undefined ? {} : { watered }), ...(character ? { owner: { character: character._id, name: character.name } } : {}) });
    return { tiles };
  },
});

// For a host, once (town-4rn.12): `npx convex run testing:startDay`. Starts a new day for
// everyone: the clock moves on to the next daybreak, everyone in the town with energy is rested,
// and characters who are away lose their saved energy, so they come back with that of the time of
// day. From then on the town gets tired together as night comes; sleep keeps it so.
export const startDay = internalMutation({
  args: {},
  handler: async (ctx) => {
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const inputId = await insertInput(ctx, worldStatus.worldId, 'startDay', {});
    let away = 0;
    for (const character of await ctx.db.query('characters').collect()) {
      if (character.energy) {
        await ctx.db.patch(character._id, { energy: undefined });
        away++;
      }
    }
    return { status: 'queued' as const, inputId, savedEnergyCleared: away };
  },
});

// What CLI characters remember and know, and what they were told: their memories (playerMemory),
// how well they know each other and what is no longer news to them (salience), and their own event
// lists with who is reading them, which go together (a reader's place is an event's number).
const REMEMBERED: Array<TableNames> = [
  'playerMemories',
  'playerMemoryEmbeddings',
  'playerMemoryCues',
  'townClocks',
  'familiarity',
  'habituation',
  'playerEvents',
  'listeners', 'draughtsGames'];

// For a host, to start from scratch (town-4rn.18): `npx convex run testing:startOver
// '{"confirm":"forget everything"}'`. The town's time starts again at the first morning, no chapter, empty stores,
// and every CLI character comes back as if new: nothing remembered, no needs, coins or time in town
// saved. They keep their name, description, look and sign-in; the town's own history (gameEvents,
// conversations) and what lies on the map stay. Refused while any of them is in the town, as they would
// go on remembering. It deletes in the background: wait until `testing:startedOver` says done.
export const startOver = internalMutation({
  args: { confirm: v.literal('forget everything') },
  handler: async (ctx) => {
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const world = await ctx.db.get(worldStatus.worldId);
    const inTown = world?.players.filter((p) => p.human).length ?? 0;
    if (inTown) throw new Error(`${inTown} CLI player(s) are still in the town: have them leave first (town quit)`);
    await insertInput(ctx, worldStatus.worldId, 'startDay', { first: true });
    const characters = await ctx.db.query('characters').collect();
    for (const character of characters) {
      await ctx.db.patch(character._id, {
        hunger: undefined,
        social: undefined,
        energy: undefined,
        body: undefined,
        health: undefined,
        mood: undefined,
        coins: undefined,
        goodTime: undefined,
        practice: undefined,
        books: undefined,
        chapter: undefined,
        startedAt: Date.now(),
        timeInTown: undefined,
        visitStartedAt: undefined,
      });
    }
    for (const tableName of REMEMBERED) {
      await ctx.scheduler.runAfter(0, internal.testing.deletePage, { tableName });
    }
    return { status: 'queued' as const, characters: characters.length };
  },
});

// Whether startOver has finished: nothing remembered is left, and the town's time.
export const startedOver = internalQuery({
  args: {},
  handler: async (ctx) => {
    const left: string[] = [];
    for (const table of REMEMBERED) if (await ctx.db.query(table).first()) left.push(table);
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const world = await ctx.db.get(worldStatus.worldId);
    return { done: !left.length, left, time: timeOfDay(world?.clock) };
  },
});

// For a host, before the first chapter: `npx convex run testing:startAgain '{"confirm":"clear the town"}'`.
// A new town: the world, its history, what everyone remembers, holds and is owed are cleared. Approved emails,
// sign-ins and characters (name, look, persona) are kept, and each character comes in as a new one does. Refused
// while a CLI player is in the town, unless `withPlayers` is true: then they are out of it at once.
// The old world is gone as this answers; the rest goes in the background, and then a new world is made, with no
// built-in characters (`init` adds them). Until then the town answers that it is not set up, so that nobody comes
// in on what is still to go. `testing:startedAgain` says when it is done.
export const startAgain = internalMutation({
  args: { confirm: v.literal('clear the town'), withPlayers: v.optional(v.boolean()) },
  handler: async (ctx, { withPlayers }) => {
    const inTown = humansOf(await ctx.db.query('worlds').collect()).length;
    if (inTown && !withPlayers) {
      throw new Error(`${inTown} CLI player(s) are still in the town: have them leave first (town quit), or pass "withPlayers":true`);
    }
    return { status: 'queued' as const, ...(await startTownAgain(ctx, HOST_KEEPS)) };
  },
});

// For a host: the characters whose names are not allowed any more, and why: `npx convex run testing:namesNotAllowed`. The rule is asked
// as a character is made, so those made before it stay as they are (town-b4k). It changes nothing.
export const namesNotAllowed = internalQuery({
  args: {},
  handler: async (ctx) =>
    (await ctx.db.query('characters').collect()).flatMap(({ name, owner }) => {
      const why = validatePlayerName(name);
      return why === null ? [] : [{ name, owner, why }];
    }),
});

// Whether the town has started again, for a host or for a new edition: there is a world of this edition, which is
// made last. `since`: when it was made.
export const startedAgain = internalQuery({
  args: {},
  handler: async (ctx) => {
    const world = (await ctx.db.query('worldStatus').collect()).find((w) => w.isDefault && !isOldEdition(w));
    return world ? { done: true, since: new Date(world._creationTime).toISOString() } : { done: false };
  },
});

// Development only: move the town's clock on to the next morning, afternoon, evening or night
// (town-4rn.1): `npx convex run testing:setClock '{"phase":"night"}'`.
export const setClock = internalMutation({
  args: { phase: v.string() },
  handler: async (ctx, args) => {
    const { worldStatus } = await getDefaultWorld(ctx.db);
    await insertInput(ctx, worldStatus.worldId, 'setClock', { phase: args.phase });
  },
});

// The chapter (town-3fb.1), as last saved.
async function chapterNow(ctx: MutationCtx) {
  const { worldStatus } = await getDefaultWorld(ctx.db);
  const world = await ctx.db.get(worldStatus.worldId);
  return { worldId: worldStatus.worldId, chapter: loadChapter(world?.chapter), clock: world?.clock };
}

// For a host: starts a chapter of 168 town days, today being its day 1: `npx convex run
// testing:startChapter`. What counts in it is good days, or with '{"score":"coins"}' the coins held as it ends
// (town-3fb.17). Everyone's coins go to 0, those away included. For a whole first day, start it
// right after `testing:startDay`. Refused while one is running. With '{"winter":45}' a hard winter comes on that day of it, and the
// town is told on the morning of the merchant's first visit (day 7), for as many as are in the town then: until then nothing speaks
// of it. `announceWinter` before that announces one at once in its place, and `callOffWinter` calls it off.
export const startChapter = internalMutation({
  args: { score: v.optional(scoreValidator), winter: v.optional(v.number()) },
  handler: async (ctx, { score = USUAL_SCORE, winter }) => {
    if (winter !== undefined && (!Number.isInteger(winter) || winter <= EVERY_DAYS || winter > CHAPTER_DAYS)) throw new Error(`The winter is announced on day ${EVERY_DAYS}, and can come on day ${EVERY_DAYS + 1} to ${CHAPTER_DAYS}`);
    if (winter !== undefined && score === 'coins') throw new Error('The merchant, on whose first visit the winter is announced, does not come in a chapter won by coins: testing:announceWinter announces one');
    const { worldId, chapter, clock } = await chapterNow(ctx);
    if (chapter.state === 'running') {
      const { day, days } = dayOf(chapter, clock);
      throw new Error(`A chapter is running: day ${day} of ${days}. testing:endChapter ends it`);
    }
    await insertInput(ctx, worldId, 'startChapter', { score, ...(winter === undefined ? {} : { winter }) });
  },
});

// For a host: ends the chapter now, as the end of its last day would: `npx convex run testing:endChapter`.
export const endChapter = internalMutation({
  args: {},
  handler: async (ctx) => {
    const { worldId, chapter } = await chapterNow(ctx);
    if (chapter.state !== 'running') throw new Error('No chapter is running');
    await insertInput(ctx, worldId, 'endChapter', {});
  },
});

// For tests and playtests: the town writes up the board now, not when morning comes (town-3fb.6): `npx
// convex run testing:writeBoard`. Refused while a chapter's final standings are up.
export const writeBoard = internalMutation({
  args: {},
  handler: async (ctx) => {
    const { worldId, chapter } = await chapterNow(ctx);
    if (chapter.state === 'ended') {
      throw new Error('The final standings of the chapter stay up until another starts');
    }
    await insertInput(ctx, worldId, 'writeBoard', {});
  },
});

// For trials: makes today a day of the chapter, from 1 to 168: `npx convex run testing:setChapterDay
// '{"day":167}'`. It tells nobody anything; the next mornings (`testing:startDay`) go on from it.
export const setChapterDay = internalMutation({
  args: { day: v.number() },
  handler: async (ctx, { day }) => {
    const { worldId, chapter } = await chapterNow(ctx);
    if (chapter.state !== 'running') throw new Error('No chapter is running');
    if (!Number.isInteger(day) || day < 1 || day > chapter.days) throw new Error(`A day of the chapter is 1 to ${chapter.days}`);
    await insertInput(ctx, worldId, 'setChapterDay', { day });
  },
});

// For a host: announces a hard winter on the board, for a day of the chapter running that is still to come, and says what `people`
// will need to get through it and what the town has (aiTown/winter.ts): `npx convex run testing:announceWinter
// '{"day":45,"people":6}'`. No town has one otherwise. On that day it comes, and lasts 14 days (cold.ts). Again, with other
// numbers, it takes the place of the one before: one that is on lifts at once, and everyone in the town is told.
export const announceWinter = internalMutation({
  args: { day: v.number(), people: v.number() },
  handler: async (ctx, { day, people }) => {
    const { worldId, chapter, clock } = await chapterNow(ctx);
    if (chapter.state !== 'running') throw new Error('No chapter is running');
    const today = dayOf(chapter, clock);
    if (!Number.isInteger(day) || day <= today.day || day > today.days) throw new Error(`Today is day ${today.day}: a winter can come on day ${today.day + 1} to ${today.days}`);
    if (!Number.isInteger(people) || people < 1) throw new Error('people is how many the town is to see through it, 1 or more');
    await insertInput(ctx, worldId, 'announceWinter', { day, people });
  },
});

// For a host: the board says no more of a winter: `npx convex run testing:callOffWinter`. Of one that is still to come nobody is told
// that it was called off; one that is on is over at once, and everyone in the town is told. Who died in it stays out of the town: `letBack`.
export const callOffWinter = internalMutation({
  args: {},
  handler: async (ctx) => {
    const { worldId } = await chapterNow(ctx);
    await insertInput(ctx, worldId, 'callOffWinter', {});
  },
});

// For a host: the public house of a running town is run-down from now on, as a new town's is (publicHouse.ts): it stays open, and holds no
// heat until players have repaired it with wood: `npx convex run testing:runDownPublicHouse`. Refused while it is.
export const runDownPublicHouse = internalMutation({
  args: {},
  handler: async (ctx) => {
    const { worldStatus } = await getDefaultWorld(ctx.db);
    const states = statesIn((await ctx.db.get(worldStatus.worldId))!);
    if (isRunDown(states)) throw new Error(`The public house is run-down already: ${woodWanted(states)} wood still wanted`);
    await insertInput(ctx, worldStatus.worldId, 'runDownPublicHouse', {});
  },
});

// For a host: a character who died in a hard winter can come back into the town in this chapter: `npx convex run testing:letBack
// '{"name":"Ada"}'`. The board says all the same that they died.
export const letBack = internalMutation({
  args: { name: v.string() },
  handler: async (ctx, { name }) => {
    const character = (await ctx.db.query('characters').collect()).find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (!character?.gone) throw new Error(`${name} has not died in a winter`);
    await ctx.db.patch(character._id, { gone: undefined });
  },
});
