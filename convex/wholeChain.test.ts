// The long ways through the town as it is now (epics town-p59, town-beo, town-r1r, town-mzt), each from its first command to its last:
// from bare hands to a copper tool, from a seed to bread that is sold, and from bare hands to a night in a house of one's own. Every step is a command of the player API, in reply to
// what `look` tells, carried out by the engine; what each does on its own has its tests elsewhere, and this is that they lead to
// one another. Only this is given: nobody gets hungry or tired on the first two, trees give the same each time, and the bread's mill
// and bakery stand once the wheat is ripe, as the first way shows how a building is raised. On the third they live as anyone does.
import { jest } from '@jest/globals';
import { TOWN_EDITION } from './aiTown/edition';
import { Game } from './aiTown/game';
import { isWalkable } from './aiTown/mapRefresh';
import { LOTS, map, standing } from './aiTown/placedTown.forTests';
import type { Placed } from './aiTown/placed';
import { workOf } from './aiTown/crafting';
import { DAY_MS } from './aiTown/clock';
import { CRITICAL_AT, LOW_AT } from './aiTown/needs';
import { CROPS } from './aiTown/soil';
import { berriesOf } from './aiTown/things';
import { SERVED_CONTRACTS } from './contract';
import { bake, build, buy, chop, door, drop, eat, grab, harvest, look, make, mill, mine, move, moveTo, plant, place, put, saw, sleep, smelt, stock, till, water } from './town';
import { memoryDb } from './util/memoryDb.forTests';
import { hashSecret } from './util/signIn';

type Point = { x: number; y: number };
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const FRESH = { hunger: { value: 100 }, energy: { value: 100 }, social: { value: 100 }, body: { conditions: [] } };

/** `needs`: they get hungry and tired, and it is for them to eat and sleep. */
async function town(people: Record<string, Point & { coins?: number }>, { needs = false } = {}) {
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
    players.push({ id: idOf(name), human: characters[name], lastInput: now, position: { x, y }, facing: { dx: 1, dy: 0 }, speed: 0, coins, ...(needs ? FRESH : {}) });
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
    const rested = () => all.forEach((p) => Object.assign(p, { lastInput: now + 2 * MINUTE, ...(needs ? {} : structuredClone(FRESH)) }));
    const busy = () => all.some((p) => p.pathfinding || workOf(p) || p.eating || p.sleep);
    game.beginStep(now);
    rested();
    for (const { number, name, args } of rows('inputs')) if (number > last) game.handleInput(now, name, args);
    for (let past = 0; past < Math.max(ms, 1) || busy(); ) {
      // As someone who listens is woken when a need of theirs is urgent: what they do next is for them to say.
      if (needs && !all.some((p) => p.eating || p.sleep) && all.some((p) => workOf(p) && [p.hunger, p.energy].some((need) => need!.value < CRITICAL_AT))) break;
      if (past > 2 * DAY_MS && !ms) throw new Error(`nobody gets done: ${JSON.stringify(all.map((p) => p.serialize()))}`);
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
    /** As the engine has them, with what they are not told in numbers. */
    const self = () => rows('worlds')[0].players.find((p: any) => p.human === characters[name]);
    return { act, seen, thing, to, into, fetchWood, self };
  };
  return { as, engine, stand, rows };
}

const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** The cells of all of a kind on the map, nearest first, each with what it is of. */
const nearest = (kind: string, from: Point): Array<Point & { id: string }> =>
  map.things!.filter((t) => t.kind === kind).flatMap((t) => t.cells.map(([cx, cy]) => ({ id: t.id, x: cx, y: cy }))).sort((a, b) => apart(a, from) - apart(b, from));

/** The first free cell next to one. */
const beside = ({ x, y }: Point): Point | undefined => [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([dx, dy]) => ({ x: x + dx, y: y + dy })).find((p) => isWalkable(map, p));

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

  const [rock] = nearest('copper rock', lot);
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
  // Watered again as each watering runs out: before its last fifth the field takes none.
  for (let grown = 0; grown < CROPS.wheat.ripensMs; grown += CROPS.wheat.waterLastsMs) {
    await to('water');
    await act(grab, { kind: 'water' });
    await to(field);
    await act(water);
    await t.engine(CROPS.wheat.waterLastsMs);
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

/** The town days that it takes, from the first morning to waking in their own bed, by one who does nothing besides: 6 as the numbers of the game are now, with 18 meals of berries and 5 or 6 sleeps on the ground before. */
const DAYS_TO_A_HOUSE = { least: 4, most: 9 };

test('from bare hands to a night in their own bed by a lit hearth: a smithy, a sawmill, planks and nails, a house and a bed, eating and sleeping along the way', async () => {
  const [forge, sawyer, plot] = [...LOTS].sort((a, b) => apart(a, LOTS[0]) - apart(b, LOTS[0]));
  const frontOf = ({ x, y }: Point) => ({ x: x + 1, y: y + 8 });
  const t = await town({ Bram: frontOf(forge) }, { needs: true });
  const { act, seen, thing, to, into, self, ...bram } = t.as('Bram');
  const days = () => t.rows('worlds')[0].clock.time / DAY_MS;

  // What they lived on: berries, and the ground to sleep on.
  const along = { meals: 0, nights: 0 };
  /** Until they are less hungry than that: at the nearest bush that has berries. */
  const eatUp = async (until: number) => {
    while (self().hunger.value < until) {
      const states = new Map<string, any>((t.rows('worlds')[0].things ?? []).map((s: any) => [s.id, s]));
      const bush = nearest('berry bush', self().position).find((b) => beside(b) && berriesOf(states, b.id) > 0);
      if (!bush) {
        await t.engine(5 * MINUTE);
        continue;
      }
      await to(beside(bush)!);
      await act(eat, { food: 'berries' });
      along.meals++;
    }
  };
  /** They see to themselves, if they are hungrier or more tired than that, and come back. */
  const live = async (hungry = 45, tired = 30) => {
    const { x, y } = self().position;
    await eatUp(hungry);
    if (self().energy.value < tired) {
      await act(sleep);
      along.nights++;
      await eatUp(hungry);
    }
    if (apart(self().position, { x, y }) > 1) await to({ x: Math.round(x), y: Math.round(y) });
  };
  /** Wood to a lot, as many logs as they carry at once. */
  const wood = async (count: number, lot: Point) => {
    await live();
    await bram.fetchWood(count);
    await to(frontOf(lot));
  };
  /** They bring what a building site wants, one load after another, and work there until it stands. */
  const raise = async (...loads: Array<() => Promise<void>>) => {
    for (const load of loads) {
      await load();
      await to('building site');
      await act(put);
      if (self().carrying) await act(drop);
    }
    while (await thing('building site')) {
      await live(70);
      await to('building site');
      await act(build);
    }
  };

  await wood(10, forge);
  await act(build, { kind: 'workbench' });
  await wood(4, forge);
  await to('workbench');
  const atBench = { ...self().position };
  for (const what of ['wooden pickaxe', 'mallet']) await act(make, { what });
  await act(build, { kind: 'smithy', ...forge, confirm: true });
  await raise(...[15, 15, 15, 15].map((count) => () => wood(count, forge)));

  await live();
  await to(beside(nearest('copper rock', forge)[0])!);
  await act(mine);
  await to('copper ore');
  await act(grab, { kind: 'copper ore' });
  await to(frontOf(forge));
  await into('smithy');
  await to('furnace');
  await act(put);
  await into(null);
  await wood(4, forge);
  await live(80, 40);
  await into('smithy');
  await to('furnace');
  await act(put, { kind: 'furnace', count: 4 });
  if (self().carrying) await act(put, { kind: 'anvil' });
  await act(smelt, { count: 4 });
  await act(put);
  await act(make, { what: 'nails' });
  await act(drop);
  await act(make, { what: 'copper blade' });
  await into(null);

  await to(frontOf(sawyer));
  await act(build, { kind: 'sawmill', ...sawyer, confirm: true });
  // The blade is in their arms.
  await raise(async () => {}, ...[15, 15, 10].map((count) => () => wood(count, sawyer)));

  const planks = async () => {
    await wood(15, sawyer);
    await live(60);
    // Whoever slept has put down what they carried.
    if (!self().carrying) await wood(15, sawyer);
    await to('saw bench');
    await act(saw);
    expect(self().carrying).toMatchObject({ kind: 'plank', count: 15 });
    await to(frontOf(plot));
  };
  const nails = async () => {
    await to(frontOf(forge));
    await into('smithy');
    await to('nails');
    await act(grab, { kind: 'nails' });
    await into(null);
    await to(frontOf(plot));
  };
  await to(frontOf(plot));
  await act(build, { kind: 'house', ...plot, confirm: true });
  await raise(planks, planks, nails);

  await planks();
  await to(atBench);
  await act(put, { kind: 'workbench' });
  if (self().carrying) await act(drop);
  await act(make, { what: 'bed' });
  expect(self().carrying).toMatchObject({ kind: 'bed', count: 1 });
  await to(frontOf(plot));
  await into("Bram's house");
  await act(place);
  await into(null);
  await wood(5, plot);
  await into("Bram's house");
  await to('fireplace');
  await act(put);
  await into(null);
  await live(70, 0);
  await into("Bram's house");
  await to('bed');
  // Nobody sleeps who is not tired.
  while (self().energy.value >= LOW_AT) await t.engine(MINUTE);
  expect(await act(sleep)).toMatchObject({ on: 'bed' });

  // It is morning, and the fire has burned through the night.
  expect(self().energy.value).toBeGreaterThan(95);
  expect(self().sleep).toBeUndefined();
  expect(await thing('fireplace')).toMatchObject({ state: 'lit' });
  expect((await thing('bed')).text).toMatch(/^Your bed\./);
  expect(along.meals).toBeGreaterThan(days());
  expect(along.nights).toBeGreaterThan(1);
  expect(self().body.conditions).toEqual([]);
  expect(days()).toBeGreaterThan(DAYS_TO_A_HOUSE.least);
  expect(days()).toBeLessThan(DAYS_TO_A_HOUSE.most);
}, 480_000);
