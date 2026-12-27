// Buildings that come and go as the town runs (town-beo), run by the engine: whoever and whatever is where one is put up, in its
// room, and as it is taken down; and what a changed map does to them.
import { areaAt } from './areas';
import { closeEnough } from './conversation';
import { tellEvent, visionEvents } from './eventLog';
import { arrivalSpot } from './entrance';
import { groundProblem } from './farming';
import { misfits } from './ground';
import { tillRefusal } from './refusals';
import { jest } from '@jest/globals';
import { townOf } from './command';
import { FIRES } from './fires';
import { takeDown } from './takeDown';
import type { Game } from './game';
import { applyMapRefresh, inMainArea, isWalkable } from './mapRefresh';
import { Placed, addPlaced, finishPlaced, fittingsOf, placedId } from './placed';
import { BRAM, LOTS, NOW, ROSA, person, map, placedTown, standing } from './placedTown.forTests';
import type { Actor } from './actor';
import { FITTINGS } from './fittings';
import { CollectPlan, applyCollect, keptItems, planCollect } from './kept';
import { Carrying, STACK_KINDS, isStackKind, spills, stackLimit } from './stacks';
import { setStored } from './stores';
import { leastWorn } from './tally';
import type { SerializedWorld } from './world';
import { LAYOUTS, roomRect } from './rooms';
import { SerializedPlayer } from './player';
import { BUILDS, footprint } from './builds';
import { SerializedWorldMap } from './worldMap';

beforeEach(() => {
  for (const how of ['log', 'warn'] as const) jest.spyOn(console, how).mockImplementation(() => {});
});
afterEach(() => void jest.restoreAllMocks());

const [LOT, OTHER] = LOTS;
const SMITHY = { kind: 'smithy', ...LOT, owner: BRAM };
const under = new Set(footprint(SMITHY).map(([x, y]) => `${x},${y}`));
const isUnder = ({ x, y }: { x: number; y: number }) => under.has(`${Math.floor(x)},${Math.floor(y)}`);
const talk = (...ids: string[]) => ({
  id: 'c:50', creator: ids[0], created: 0, numMessages: 0, participants: ids.map((playerId) => ({ playerId, invited: 0, status: { kind: 'participating' as const, started: NOW } })),
});
type Told = { kind: string; [more: string]: any };
const kinds = (events: Told[]) => events.map((e) => e.kind);

describe('one is put up', () => {
  test('whoever walks across it, into it or out of it goes on round it; all arrive, and nobody is on it at any moment', () => {
    const [x, y] = [LOT.x, LOT.y];
    const t = placedTown([person('p:1', x - 2, y + 2), person('p:2', x + 1, y + 3), person('p:3', x + 6, y + 2)]);
    t.input('moveTo', { playerId: 'p:1', destination: { x: x + 6, y } });
    t.input('moveTo', { playerId: 'p:2', destination: { x: x - 2, y: y + 5 } });
    t.input('moveTo', { playerId: 'p:3', destination: { x: x + 2, y: y + 2 } });
    t.pass(1);
    expect(['p:1', 'p:2', 'p:3'].map((id) => t.p(id).pathfinding?.state.kind)).toEqual(['moving', 'moving', 'moving']);
    t.input('setPlaced', SMITHY);
    t.pass(40);
    expect(t.p('p:1').position).toEqual({ x: x + 6, y });
    expect(t.p('p:2').position).toEqual({ x: x - 2, y: y + 5 });
    // Sent to a cell that is under it now: they are at the nearest that is not.
    expect([isUnder(t.p('p:3').position), t.p('p:3').pathfinding]).toEqual([false, undefined]);
    expect(kinds(t.events.filter((e) => e.playerId === 'p:1'))).toEqual(['arrived']);
  });

  test('whoever stands, sleeps, eats or works on it is beside it now, at nothing that was there, and is told; goods on it lie beside it', () => {
    const [x, y] = [LOT.x, LOT.y];
    const t = placedTown(
      [
        person('p:1', x + 2, y + 2),
        person('p:2', x + 2, y + 3, { sleep: { on: 'ground', since: 0 }, energy: { value: 20 } }),
        person('p:3', x, y + 4, { eating: { breadLeft: 5000 }, hunger: { value: 20 } }),
        person('p:4', x + 3, y + 3),
        person('p:5', x + 7, y + 3),
      ],
      { world: { stacks: [{ id: `stack:${x + 1},${y + 1}`, kind: 'wood', count: 10, x: x + 1, y: y + 1 }] } },
    );
    t.input('till', { playerId: 'p:4', count: 3 });
    expect(t.p('p:4').crafting ?? t.p('p:4').tilling).toBeDefined();
    t.game.events = [];
    t.input('setPlaced', SMITHY);
    for (const { position } of t.game.world.players.values()) expect([isUnder(position), isWalkable(t.game.worldMap, position)]).toEqual([false, true]);
    expect([t.p('p:3').eating, t.p('p:4').tilling]).toEqual([undefined, undefined]);
    // A sleeper sleeps on.
    expect(t.p('p:2').sleep).toBeDefined();
    const events = t.game.events.splice(0).map((e) => e.data as Told);
    for (const id of ['p:1', 'p:2', 'p:3', 'p:4']) expect(events.filter((e) => e.playerId === id && e.kind === 'movedAside')).toEqual([{ kind: 'movedAside', playerId: id, why: 'putUp' }]);
    expect(events.filter((e) => e.playerId === 'p:5')).toEqual([]);
    const [wood] = t.game.world.stacks.values();
    expect([wood.count, isUnder(wood), isWalkable(t.game.worldMap, wood)]).toEqual([10, false, true]);
    t.pass(20);
    expect([...t.game.world.soil.values()].filter(isUnder)).toEqual([]);
  });

  test('two who talk on it talk on if they are still beside each other, and else it is over for both, and they are told', () => {
    const cells = footprint(SMITHY);
    const beside = cells.flatMap(([x, y]) => [[x + 1, y], [x, y + 1]].filter((c) => under.has(c.join())).map((c) => [[x, y], c]));
    const apart = beside.map(([[ax, ay], [bx, by]]) => {
      const t = placedTown([person('p:1', ax, ay), person('p:2', bx, by)], { world: { conversations: [talk('p:1', 'p:2')] } });
      t.input('setPlaced', SMITHY);
      const [p, q] = [t.p('p:1'), t.p('p:2')];
      const over = !closeEnough(p, q);
      expect(t.game.world.conversations.size).toBe(over ? 0 : 1);
      const told = t.game.events.filter((e) => (e.data as Told).kind === 'ended').flatMap((e) => e.to);
      expect([...new Set(told)].sort()).toEqual(over ? ['p:1', 'p:2'] : []);
      return over;
    });
    expect(new Set(apart)).toEqual(new Set([true, false]));
  });

  test('where one is being built nobody is moved; and nothing is put up where it does not fit', () => {
    const t = placedTown([person('p:1', LOT.x + 2, LOT.y + 2)]);
    t.input('setPlaced', { ...SMITHY, site: true });
    expect([t.p('p:1').position, t.game.events]).toEqual([{ x: LOT.x + 2, y: LOT.y + 2 }, []]);
    expect(() => t.input('setPlaced', { ...SMITHY, x: LOT.x + 1 })).toThrow("Bram's building site (a smithy)");
    expect(() => t.input('setPlaced', { kind: 'smithy', ...OTHER })).toThrow('is somebody');
    expect(() => t.input('setPlaced', { kind: 'castle', ...OTHER })).toThrow('Nobody can build a castle');
    // And its ground can't be tilled.
    const why = groundProblem(t.game.worldMap, LOT.x + 2, LOT.y + 3)!;
    expect(why).toEqual({ reason: 'thing', kind: 'building site' });
    expect(tillRefusal({ ok: false, ...why } as any, String)).toBe('That cell is part of a building site. Only plain grass can be tilled.');
    expect(() => t.input('till', { playerId: 'p:1', x: LOT.x + 2, y: LOT.y + 3 })).toThrow();
  });
});

const BAKERIES = () => standing({ kind: 'bakery', ...LOT }, { kind: 'bakery', ...OTHER });
const A = placedId('bakery', LOT.x, LOT.y);
const B = placedId('bakery', OTHER.x, OTHER.y);
const front = { x: LOT.x + 1, y: LOT.y + 6 };
const layout = LAYOUTS.bakeryRoom;
// A bakery has no spot for a chest: one stands on a cell of its floor that is free.
const SPOTS = [...layout.spots, { kind: 'chest', at: [4, 4] }];
const inRoom = (slot: number, [dx, dy]: number[]) => {
  const [x0, y0] = roomRect(slot, layout);
  return { x: x0 + dx, y: y0 + dy };
};
const inside = (id: string, building: string, slot: number, extra: Partial<SerializedPlayer> = {}) => {
  const { x, y } = inRoom(slot, layout.entry);
  return person(id, x, y, { inside: building, ...extra });
};

describe('its room', () => {
  test('is entered and left by its doors; walks in it keep to it; nobody in it sees anyone outside, or in another room', () => {
    const t = placedTown([person('p:1', front.x, front.y), inside('p:2', B, 1), person('p:3', front.x + 1, front.y + 1)], { placed: BAKERIES() });
    const before = t.game.world.serialize();
    t.input('useDoor', { playerId: 'p:1' });
    expect(t.p('p:1')).toMatchObject({ inside: A, position: inRoom(0, layout.entry) });
    const seen = visionEvents(before, t.game.world.serialize()).map((e) => e.data);
    expect(seen).toMatchObject([{ kind: 'outOfView', viewer: 'p:1', other: 'p:3' }, { kind: 'outOfView', viewer: 'p:3', other: 'p:1' }]);
    // To its far corner, on foot.
    const floor = layout.floor.map((cell) => inRoom(0, cell)).filter((cell) => isWalkable(t.game.worldMap, cell));
    t.input('moveTo', { playerId: 'p:1', destination: floor[0] });
    t.pass(15);
    expect(t.p('p:1').position).toEqual(floor[0]);
    // The town can't be walked to from there.
    t.input('moveTo', { playerId: 'p:1', destination: { x: front.x, y: front.y } });
    t.pass(15);
    expect([areaAt(t.game.worldMap.areas, t.p('p:1').position)?.id, t.p('p:1').inside]).toEqual([A, A]);
    t.input('moveTo', { playerId: 'p:1', destination: inRoom(0, layout.entry) });
    t.pass(15);
    t.input('useDoor', { playerId: 'p:1' });
    expect([t.p('p:1').inside, t.p('p:1').position]).toEqual([undefined, front]);
  });

  test('goods put down in it lie in it', () => {
    const t = placedTown([inside('p:1', A, 0, { carrying: { kind: 'wheat', count: 4 } })], { placed: BAKERIES() });
    t.input('drop', { playerId: 'p:1' });
    expect([...t.game.world.stacks.values()]).toMatchObject([{ kind: 'wheat', count: 4, area: A }]);
  });

  test('whoever comes to the town comes to the town, however many rooms there are', () => {
    const t = placedTown([]);
    for (let room = 0; room < 40; room++) t.game.world.placed.set(`${room}`, { id: `${room}`, kind: 'bakery', ...LOT, room, idleFor: 0 });
    t.game.rejoin('putUp');
    const spots = Array.from({ length: 200 }, () => arrivalSpot(t.game, NOW)!);
    const commonest = Math.max(...[...spots.reduce((n, { x, y }) => n.set(`${x},${y}`, (n.get(`${x},${y}`) ?? 0) + 1), new Map<string, number>()).values()]);
    expect(commonest / spots.length).toBeLessThan(0.1);
  });
});

describe('one is taken down', () => {
  test('whoever is in it is in front of its door, awake and at nothing, and is told, and those who talk there talk on; its goods lie there', () => {
    const at = inRoom(0, layout.entry);
    const ovenAt = inRoom(0, layout.spots.find((s) => s.kind === 'oven')!.at);
    const oven = placedId('oven', ovenAt.x, ovenAt.y);
    const t = placedTown(
      [
        inside('p:1', A, 0),
        inside('p:2', A, 0, { position: { x: at.x + 1, y: at.y }, sleep: { on: 'ground', since: 0 }, energy: { value: 20 } }),
        inside('p:3', A, 0, { position: { x: at.x - 1, y: at.y } }),
        person('p:4', front.x + 4, front.y + 1),
        inside('p:5', A, 0, { position: { x: at.x, y: at.y - 1 } }),
      ],
      { placed: BAKERIES(), world: { conversations: [talk('p:1', 'p:3')], stacks: [{ id: `stack:${at.x},${at.y - 1}`, kind: 'wheat', count: 2, x: at.x, y: at.y - 1, area: A }] } },
    );
    t.game.world.things.set(oven, { id: oven, burnsFor: 1000 });
    t.input('moveTo', { playerId: 'p:5', destination: { x: at.x, y: at.y - 2 } });
    t.game.events = [];
    t.input('setPlaced', { kind: 'bakery', ...LOT, gone: true });
    const { world, worldMap } = t.game;
    for (const id of ['p:1', 'p:2', 'p:3', 'p:5']) {
      const { position, inside: room, sleep, pathfinding } = t.p(id);
      expect([id, room, sleep, pathfinding, isWalkable(worldMap, position)]).toEqual([id, undefined, undefined, undefined, true]);
      expect(Math.hypot(position.x - front.x, position.y - front.y)).toBeLessThan(3);
      const told = t.game.events.filter((e) => (e.data as Told).playerId === id).map((e) => e.data as Told);
      expect(told.filter((e) => e.kind === 'movedAside')).toEqual([{ kind: 'movedAside', playerId: id, why: 'takenDown' }]);
    }
    expect(new Set(['p:1', 'p:2', 'p:3', 'p:5'].map((id) => JSON.stringify(t.p(id).position))).size).toBe(4);
    expect(world.conversations.size).toBe(1);
    expect([...world.placed.keys()].filter((id) => id === A || world.placed.get(id)!.area === A)).toEqual([]);
    expect(world.things.has(oven)).toBe(false);
    const lying = [...world.stacks.values()];
    // The wheat that lay in it, beside half of the planks and the nails it was built of.
    const count = (kind: string) => lying.reduce((sum, s) => sum + (s.kind === kind ? s.count : 0), 0);
    expect([lying.map(({ kind }) => kind).filter((kind, i, all) => all.indexOf(kind) === i).sort(), count('wheat'), count('plank'), count('nails')]).toEqual([['nails', 'plank', 'wheat'], 2, 45, 10]);
    const wheat = lying.find((s) => s.kind === 'wheat')!;
    expect(lying.every((s) => s.area === undefined)).toBe(true);
    for (const stack of lying) expect(isWalkable(worldMap, stack)).toBe(true);
    expect(Math.hypot(wheat.x - front.x, wheat.y - front.y)).toBeLessThan(3);
    t.pass(5);
    // The other's room is where it was, and the next one built has the one that is free.
    expect(world.placed.get(B)!.room).toBe(1);
    t.input('setPlaced', { kind: 'bakery', ...LOT, owner: BRAM });
    expect(world.placed.get(A)!.room).toBe(0);
  });

  test('what somebody stored in it lies in front of the door, theirs, and what is kept by the ids of its things is gone', () => {
    const t = placedTown([], { placed: BAKERIES() });
    const { world } = t.game;
    const { x, y } = inRoom(0, SPOTS.find((s) => s.kind === 'chest')!.at);
    const chest = addPlaced(world, { kind: 'chest', x, y, area: A });
    world.stores.set('chest of p:1', { store: chest.id, character: 'human p:1', items: [{ kind: 'flour', count: 7 }] });
    world.rents = { day: 1, paid: [{ character: 'human p:1', thing: chest.id }, { character: 'human p:1', thing: 'windmill' }] };
    t.game.rejoin('putUp');
    t.input('setPlaced', { kind: 'bakery', ...LOT, gone: true });
    expect([...world.stacks.values()].find((s) => s.kind === 'flour')).toMatchObject({ count: 7 });
    expect([...world.putBy.values()]).toMatchObject([{ what: 'flour', shares: [{ character: 'human p:1', count: 7 }] }]);
    expect([...world.stores.values()].some((s) => s.store === chest.id)).toBe(false);
    expect(world.rents!.paid).toEqual([{ character: 'human p:1', thing: 'windmill' }]);
  });

  describe('nothing of what was in it is lost', () => {
    const at = (kind: string, building = 0) => inRoom(building, SPOTS.find((s) => s.kind === kind)!.at);
    const OVEN = placedId('oven', at('oven').x, at('oven').y);
    /** A town with Bram's bakery, or nobody's, a chest in it, and these goods of each character in that. */
    const stocked = (stored: Record<string, Carrying[]>, { abandoned = false, players = [] as SerializedPlayer[], world = {} as Partial<SerializedWorld>, worldMap = map } = {}) => {
      const placed = standing({ kind: 'bakery', ...LOT, ...(abandoned ? { owner: undefined } : {}) });
      const chest = addPlaced({ placed }, { kind: 'chest', ...at('chest'), area: A });
      const t = placedTown(players, { placed, world, worldMap });
      for (const [character, items] of Object.entries(stored)) for (const item of items) setStored(t.game.world.stores, chest.id, character, item.kind, item);
      return { ...t, chest: chest.id, gone: () => t.input('setPlaced', { kind: 'bakery', ...LOT, gone: true }) };
    };
    const DRY = Object.keys(STACK_KINDS).filter((kind) => !spills(kind) && !(kind in BUILDS.bakery.takes));
    /** So many times what the arms hold, of every kind that can be stored, but for what the bakery itself leaves. */
    const armfuls = (n: number) => DRY.map((kind): Carrying => ({ kind, count: n * stackLimit(kind) }));
    const sum = (goods: Iterable<{ kind: string; count: number }>) => [...goods].reduce<Record<string, number>>((all, { kind, count }) => ({ ...all, [kind]: (all[kind] ?? 0) + count }), {});
    /** All there is on the ground and in what the town keeps, but for what the building was made of. */
    const left = ({ world }: Game) => sum([...world.stacks.values(), ...[...world.kept.values()].flatMap((k) => k.items)].filter((g) => !(g.kind in BUILDS.bakery.takes)));
    const allCanBeFetched = (game: Game) => {
      for (const { x, y, area } of game.world.stacks.values()) expect([x, y, area, inMainArea(game.worldMap, { x, y })]).toEqual([x, y, undefined, true]);
    };

    test.each<[number, string[]]>([[1, []], [20, ['human p:1']], [200, ['human p:1']]])('a chest with %i times what the arms hold of every kind: what finds no ground is kept for whose it is', (n, keptFor) => {
      const t = stocked({ 'human p:1': armfuls(n) });
      t.gone();
      expect(left(t.game)).toEqual(sum(armfuls(n)));
      expect([...t.game.world.kept.keys()].filter((c) => c !== BRAM.character)).toEqual(keptFor);
      allCanBeFetched(t.game);
    });

    test('tools are each as worn as they were, on the ground and at the board, where they are collected one by one', () => {
      const worn = Array.from({ length: 1500 }, (_, i) => ({ kind: 'mallet', count: 1, wear: 1 + (i % 99) }));
      const t = stocked({}, { players: [person('p:1', 3, 3)] });
      t.game.world.stores.set('of p:1', { store: t.chest, character: 'human p:1', items: worn });
      t.gone();
      const { stacks, kept } = t.game.world;
      const wears = () => [...[...stacks.values()].filter((s) => s.kind === 'mallet'), ...keptItems(kept, 'human p:1')].map((m) => m.wear!).sort((a, b) => a - b);
      expect(wears()).toEqual(worn.map((m) => m.wear).sort((a, b) => a - b));
      const items = keptItems(kept, 'human p:1');
      expect(items.length).toBeGreaterThan(100);
      const board = map.things!.find((x) => x.kind === 'board')!;
      const who = { ...t.p('p:1'), human: 'human p:1', position: { x: board.cells[0][0], y: board.cells[0][1] + 1 }, carrying: undefined } as Actor;
      const plan = planCollect(map.things!, kept, who);
      const [best] = leastWorn(items);
      expect(plan).toMatchObject({ ok: true, taken: 1, left: items.length - 1, gets: best, onto: 'belt' });
      applyCollect(kept, who, plan as CollectPlan & { ok: true });
      expect(who.belt).toEqual([best]);
      expect(keptItems(kept, 'human p:1')).toEqual(items.filter((i) => i !== best));
    });

    test('of several characters in one store, each is kept their own', () => {
      const [ann, bo] = [{ kind: 'flour', count: 40_000 }, { kind: 'flour', count: 30_000 }];
      const t = stocked({ 'human p:1': [ann], 'human p:2': [bo] });
      t.gone();
      const kept = ['human p:1', 'human p:2'].map((c) => t.game.world.kept.get(c)!.items);
      expect(left(t.game)).toEqual({ flour: 70_000 });
      expect(kept[1]).toEqual([{ kind: 'flour', count: 30_000 }]);
      expect(kept[0][0].count).toBeLessThan(40_000);
    });

    test('what is in its oven lies there as it is, and the logs that do not burn yet; the water is spilled', () => {
      const t = stocked({});
      t.game.world.things.set(OVEN, { id: OVEN, flour: 10, water: 5, holds: [{ kind: 'pumpkin', count: 4 }], burnsFor: 2.5 * FIRES.oven.logMs });
      t.gone();
      expect(left(t.game)).toEqual({ flour: 10, pumpkin: 4, wood: 2 });
      expect([...t.game.world.things.keys()]).toEqual([]);
      allCanBeFetched(t.game);
    });

    test('what is on a fire that is nobody\'s lies where it was', () => {
      const pit = { kind: 'fire pit', ...LOT };
      const t = placedTown([], { placed: standing({ ...pit, owner: undefined }) });
      const id = placedId('fire pit', LOT.x, LOT.y);
      t.game.world.things.set(id, { id, holds: [{ kind: 'potato', count: 3 }], burnsFor: FIRES['fire pit'].logMs });
      t.input('setPlaced', { ...pit, gone: true });
      // With half of the three logs that it was built of.
      expect(left(t.game)).toEqual({ potato: 3, wood: 2 });
    });

    /** Every cell near is taken by other goods. */
    const covered = () => {
      const near = footprint({ kind: 'mill', ...LOT }).flatMap(([x, y]) => Array.from({ length: 41 * 41 }, (_, i) => [x - 20 + (i % 41), y - 20 + Math.floor(i / 41)]));
      const cells = new Map(near.filter(([x, y]) => x >= 0 && y >= 0 && inMainArea(map, { x, y })).map(([x, y]) => [`stack:${x},${y}`, { x, y }]));
      return [...cells].map(([id, cell]) => ({ id, kind: 'berries', count: 10, ...cell }));
    };
    const floor = { ...at('chest'), y: at('chest').y + 1 };
    const onFloor = { id: `stack:${floor.x},${floor.y}`, kind: 'wheat', count: 9, ...floor, area: A };

    test('with no ground free, what lay on its floor and in its oven is kept for its owner; if it is nobody\'s, it lies further off', () => {
      for (const abandoned of [false, true]) {
        const stacks = covered();
        const t = stocked({}, { abandoned, world: { stacks: [...stacks, onFloor], things: [{ id: OVEN, flour: 8 }] } });
        t.gone();
        expect(left(t.game)).toEqual({ berries: 10 * stacks.length, wheat: 9, flour: 8 });
        expect(sum(t.game.world.kept.get(BRAM.character)?.items.filter((i) => !(i.kind in BUILDS.bakery.takes)) ?? [])).toEqual(abandoned ? {} : { wheat: 9, flour: 8 });
        allCanBeFetched(t.game);
      }
    });

    test('a tool that lay on its floor is kept as the tool it is, with nothing of where it lay', () => {
      const axe = { kind: 'wooden axe', count: 1, wear: 40 };
      const t = stocked({}, { world: { stacks: [...covered(), { ...onFloor, ...axe }] } });
      t.gone();
      expect(keptItems(t.game.world.kept, BRAM.character).filter((i) => i.kind === axe.kind)).toEqual([axe]);
    });

    test('on a map that closes the ground in front of its door, it lies where it can be fetched', () => {
      const closed = structuredClone(map);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if ((dx || dy) && !isUnder({ x: front.x + dx, y: front.y + dy })) closed.objectTiles[0][front.x + dx][front.y + dy] = 0;
      const t = stocked({ 'human p:1': [{ kind: 'flour', count: 7 }] }, { worldMap: closed });
      expect([isWalkable(t.game.worldMap, front), inMainArea(t.game.worldMap, front)]).toEqual([true, false]);
      t.gone();
      expect(left(t.game)).toEqual({ flour: 7 });
      expect(t.game.world.kept.has('human p:1')).toBe(false);
      allCanBeFetched(t.game);
    });

    test('a chest that is taken down by itself leaves its goods in the room, and what the floor has no room for is kept', () => {
      const t = stocked({ 'human p:1': [{ kind: 'flour', count: 10_000 }] });
      const { x, y } = at('chest');
      t.input('setPlaced', { kind: 'chest', x, y, gone: true });
      expect(left(t.game)).toEqual({ flour: 10_000 });
      expect([...t.game.world.stacks.values()].every((s) => s.area === A)).toBe(true);
      expect(t.game.world.kept.get('human p:1')!.items[0].count).toBeGreaterThan(5000);
    });

    test('whoever something is kept for is told so at once, or once they are in the town and their CLI knows of it; and nobody else is', () => {
      const t = stocked({ 'human p:1': armfuls(200), 'human p:2': armfuls(200), 'human p:4': armfuls(200) }, { players: [person('p:1', 3, 3, { knowsDebts: true }), person('p:2', 5, 3), person('p:3', 7, 3, { knowsDebts: true })] });
      t.gone();
      const TOLD = { kind: 'takenDown', playerId: 'p:1', name: "Bram's bakery", kept: true };
      expect(t.told('p:1')).toEqual([TOLD]);
      expect([t.told('p:2'), t.told('p:3')]).toEqual([[], []]);
      t.input('tellDebts', { playerId: 'p:2' });
      expect(t.told('p:2')).toEqual([{ ...TOLD, playerId: 'p:2' }]);
      expect(t.game.world.kept.get('human p:4')!.news).toEqual([{ news: 'takenDown', name: "Bram's bakery", kept: true }]);
      expect(t.game.world.kept.get('human p:1')!.told).toBe(true);
    });
  });

  test('whoever is in it is out of it even where the map has no ground left to stand on', () => {
    const t = placedTown([inside('p:1', A, 0)], { placed: BAKERIES() });
    const town = townOf(t.game, NOW);
    const shut = { ...map, objectTiles: map.objectTiles.map((layer) => layer.map((column) => column.map(() => 0))) };
    takeDown(Object.defineProperty({ ...town, rejoin: () => {} }, 'map', { value: shut }), A);
    expect([t.p('p:1').inside, t.p('p:1').position]).toEqual([undefined, front]);
  });

  test('half of what it was built of is left where it stood; where one was being built, all that was brought', () => {
    const built = placedTown([], { placed: standing(SMITHY) });
    built.input('setPlaced', { kind: 'smithy', ...LOT, gone: true });
    const wood = [...built.game.world.stacks.values()];
    expect(wood.reduce((sum, { count }) => sum + count, 0)).toBe(BUILDS.smithy.takes.wood / 2);
    expect(wood.every((s) => s.kind === 'wood' && Math.hypot(s.x - LOT.x, s.y - LOT.y) < 5)).toBe(true);
    const t = placedTown([], { placed: standing({ ...SMITHY, site: { brought: [{ kind: 'wood', count: 13 }], done: 0 } }) });
    t.input('setPlaced', { kind: 'smithy', ...LOT, gone: true });
    expect([...t.game.world.stacks.values()].map(({ kind, count }) => [kind, count])).toEqual([['wood', 13]]);
    expect(() => t.input('setPlaced', { kind: 'smithy', ...LOT, gone: true })).toThrow('Nothing called');
  });
});

describe('the map is changed as they stand (map:refresh)', () => {
  const renamed: SerializedWorldMap = { ...map, places: map.places!.slice(1) };

  test('they stand on it as before, and whoever is in a room is where they were', () => {
    const t = placedTown([inside('p:1', A, 0)], { placed: BAKERIES() });
    expect(applyMapRefresh(t.game, NOW, map)).toMatchObject({ changed: false });
    const before = t.p('p:1').position;
    expect(applyMapRefresh(t.game, NOW, renamed)).toEqual({ changed: true, relocated: [], replanned: [], takenDown: [] });
    expect([t.p('p:1').position, t.p('p:1').inside, isWalkable(t.game.worldMap, before)]).toEqual([before, A, true]);
    expect(t.game.world.placed.size).toBe(BAKERIES().size);
    // What is saved is the map alone.
    expect(t.game.takeDiff().worldMap!.width).toBe(map.width);
  });

  const blockedAt = (x: number, y: number) => {
    const blocked = structuredClone(map);
    blocked.objectTiles[0][x][y] = 0;
    return blocked;
  };

  test('one that only the gap round it is broken of stays, though it could not be built there now', () => {
    const t = placedTown([inside('p:1', A, 0)], { placed: BAKERIES() });
    const walled = blockedAt(LOT.x + 2, LOT.y - 1);
    expect(misfits('bakery', LOT, { map: walled, soil: new Map() })).toHaveLength(1);
    expect(applyMapRefresh(t.game, NOW, walled)).toMatchObject({ changed: true, takenDown: [] });
    expect([t.game.world.placed.has(A), t.p('p:1').inside]).toEqual([true, A]);
  });

  test('one that is taken down for it leaves all that went into it, and into what was fitted in it, and its owner is told why', () => {
    const [bram, rosa] = [person('p:1', 3, 3, { human: BRAM.character, knowsDebts: true }), person('p:2', 5, 3, { human: ROSA.character, knowsDebts: true })];
    const t = placedTown([bram, rosa], { placed: standing(SMITHY, { kind: 'workbench', ...OTHER, owner: ROSA }) });
    const changed = blockedAt(LOT.x + 2, LOT.y + 3);
    changed.objectTiles[0][OTHER.x][OTHER.y] = 0;
    expect(applyMapRefresh(t.game, NOW, changed).takenDown).toHaveLength(2);
    const wood = [...t.game.world.stacks.values()].reduce((sum, { count }) => sum + count, 0);
    expect(wood).toBe(BUILDS.smithy.takes.wood + BUILDS.workbench.takes.wood);
    expect(t.game.events.map((e) => e.data)).toEqual([
      { kind: 'takenDown', playerId: 'p:1', name: "Bram's smithy", newMap: true },
      { kind: 'takenDown', playerId: 'p:2', name: `the workbench at (${OTHER.x}, ${OTHER.y})`, newMap: true },
    ]);
  });

  test('one whose own ground is no longer plain grass is taken down, with whoever is in it put out; the rest stay', () => {
    const t = placedTown([inside('p:1', A, 0), inside('p:2', B, 1)], { placed: BAKERIES() });
    expect(applyMapRefresh(t.game, NOW, blockedAt(LOT.x + 2, LOT.y + 3))).toMatchObject({ changed: true, takenDown: [A] });
    expect(t.p('p:1').inside).toBeUndefined();
    expect(isWalkable(t.game.worldMap, t.p('p:1').position)).toBe(true);
    expect(t.p('p:2').inside).toBe(B);
    expect(t.game.world.placed.has(A)).toBe(false);
    expect(fittingsOf(t.game.world.placed, B).length).toBe(layout.spots.filter((s) => s.kind !== 'chest').length);
    t.pass(5);
  });
});

test('all that something is built of can lie on the ground, and be kept', () => {
  const materials = [...Object.values(BUILDS), ...Object.values(FITTINGS)].flatMap(({ takes = {} }) => Object.keys(takes));
  expect(materials.filter((kind) => !isStackKind(kind) || spills(kind))).toEqual([]);
});

test('a row of a kind that this release does not know is left out of the map, and kept', () => {
  const kiln = { id: 'kiln:3,3', kind: 'kiln', x: 3, y: 3, idleFor: 0 };
  const shelf = { id: 'counter:4,4', kind: 'counter', x: 4, y: 4, area: kiln.id, idleFor: 0 };
  const t = placedTown([], { placed: new Map([...standing(SMITHY), [kiln.id, kiln], [shelf.id, shelf]]) });
  // The smithy, its two doors and what is fitted in it.
  expect(t.game.worldMap.things.slice(map.things!.length).map((x) => x.kind)).toEqual(['smithy', 'door', 'door', 'furnace', 'anvil', 'counter']);
  expect(console.warn).toHaveBeenCalledTimes(1);
  expect(console.warn).toHaveBeenCalledWith('Left out of the map, as this release does not know what they are: kiln:3,3, counter:4,4');
  t.pass(1);
  expect(t.game.takeDiff().placed).toBeUndefined();
  expect([...t.game.world.placed.keys()]).toContain(kiln.id);
});

test('whoever is moved, or had something in what was taken down, is told of it in words', () => {
  const text = (data: object) => (tellEvent(0, { _id: 'e', at: 0, data: { playerId: 'p:1', ...data } } as any, 'p:1', (id) => ({ playerId: id, name: id }), 0) as any).text;
  expect(text({ kind: 'movedAside', why: 'putUp' })).toBe('Something was put up where you were, and you were moved to the nearest free ground.');
  expect(text({ kind: 'movedAside', why: 'takenDown' })).toBe('The building you were in was taken down. You are in front of where it stood.');
  expect(text({ kind: 'takenDown', name: "Bram's bakery", kept: true })).toBe("Bram's bakery was taken down. What there was no room for on the ground is kept for you at the board.");
  expect(text({ kind: 'takenDown', name: 'the workbench at (4, 5)', newMap: true })).toBe('The town has changed, and there is no ground any more for the workbench at (4, 5): it was taken down. All that it was made of lies where it stood.');
  expect(text({ kind: 'takenDown', name: "Bram's bakery", newMap: true, kept: true })).toMatch(/lies where it stood\. What there was no room for on the ground is kept for you at the board\.$/);
});
