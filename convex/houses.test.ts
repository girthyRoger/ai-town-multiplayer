// A house, and the beds and chests that are built into it (town-mzt.1, town-mzt.2). The fire is in hearth.test.ts, what a chest
// holds in chests.test.ts.
import { jest } from '@jest/globals';
import { PIECE_MS, piecesOf } from './aiTown/building';
import { RELEASED_CONTRACT } from './aiTown/busySpot.forTests';
import { DAY_MS } from './aiTown/clock';
import { BEDS, BY, CHESTS, HEARTH, HOUSE, NOW, homesTown, inRoom } from './aiTown/homesTown.forTests';
import { LAYOUTS } from './aiTown/rooms';
import { BUILDS, spotsOf } from './aiTown/builds';
import { build, door, look, moveTo, put, sleep, takeDown } from './town';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

const MALLET = { belt: [{ kind: 'mallet', count: 1 }] };
const plank = (count: number) => ({ carrying: { kind: 'plank', count } });
const outside = { outside: true };

describe('the house (town-mzt.1)', () => {
  test('it is 30 planks and 5 nails, each plank a piece of work, and comes empty but for its fire and its counter', async () => {
    expect([BUILDS.house.takes, piecesOf('house')]).toEqual([{ plank: 30, nails: 5 }, 30]);
    const t = await homesTown({ bram: { ...outside, at: { x: 13, y: 12 }, ...MALLET } });
    const brought = (planks: number, nails: number) => ({ site: { brought: [{ kind: 'plank', count: planks }, { kind: 'nails', count: nails }], done: 29 } });
    const row = { kind: 'house', id: 'house:12,4', x: 12, y: 4, idleFor: 0, asOf: 0, owner: { character: t.characters.Bram, name: 'Bram' } };
    await t.db.insert('placed', { worldId: t.worldId, ...row, ...brought(30, 4) });
    // Without the last of the nails the last plank is not worked in.
    await t.change('Bram', { position: { x: 13, y: 11 } });
    expect(await t.refused('Bram', build)).toMatch(/wants more brought to it first/);
    await t.change('Bram', { carrying: { kind: 'nails', count: 5 } });
    expect(await t.as('Bram', put)).toMatchObject({ put: 1, state: 'walls' });
    expect(await t.as('Bram', build)).toMatchObject({ did: 'working' });
    await t.engine(PIECE_MS + 1000);
    const { placed } = (await t.engine()).game.world;
    expect(placed.get('house:12,4')).not.toHaveProperty('site');
    expect([...placed.values()].filter((p) => p.area === 'house:12,4').map((p) => p.kind).sort()).toEqual(['counter', 'fireplace']);
  });

  test('its room has a fire, two places for beds and two for chests, and each can be walked up to', () => {
    const { floor, entry } = LAYOUTS.houseRoom;
    const count = (kind: string) => spotsOf('house').filter((s) => s.kind === kind).length;
    expect([count('fireplace'), count('bed'), count('chest')]).toEqual([1, 2, 2]);
    // With all of it built in, the way in leads to a cell beside each.
    const sizes: Record<string, number[]> = { fireplace: [2, 1], bed: [1, 2] };
    const covers = spotsOf('house').map(({ kind, at: [x, y] }) => Array.from({ length: (sizes[kind] ?? [1, 1])[0] * (sizes[kind] ?? [1, 1])[1] }, (_, i) => [x + (i % (sizes[kind] ?? [1])[0]), y + Math.floor(i / (sizes[kind] ?? [1])[0])].join()));
    const open = new Set(floor.map(String).filter((cell) => !covers.flat().includes(cell)));
    const reached = new Set([String(entry)]);
    for (const cell of reached) {
      const [x, y] = cell.split(',').map(Number);
      for (const next of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].map(String)) if (open.has(next)) reached.add(next);
    }
    for (const cells of covers) expect(cells.some((cell) => { const [x, y] = cell.split(',').map(Number); return [...reached].some((r) => { const [a, b] = r.split(',').map(Number); return Math.max(Math.abs(a - x), Math.abs(b - y)) <= 1; }); })).toBe(true);
  });

  test('it is told whose it is and where one goes in, to a CLI that knows of houses', async () => {
    const t = await homesTown({ bram: outside, rosa: outside });
    expect(await t.thing('Bram', HOUSE)).toMatchObject({ kind: 'house', text: 'Your house. Its door is at (7, 10).', actions: [] });
    expect(await t.thing('Rosa', HOUSE)).toMatchObject({ text: "Bram's house. Its door is at (7, 10)." });
    expect(await t.thing('Rosa', HOUSE, RELEASED_CONTRACT)).toBeUndefined();
  });
});

test('to go to a house, by its name or its kind, is to go to its door, where `door` works, though someone stands before it (the end-to-end run, C-7)', async () => {
  for (const target of ["Bram's house", 'house']) {
    for (const [at, before] of [[{ x: 2, y: 5 }, { x: 15, y: 15 }], [{ x: 11, y: 7 }, { x: 7, y: 11 }], [{ x: 8, y: 2 }, { x: 15, y: 15 }]]) {
      const t = await homesTown({ rosa: { outside: true, at }, bram: { outside: true, at: before } });
      const { destination } = await t.as('Rosa', moveTo, { target });
      expect(destination).not.toEqual(before);
      await t.change('Rosa', { position: destination });
      expect([target, at, await t.as('Rosa', door)]).toEqual([target, at, { way: 'in', place: "Bram's house" }]);
    }
  }
});

describe('building in a bed and a chest (town-mzt.2)', () => {
  test('the owner marks the next free place, anyone brings planks and works, and it is the owner\'s', async () => {
    const t = await homesTown({ bram: { at: inRoom(4, 6) }, rosa: { at: BY.beds[0], ...plank(15), ...MALLET } });
    expect(await t.as('Bram', build, { kind: 'bed' })).toMatchObject({ did: 'held', id: BEDS[0], what: 'bed', text: expect.stringMatching(/^The place for a bed at .* is marked as your building site \(a bed\)\./) });
    // Before the engine has taken it in, Rosa can bring what it wants. What that is, is not said.
    expect(await t.as('Rosa', put)).toMatchObject({ kind: 'plank', put: 6, holding: { count: 9 }, text: "Bram's building site (a bed): 6 planks brought, none worked in. All it wants is there." });
    expect(await t.as('Rosa', build)).toMatchObject({ did: 'working', id: BEDS[0], text: "You begin to work on Bram's bed." });
    // It is no bed yet.
    expect(await t.thing('Bram', BEDS[0])).toMatchObject({ kind: 'building site', actions: expect.arrayContaining(['take down']) });
    await t.heard('Bram');
    await t.engine(6 * PIECE_MS + 1000);
    expect(await t.heard('Bram')).toContainEqual(expect.objectContaining({ kind: 'built', what: 'bed', mine: true, text: 'Your bed is finished, and stands.' }));
    expect(await t.thing('Bram', BEDS[0])).toMatchObject({ kind: 'bed', text: 'Your bed. Nobody else may sleep in it.', actions: ['sleep', 'price'] });
    expect(await t.thing('Rosa', BEDS[0])).toMatchObject({ kind: 'bed', text: "Bram's bed. Bram lets nobody else sleep in it.", actions: [] });
    await t.change('Bram', { energy: { value: 20 } });
    expect(await t.as('Bram', sleep)).toMatchObject({ on: 'bed' });
  });

  test('a chest takes planks and nails, and a hammer', async () => {
    const t = await homesTown({ bram: { at: BY.chests[0], ...plank(5) } });
    expect(await t.as('Bram', build, { kind: 'chest' })).toMatchObject({ did: 'held', id: CHESTS[0] });
    expect(await t.as('Bram', put)).toMatchObject({ put: 4 });
    expect(await t.refused('Bram', build)).toMatch(/built with a hammer/);
    await t.engine();
    await t.change('Bram', { ...MALLET, carrying: { kind: 'nails', count: 2 } });
    expect(await t.as('Bram', put)).toMatchObject({ put: 2 });
    await t.as('Bram', build);
    await t.engine(4 * PIECE_MS + 1000);
    expect(await t.thing('Bram', CHESTS[0])).toMatchObject({ kind: 'chest', actions: ['store', 'withdraw'] });
  });

  test('two of each, and a third is refused; the second goes to the other place, asked for at once', async () => {
    const t = await homesTown({ bram: { at: BY.middle } });
    expect((await t.as('Bram', build, { kind: 'bed' })).id).toBe(BEDS[0]);
    expect((await t.as('Bram', build, { kind: 'beds' })).id).toBe(BEDS[1]);
    for (let i = 0; i < 2; i++) {
      expect(await t.refused('Bram', build, { kind: 'bed' })).toBe('There is no place left for a bed in here: the house has 2.');
      await t.engine();
    }
    expect((await t.as('Bram', build, { kind: 'chest' })).id).toBe(CHESTS[0]);
    expect(await t.refused('Bram', build, { kind: 'chest', x: 1, y: 2 })).toBe('A chest goes to the next free place for one in your house: town build chest, with no cell.');
  });

  test('look offers it to the owner, in their own house, as long as there is a place', async () => {
    const actions = async (more: Parameters<typeof homesTown>[0], name = 'Bram', contract?: string) => (await (await homesTown(more)).as(name, look, {}, contract)).me.inside?.actions;
    expect(await actions({})).toEqual(['build bed', 'build chest']);
    expect(await actions({ fitted: BEDS.map((id) => ({ id })) })).toEqual(['build chest']);
    // One that is being built has its place already.
    expect(await actions({ fitted: [...BEDS, ...CHESTS].map((id) => ({ id, site: { brought: [], done: 0 } })) })).toBeUndefined();
    expect(await actions({}, 'Rosa')).toBeUndefined();
    expect(await actions({ bram: { outside: true } })).toBeUndefined();
    expect(await actions({ bram: { sleep: { on: 'ground', since: 0 } } })).toBeUndefined();
    expect(await actions({}, 'Bram', RELEASED_CONTRACT)).toBeUndefined();
  });

  test('only in a house of one\'s own, and the engine holds to it', async () => {
    const t = await homesTown({ bram: outside });
    expect(await t.refused('Bram', build, { kind: 'bed' })).toBe('A bed is built into a house of yours: go into it first.');
    expect(await t.refused('Rosa', build, { kind: 'bed' })).toBe("This is Bram's house, and only Bram can have a bed built into it.");
    await t.engine(0, (game) => {
      const [x, y] = BEDS[0].split(':')[1].split(',').map(Number);
      expect(() => game.handleInput(NOW, 'placeSite', { playerId: 'p:2', kind: 'bed', x, y } as any)).toThrow('notYourHouse');
      expect(() => game.handleInput(NOW, 'placeSite', { playerId: 'p:1', kind: 'bed', x, y } as any)).toThrow('notInHouse');
      expect(() => game.handleInput(NOW, 'work', { playerId: 'p:2', site: { kind: 'bed', x, y } } as any)).toThrow();
    });
    // What comes with a building nobody builds.
    expect(await t.refused('Bram', build, { kind: 'hearth' })).toMatch(/^"hearth" is nothing you can build\. You can build .*a house, a bed and a chest\.$/);
  });

  test('its site is taken down by the owner alone, and is gone when nobody cares for it', async () => {
    const t = await homesTown({ bram: { at: BY.beds[0] }, rosa: { at: BY.beds[0] }, fitted: [{ id: BEDS[0], site: { brought: [{ kind: 'plank', count: 3 }], done: 1 } }] });
    expect(await t.refused('Rosa', takeDown)).toMatch(/^This is Bram's building site/);
    expect(await t.as('Bram', takeDown)).toMatchObject({ did: 'taken down', kind: 'bed' });
    await t.engine();
    expect(await t.thing('Bram', BEDS[0])).toBeUndefined();
    expect((await t.as('Bram', look)).things.find((x: any) => x.kind === 'plank')).toMatchObject({ count: 3 });

    const idle = await homesTown({ fitted: [{ id: BEDS[0], site: { brought: [], done: 0 } }] });
    await idle.heard('Bram');
    await idle.db.patch(idle.rows('placed').find((r) => r.id === BEDS[0])._id, { idleFor: DAY_MS - 500 });
    await idle.engine(2000);
    expect(await idle.heard('Bram')).toContainEqual(expect.objectContaining({ kind: 'lapsed', what: 'bed' }));
    expect(await idle.thing('Bram', HEARTH)).toBeDefined();
  });
});
