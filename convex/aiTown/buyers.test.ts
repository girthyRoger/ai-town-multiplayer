// Coins and the stand (town-3fb.2, town-3fb.3): the rules, and what the engine does with them. What
// players are told by their commands is in convex/town.test.ts.
import { Game } from './game';
import { SerializedPlayer } from './player';
import { SerializedWorld } from './world';
import { SerializedWorldMap, WorldMap } from './worldMap';
import { BUYERS, STAND, boughtToday, offers, planSell } from './buyers';
import { BERRIES, BREAD, RAW_FISH, STACK_KINDS, STALE_FROM, WATER, WOOD } from './stacks';
import { WINDMILL } from './crafting';
import { OVEN } from './fires';
import { CROPS } from './soil';
import { DAY_MS } from './clock';
import { RECIPES } from './recipes';
import { withinReach } from './reach';
import { BUILDS } from './builds';
import { ROCKS } from './mining';
import { townOf } from './command';
import { LOTS, placedTown, standing } from './placedTown.forTests';
import { takeDown } from './takeDown';
import { TOOLS } from './tools';

const isBuying = (kind: string) => Object.hasOwn(BUYERS[STAND].buys, kind);
const SIZE = 20;
const STAND_THING = { id: 'stand:1', kind: STAND, cells: [[10, 4], [11, 4]] };
const makeMap = (things: SerializedWorldMap['things'] = [STAND_THING]): SerializedWorldMap => {
  const layer = (fill: number) => Array.from({ length: SIZE }, () => Array(SIZE).fill(fill));
  const objects = layer(-1);
  for (const [x, y] of STAND_THING.cells) objects[x][y] = 0;
  return { width: SIZE, height: SIZE, tileSetUrl: '', tileSetDimX: 32, tileSetDimY: 32, tileDim: 32, bgTiles: [layer(1)], objectTiles: [objects], animatedSprites: [], things };
};
// The cells around it: the row in front of it, and the others.
const IN_FRONT = [9, 10, 11, 12].map((x) => [x, 5]);
const NOT_IN_FRONT = [...[9, 10, 11, 12].map((x) => [x, 3]), [9, 4], [12, 4]];
type Carried = SerializedPlayer['carrying'];
const carrying = (kind: string, count: number, age?: number): Carried => ({ kind, count, ...(age ? { age } : {}) });
const STALE = STALE_FROM * STACK_KINDS[BREAD].keepsMs!;

// A game with CLI players (and a built-in one, whose id is p:9), all in front of the stand.
function town(players: Array<Partial<SerializedPlayer> & { id: string }>, world: Partial<SerializedWorld> = {}) {
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const serialized: SerializedWorld = {
    nextId: 100,
    conversations: [],
    agents: [],
    players: players.map((p, i) => ({
      ...(p.id === 'p:9' ? {} : { human: `human ${p.id}`, energy: { value: 90 }, hunger: { value: 90 } }),
      lastInput: 1e12,
      position: { x: 9 + i, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      ...p,
    })),
    ...world,
  };
  const game = new Game(engine, 'world' as any, { world: serialized, playerDescriptions: [], agentDescriptions: [], worldMap: makeMap() });
  let now = 1000;
  const input = (name: any, args: any) => game.handleInput(now, name, args);
  const pass = (ms: number) => game.tick((now += ms));
  const p = (id: string) => game.world.players.get(id as any)!;
  const sell = (id: string, kind: string, count: number) => {
    try {
      input('sell', { playerId: id, kind, count });
      return [p(id).coins, p(id).carrying?.count ?? 0];
    } catch (e) {
      return (e as Error).message;
    }
  };
  const left = () => Object.fromEntries(offers(boughtToday(game.world.bought, game.world.clock), STAND).map((o) => [o.kind, o.wants]));
  pass(0);
  return { game, input, pass, p, sell, left };
}

describe('coins (town-3fb.2)', () => {
  test('a CLI player starts with 0, one saved before coins too; a built-in character has none (criteria 1, 9)', () => {
    const t = town([{ id: 'p:1' }, { id: 'p:9' }]);
    expect([t.p('p:1').coins, t.p('p:9').coins]).toEqual([0, undefined]);
    t.input('join', { name: 'New', character: 'f1', description: '', tokenIdentifier: 'new' });
    t.input('join', { name: 'Back', character: 'f1', description: '', tokenIdentifier: 'back', coins: 12 });
    t.input('join', { name: 'Built in', character: 'f1', description: '' });
    expect([...t.game.world.players.values()].slice(2).map((p) => p.serialize().coins)).toEqual([0, 12, undefined]);
  });

  test('they stay through dropping, falling asleep and leaving, and are in what is saved for the page (criteria 3, 8)', () => {
    const t = town([{ id: 'p:1', coins: 7, carrying: carrying('wheat', 3) }]);
    t.input('drop', { playerId: 'p:1' });
    t.input('setEnergy', { playerId: 'p:1', value: 0 });
    t.pass(100);
    expect([t.p('p:1').outCold, t.p('p:1').coins]).toEqual(['asleep', 7]);
    expect(t.game.takeDiff().world.players[0].coins).toBe(7);
    t.input('leave', { playerId: 'p:1' });
    expect(t.game.takeDiff().keptCoins).toEqual([{ character: 'human p:1', coins: 7 }]);
    expect(t.game.takeDiff().keptCoins).toBeUndefined();
  });
});

describe('the stand (town-3fb.3)', () => {
  test('prices and daily limits (criteria 4, 6, 17)', () => {
    const buys = Object.entries(BUYERS[STAND].buys).map(([kind, { price, limit }]) => [kind, price, limit]);
    expect(buys).toEqual([
      ['wheat', 1, 20], ['flour', 2, 15], ['bread', 5, 10], ['potato', 1, 15], ['pumpkin', 3, 5], ['cooked fish', 2, 10],
      ['baked potato', 2, 10], ['pumpkin soup', 5, 5], ['fish tacos', 8, 3], ['fish stew', 9, 5], ['blueberry muffin', 9, 3], ['pumpkin pie', 12, 3],
      ['wood', 1, 20], ['copper ore', 1, 15], ['iron ore', 1, 15],
    ]);
    for (const kind of ['plank', 'nails', 'copper bar', 'copper scrap', 'iron scrap', RAW_FISH]) expect(isBuying(kind)).toBe(false);
    // Any food for more than its parts sold as they are (town-eno.9 criterion 10).
    const price = (kind: string) => BUYERS[STAND].buys[kind]?.price ?? 0;
    for (const [food, { takes }] of Object.entries(RECIPES)) {
      if (price(food)) expect(price(food)).toBeGreaterThan(Object.entries(takes).reduce((sum, [kind, count]) => sum + count * price(kind), 0));
    }
  });

  test('all it buys can be made in the game, and without a mill and an oven, as a new town is, it pays 210 coins a day at most, 15 of them for iron ore, which takes a smithy too (town-b4k.16)', () => {
    const FOUND = [...Object.keys(CROPS), RAW_FISH, BERRIES, WATER, WOOD, ...Object.values(ROCKS).map(({ ore }) => ore)];
    const canBeMade = (kind: string, at: (place: string | undefined) => boolean): boolean =>
      FOUND.includes(kind) ||
      (kind === 'flour' && at(WINDMILL)) ||
      (!!RECIPES[kind] && at(RECIPES[kind].at) && Object.keys(RECIPES[kind].takes).every((part) => canBeMade(part, at)));
    const buys = Object.entries(BUYERS[STAND].buys);
    expect(buys.filter(([kind]) => !canBeMade(kind, () => true))).toEqual([]);
    const paid = (at: (place: string | undefined) => boolean) => buys.filter(([kind]) => canBeMade(kind, at)).reduce((sum, [, { price, limit }]) => sum + price * limit, 0);
    expect([paid((place) => place !== WINDMILL && place !== OVEN), paid(() => true)]).toEqual([210, 377]);
    // The iron rock takes a pickaxe of copper, which takes a smithy.
    expect([ROCKS['iron rock'].tier, BUYERS[STAND].buys['iron ore']]).toEqual(['copper', { price: 1, limit: 15 }]);
  });

  test('nothing makes coins of nothing: no more logs or ore come out of anything than went into it, and nobody sells what the stand buys but the players', () => {
    // Neither is made by a recipe, nor left of a tool that broke, so all there is was cut or mined.
    const raw = [WOOD, ...Object.values(ROCKS).map(({ ore }) => ore)];
    expect(raw.filter((kind) => RECIPES[kind] || Object.values(TOOLS).some(({ scrap }) => scrap?.kind === kind))).toEqual([]);
    // What stands is taken down for less of them than it took.
    for (const [kind, { takes }] of Object.entries(BUILDS)) {
      // With all that comes with it: the furnace of a smithy, the fire of a house.
      const { game } = placedTown([], { placed: standing({ kind, ...LOTS[0] }) });
      const { id } = [...game.world.placed.values()].find((p) => p.kind === kind)!;
      const lying = (goods: string) => [...game.world.stacks.values()].reduce((sum, s) => sum + (s.kind === goods ? s.count : 0), 0);
      const before = raw.map(lying);
      takeDown(townOf(game, 0), id);
      raw.forEach((goods, i) => expect([kind, goods, lying(goods) - before[i] <= (takes[goods] ?? 0) / 2]).toEqual([kind, goods, true]));
    }
  });

  test('a sale pays at once, by the price of each good, and ends nothing the player is doing (criteria 3, 4)', () => {
    const t = town([{ id: 'p:1', carrying: carrying('wheat', 12) }]);
    t.input('wait', { playerId: 'p:1', condition: { kind: 'while' } });
    const before = t.p('p:1').commitment;
    expect(t.sell('p:1', 'wheat', 5)).toEqual([5, 7]);
    expect(t.sell('p:1', 'wheat', 7)).toEqual([12, 0]);
    t.p('p:1').carrying = carrying('flour', 3);
    expect(t.sell('p:1', 'flour', 3)).toEqual([18, 0]);
    t.p('p:1').carrying = carrying(BREAD, 2);
    expect(t.sell('p:1', BREAD, 2)).toEqual([28, 0]);
    expect(before).toBeDefined();
    expect(t.p('p:1').commitment).toEqual(before);
    expect(t.left()).toMatchObject({ wheat: 8, flour: 12, bread: 8 });
  });

  test('the limit is for everyone together and for each good apart; the rest stays in the arms, then it is refused (criteria 6 to 9)', () => {
    const t = town([{ id: 'p:1', carrying: carrying('wheat', 15) }, { id: 'p:2', carrying: carrying('wheat', 15) }]);
    expect(t.sell('p:1', 'wheat', 15)).toEqual([15, 0]);
    expect(t.sell('p:2', 'wheat', 15)).toEqual([5, 10]);
    expect(t.sell('p:2', 'wheat', 10)).toBe("Can't sell: enough");
    expect(t.left()).toMatchObject({ wheat: 0, flour: 15, bread: 10 });
  });

  test('it starts afresh when morning comes, not before, and nothing is carried over (criterion 7)', () => {
    const t = town([{ id: 'p:1', carrying: carrying('wheat', 25) }], { clock: { time: DAY_MS - 1000 } });
    expect(t.sell('p:1', 'wheat', 18)).toEqual([18, 7]);
    t.pass(500);
    expect(t.left().wheat).toBe(2);
    t.pass(500);
    expect(t.left().wheat).toBe(20);
    expect(t.sell('p:1', 'wheat', 7)).toEqual([25, 0]);
    expect(t.left().wheat).toBe(13);
    // Two mornings on, still one day's worth; and on the first day again after a host starts over.
    t.input('setClock', { phase: 'night' });
    expect(t.left().wheat).toBe(13);
    for (const phase of ['morning', 'night', 'morning']) t.input('setClock', { phase });
    expect(t.left().wheat).toBe(20);
    t.input('startDay', { first: true });
    t.input('setBought', { buyer: STAND, kind: 'wheat', count: 20 });
    t.input('startDay', { first: true });
    expect(t.left().wheat).toBe(20);
  });

  test('what has been bought is saved with the world (criterion 7)', () => {
    const t = town([{ id: 'p:1', carrying: carrying(BREAD, 4) }]);
    t.sell('p:1', BREAD, 4);
    const { bought } = t.game.takeDiff().world;
    expect(town([{ id: 'p:1' }], { bought }).left()).toMatchObject({ wheat: 20, flour: 15, bread: 6 });
  });

  test('refused by the engine too: out of reach, not in front, nothing carried, another kind, water, stale bread, asleep, a built-in character (criteria 4a, 14, 18)', () => {
    const t = town([{ id: 'p:1' }, { id: 'p:9', carrying: carrying('wheat', 1) }]);
    expect(t.sell('p:1', 'wheat', 1)).toBe("Can't sell: empty");
    t.p('p:1').carrying = carrying('flour', 1);
    expect(t.sell('p:1', 'wheat', 1)).toBe("Can't sell: otherKind");
    t.p('p:1').carrying = carrying('water', 2);
    expect(t.sell('p:1', 'water', 2)).toBe("Can't sell: notBought");
    t.p('p:1').carrying = carrying(BREAD, 2, STALE);
    expect(t.sell('p:1', BREAD, 2)).toBe("Can't sell: stale");
    t.p('p:1').carrying = carrying(BREAD, 2, STALE - 1);
    t.p('p:1').position = { x: 9, y: 6 };
    expect(t.sell('p:1', BREAD, 2)).toBe("Can't sell: none");
    // Behind it and beside it.
    for (const [x, y] of NOT_IN_FRONT) {
      t.p('p:1').position = { x, y };
      expect([x, y, t.sell('p:1', BREAD, 1)]).toEqual([x, y, "Can't sell: none"]);
    }
    t.p('p:1').position = { x: 12, y: 5 };
    expect(t.sell('p:1', BREAD, 1)).toEqual([5, 1]);
    t.p('p:1').sleep = { on: 'ground', since: 0 };
    expect(t.sell('p:1', BREAD, 1)).toBe("Can't carry while asleep");
    expect(t.sell('p:9', 'wheat', 1)).toBe('No CLI player p:9');
    expect(t.p('p:9').coins).toBeUndefined();
  });

  test('it buys from in front only, the row south of it, corners included; not from behind nor from its sides (town-3fb.9)', () => {
    const plan = ([x, y]: number[]) => planSell([STAND_THING], { day: 1, purchases: [] }, { position: { x, y }, carrying: carrying('wheat', 1) });
    for (const at of IN_FRONT) {
      expect([at, plan(at)]).toMatchObject([at, { ok: true, buyer: STAND, paid: 1 }]);
      const t = town([{ id: 'p:1', position: { x: at[0], y: at[1] }, carrying: carrying('wheat', 1) }]);
      expect([at, t.sell('p:1', 'wheat', 1)]).toEqual([at, [1, 0]]);
    }
    for (const at of NOT_IN_FRONT) expect([at, plan(at)]).toMatchObject([at, { ok: false, reason: 'none' }]);
    // Only a kind with a front has one: a chest is in reach from every side.
    const around = (kind: string) => [...IN_FRONT, ...NOT_IN_FRONT].filter(([x, y]) => withinReach({ x, y }, { ...STAND_THING, kind }));
    expect(around(STAND)).toEqual(IN_FRONT);
    for (const kind of ['chest', 'board', 'oven']) expect(around(kind)).toHaveLength(10);
  });

  test('two kinds of buyer in reach: the one that takes it, else it must be said which (criterion 3a)', () => {
    BUYERS.mill = { buys: { flour: { price: 3, limit: 5 } }, contract: '0.4.10' };
    try {
      const things = [STAND_THING, { id: 'mill:1', kind: 'mill', cells: [[10, 6]] }];
      const plan = (kind: string) => planSell(things, { day: 1, purchases: [] }, { position: { x: 10, y: 5 }, carrying: carrying(kind, 2) });
      expect(plan('wheat')).toMatchObject({ ok: true, buyer: STAND, paid: 2 });
      expect(plan('flour')).toMatchObject({ ok: false, reason: 'which', kinds: [STAND, 'mill'] });
    } finally {
      delete BUYERS.mill;
    }
  });

  test('each sale is recorded with the character, the good, the count and the coins, and told to nobody (criteria 13, 16)', () => {
    const t = town([{ id: 'p:1', carrying: carrying(BREAD, 3) }, { id: 'p:2' }]);
    t.sell('p:1', BREAD, 3);
    t.pass(100);
    expect(t.game.takeDiff().events).toEqual([
      { data: { kind: 'sold', playerId: 'p:1', character: 'human p:1', buyer: STAND, what: BREAD, count: 3, coins: 15, day: 1, gone: 0, left: 7 }, players: ['p:1'], to: [] },
    ]);
  });

  test('someone walking towards it is not said to be, as events are one line for every CLI (criterion 18)', () => {
    // Walking north, straight at the stand: what lies ahead of them, as the other is told.
    const towards = (kind: string) => {
      const t = town([{ id: 'p:1', position: { x: 8, y: 8 } }, { id: 'p:2', position: { x: 10, y: 12 } }]);
      t.game.worldMap = new WorldMap(makeMap([{ ...STAND_THING, kind }]));
      t.game.beginStep(0);
      t.input('moveTo', { playerId: 'p:2', destination: { x: 10, y: 5 } });
      for (let i = 0; i < 30; i++) t.pass(16);
      return t.game.takeDiff().events!.map((e) => e.data as any).find((e) => e.kind === 'activityChanged' && e.viewer === 'p:1');
    };
    expect(towards('bed')).toMatchObject({ activity: 'walking', heading: 'north', towards: 'the bed' });
    expect(towards(STAND)).toMatchObject({ activity: 'walking', heading: 'north' });
    for (const kind of [STAND, 'chest', 'board']) expect(towards(kind)).not.toHaveProperty('towards');
  });
});
