// Counters (town-beo.21), as the engine does it: goods for sale and goods asked for, with their owner there or away; what
// becomes of all that as food spoils, a building is taken down, a chapter begins or a character is gone. The same commands by
// the engine and the player API, and every refusal: convex/commands.test.ts. What players are told: convex/api/trade.test.ts.
import { jest } from '@jest/globals';
import { COUNTERS, byKey, changedRows } from './asOf';
import { bookNamed } from './books';
import { countersAt, countersSection, tellCounter } from './counterWords';
import { shelfHolds } from './counters';
import { Shelf, counterRows, goodsOn, passedShelf, shelvesOf } from './shelves';
import { placedId } from './placed';
import { UNUSED } from './upkeep';
import { giveUp } from './upkeepWork';
import { BRAM, LOTS, ROSA, person, placedTown, standing } from './placedTown.forTests';
import type { SerializedPlayer } from './player';
import { STACK_KINDS, stackLimit } from './stacks';
import { takingsText } from './takingsWords';
import { characterDay, townDays } from '../playtestDays';

beforeEach(() => {
  for (const how of ['log', 'warn'] as const) jest.spyOn(console, how).mockImplementation(() => {});
});
afterEach(() => void jest.restoreAllMocks());

const [LOT] = LOTS;
const front = { x: LOT.x + 1, y: LOT.y + 4 };
/** Bram and Rosa in front of Bram's sawmill, whose counter is in reach from there. */
function shop(bram: Partial<SerializedPlayer> = {}, rosa: Partial<SerializedPlayer> = {}) {
  const t = placedTown([person('p:1', front.x, front.y, { human: BRAM.character, coins: 0, ...bram }), person('p:2', front.x + 1, front.y, { human: ROSA.character, coins: 50, ...rosa })], {
    placed: standing({ kind: 'sawmill', ...LOT }),
  });
  const counter = t.game.worldMap.things.find((x) => x.kind === 'counter' && t.game.world.placed.has(x.id))!;
  const world = () => t.game.world;
  const attempt = (name: string, args: object) => {
    try {
      t.input(name, args);
      return 'done';
    } catch (e) {
      return (e as Error).message;
    }
  };
  return { ...t, attempt, counter, shelf: () => shelvesOf(world().counters, counter.id)[0] as Shelf | undefined, kept: () => world().kept.get(BRAM.character)?.items ?? [] };
}
const planks = (count: number) => ({ carrying: { kind: 'plank', count } });

test('goods put up for sale are sold to whoever is in reach, and the seller has the coins at once', () => {
  const t = shop(planks(5));
  t.input('stock', { playerId: 'p:1', kind: 'plank', count: 4, price: 3 });
  expect([t.p('p:1').carrying, t.shelf()!.wares]).toEqual([{ kind: 'plank', count: 1 }, [{ kind: 'plank', price: 3, items: [{ kind: 'plank', count: 4 }] }]]);
  t.input('buyWare', { playerId: 'p:2', kind: 'plank', count: 3, price: 3 });
  expect([t.p('p:2').carrying, t.p('p:2').coins, t.p('p:1').coins]).toEqual([{ kind: 'plank', count: 3 }, 41, 9]);
  t.input('buyWare', { playerId: 'p:2', kind: 'plank', count: 1, price: 3 });
  // With nothing on it, no row of it is left.
  expect([t.shelf(), t.p('p:1').coins]).toEqual([undefined, 12]);
});

test('a sale and an order filled are in the town\'s own log, told to nobody, and a character\'s day counts them as trades', () => {
  const t = shop({ ...planks(3), coins: 20 }, { carrying: { kind: 'wood', count: 4 } });
  t.input('stock', { playerId: 'p:1', kind: 'plank', count: 3, price: 2 });
  t.input('want', { playerId: 'p:1', kind: 'wood', count: 4, price: 3 });
  t.input('fill', { playerId: 'p:2', kind: 'wood', count: 4, price: 3 });
  t.input('buyWare', { playerId: 'p:2', kind: 'plank', count: 2, price: 2 });
  const log = t.game.events.filter((e) => e.data.kind === 'dealt');
  const now = (what: string, count: number) => [{ what, count, when: 'now' }];
  const row = { kind: 'dealt', playerId: 'p:2', characters: [ROSA.character, BRAM.character], counter: t.counter.id, day: 1 };
  expect(log.map(({ data, to }) => ({ data, to }))).toEqual([
    { data: { ...row, gave: now('wood', 4), got: now('coins', 12) }, to: [] },
    { data: { ...row, gave: now('coins', 4), got: now('plank', 2) }, to: [] },
  ]);
  const [day] = townDays(log.map(({ data }) => ({ at: 1, kind: data.kind, data })), 0, 9);
  const of = (me: string) => characterDay(day, me, (c) => c ?? '');
  expect(of(ROSA.character).trades).toEqual({ [BRAM.character]: { count: 2, gave: { wood: 4, coins: 4 }, got: { coins: 12, plank: 2 } } });
  expect(of(BRAM.character)).toMatchObject({ trades: { [ROSA.character]: { count: 2, gave: { coins: 12, plank: 2 }, got: { wood: 4, coins: 4 } } }, offersMade: { count: 0 } });
});

test('an owner paid while they were away is told as they come back: one line of each kind, with all of it', () => {
  const t = shop({ ...planks(4), coins: 30 });
  t.input('stock', { playerId: 'p:1', kind: 'plank', count: 4, price: 5 });
  t.input('want', { playerId: 'p:1', kind: 'wood', count: 4, price: 3 });
  const deal = () => {
    t.p('p:2').carrying = { kind: 'wood', count: 1 };
    t.input('fill', { playerId: 'p:2', kind: 'wood', count: 1, price: 3 });
    t.input('buyWare', { playerId: 'p:2', kind: 'plank', count: 1, price: 5 });
  };
  const back = (takings = true) => {
    t.input('join', { name: 'Bram', character: 'f1', description: '', tokenIdentifier: BRAM.character, deals: true, takings });
    return t.told([...t.game.world.players.values()].find((p) => p.human === BRAM.character)!.id).filter((e) => e.kind === 'takings');
  };
  // While they are in the town, of each; as they are read, those of a kind are one line (convex/beds.test.ts).
  deal();
  expect(t.told('p:1')).toMatchObject([{ kind: 'takings', for: 'order', coins: 3, there: true }, { kind: 'takings', for: 'sale', coins: 5, there: true }]);
  t.input('leave', { playerId: 'p:1' });
  deal();
  deal();
  // Not by a CLI that would not show it (0.4.17): it waits.
  expect(back(false)).toEqual([]);
  deal();
  const older = [...t.game.world.players.values()].find((p) => p.human === BRAM.character)!;
  expect(t.told(older.id).filter((e) => e.kind === 'takings')).toEqual([]);
  t.input('leave', { playerId: older.id });
  const told = back();
  expect(told).toMatchObject([{ for: 'order', coins: 9, goods: [{ kind: 'wood', count: 3 }] }, { for: 'sale', coins: 15, goods: [{ kind: 'plank', count: 3 }] }]);
  expect(told.map(takingsText)).toEqual([
    'While you were away, others brought 3 wood that you asked for, and were paid 9 coins out of what you had set aside. The goods wait at your counter.',
    'While you were away, you sold 3 planks for 15 coins.',
  ]);
  expect(takingsText({ for: 'use', coins: 1 })).toBe('While you were away, others paid you 1 coin for the use of what is yours.');
  expect(takingsText({ for: 'use', coins: 1, there: true })).toBe('Others paid you 1 coin for the use of what is yours.');
  // Once.
  expect(t.game.world.kept.get(BRAM.character)?.news).toBeUndefined();
});

test('a seller who is away has the coins as they come back', () => {
  const t = shop(planks(2));
  t.input('stock', { playerId: 'p:1', kind: 'plank', count: 2, price: 5 });
  t.input('leave', { playerId: 'p:1' });
  t.input('buyWare', { playerId: 'p:2', kind: 'plank', count: 2, price: 5 });
  expect([t.p('p:2').coins, t.game.world.kept.get(BRAM.character)?.coins?.count]).toEqual([40, 10]);
});

test('answered as done and then not, each says so with the reason', () => {
  const t = shop({ coins: 20 }, { carrying: { kind: 'wood', count: 1 } });
  const answered = { character: ROSA.character, what: 'wood', count: 1 };
  const why = (name: string, args: object) => {
    expect(t.attempt(name, { playerId: 'p:2', answered, ...args })).not.toBe('done');
    return t.told('p:2').find((e) => e.kind === 'notDone');
  };
  const one = { kind: 'wood', count: 1, price: 1 };
  expect(why('stock', one)).toMatchObject({ command: 'stock', reason: 'notYours', why: expect.stringMatching(/^This is Bram's counter\./) });
  expect(why('want', one)).toMatchObject({ command: 'want', reason: 'notYours' });
  expect(why('unstock', {})).toMatchObject({ command: 'unstock', reason: 'notYours' });
  expect(why('unwant', {})).toMatchObject({ command: 'unwant', reason: 'notYours' });
  expect(why('buyWare', one)).toMatchObject({ command: 'buyWare', reason: 'notSold', why: 'Nobody else sells wood at this counter.' });
  expect(why('fill', one)).toMatchObject({ command: 'fill', reason: 'notWanted', why: 'Nobody else wants wood at this counter.' });
  expect(why('fetch', {})).toMatchObject({ command: 'fetch', reason: 'nothing' });
});

test('as a chapter begins, orders are over with the coins set aside for them, and the goods stay', () => {
  const t = shop({ ...planks(1), coins: 20 });
  t.input('stock', { playerId: 'p:1', kind: 'plank', count: 1, price: 5 });
  t.input('want', { playerId: 'p:1', kind: 'wood', count: 5, price: 2 });
  t.input('startChapter', {});
  expect([t.p('p:1').coins, t.shelf()]).toEqual([0, expect.objectContaining({ orders: [], wares: [expect.objectContaining({ kind: 'plank' })] })]);
  t.input('startDay', { first: true });
  expect(t.shelf()).toBeUndefined();
});

test('an order sets its coins aside, pays at once for what is brought, and the goods wait for who asked', () => {
  const t = shop({ coins: 20 }, { coins: 0, carrying: { kind: 'wood', count: 5 } });
  t.input('want', { playerId: 'p:1', kind: 'wood', count: 4, price: 2 });
  expect([t.p('p:1').coins, t.shelf()!.orders]).toEqual([12, [{ kind: 'wood', price: 2, left: 4 }]]);
  t.input('fill', { playerId: 'p:2', kind: 'wood', count: 3, price: 2 });
  expect([t.p('p:2').coins, t.p('p:2').carrying, t.p('p:1').coins]).toEqual([6, { kind: 'wood', count: 2 }, 12]);
  t.input('unwant', { playerId: 'p:1' });
  expect(t.p('p:1').coins).toBe(14);
  t.input('fetch', { playerId: 'p:1' });
  expect([t.p('p:1').carrying, t.shelf()]).toEqual([{ kind: 'wood', count: 3 }, undefined]);
});

test('a new order for the same goods takes the place of the old one, whose coins come back', () => {
  const t = shop({ coins: 20 });
  t.input('want', { playerId: 'p:1', kind: 'wood', count: 10, price: 2 });
  t.input('want', { playerId: 'p:1', kind: 'wood', count: 6, price: 3 });
  expect([t.p('p:1').coins, t.shelf()!.orders]).toEqual([2, [{ kind: 'wood', price: 3, left: 6 }]]);
});

test('at a price that has gone up since they were told it, nothing is bought; and at one that has gone down, nothing is brought', () => {
  const t = shop({ ...planks(2), coins: 20 }, { carrying: { kind: 'wood', count: 2 } });
  t.input('stock', { playerId: 'p:1', kind: 'plank', count: 2, price: 5 });
  t.input('want', { playerId: 'p:1', kind: 'wood', count: 1, price: 2 });
  expect(t.attempt('fill', { playerId: 'p:2', kind: 'wood', count: 1, price: 3 })).toBe("Can't fill: cheaper");
  expect(t.attempt('fill', { playerId: 'p:2', kind: 'wood', count: 2, price: 2 })).toBe("Can't fill: fewer");
  delete t.p('p:2').carrying;
  expect(t.attempt('buyWare', { playerId: 'p:2', kind: 'plank', count: 1, price: 4 })).toBe("Can't buyWare: dearer");
});

test('tools keep their wear on a counter, and are sold one at a time, the least worn first', () => {
  const t = shop({ carrying: { kind: 'copper axe', count: 1, wear: 30 } });
  t.input('stock', { playerId: 'p:1', kind: 'copper axe', count: 1, price: 9 });
  t.p('p:1').carrying = { kind: 'copper axe', count: 1, wear: 2 };
  t.input('stock', { playerId: 'p:1', kind: 'copper axe', count: 1, price: 9 });
  t.input('buyWare', { playerId: 'p:2', kind: 'copper axe', count: 1, price: 9 });
  const got = [t.p('p:2').carrying, ...(t.p('p:2').belt ?? [])].filter(Boolean);
  expect(got).toEqual([{ kind: 'copper axe', count: 1, wear: 2 }]);
  expect(goodsOn(t.shelf()!)).toEqual([{ kind: 'copper axe', count: 1, wear: 30 }]);
});

test('food on a counter spoils as in a room, and its seller is told the next time they are there', () => {
  const t = shop({ carrying: { kind: 'bread', count: 2, age: 0 } });
  t.input('stock', { playerId: 'p:1', kind: 'bread', count: 2, price: 1 });
  const old = passedShelf(t.shelf()!, 1e12);
  expect([goodsOn(old), old.spoiled]).toEqual([[], [{ kind: 'bread', count: 2 }]]);
  t.game.world.counters.set([...t.game.world.counters.keys()][0], old);
  t.pass(1);
  expect(t.told('p:1').find((e) => e.kind === 'storeSpoiled')).toMatchObject({ store: 'counter', what: 'bread', count: 2 });
  expect(t.shelf()).toBeUndefined();
});

test('as a building is abandoned, the coins set aside at its counter come back, and the goods stay there for anyone; it is not a market for whoever comes', () => {
  const t = shop({ ...planks(4), coins: 20 }, { carrying: { kind: 'wood', count: 2 } });
  t.input('stock', { playerId: 'p:1', kind: 'plank', count: 4, price: 5 });
  t.input('want', { playerId: 'p:1', kind: 'wood', count: 5, price: 2 });
  t.input('fill', { playerId: 'p:2', kind: 'wood', count: 2, price: 2 });
  const { placed } = t.game.world;
  placed.set(placedId('sawmill', LOT.x, LOT.y), { ...placed.get(placedId('sawmill', LOT.x, LOT.y))!, idleFor: UNUSED.building.ms });
  giveUp(t.game, placedId('sawmill', LOT.x, LOT.y));
  expect([t.p('p:1').coins, t.kept(), t.shelf()]).toMatchObject([16, [], { wares: [], orders: [], waiting: [{ kind: 'plank', count: 4 }, { kind: 'wood', count: 2 }] }]);
  expect(tellCounter(t.counter, { viewer: t.p('p:2'), placed, counters: t.game.world.counters, inReach: true, hands: true } as any)).toEqual({
    text: "Nobody's counter: its building is abandoned. Left there, for anyone: 4 planks, 2 wood.",
    counter: { forSale: [], wanted: [], waiting: [{ kind: 'plank', count: 4, told: '4 planks' }, { kind: 'wood', count: 2, told: '2 wood' }] },
    actions: ['collect'],
  });
  expect(t.attempt('buyWare', { playerId: 'p:2', kind: 'plank', count: 1, price: 5 })).toBe("Can't buyWare: notSold");
  t.input('fetch', { playerId: 'p:2', kind: 'plank' });
  expect(t.p('p:2').carrying).toMatchObject({ kind: 'plank', count: 4 });
  for (const playerId of ['p:1', 'p:2']) {
    t.p(playerId).carrying = { kind: 'plank', count: 1 };
    expect(t.attempt('stock', { playerId, kind: 'plank', count: 1, price: 1 })).toBe("Can't stock: abandoned");
  }
  expect(t.attempt('want', { playerId: 'p:2', kind: 'plank', count: 1, price: 1 })).toBe("Can't want: abandoned");
});

test('while nobody deals at a counter, its row is not written again, though the food on it grows older', () => {
  const t = shop({ carrying: { kind: 'bread', count: 2, age: 1000 } });
  t.input('stock', { playerId: 'p:1', kind: 'bread', count: 2, price: 1 });
  const rows = (dt: number) => byKey(COUNTERS, counterRows(new Map([['a', passedShelf(t.shelf()!, dt)]]), dt));
  expect(changedRows(COUNTERS, rows(0), rows(60_000))).toEqual({ put: [], gone: [] });
});

test('three kinds for sale and three asked for at a counter of their own, and so much of each', () => {
  const t = shop({ coins: 100 });
  for (const kind of ['wood', 'plank', 'wheat']) {
    t.p('p:1').carrying = { kind, count: 1 };
    t.input('stock', { playerId: 'p:1', kind, count: 1, price: 1 });
    t.input('want', { playerId: 'p:1', kind, count: 1, price: 1 });
  }
  t.p('p:1').carrying = { kind: 'flour', count: 1 };
  expect(t.attempt('stock', { playerId: 'p:1', kind: 'flour', count: 1, price: 1 })).toBe("Can't stock: places");
  expect(t.attempt('want', { playerId: 'p:1', kind: 'flour', count: 1, price: 1 })).toBe("Can't want: places");
  expect(shelfHolds('wood')).toBe(10 * stackLimit('wood'));
  expect(t.attempt('want', { playerId: 'p:1', kind: 'wood', count: shelfHolds('wood') + 1, price: 1 })).toBe("Can't want: full");
  expect(t.attempt('stock', { playerId: 'p:2', kind: 'flour', count: 1, price: 1 })).toBe("Can't stock: notYours");
});

test('the board tells what is for sale and wanted, in which building, and by whom only at a market', () => {
  const t = shop({ ...planks(4), coins: 20 });
  expect(countersSection(countersAt(t.game.worldMap, t.game.world.placed, t.game.world.counters))).toEqual({ kind: 'counters', text: 'Nothing is for sale or wanted at any counter.', lines: [] });
  t.input('stock', { playerId: 'p:1', kind: 'plank', count: 4, price: 5 });
  t.input('want', { playerId: 'p:1', kind: 'wood', count: 5, price: 2 });
  const { lines } = countersSection(countersAt(t.game.worldMap, t.game.world.placed, t.game.world.counters));
  expect(lines).toEqual([expect.stringMatching(/^Bram's sawmill, \(\d+, ?\d+\): For sale: 4 planks at 5 coins each\. Wanted: 5 wood at 2 coins each\.$/)]);
});

test('no goods are called as a book is: `town buy` tells the two apart by name', () => {
  expect(Object.keys(STACK_KINDS).filter((kind) => bookNamed(kind))).toEqual([]);
});
