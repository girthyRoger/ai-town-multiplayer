// The home above a smithy, a bakery and a mill (town-1cf.2): furniture in its places upstairs, its word, a night in it, and its bed to let.
import { jest } from '@jest/globals';
import { footprint, homeSpotsOf } from './aiTown/builds';
import { upstairsOf } from './aiTown/areas';
import { FIRES, FURNACE } from './aiTown/fires';
import { FURNITURE, LASTS, isBetter } from './aiTown/furniture';
import { NOW, homesTown, inPlaceOf, inRoom } from './aiTown/homesTown.forTests';
import { freshMood } from './aiTown/mood';
import { LAYOUTS, slotCorner } from './aiTown/rooms';
import { deposit, grab, look, place, price, read, rent, sit, sleep, stairs, store, takeDown } from './town';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

const SMITHY = inPlaceOf('smithy');
const above = (x: number, y: number) => ({ x: slotCorner(1).x + x, y: slotCorner(1).y + y });
const up = (x: number, y: number, kind = 'smithy') => ({ at: above(x, y), inside: upstairsOf(inPlaceOf(kind)) });
const carrying = (kind: string) => ({ carrying: { kind, count: 1 } });
const PIECES = Object.keys(FURNITURE).filter((kind) => !isBetter(kind));
const BETTER = Object.keys(FURNITURE).filter(isBetter);
const pieceFor = (goes: string) => PIECES.find((kind) => FURNITURE[kind].goes === goes)!;
/** The nth place for a piece upstairs, as what is placed there. */
const at = (kind: string, n = 0) => {
  const [x, y] = homeSpotsOf('smithy').filter((s) => s.kind === FURNITURE[kind].goes)[n].at;
  return { kind, id: `${kind.replaceAll(' ', '-')}:${above(x, y).x},${above(x, y).y}` };
};
const BED = at('bed');
const CHEST = at('chest');
const fireIn = (kind: string, [x, y]: number[]) => ({ id: `${kind}:${inRoom(x, y).x},${inRoom(x, y).y}`, burnsFor: FIRES[kind].logMs });
const LIT = fireIn(FURNACE, [4, 4]);
const BY_BED = up(4, 5);
const tired = { energy: { value: 20 }, mood: freshMood() };
const town = (own: Parameters<typeof homesTown>[0] = {}) => homesTown({ building: 'smithy', ...own });
const OUTSIDE = { outside: true, at: { x: 7, y: 12 } };

test('its owner furnishes it upstairs: each piece goes to its places there, and no more than those', async () => {
  const t = await town({ bram: up(6, 5) });
  const placed: string[] = [];
  for (const kind of PIECES) {
    for (;;) {
      await t.change('Bram', carrying(kind));
      const { done } = (await t.refused('Bram', place)) as any;
      if (!done) break;
      placed.push(done.id);
      await t.engine();
    }
  }
  expect(placed.sort()).toEqual(homeSpotsOf('smithy').map(({ kind }, i, all) => at(pieceFor(kind), all.slice(0, i).filter((s) => s.kind === kind).length).id).sort());
  expect(Object.fromEntries(PIECES.map((kind) => [kind, placed.filter((id) => id.startsWith(`${kind.replaceAll(' ', '-')}:`)).length]))).toEqual({ bed: 1, chest: 1, table: 1, chair: 2, candlestick: 1, 'potted plant': 1 });
  await t.change('Bram', carrying('bed'));
  expect(await t.refused('Bram', place)).toBe('There is no place left for a bed in here: the smithy has 1.');
  // They are upstairs, and not in the smithy under it.
  const kinds = async () => (await t.as('Bram', look)).things.map((x: any) => x.kind).filter((k: string) => k in FURNITURE);
  expect(new Set(await kinds())).toEqual(new Set(PIECES));
  await t.change('Bram', { carrying: undefined, inside: SMITHY, position: inRoom(6, 7) });
  expect(await kinds()).toEqual([]);
});

test('downstairs it is refused, with where the home is; and upstairs to anyone but the owner', async () => {
  const t = await town({ bram: { at: inRoom(6, 7), ...carrying('chair') }, rosa: { ...up(6, 5), ...carrying('chair') } });
  expect(await t.refused('Bram', place)).toBe('Furniture is not placed down here: the home of the smithy is upstairs. Go up the stairs with it first.');
  expect((await t.as('Bram', look)).me.carrying.actions).toBeUndefined();
  expect(await t.refused('Rosa', place)).toBe("This is Bram's smithy, and you may place furniture in it only if Bram lets you.");
});

test('a piece is taken up again by the owner alone, and the smithy is taken down once all of them are', async () => {
  const t = await town({ bram: OUTSIDE, rosa: up(5, 5), fitted: [CHEST] });
  expect(await t.refused('Rosa', grab, { kind: 'chest' })).toBe("This chest is Bram's, and only Bram can take it up.");
  await t.change('Bram', { position: { x: 6, y: 10 } });
  expect(await t.refused('Bram', takeDown)).toMatch(/a chest \(town grab takes furniture up\)/);
  await t.change('Bram', { inside: upstairsOf(SMITHY), position: above(5, 5) });
  expect(await t.as('Bram', grab, { kind: 'chest' })).toMatchObject({ taken: 1 });
  await t.engine();
  await t.change('Bram', { inside: undefined, position: { x: 6, y: 10 }, carrying: undefined });
  await t.as('Bram', takeDown);
  expect((await t.engine()).game.world.placed.size).toBe(0);
});

describe('its word', () => {
  const word = async (own: Parameters<typeof homesTown>[0]) => (await town({ rosa: up(6, 5, own?.building), ...own }).then((t) => t.as('Rosa', look))).me.inside.home;
  test('is told upstairs, by what is there and the fire below, and not downstairs', async () => {
    expect(await word({})).toBe('bare');
    expect(await word({ fitted: [BED, CHEST] })).toBe('plain');
    expect(await word({ fitted: [BED, CHEST], states: [LIT] })).toBe('comfortable');
    // Each of the kinds of comfort there is.
    expect(await word({ fitted: PIECES.map((kind) => at(kind)), states: [LIT] })).toBe('comfortable');
    // Nor do better pieces make it fine.
    expect(await word({ fitted: [at('table'), ...BETTER.map((kind) => at(kind))], states: [LIT] })).toBe('comfortable');
    const t = await town({ fitted: [BED, CHEST], states: [LIT] });
    expect((await t.as('Bram', look)).me.inside).not.toHaveProperty('home');
  });

  test('a bakery is warmed by its oven; a mill has no fire, and is comfortable with a bed and two others', async () => {
    expect(await word({ building: 'bakery', fitted: [BED, CHEST], states: [fireIn('oven', [6, 4])] })).toBe('comfortable');
    expect(await word({ building: 'mill', fitted: [BED, CHEST] })).toBe('plain');
    expect(await word({ building: 'mill', fitted: [BED, CHEST, at('candlestick')] })).toBe('comfortable');
  });
});

describe('a night', () => {
  async function night(own: Parameters<typeof homesTown>[0]) {
    const t = await town(own);
    const { on } = await t.as('Bram', sleep);
    await t.engine();
    // It was judged as they fell asleep.
    for (const row of t.rows('placed').filter((r) => r.id === LIT.id)) await t.db.patch(row._id, { state: undefined });
    await t.change('Bram', { energy: { value: 99.9 } });
    await t.engine(60_000);
    const { mood, sleep: still, inside } = await t.me('Bram');
    expect(still).toBeUndefined();
    return { on, inside, kinds: mood.feelings.map((f: any) => f.kind).sort() };
  }
  test('in its bed lifts by the word and by the fire that was lit below', async () => {
    const inBed = { on: 'bed', inside: upstairsOf(SMITHY) };
    expect(await night({ bram: { ...BY_BED, ...tired }, fitted: [BED, CHEST], states: [LIT] })).toEqual({ ...inBed, kinds: ['comfortableHome', 'sleptByFire', 'sleptInBed'] });
    expect(await night({ bram: { ...BY_BED, ...tired }, fitted: [BED, CHEST] })).toEqual({ ...inBed, kinds: ['plainHome', 'sleptInBed'] });
  });
  test('on the floor of either storey is a night on the ground', async () => {
    const fitted = [BED, CHEST, at('candlestick')];
    expect(await night({ bram: { ...up(8, 8), ...tired }, fitted })).toMatchObject({ on: 'ground', kinds: ['sleptOnGround'] });
    expect(await night({ bram: { at: inRoom(8, 8), ...tired }, fitted })).toMatchObject({ on: 'ground', kinds: ['sleptOnGround'] });
  });
});

test('a night upstairs wears its furniture, and one on the floor of the workshop does not', async () => {
  const wearAfter = async (bram: object) => {
    const t = await town({ bram: { ...bram, ...tired }, fitted: [BED, CHEST] });
    await t.as('Bram', sleep);
    await t.engine();
    return t.rows('placed').filter((r) => [BED.id, CHEST.id].includes(r.id)).map((r) => r.state?.wear);
  };
  const night = 100 / LASTS.simple;
  expect(await wearAfter(BY_BED)).toEqual([night, night]);
  expect(await wearAfter({ at: inRoom(8, 8) })).toEqual([undefined, undefined]);
});

test('its bed is let: the smithy in view and the board say that it is upstairs, and in what home', async () => {
  const board = { id: 'board:1', kind: 'board', cells: [[8, 12]] };
  const t = await town({ bram: BY_BED, rosa: { ...OUTSIDE, coins: 20 }, fitted: [BED, CHEST], states: [LIT], things: [board] });
  await t.as('Bram', price, { coins: 5 });
  await t.engine();
  expect((await t.thing('Rosa', SMITHY)).text).toMatch(/^Bram's smithy: a bed to let upstairs in a comfortable home, free now, 5 coins a night\. Its door is at /);
  expect((await t.as('Rosa', read)).sections.find((s: any) => s.kind === 'beds')).toMatchObject({
    lines: [expect.stringMatching(/^Bram's smithy, its door at \(\d+, \d+\): a bed to let upstairs in a comfortable home, free now, 5 coins a night$/)],
    beds: [{ what: 'smithy', upstairs: true, home: 'comfortable' }],
  });
});

test('one sits at its table, on either chair, and is upstairs still', async () => {
  const t = await town({ bram: up(4, 8), rosa: up(7, 8), fitted: [at('table'), at('chair'), at('chair', 1)] });
  for (const name of ['Bram', 'Rosa']) {
    await t.as(name, sit);
    await t.engine();
  }
  for (const [name, x] of [['Bram', 4], ['Rosa', 7]] as const) expect(await t.me(name)).toMatchObject({ inside: upstairsOf(SMITHY), position: above(x, 7), seat: { kind: 'table' } });
});

test('a guest has the bed for the night, and neither the chest nor the smithy', async () => {
  const t = await town({ rosa: { ...BY_BED, coins: 20, ...tired }, fitted: [{ ...BED, price: 5 }, CHEST], states: [LIT] });
  await t.as('Rosa', rent);
  await t.engine();
  expect(t.rows('placed').find((r) => r.id === BED.id).guest).toMatchObject({ until: expect.any(Number) });
  expect(await t.refused('Rosa', store)).toBe("This chest is Bram's, and only Bram uses it.");
  await t.change('Rosa', { carrying: { kind: 'wheat', count: 1 } });
  expect(await t.refused('Rosa', deposit)).toBe("This chest is Bram's, and only Bram uses it.");
  await t.change('Rosa', { carrying: undefined, inside: SMITHY, position: inRoom(5, 5) });
  expect((await t.thing('Rosa', LIT.id)).actions ?? []).toEqual([]);
  await t.change('Rosa', { inside: upstairsOf(SMITHY), position: BY_BED.at });
  expect(await t.as('Rosa', sleep)).toMatchObject({ on: 'bed' });
  await t.engine();
  expect(await t.me('Rosa')).toMatchObject({ inside: upstairsOf(SMITHY), sleep: { thingId: BED.id, home: 'comfortable', byFire: true } });
});

test('with all of it there, one comes up the stairs, and each piece can be walked up to, even past someone who stands in the way', () => {
  const { floor, stairs: flight } = LAYOUTS.upperRoom;
  const covers = homeSpotsOf('smithy').map(({ kind, at: [x, y] }) => footprint({ kind: pieceFor(kind), x, y }).map(String));
  const closed = new Set([...covers.flat(), ...flight!.cells.map(String)]);
  expect(closed.size).toBe(covers.flat().length + flight!.cells.length);
  const open = floor.map(String).filter((cell) => !closed.has(cell));
  const cellsOf = (cell: string) => cell.split(',').map(Number);
  const reachable = (blocked?: string) => {
    const reached = new Set([String(flight!.end)]);
    for (const cell of reached) {
      const [x, y] = cellsOf(cell);
      for (const next of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].map(String)) if (open.includes(next) && next !== blocked) reached.add(next);
    }
    return [...reached].map(cellsOf);
  };
  expect(reachable().length).toBe(open.length);
  for (const blocked of open.filter((c) => c !== String(flight!.end))) {
    const reached = reachable(blocked);
    const isNear = (cells: string[]) => cells.map(cellsOf).some(([a, b]) => reached.some(([x, y]) => Math.max(Math.abs(a - x), Math.abs(b - y)) <= 1));
    expect([blocked, covers.filter((cells) => !isNear(cells))]).toEqual([blocked, []]);
  }
});

test('a bed is carried up the stairs, and stands there at once', async () => {
  const t = await town({ bram: { at: inRoom(8, 7), ...carrying('bed') } });
  expect(await t.as('Bram', stairs)).toMatchObject({ way: 'up' });
  await t.engine();
  expect((await t.as('Bram', look)).me.carrying.actions).toEqual(['place bed']);
  expect(await t.as('Bram', place)).toMatchObject({ id: BED.id });
  // At once, before the engine has taken it in.
  expect((await t.as('Bram', look)).things.find((x: any) => x.kind === 'bed')).toMatchObject({ text: 'Your bed. Nobody else may sleep in it.' });
});
