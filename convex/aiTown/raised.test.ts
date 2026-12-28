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
import { Inside, insideOf, takeDown } from './takeDown';
import type { Game } from './game';
import { applyMapRefresh, inMainArea, isWalkable } from './mapRefresh';
import { Placed, addPlaced, finishPlaced, fittingsOf, placedId } from './placed';
import { BRAM, LOTS, NOW, ROSA, person, map, placedTown, standing } from './placedTown.forTests';
import { FITTINGS } from './fittings';
import { shelfKey } from './shelves';
import { isStackKind, spills } from './stacks';
import { setStored } from './stores';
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
  const { x, y } = inRoom(slot, layout.entry!);
  return person(id, x, y, { inside: building, ...extra });
};

describe('its room', () => {
  test('is entered and left by its doors; walks in it keep to it; nobody in it sees anyone outside, or in another room', () => {
    const t = placedTown([person('p:1', front.x, front.y), inside('p:2', B, 2), person('p:3', front.x + 1, front.y + 1)], { placed: BAKERIES() });
    const before = t.game.world.serialize();
    t.input('useDoor', { playerId: 'p:1' });
    expect(t.p('p:1')).toMatchObject({ inside: A, position: inRoom(0, layout.entry!) });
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
    t.input('moveTo', { playerId: 'p:1', destination: inRoom(0, layout.entry!) });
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
  test('whoever is in it is in front of its door, awake and at nothing, and is told, and those who talk there talk on; half of it lies there', () => {
    const at = inRoom(0, layout.entry!);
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
      { placed: BAKERIES(), world: { conversations: [talk('p:1', 'p:3')] } },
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
    // Half of the planks and the nails it was built of.
    const count = (kind: string) => lying.reduce((sum, s) => sum + (s.kind === kind ? s.count : 0), 0);
    expect([lying.map(({ kind }) => kind).filter((kind, i, all) => all.indexOf(kind) === i).sort(), count('plank'), count('nails')]).toEqual([['nails', 'plank'], 45, 10]);
    expect(lying.every((s) => s.area === undefined)).toBe(true);
    for (const stack of lying) expect(isWalkable(worldMap, stack)).toBe(true);
    t.pass(5);
    // The other's room is where it was, and the next one built has the one that is free.
    expect(world.placed.get(B)!.room).toBe(2);
    t.input('setPlaced', { kind: 'bakery', ...LOT, owner: BRAM });
    expect(world.placed.get(A)!.room).toBe(0);
  });

  describe('what is in it (the owner\'s decision of 2026-12-27)', () => {
    const at = (kind: string) => inRoom(0, SPOTS.find((s) => s.kind === kind)!.at);
    const [OVEN, COUNTER] = ['oven', 'counter'].map((kind) => placedId(kind, at(kind).x, at(kind).y));
    const floor = { x: at('chest').x, y: at('chest').y + 1 };
    const wheat = { id: `stack:${floor.x},${floor.y}`, kind: 'wheat', count: 9, ...floor, area: A };
    /** A town with a bakery, Bram's or abandoned, and a chest in it, unless it is `bare`. */
    const bakery = ({ abandoned = false, bare = false, world = {} as Partial<SerializedWorld> } = {}) => {
      const placed = standing({ kind: 'bakery', ...LOT, ...(abandoned ? { owner: undefined } : {}) });
      const chest = addPlaced({ placed }, { kind: 'chest', ...at('chest'), area: A }).id;
      if (bare) placed.delete(chest);
      return { ...placedTown([], { placed, world }), chest };
    };
    const FILLED: Record<string, [(t: ReturnType<typeof bakery>) => void, Inside]> = {
      'goods of anyone in a chest': [(t) => setStored(t.game.world.stores, t.chest, ROSA.character, 'flour', { kind: 'flour', count: 7 }), { at: 'chest', what: ['flour'] }],
      'goods in what is worked at': [(t) => t.game.world.things.set(OVEN, { id: OVEN, flour: 3, holds: [{ kind: 'pumpkin', count: 4 }] }), { at: 'oven', what: ['flour', 'pumpkin'] }],
      'wares, and goods that were brought, on the counter': [(t) => t.game.world.counters.set(shelfKey(COUNTER, BRAM.character), { counter: COUNTER, who: BRAM, wares: [{ kind: 'plank', price: 1, items: [{ kind: 'plank', count: 2 }] }], orders: [], waiting: [{ kind: 'wood', count: 1 }] }), { at: 'counter', what: ['plank', 'wood'] }],
      'coins that are set aside': [(t) => t.game.world.counters.set(shelfKey(COUNTER, BRAM.character), { counter: COUNTER, who: BRAM, wares: [], orders: [{ kind: 'wood', price: 2, left: 5 }], waiting: [] }), { coins: 10 }],
      'goods on the floor': [(t) => t.game.world.stacks.set(wheat.id, wheat), { at: 'floor', what: ['wheat'] }],
    };
    const blocked = structuredClone(map);
    blocked.objectTiles[0][LOT.x + 2][LOT.y + 3] = 0;
    const saved = ({ world }: Game) => [world.serialize(), world.rows()];

    test.each(Object.entries(FILLED))('%s: neither a host nor a new map takes it from its owner, and all is as it was', (_, [fill, inside]) => {
      const t = bakery();
      fill(t);
      const [before, mapBefore] = [saved(t.game), t.game.worldMap];
      expect(insideOf(townOf(t.game, NOW), A)).toEqual(expect.arrayContaining([inside, { furniture: ['chest'] }]));
      expect(() => t.input('setPlaced', { kind: 'bakery', ...LOT, gone: true })).toThrow(`Something is still in ${A}, which is someone's`);
      expect(() => applyMapRefresh(t.game, NOW, blocked)).toThrow(`the new one has no ground for Bram's bakery (${A}, owner: Bram), and there is something in it.`);
      expect(saved(t.game)).toEqual(before);
      expect(t.game.worldMap).toBe(mapBefore);
    });

    test('in an abandoned one all of it is lost, on a new map too, and what it was built of is not', () => {
      for (const newMap of [false, true]) {
        const t = bakery({ abandoned: true });
        for (const [fill] of Object.values(FILLED)) fill(t);
        if (newMap) expect(applyMapRefresh(t.game, NOW, blocked).takenDown).toEqual([A]);
        else t.input('setPlaced', { kind: 'bakery', ...LOT, gone: true });
        const { world } = t.game;
        expect(new Set([...world.stacks.values()].map((s) => s.kind))).toEqual(new Set(['plank', 'nails']));
        expect([world.stores.size, world.counters.size, world.things.size, world.kept.size]).toEqual([0, 0, 0, 0]);
      }
    });

    test('furniture has to be taken out first; on a new map, which is no fault of its owner\'s, it lies there whole', () => {
      const t = bakery();
      expect(() => t.input('setPlaced', { kind: 'bakery', ...LOT, gone: true })).toThrow('Something is still in');
      expect(applyMapRefresh(t.game, NOW, blocked).takenDown).toEqual([A]);
      expect([...t.game.world.stacks.values()].filter((s) => s.kind === 'chest')).toMatchObject([{ count: 1 }]);
    });

    test('water is no goods, nor are the logs of a fire: they lie there as far as they do not burn yet', () => {
      const t = bakery({ bare: true, world: { things: [{ id: OVEN, water: 5, burnsFor: 2.5 * FIRES.oven.logMs }] } });
      expect(insideOf(townOf(t.game, NOW), A)).toEqual([]);
      t.input('setPlaced', { kind: 'bakery', ...LOT, gone: true });
      expect([...t.game.world.stacks.values()].filter((s) => s.kind === 'wood').reduce((sum, s) => sum + s.count, 0)).toBe(2);
      expect(t.game.world.things.size).toBe(0);
    });

    test('what was paid for the use of something in it goes with it', () => {
      const t = bakery({ bare: true });
      t.game.world.rents = { day: 1, paid: [{ character: ROSA.character, thing: OVEN }, { character: ROSA.character, thing: 'windmill' }] };
      t.input('setPlaced', { kind: 'bakery', ...LOT, gone: true });
      expect(t.game.world.rents!.paid).toEqual([{ character: ROSA.character, thing: 'windmill' }]);
    });

    test('what is on a fire that is nobody\'s lies where it was', () => {
      const pit = { kind: 'fire pit', ...LOT };
      const t = placedTown([], { placed: standing({ ...pit, owner: undefined }) });
      const id = placedId('fire pit', LOT.x, LOT.y);
      t.game.world.things.set(id, { id, holds: [{ kind: 'potato', count: 3 }], burnsFor: FIRES['fire pit'].logMs });
      t.input('setPlaced', { ...pit, gone: true });
      const lying = [...t.game.world.stacks.values()].reduce<Record<string, number>>((all, { kind, count }) => ({ ...all, [kind]: (all[kind] ?? 0) + count }), {});
      // With half of the three logs that it was built of.
      expect(lying).toEqual({ potato: 3, wood: 2 });
    });

    test('with no ground free near it, its materials lie further off, where they can be fetched, and none are kept', () => {
      const near = footprint({ kind: 'mill', ...LOT }).flatMap(([x, y]) => Array.from({ length: 41 * 41 }, (_, i) => [x - 20 + (i % 41), y - 20 + Math.floor(i / 41)]));
      const cells = new Map(near.filter(([x, y]) => x >= 0 && y >= 0 && inMainArea(map, { x, y })).map(([x, y]) => [`stack:${x},${y}`, { x, y }]));
      const t = bakery({ bare: true, world: { stacks: [...cells].map(([id, cell]) => ({ id, kind: 'berries', count: 10, ...cell })) } });
      t.input('setPlaced', { kind: 'bakery', ...LOT, gone: true });
      const left = [...t.game.world.stacks.values()].filter((s) => s.kind !== 'berries');
      expect(left.reduce((sum, s) => sum + s.count, 0)).toBe(45 + 10);
      for (const { x, y, area } of left) expect([area, inMainArea(t.game.worldMap, { x, y })]).toEqual([undefined, true]);
      expect(t.game.world.kept.size).toBe(0);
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
      { kind: 'takenDown', playerId: 'p:1', name: "Bram's smithy" },
      { kind: 'takenDown', playerId: 'p:2', name: `the workbench at (${OTHER.x}, ${OTHER.y})` },
    ]);
  });

  test('one whose own ground is no longer plain grass is taken down, with whoever is in it put out; the rest stay', () => {
    const t = placedTown([inside('p:1', A, 0), inside('p:2', B, 2)], { placed: BAKERIES() });
    expect(applyMapRefresh(t.game, NOW, blockedAt(LOT.x + 2, LOT.y + 3))).toMatchObject({ changed: true, takenDown: [A] });
    expect(t.p('p:1').inside).toBeUndefined();
    expect(isWalkable(t.game.worldMap, t.p('p:1').position)).toBe(true);
    expect(t.p('p:2').inside).toBe(B);
    expect(t.game.world.placed.has(A)).toBe(false);
    expect(fittingsOf(t.game.world.placed, B).length).toBe(layout.spots.filter((s) => s.kind !== 'chest').length);
    t.pass(5);
  });
});

test('all that something is built of can lie on the ground', () => {
  const materials = [...Object.values(BUILDS), ...Object.values(FITTINGS)].flatMap(({ takes = {} }) => Object.keys(takes));
  expect(materials.filter((kind) => !isStackKind(kind) || spills(kind))).toEqual([]);
});

test('a row of a kind that this release does not know is left out of the map, and kept', () => {
  const kiln = { id: 'kiln:3,3', kind: 'kiln', x: 3, y: 3, idleFor: 0 };
  const shelf = { id: 'counter:4,4', kind: 'counter', x: 4, y: 4, area: kiln.id, idleFor: 0 };
  const t = placedTown([], { placed: new Map([...standing(SMITHY), [kiln.id, kiln], [shelf.id, shelf]]) });
  // The smithy, its two doors, its stairs on both floors and what is fitted in it.
  expect(t.game.worldMap.things.slice(map.things!.length).map((x) => x.kind)).toEqual(['smithy', 'door', 'door', 'stairs', 'stairs', 'furnace', 'anvil', 'counter']);
  expect(console.warn).toHaveBeenCalledTimes(1);
  expect(console.warn).toHaveBeenCalledWith('Left out of the map, as this release does not know what they are: kiln:3,3, counter:4,4');
  t.pass(1);
  expect(t.game.takeDiff().placed).toBeUndefined();
  expect([...t.game.world.placed.keys()]).toContain(kiln.id);
});

test('whoever is moved, or whose something was that a new map has no ground for, is told of it in words', () => {
  const text = (data: object) => (tellEvent(0, { _id: 'e', at: 0, data: { playerId: 'p:1', ...data } } as any, 'p:1', (id) => ({ playerId: id, name: id }), 0) as any).text;
  expect(text({ kind: 'movedAside', why: 'putUp' })).toBe('Something was put up where you were, and you were moved to the nearest free ground.');
  expect(text({ kind: 'movedAside', why: 'takenDown' })).toBe('The building you were in was taken down. You are in front of where it stood.');
  expect(text({ kind: 'takenDown', name: 'the workbench at (4, 5)' })).toBe('The town has changed, and there is no ground any more for the workbench at (4, 5): it was taken down. All that it was made of lies where it stood.');
});
