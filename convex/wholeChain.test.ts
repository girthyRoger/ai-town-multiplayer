// The two long ways through the town as it is now (epics town-p59, town-beo, town-r1r), each from its first command to its last:
// from bare hands to a copper tool, and from a seed to bread that is sold. Every step is a command of the player API, in reply to
// what `look` tells, carried out by the engine; what each does on its own has its tests elsewhere, and this is that they lead to
// one another. Only this is given: nobody gets hungry or tired, trees give the same each time, and the bread's mill and bakery stand
// once the wheat is ripe, as the first way shows how a building is raised.
import { jest } from '@jest/globals';
import { TOWN_EDITION } from './aiTown/edition';
import { Game } from './aiTown/game';
import { LOTS, map, standing } from './aiTown/placedTown.forTests';
import type { Placed } from './aiTown/placed';
import { workOf } from './aiTown/crafting';
import { DAY_MS } from './aiTown/clock';
import { CROPS } from './aiTown/soil';
import { SERVED_CONTRACTS } from './contract';
import { bake, build, buy, chop, door, drop, grab, harvest, look, make, mill, mine, move, moveTo, plant, put, smelt, stock, till, water } from './town';
import { memoryDb } from './util/memoryDb.forTests';
import { hashSecret } from './util/signIn';

type Point = { x: number; y: number };
const SECOND = 1000;
const MINUTE = 60 * SECOND;

async function town(people: Record<string, Point & { coins?: number }>) {
  const { db, rows } = memoryDb();
  let now = 1_800_000_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  jest.spyOn(Math, 'random').mockReturnValue(0.5);
  const players = [];
  const characters: Record<string, string> = {};
  const idOf = (name: string) => `p:${Object.keys(people).indexOf(name) + 1}`;
  for (const [name, { x, y, coins = 0 }] of Object.entries(people)) {
    characters[name] = await db.insert('characters', { owner: 'sam@example.com', name, character: 'f1' });
    await db.insert('sessions', { characterId: characters[name], accessHash: await hashSecret(`tat_${name}`), accessExpires: 8.64e15, refreshHash: name, refreshExpires: 8.64e15 });
    players.push({ id: idOf(name), human: characters[name], lastInput: now, position: { x, y }, facing: { dx: 1, dy: 0 }, speed: 0, coins });
  }
  const engineId = await db.insert('engines', { running: true, generationNumber: 0, currentTime: now });
  const worldId = await db.insert('worlds', { nextId: 100, players, conversations: [], agents: [], clock: { time: 0 } });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: now, status: 'running', edition: TOWN_EDITION });
  await db.insert('maps', { worldId, ...map });
  /** Buildings of theirs stand from now on. */
  const stand = async (placed: Map<string, Placed>) => {
    const [{ clock }] = rows('worlds');
    for (const row of placed.values()) await db.insert('placed', { worldId, ...row, asOf: clock.time, ...(row.owner ? { owner: { name: row.owner.name, character: characters[row.owner.name] } } : {}) });
  };
  for (const name of Object.keys(people)) await db.insert('playerDescriptions', { worldId, playerId: idOf(name), name, description: '', character: 'f1' });

  /** The engine takes in what was sent, and goes on until everyone is done with what they do; and for `ms` at least. */
  const engine = async (ms = 0) => {
    const [{ processedInputNumber: last = -1 }] = rows('engines');
    const { engine: doc, gameState } = await Game.load(db as any, worldId, 0);
    const game = new Game({ ...doc, currentTime: now }, worldId, gameState);
    const all = [...game.world.players.values()];
    const rested = () => all.forEach((p) => Object.assign(p, { lastInput: now + 2 * MINUTE, hunger: { value: 100 }, energy: { value: 100 }, social: { value: 100 }, health: { value: 100 } }));
    game.beginStep(now);
    rested();
    for (const { number, name, args } of rows('inputs')) if (number > last) game.handleInput(now, name, args);
    for (let past = 0; past < Math.max(ms, 1) || all.some((p) => p.pathfinding || workOf(p)); ) {
      if (past > DAY_MS && !ms) throw new Error(`nobody gets done: ${JSON.stringify(all.map((p) => p.serialize()))}`);
      // Small steps for whoever walks, and long ones for who stands at their work.
      const step = all.some((p) => p.pathfinding) ? 50 : ms ? MINUTE : SECOND;
      past += step;
      game.tick((now += step));
      rested();
    }
    await Game.saveDiff({ db } as any, worldId, game.takeDiff());
    await db.patch(engineId, { processedInputNumber: Math.max(-1, ...rows('inputs').map((i) => i.number)), currentTime: now });
  };
  /** One of them, by their commands: each is carried out to its end before the next. */
  const as = (name: string) => {
    const call = (fn: any, args: object = {}) =>
      fn._handler({ db }, { token: `tat_${name}`, contract: SERVED_CONTRACTS[0], ...args }).catch((e: any) => {
        throw new Error(`${name}: ${JSON.stringify(e.data ?? e.message)} (${JSON.stringify(args)})`);
      });
    const act = async (fn: any, args: object = {}) => {
      const reply = await call(fn, args);
      await engine();
      return reply;
    };
    const seen = () => call(look);
    const thing = async (kind: string) => (await seen()).things.find((t: any) => t.kind === kind);
    /** Walks to what is in view, or to a cell. */
    const to = (target: string | Point) => (typeof target === 'string' ? act(moveTo, { target }) : act(move, target));
    /** Into a building in view; null: out of the one they are in. */
    const into = async (building: string | null) => {
      await to(building ?? 'door');
      if (building) await to('door');
      await act(door);
      expect(!!(await seen()).me.inside).toBe(!!building);
    };
    /** At least so much wood into their arms, out of the trees in view. */
    const fetchWood = async (count: number) => {
      const has = async () => (await seen()).me.carrying?.count ?? 0;
      while ((await has()) < count) {
        if (!(await thing('wood'))) {
          await to('tree');
          await act(chop);
        }
        await to('wood');
        await act(grab, { kind: 'wood' });
      }
    };
    return { act, seen, thing, to, into, fetchWood };
  };
  return { as, engine, stand };
}

/** The cells of all of a kind on the map, nearest first. */
const cellsOf = (kind: string, { x, y }: Point): Point[] =>
  map.things!.filter((t) => t.kind === kind).flatMap((t) => t.cells.map(([cx, cy]) => ({ x: cx, y: cy }))).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));

afterEach(() => void jest.restoreAllMocks());

test('from bare hands to a copper axe: wood, a workbench, a pickaxe and a mallet, a smithy, ore, copper, and nails besides', async () => {
  const [lot] = LOTS;
  const home = { x: lot.x + 1, y: lot.y + 9 };
  const { act, seen, thing, to, into, fetchWood } = (await town({ Bram: home })).as('Bram');

  await fetchWood(10);
  await to(home);
  await act(build, { kind: 'workbench' });
  await fetchWood(4);
  await to('workbench');
  for (const what of ['wooden pickaxe', 'mallet']) await act(make, { what });
  expect((await seen()).me.belt.map((tool: any) => tool.kind)).toEqual(['wooden pickaxe', 'mallet']);

  // By what is offered at the site: to build while there is something to work in, and else it wants more.
  await act(build, { kind: 'smithy', ...lot, confirm: true });
  for (let site = await thing('building site'); site; site = await thing('building site')) {
    if (site.actions.includes('build')) await act(build);
    else {
      await fetchWood(15);
      await to('building site');
      await act(put);
    }
  }
  expect((await thing('smithy')).text).toMatch(/^Your smithy\./);

  const [rock] = cellsOf('copper rock', lot);
  await to({ x: rock.x, y: rock.y - 1 });
  await act(mine);
  await to('copper ore');
  await act(grab, { kind: 'copper ore' });
  await to(home);
  await into('smithy');
  await to('furnace');
  await act(put);
  await into(null);
  // A log for each ore, and those left over for the axe's handle.
  await fetchWood(5);
  await into('smithy');
  await to('furnace');
  await act(put, { kind: 'furnace', count: 4 });
  await act(put, { kind: 'anvil' });
  await act(smelt, { count: 4 });
  expect((await seen()).me.carrying).toMatchObject({ kind: 'copper', count: 4 });
  await act(put);
  await act(make, { what: 'nails' });
  expect((await seen()).me.carrying).toMatchObject({ kind: 'nails', count: 5 });
  await act(drop);
  await act(make, { what: 'copper axe' });
  // The belt is full, so it is in their arms.
  expect((await seen()).me.carrying).toMatchObject({ kind: 'copper axe', count: 1 });
}, 240_000);

test('from a seed to bread that somebody buys at the counter while its baker is away', async () => {
  const [bakery, , , windmill] = LOTS;
  const field = { x: bakery.x + 1, y: bakery.y + 8 };
  const t = await town({ Bram: field, Rosa: { x: bakery.x + 1, y: bakery.y + 7, coins: 10 } });
  const [bram, rosa] = [t.as('Bram'), t.as('Rosa')];
  const { act, seen, to, into, fetchWood } = bram;

  await act(till, { count: 3 });
  await act(plant, { crop: 'wheat' });
  for (let day = 0; day < CROPS.wheat.ripensMs / DAY_MS; day++) {
    await to('water');
    await act(grab, { kind: 'water' });
    await to(field);
    await act(water);
    await t.engine(DAY_MS);
  }
  await act(drop);
  await act(harvest);
  const { kind, count } = (await seen()).me.carrying;
  expect([kind, count > 1]).toEqual(['wheat', true]);

  await t.stand(standing({ kind: 'bakery', ...bakery }, { kind: 'mill', ...windmill }));
  await to({ x: windmill.x + 2, y: windmill.y + 8 });
  await into('mill');
  await to('millstone');
  await act(mill);
  expect((await seen()).me.carrying).toMatchObject({ kind: 'flour', count });

  const intoTheOven = async () => {
    await into('bakery');
    await to('oven');
    await act(put);
  };
  await into(null);
  await to(field);
  await intoTheOven();
  await into(null);
  await fetchWood(1);
  await intoTheOven();
  // The logs that the oven has no room for are in the way of water.
  if ((await seen()).me.carrying) await act(drop);
  await into(null);
  await to('water');
  await act(grab, { kind: 'water' });
  await intoTheOven();
  await act(bake, { food: 'bread', count: 2 });
  await to('counter');
  await act(stock, { count: 2, price: 4 });
  await into(null);
  await to(field);

  await rosa.into('bakery');
  await rosa.to('counter');
  await rosa.act(buy, { what: 'bread', count: 1, price: 4 });
  expect((await rosa.seen()).me).toMatchObject({ coins: 6, carrying: { kind: 'bread', count: 1 } });
  expect((await seen()).me).toMatchObject({ coins: 4 });
}, 240_000);
