// Furniture (town-eno.24): made at a workbench, carried, and placed in a house of one's own, where it can be taken up again.
import { jest } from '@jest/globals';
import { footprint, spotsOf } from './aiTown/builds';
import { DAY_MS } from './aiTown/clock';
import { FITTINGS } from './aiTown/fittings';
import { FURNITURE } from './aiTown/furniture';
import { BEDS, BY, CHESTS, HOUSE, NEWEST, NOW, homesTown, inRoom } from './aiTown/homesTown.forTests';
import { RECIPES } from './aiTown/recipeTable';
import { LAYOUTS } from './aiTown/rooms';
import { RELEASED_CONTRACT } from './aiTown/busySpot.forTests';
import { build, drop, grab, look, make, moveTo, place, put, sleep, takeDown } from './town';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

const carrying = (kind: string, count = 1) => ({ carrying: { kind, count } });
const MALLET = { belt: [{ kind: 'mallet', count: 1 }] };
const at = (kind: string, x: number, y: number) => `${kind}:${inRoom(x, y).x},${inRoom(x, y).y}`;
const BEFORE = '0.4.21';

test('what each piece is made of, and where', () => {
  expect(Object.fromEntries(Object.keys(FURNITURE).map((kind) => [kind, [RECIPES[kind].at, RECIPES[kind].takes]]))).toEqual({
    bed: ['workbench', { plank: 6 }], chest: ['workbench', { plank: 4, nails: 2 }], table: ['workbench', { plank: 4 }], chair: ['workbench', { plank: 2 }],
    'potted plant': ['workbench', { plank: 1, berries: 3 }], candlestick: ['anvil', { copper: 2 }],
    'iron bed': ['anvil', { plank: 4, iron: 3 }], 'iron chest': ['anvil', { plank: 4, iron: 2 }], 'iron lantern': ['anvil', { iron: 2, copper: 1 }], 'copper hen': ['anvil', { copper: 3 }],
    'cushioned chair': ['workbench', { plank: 2, wheat: 5 }],
  });
});

test('a workbench takes the planks, and a piece is made of them with a hammer: one, into empty arms', async () => {
  const bench = { id: 'workbench:12,4', kind: 'workbench', cells: [[12, 4]] };
  const t = await homesTown({ bram: { outside: true, at: { x: 12, y: 5 }, ...carrying('plank', 5) }, things: [bench] });
  expect(await t.as('Bram', put, { kind: 'workbench' })).toMatchObject({ kind: 'plank', put: 5, holding: null });
  expect(await t.refused('Bram', make, { what: 'chair' })).toMatch(/made with a hammer/);
  await t.engine();
  await t.change('Bram', MALLET);
  expect((await t.thing('Bram', bench.id)).actions).toEqual(expect.arrayContaining(['make chair', 'make table']));
  expect((await t.thing('Bram', bench.id)).actions).not.toContain('make bed');
  expect(await t.refused('Bram', make, { what: 'bed' })).toMatch(/The book "From Logs to Lodgings" \(building\)/);
  await t.heard('Bram');
  // However many are asked for.
  expect(await t.as('Bram', make, { what: 'chair', count: 2 })).toMatchObject({ count: 1, already: false, text: 'You begin to make a chair at the workbench.' });
  await t.engine(RECIPES.chair.ms + 1000);
  expect(await t.heard('Bram')).toContainEqual(expect.objectContaining({ kind: 'worked', count: 1, text: expect.stringMatching(/^You made a chair\. It is in your arms\./) }));
  expect((await t.me('Bram')).carrying).toMatchObject({ kind: 'chair', count: 1 });
  expect(await t.refused('Bram', make, { what: 'chair' })).toMatch(/chair/);
});

test('placed in the next free place of its owner\'s house, and taken up again', async () => {
  const t = await homesTown({ bram: { at: inRoom(3, 7), ...carrying('chair') } });
  expect((await t.as('Bram', look)).me.carrying.actions).toEqual(['place chair']);
  expect(await t.as('Bram', place)).toMatchObject({ did: 'placed', id: at('chair', 5, 6), holding: null });
  // At once, before the engine has taken it in.
  expect((await t.as('Bram', look)).me.carrying).toBeUndefined();
  await t.engine();
  for (const [x, y] of [[6, 6], [4, 7], [7, 7]]) {
    await t.change('Bram', carrying('chair'));
    expect(await t.as('Bram', place, { what: 'chair' })).toMatchObject({ id: at('chair', x, y) });
    await t.engine();
  }
  await t.change('Bram', carrying('chair'));
  expect(await t.refused('Bram', place)).toBe('There is no place left for a chair in here: the house has 4.');
  expect(await t.refused('Bram', grab, { kind: 'chair' })).toMatch(/drop/);
  await t.change('Bram', { carrying: undefined });
  expect(await t.thing('Bram', at('chair', 4, 7))).toMatchObject({ text: 'Your chair.', actions: ['grab chair'] });
  expect(await t.as('Bram', grab, { kind: 'chair' })).toMatchObject({ kind: 'chair', taken: 1, holding: { kind: 'chair' } });
  await t.engine();
  expect(await t.thing('Bram', at('chair', 4, 7))).toBeUndefined();
  expect((await t.me('Bram')).carrying).toMatchObject({ kind: 'chair' });
});

test('whoever stands where a piece is placed is moved aside, and told', async () => {
  const t = await homesTown({ bram: { at: inRoom(5, 7), ...carrying('table') }, rosa: { at: inRoom(6, 7) } });
  for (const name of ['Bram', 'Rosa']) await t.heard(name);
  await t.as('Bram', place);
  await t.engine();
  for (const name of ['Bram', 'Rosa']) {
    const { x, y } = (await t.me(name)).position;
    expect([[5, 7], [6, 7]].map(([cx, cy]) => inRoom(cx, cy))).not.toContainEqual({ x: Math.round(x), y: Math.round(y) });
    expect((await t.heard(name)).map((e) => e.text).join()).toMatch(/moved to the nearest free ground/);
  }
});

test('only in a house of one\'s own, and only furniture', async () => {
  const t = await homesTown({ bram: { outside: true, ...carrying('chair') }, rosa: carrying('chair') });
  expect(await t.refused('Bram', place)).toBe('Furniture is placed in a house of yours, or upstairs in a smithy, bakery or mill of yours, or in one of someone who lets you: go there first.');
  expect(await t.refused('Rosa', place)).toBe("This is Bram's house, and you may place furniture in it only if Bram lets you.");
  await t.change('Bram', { carrying: { kind: 'plank', count: 2 }, inside: HOUSE, position: BY.middle });
  expect(await t.refused('Bram', place)).toBe("You're carrying 2 planks, and only furniture is placed.");
  await t.change('Bram', { carrying: undefined });
  expect(await t.refused('Bram', place)).toBe("You're not carrying anything to place.");
});

test('a piece is not taken up by another, nor while it is slept in, paid for or full', async () => {
  const fitted = [{ id: BEDS[0], price: 3 }, { id: CHESTS[0] }];
  const t = await homesTown({ bram: { at: BY.chests[0] }, rosa: { at: BY.beds[0] }, fitted, stored: [{ store: CHESTS[0], who: 'Bram', items: [{ kind: 'wood', count: 2 }] }] });
  expect(await t.refused('Rosa', grab, { kind: 'bed' })).toBe("This bed is Bram's, and only Bram can take it up.");
  expect(await t.refused('Bram', grab, { kind: 'chest' })).toBe("The chest can't be taken up until it is empty. Still in it: wood.");
  await t.change('Rosa', { sleep: { on: 'bed', thingId: BEDS[0], since: 0 } });
  expect(await t.refused('Bram', grab, { kind: 'bed' })).toBe("Someone is asleep in the bed: it can't be taken up now.");
  await t.change('Rosa', { sleep: undefined });
  expect(await t.as('Bram', grab, { kind: 'bed' })).toMatchObject({ taken: 1 });
  await t.engine();
  expect(await t.thing('Bram', BEDS[0])).toBeUndefined();

  const empty = await homesTown({ bram: { at: BY.chests[0] }, fitted });
  expect(await empty.as('Bram', grab, { kind: 'chest' })).toMatchObject({ taken: 1 });
  const paid = await homesTown({ bram: { at: BY.beds[0] }, fitted: [{ id: BEDS[0], price: 3, guest: { character: 'someone', name: 'Cy', until: DAY_MS } } as any] });
  expect(await paid.refused('Bram', grab, { kind: 'bed' })).toMatch(/has paid for this night/);
});

test('a bed on the ground is anyone\'s, and nobody sleeps in it', async () => {
  const t = await homesTown({ bram: { at: BY.middle, ...carrying('bed'), energy: { value: 20 } }, rosa: { at: inRoom(7, 7) } });
  await t.as('Bram', drop);
  await t.engine();
  const lying = (await t.as('Rosa', look)).things.find((x: any) => x.kind === 'bed');
  expect(lying).toMatchObject({ state: 'on the ground', actions: ['grab'] });
  expect(await t.as('Bram', sleep)).toMatchObject({ on: 'ground' });
  // An older CLI is told nothing of it, nor of what else is new, and still of a bed that stands.
  expect((await t.as('Rosa', look, {}, BEFORE)).things.filter((x: any) => x.kind === 'bed')).toEqual([]);
  expect(await t.as('Rosa', grab, { kind: 'bed' })).toMatchObject({ taken: 1 });
});

test('an older CLI is told of placed beds, and of no other furniture', async () => {
  const t = await homesTown({ fitted: [{ id: BEDS[0] }, { id: at('chair', 5, 6) }, { id: at('candlestick', 7, 4) }] });
  const kinds = async (contract: string) => (await t.as('Bram', look, {}, contract)).things.map((x: any) => x.kind).filter((k: string) => k in FURNITURE).sort();
  expect([await kinds(NEWEST), await kinds(BEFORE), await kinds(RELEASED_CONTRACT)]).toEqual([['bed', 'candlestick', 'chair'], ['bed'], ['bed']]);
  expect(await t.refused('Bram', place, {}, BEFORE)).toMatch(/needs a newer town CLI/);
  expect(await t.as('Bram', moveTo, { target: 'chair' })).toMatchObject({ destination: expect.anything() });
});

test('beds and chests are not built any more; one that was begun is finished', async () => {
  const t = await homesTown({ bram: { at: BY.beds[0], ...MALLET }, fitted: [{ id: BEDS[0], site: { brought: [{ kind: 'plank', count: 6 }], done: 5 } }] });
  expect(await t.refused('Bram', build, { kind: 'chest' })).toBe('Furniture is not built into a house any more. Next to a workbench, town make chest makes a chest, and in a house of yours, or upstairs in a smithy, bakery or mill of yours, town place puts it in its place.');
  expect(await t.refused('Bram', build, { kind: 'chair' })).toMatch(/town make chair/);
  expect(await t.refused('Bram', build, { kind: 'chest' }, BEFORE)).toMatch(/needs a newer town CLI/);
  expect(await t.as('Bram', build, { kind: 'bed' })).toMatchObject({ did: 'working', id: BEDS[0] });
  await t.engine(60_000);
  expect(await t.thing('Bram', BEDS[0])).toMatchObject({ kind: 'bed', actions: expect.arrayContaining(['sleep', 'grab bed']) });
});

test('a house is taken down once its furniture is out; in an abandoned one it is anyone\'s', async () => {
  const t = await homesTown({ bram: { outside: true, at: { x: 7, y: 11 } }, rosa: { at: inRoom(3, 7) }, fitted: [{ id: at('chair', 4, 7) }, { id: at('chair', 5, 6) }, { id: at('table', 5, 7) }] });
  expect(await t.refused('Bram', takeDown)).toMatch(/2 chairs and a table \(town grab takes furniture up\)/);
  expect(await t.refused('Rosa', grab, { kind: 'chair' })).toMatch(/only Bram/);
  const row = t.rows('placed').find((r) => r.id === HOUSE);
  await t.db.patch(row._id, { owner: undefined });
  expect(await t.as('Rosa', grab, { kind: 'chair' })).toMatchObject({ taken: 1 });
});

test('with all that a house has places for, each piece can be walked up to, even past someone who stands in the way', () => {
  const { floor, entry } = LAYOUTS.houseRoom;
  const spots = spotsOf('house');
  const pieceFor = (goes: string) => Object.keys(FURNITURE).find((kind) => FURNITURE[kind].goes === goes) ?? goes;
  const covers = spots.map(({ kind, at: [x, y] }) => footprint({ kind: pieceFor(kind), x, y }).map(String));
  expect(Object.fromEntries([...new Set(spots.map((s) => s.kind))].map((kind) => [kind, spots.filter((s) => s.kind === kind).length]))).toEqual({ fireplace: 1, counter: 1, bed: 2, chest: 2, table: 1, chair: 4, light: 1, decoration: 1 });
  expect(new Set(covers.flat()).size).toBe(covers.flat().length);
  const open = floor.map(String).filter((cell) => !covers.flat().includes(cell));
  const reachable = (blocked?: string) => {
    const reached = new Set([String(entry)]);
    for (const cell of reached) {
      const [x, y] = cell.split(',').map(Number);
      for (const next of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].map(String)) if (open.includes(next) && next !== blocked) reached.add(next);
    }
    return reached;
  };
  const beside = (cells: string[], reached: Set<string>) => cells.some((cell) => [...reached].some((r) => { const [[a, b], [x, y]] = [r, cell].map((c) => c.split(',').map(Number)); return Math.max(Math.abs(a - x), Math.abs(b - y)) <= 1; }));
  expect(reachable().size).toBe(open.length);
  for (const blocked of [undefined, ...open.filter((c) => c !== String(entry))]) {
    const reached = reachable(blocked);
    expect([blocked, covers.filter((cells) => !beside(cells, reached))]).toEqual([blocked, []]);
  }
  expect(FITTINGS.table.size).toEqual([2, 1]);
});
