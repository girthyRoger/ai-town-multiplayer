// Renting the windmill and the oven (town-0jt.3), as the engine does it. What players are told by the command is in
// convex/town.test.ts.
import { DAY_MS, timeOfDay } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { LOAF_MS, MILL_MS, WINDMILL } from './crafting';
import { OVEN_1, readyOven } from './oven.forTests';
import { OVEN } from './fires';
import type { PlacedRow } from './placed';
import { BRAM, standing } from './placedTown.forTests';
import { feesDue } from './rents';

const MILL_1 = { id: 'windmill:1', kind: WINDMILL, cells: [[9, 4]] };
const WHEAT = { kind: 'wheat', count: 5 };
/** Rosa (p:1) and Bo (p:2), each in reach of a windmill and a lit oven, near the end of a day. */
const town = (coins = 10) => {
  const t = coinsTown([{ id: 'p:1', carrying: WHEAT, coins }, { id: 'p:2', coins }], {
    things: [MILL_1, OVEN_1],
    world: { clock: { time: DAY_MS - 2 * MILL_MS }, things: [readyOven({ flour: 5, water: 5 })] },
  });
  return { ...t, rent: (playerId: string, thing: string) => t.attempt('rent', { playerId, thing }) };
};

test('each thing is paid for apart, by each player for themselves; the coins are gone, and logged; the rest need no fee (criteria 1 to 5, 8)', () => {
  const t = town();
  expect([t.attempt('mill', { playerId: 'p:1' }), t.attempt('bake', { playerId: 'p:2' })]).toEqual(["Can't mill: unpaid", "Can't bake: unpaid"]);
  t.events();
  expect([t.rent('p:2', OVEN), t.rent('p:2', OVEN), t.attempt('bake', { playerId: 'p:1' })]).toEqual(['done', "Can't rent: paid", "Can't bake: unpaid"]);
  expect(t.p('p:2').coins).toBe(6);
  expect(t.events('rented').map((e) => e.data)).toMatchObject([{ kind: 'rented', playerId: 'p:2', thing: OVEN, coins: 4 }]);
  expect([t.rent('p:1', WINDMILL), t.attempt('mill', { playerId: 'p:1' }), t.attempt('bake', { playerId: 'p:2' })]).toEqual(['done', 'done', 'done']);
  expect(t.p('p:1').coins).toBe(8);
  const loader = town();
  loader.p('p:1').carrying = { kind: 'flour', count: 2 };
  expect(loader.attempt('put', { playerId: 'p:1', into: OVEN })).toBe('done');
});

test('too few coins, or nothing to rent in reach: nothing is paid', () => {
  const t = town(1);
  expect([t.rent('p:1', WINDMILL), t.rent('p:1', 'fire pit')]).toEqual(["Can't rent: coins", "Can't rent: none"]);
  expect(t.p('p:1').coins).toBe(1);
});

test('what is under way at morning runs to its end, and the next needs the new day\'s fee; it is kept as the world is saved (criteria 2, 6)', () => {
  const t = town();
  t.rent('p:1', WINDMILL);
  expect(t.game.world.serialize().rents).toEqual({ day: 1, paid: [{ character: 'human p:1', thing: WINDMILL }] });
  t.input('mill', { playerId: 'p:1' });
  for (let i = 0; i < 5; i++) t.pass(MILL_MS);
  expect(t.p('p:1').carrying).toEqual({ kind: 'flour', count: 5 });
  t.p('p:1').carrying = WHEAT;
  expect(t.attempt('mill', { playerId: 'p:1' })).toBe("Can't mill: unpaid");
  expect([t.rent('p:1', WINDMILL), t.attempt('mill', { playerId: 'p:1' })]).toEqual(['done', 'done']);
  // So too of a loaf.
  const o = town();
  o.rent('p:2', OVEN);
  o.input('bake', { playerId: 'p:2', count: 1 });
  for (let i = 0; i < 20; i++) o.pass(LOAF_MS / 20);
  expect([timeOfDay(o.game.world.clock).day, o.p('p:2').carrying]).toMatchObject([2, { kind: 'bread', count: 1 }]);
  expect(o.attempt('bake', { playerId: 'p:2' })).toBe("Can't bake: unpaid");
});

describe("what is its owner's (town-r1r.4)", () => {
  const ANVIL: PlacedRow = { id: 'anvil:9,4', kind: 'anvil', x: 9, y: 4, owner: { character: 'human p:1', name: 'Rosa' }, idleFor: 0, asOf: 0 };
  const at = { id: ANVIL.id, kind: ANVIL.kind, cells: [[9, 4]] as Array<[number, number]> };
  const rosa = 'human p:1';
  const bo = 'human p:2';
  const placedWith = (more: Partial<PlacedRow> = {}) => new Map([[ANVIL.id, { ...ANVIL, ...more }]]);
  const paid = (thing: string, day = 1) => ({ day, paid: [{ character: bo, thing }] });

  test('is free for them, for nobody else without a price, and for whoever has paid for that very thing today, whatever is asked now', () => {
    expect(feesDue({ placed: placedWith() }, rosa)(at)).toBeUndefined();
    expect(feesDue({ placed: placedWith() }, bo)(at)).toEqual({ ok: false, reason: 'notLet', kind: 'anvil', owner: ANVIL.owner });
    expect(feesDue({ placed: placedWith({ price: 3 }) }, bo)(at)).toEqual({ ok: false, reason: 'unpaid', kind: 'anvil', price: 3, owner: ANVIL.owner });
    for (const price of [undefined, 3, 9]) expect(feesDue({ placed: placedWith({ price }), rents: paid(ANVIL.id) }, bo)(at)).toBeUndefined();
    for (const rents of [paid(ANVIL.id, 7), paid('anvil:1,1'), paid('anvil')]) expect(feesDue({ placed: placedWith({ price: 3 }), rents }, bo)(at)).toMatchObject({ reason: 'unpaid' });
  });

  test("a fitting is of who owns the building it stands in; what is nobody's is for all, and what is let to nobody is no kind of these", () => {
    const placed = standing({ kind: 'smithy', x: 4, y: 4 });
    const fitting = [...placed.values()].find((p) => p.kind === 'anvil')!;
    expect(feesDue({ placed }, bo)(fitting)).toMatchObject({ reason: 'notLet', owner: BRAM });
    expect(feesDue({ placed }, BRAM.character)(fitting)).toBeUndefined();
    expect(feesDue({ placed: placedWith({ owner: undefined }) }, bo)(at)).toBeUndefined();
    expect(feesDue({ placed }, bo)({ id: 'workbench:1', kind: 'workbench' })).toBeUndefined();
  });

  test("another's oven is loaded only by who may use it; the town's by all", () => {
    const oven = { ...ANVIL, id: 'oven:9,4', kind: OVEN };
    const t = coinsTown([{ id: 'p:1' }, { id: 'p:2', carrying: { kind: 'flour', count: 2 }, coins: 3 }], { things: [], placed: [oven] });
    const put = () => t.attempt('put', { playerId: 'p:2' });
    expect([put(), t.attempt('price', { playerId: 'p:1', thing: oven.id, price: 3 }), put()]).toEqual(["Can't put: notLet", 'done', "Can't put: unpaid"]);
    expect([t.attempt('rent', { playerId: 'p:2', thing: oven.id }), put()]).toEqual(['done', 'done']);
  });

  test('its fee goes to them; a price is of theirs alone, in whole coins', () => {
    const t = coinsTown([{ id: 'p:1', coins: 1 }, { id: 'p:2', coins: 7 }], { things: [], placed: [ANVIL] });
    const price = (playerId: string, asked?: number) => t.attempt('price', { playerId, thing: ANVIL.id, ...(asked === undefined ? {} : { price: asked }) });
    const rent = () => t.attempt('rent', { playerId: 'p:2', thing: ANVIL.id });
    expect([rent(), price('p:2', 3), price('p:1', 0), price('p:1', 1.5), price('p:1', 3)]).toEqual(["Can't rent: notLet", "Can't price: notYours", "Can't price: badPrice", "Can't price: badPrice", 'done']);
    expect([rent(), rent()]).toEqual(['done', "Can't rent: paid"]);
    expect([t.p('p:1').coins, t.p('p:2').coins]).toEqual([4, 4]);
    expect(t.events('rented').map((e) => e.data)).toMatchObject([{ playerId: 'p:2', thing: 'anvil', coins: 3, to: rosa }]);
    expect(price('p:1')).toBe('done');
    expect(t.game.world.placed.get(ANVIL.id)).not.toHaveProperty('price');
    expect(rent()).toBe("Can't rent: paid");
  });

  test('a price answered as set and then refused is told to them', () => {
    const t = coinsTown([{ id: 'p:1' }], { things: [], placed: [ANVIL] });
    t.p('p:1').position = { x: 3, y: 3 };
    expect(t.attempt('price', { playerId: 'p:1', thing: ANVIL.id, price: 3, answered: { character: rosa } })).toBe("Can't price: none");
    expect(t.events('notDone').map((e) => e.data)).toMatchObject([{ playerId: 'p:1', command: 'price', reason: 'none', why: "There's nothing within reach that can be let." }]);
  });
});
