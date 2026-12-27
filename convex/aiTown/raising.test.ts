// Placing and raising what players build, as the engine runs it (town-beo.3, town-beo.4, town-p59.7, town-b4k.11). The rules on
// plain data are in building.test.ts, what the player API answers in api/building.test.ts, and that the engine and the
// API's replay agree in convex/commands.test.ts.
import { passedPlaced } from './asOf';
import { LAPSES_AFTER, PIECE_ENERGY, PIECE_MS, doorstep, piecesOf } from './building';
import { BUILDS, footprint } from './builds';
import { FIRES } from './fires';
import { isWalkable } from './mapRefresh';
import type { Placed } from './placed';
import { BRAM, LOTS, ROSA, map, person, placedTown, standing } from './placedTown.forTests';
import type { SerializedPlayer } from './player';
import { withinReach } from './reach';
import { plotIn } from './soil.forTests';
import { notDoneText } from './refusals';
import { LAYOUTS, slotCorner } from './rooms';

const SECONDS = PIECE_MS / 1000;
const [LOT, ELSEWHERE] = LOTS;
const MALLET = { kind: 'mallet', count: 1 };
const wood = (count: number) => ({ kind: 'wood', count });
const at = (kind: string, brought: Record<string, number>, done = 0, spot = LOT, owner: Placed['owner'] = BRAM) =>
  ({ kind, ...spot, owner, site: { brought: Object.entries(brought).map(([k, count]) => ({ kind: k, count })), done } });
/** Someone beside the lot, west of its second row. */
const beside = (id: string, extra: Partial<SerializedPlayer> = {}, dy = 1) => person(id, LOT.x - 1, LOT.y + dy, extra);

function town(players: SerializedPlayer[], opts: Parameters<typeof placedTown>[1] = {}) {
  const t = placedTown(players, opts);
  const attempt = (name: string, args: object) => {
    try {
      t.input(name, args);
      return 'done';
    } catch (e) {
      return (e as Error).message;
    }
  };
  const only = () => [...t.game.world.placed.values()].filter((p) => p.area === undefined);
  const lying = () => [...t.game.world.stacks.values()].map(({ kind, count }) => ({ kind, count }));
  return {
    ...t, attempt, only, lying,
    place: (id: string, kind: string, { x, y }: { x: number; y: number }) => attempt('placeSite', { playerId: id, kind, x, y }),
    work: (id: string) => attempt('work', { playerId: id, thingId: only()[0].id }),
    /** Without a tick of what else goes on between: only the game time passes. */
    skip: (ms: number) => t.game.happened(t.game.world.tickThings(ms)),
  };
}
const kinds = (events: any[]) => events.map((e) => e.kind);

describe('the ground is held (town-beo.3)', () => {
  test('whoever confirms owns the site; it can be walked across, and nobody else can build or till there', () => {
    const t = town([beside('p:1'), beside('p:2', {}, 2)]);
    expect(t.place('p:1', 'smithy', LOT)).toBe('done');
    expect(t.only()).toMatchObject([{ kind: 'smithy', ...LOT, owner: { character: 'human p:1' }, site: { brought: [], done: 0 } }]);
    for (const [x, y] of footprint({ kind: 'smithy', ...LOT })) expect(isWalkable(t.game.worldMap, { x, y })).toBe(true);
    expect(t.place('p:2', 'smithy', { x: LOT.x + 1, y: LOT.y + 1 })).toBe("Can't placeSite: misfit");
    t.p('p:2').position = { ...LOT };
    expect(t.attempt('till', { playerId: 'p:2', ...LOT })).toBe("Can't till: thing");
  });

  test('two confirm sites that overlap in the same step: the second is refused, and told why, by the cells', () => {
    const t = town([beside('p:1'), beside('p:2', {}, 2)]);
    expect(t.place('p:1', 'smithy', LOT)).toBe('done');
    expect(t.attempt('placeSite', { playerId: 'p:2', kind: 'smithy', x: LOT.x + 1, y: LOT.y, answered: { character: 'human p:2' } })).toBe("Can't placeSite: misfit");
    expect(t.only()).toHaveLength(1);
    const [told] = t.told('p:2').filter((e) => e.kind === 'notDone');
    expect(told).toMatchObject({ command: 'placeSite', reason: 'misfit', why: expect.stringMatching(/^A smithy can't stand there: .*\d+.* is .*building site/) });
  });

  test('one may hold as many as they like; a place out of sight, or from in a room, is refused', () => {
    const t = town([person('p:1', LOT.x - 1, LOT.y)]);
    expect(t.place('p:1', 'smithy', LOT)).toBe('done');
    t.p('p:1').position = { x: ELSEWHERE.x - 1, y: ELSEWHERE.y };
    expect(t.place('p:1', 'house', ELSEWHERE)).toBe('done');
    expect(t.only()).toHaveLength(2);
    const far = LOTS.find((l) => Math.hypot(l.x - ELSEWHERE.x, l.y - ELSEWHERE.y) > 14)!;
    expect(t.place('p:1', 'house', far)).toBe("Can't placeSite: outOfSight");
  });

  test('a site that nobody works on for a town day is gone, and what was brought lies there; its owner is told', () => {
    const t = town([beside('p:1', { human: BRAM.character })], { placed: standing(at('smithy', { wood: 20 }, 3)) });
    t.skip(LAPSES_AFTER - 1);
    expect(t.only()).toHaveLength(1);
    t.skip(1);
    expect([t.only(), t.lying().reduce((n, s) => n + s.count, 0)]).toEqual([[], 20]);
    expect(t.told('p:1')).toMatchObject([{ kind: 'lapsed', what: 'smithy', now: 'gone' }]);
    expect(t.place('p:1', 'smithy', LOT)).toBe('done');
  });

  test('work, and what is brought, begin the day anew', () => {
    const t = town([beside('p:1', { carrying: wood(5), belt: [MALLET] })], { placed: standing(at('smithy', { wood: 1 })) });
    t.skip(LAPSES_AFTER - 1000);
    expect(t.attempt('put', { playerId: 'p:1', into: 'building site' })).toBe('done');
    t.skip(LAPSES_AFTER - SECONDS * 1000 - 5000);
    expect(t.work('p:1')).toBe('done');
    t.pass(SECONDS + 1);
    t.skip(LAPSES_AFTER - 5000);
    expect(t.only()).toMatchObject([{ site: { done: 1 } }]);
  });
});

describe('a building is raised (town-beo.4)', () => {
  test('anyone brings what it is built of, and it takes no more than that; what it has no use for stays in their arms', () => {
    const t = town([beside('p:1', { carrying: wood(15) }), beside('p:2', { carrying: { kind: 'wheat', count: 3 } }, 2)], { placed: standing(at('smithy', { wood: 50 })) });
    const put = (id: string, count?: number) => t.attempt('put', { playerId: id, into: 'building site', ...(count ? { count } : {}) });
    expect([put('p:1', 4), put('p:1'), put('p:1'), put('p:2')]).toEqual(['done', 'done', "Can't put: wrongKind", "Can't put: wrongKind"]);
    expect([t.only()[0].site, t.p('p:1').carrying, t.p('p:2').carrying]).toEqual([{ brought: [wood(60)], done: 0 }, wood(5), { kind: 'wheat', count: 3 }]);
  });

  test('a piece takes 10 town minutes, a little energy and half a percent of the hammer; walking off keeps what is done', () => {
    const t = town([beside('p:1', { belt: [MALLET] })], { placed: standing(at('smithy', { wood: 20 })) });
    const energy = t.p('p:1').energy!.value;
    expect([t.work('p:1'), t.p('p:1').commitment?.kind]).toEqual(['done', 'build']);
    t.pass(SECONDS - 1);
    expect(t.only()[0].site!.done).toBe(0);
    t.pass(SECONDS + 2);
    expect([t.only()[0].site!.done, t.p('p:1').belt]).toEqual([2, [{ ...MALLET, wear: 1 }]]);
    const [spent, idle] = [energy - t.p('p:1').energy!.value, energy - town([person('p:1', LOT.x - 1, LOT.y)]).p('p:1').energy!.value];
    expect(spent - idle).toBeGreaterThanOrEqual(2 * PIECE_ENERGY);
    t.told('p:1');
    t.input('moveTo', { playerId: 'p:1', destination: { x: LOT.x - 2, y: LOT.y + 1 } });
    t.pass(1);
    expect(t.told('p:1').find((e) => e.kind === 'worked')).toMatchObject({ doing: 'building', thing: 'smithy', count: 2, reason: 'moved' });
    expect(t.only()[0].site!.done).toBe(2);
  });

  test('two with hammers do it in half the time, and never work in more than was brought', () => {
    const t = town([beside('p:1', { belt: [MALLET] }), beside('p:2', { belt: [MALLET] }, 2)], { placed: standing(at('smithy', { wood: 5 })) });
    expect([t.work('p:1'), t.work('p:2')]).toEqual(['done', 'done']);
    t.pass(2 * SECONDS + 1);
    expect(t.only()[0].site!.done).toBe(4);
    t.pass(SECONDS + 1);
    expect(t.only()[0].site!.done).toBe(5);
    expect([t.told('p:1'), t.p('p:1').crafting, t.p('p:2').crafting].slice(1)).toEqual([undefined, undefined]);
  });

  test('a worker with nothing left to work in stops, and is told so; so is one whose hammer breaks', () => {
    const t = town([beside('p:1', { belt: [MALLET] }), beside('p:2', { belt: [{ kind: 'copper hammer', count: 1, wear: 99.5 }] }, 2)], { placed: standing(at('smithy', { wood: 9 })) });
    t.work('p:2');
    t.pass(SECONDS + 1);
    const told = t.told('p:2');
    expect(told.find((e) => e.kind === 'toolBroke')).toMatchObject({ tool: 'copper hammer', scrap: { kind: 'copper scrap', count: 1 } });
    expect(told.find((e) => e.kind === 'worked')).toMatchObject({ reason: 'noHammer', count: 1 });
    expect([t.p('p:2').belt, t.lying(), t.work('p:2')]).toEqual([undefined, [{ kind: 'copper scrap', count: 1 }], "Can't work: noHammer"]);
    t.game.world.placed.get(t.only()[0].id)!.site!.done = 8;
    t.work('p:1');
    t.pass(SECONDS + 1);
    expect(t.told('p:1').find((e) => e.kind === 'worked')).toMatchObject({ reason: 'noMaterials', count: 1, text: expect.not.stringMatching(/60|51/) });
    expect(t.work('p:1')).toBe("Can't work: noMaterials");
  });

  test('of a mill, the last plank waits for the nails, whoever works', () => {
    const t = town([beside('p:1', { belt: [MALLET], carrying: { kind: 'nails', count: 9 } }), beside('p:2', { belt: [MALLET] }, 2)], { placed: standing(at('mill', { plank: 90, nails: 11 }, 88)) });
    t.work('p:1');
    t.work('p:2');
    t.pass(2 * SECONDS + 1);
    expect(t.only()[0].site!.done).toBe(89);
    expect(t.attempt('put', { playerId: 'p:1', into: 'building site' })).toBe('done');
    expect(t.work('p:1')).toBe('done');
    t.pass(SECONDS + 1);
    expect(t.only()[0].site).toBeUndefined();
  });

  test('at the last piece it stands: people and goods on its ground are beside it, a walk goes round it, and the owner and the workers are told', () => {
    const inIt = { x: LOT.x + 2, y: LOT.y + 3 };
    const t = town(
      [beside('p:1', { belt: [MALLET] }), beside('p:2', { belt: [MALLET] }, 2), person('p:3', inIt.x, inIt.y, { human: BRAM.character }), person('p:4', LOT.x - 2, LOT.y + 3)],
      { placed: standing(at('smithy', { wood: 60 }, 59)), world: { stacks: [{ id: 's', kind: 'wheat', count: 4, x: inIt.x, y: inIt.y }] } },
    );
    t.work('p:1');
    t.work('p:2');
    t.pass(SECONDS - 2);
    t.input('moveTo', { playerId: 'p:4', destination: { x: LOT.x + 6, y: LOT.y + 3 } });
    t.pass(3);
    expect(t.only()[0]).toMatchObject({ kind: 'smithy', owner: BRAM });
    expect(t.only()[0].site).toBeUndefined();
    const events = t.game.events.splice(0).map((e) => e.data as any).concat(t.events);
    const of = (id: string) => events.filter((e) => e.playerId === id && ['worked', 'built', 'movedAside'].includes(e.kind));
    expect(of('p:1')).toMatchObject([{ kind: 'worked', reason: 'done' }, { kind: 'built', mine: false }]);
    expect(kinds(of('p:2'))).toEqual(['worked', 'built']);
    expect(of('p:3')).toMatchObject([{ kind: 'movedAside', why: 'putUp' }, { kind: 'built', mine: true }]);
    expect(isWalkable(t.game.worldMap, t.p('p:3').position)).toBe(true);
    const [stack] = [...t.game.world.stacks.values()];
    expect([stack.count, isWalkable(t.game.worldMap, stack)]).toEqual([4, true]);
    // `pass` sees to it that nobody is ever on blocked ground.
    t.pass(20);
    expect(t.p('p:4').position).toEqual({ x: LOT.x + 6, y: LOT.y + 3 });
  });

  /** The game once the last piece of a building is worked in, and the building. */
  const raised = (kind: string) => {
    const t = town([beside('p:1', { belt: [MALLET] })], { placed: standing(at(kind, BUILDS[kind].takes, piecesOf(kind) - 1)) });
    expect(t.work('p:1')).toBe('done');
    t.pass(SECONDS + 1);
    const [building] = t.only();
    expect(building.site).toBeUndefined();
    const fitted = Object.fromEntries([...t.game.world.placed.values()].filter((p) => p.area === building.id).map(({ kind, x, y }) => [kind, { x, y }]));
    return { t, building, fitted };
  };

  test.each([
    ['smithy', 'smithyRoom', ['furnace', 'anvil', 'counter']],
    ['mill', 'millRoom', ['millstone', 'counter']],
    ['bakery', 'bakeryRoom', ['oven', 'counter']],
    ['house', 'houseRoom', ['fireplace', 'counter']],
  ] as const)('a %s has its room from then on, with what comes with it at its places there, and its door leads in and out', (kind, room, comesWithIt) => {
    const { t, building, fitted } = raised(kind);
    const { entry, exit, spots } = LAYOUTS[room];
    const corner = slotCorner(0);
    const inRoom = ([dx, dy]: number[]) => ({ x: corner.x + dx, y: corner.y + dy });
    expect([BUILDS[kind].room, building.room]).toEqual([room, 0]);
    expect(fitted).toEqual(Object.fromEntries(comesWithIt.map((fitting) => [fitting, inRoom(spots.find((s) => s.kind === fitting)!.at)])));
    const { front } = doorstep(building)!;
    const p = t.p('p:1');
    p.position = { ...front };
    expect(t.attempt('useDoor', { playerId: 'p:1' })).toBe('done');
    expect([p.inside, p.position]).toEqual([building.id, inRoom(entry)]);
    t.input('moveTo', { playerId: 'p:1', destination: inRoom(exit) });
    t.pass(5);
    expect(t.attempt('useDoor', { playerId: 'p:1' })).toBe('done');
    expect([p.inside, p.position]).toEqual([undefined, front]);
  });

  test('a sawmill has no room: its counter and its saw bench stand in the shed, and are reached from in front of it', () => {
    const { t, building, fitted } = raised('sawmill');
    expect([building.room, t.game.worldMap.areas]).toEqual([undefined, map.areas]);
    expect(fitted).toEqual({ counter: { x: LOT.x + 1, y: LOT.y + 3 }, 'saw bench': { x: LOT.x + 2, y: LOT.y + 3 } });
    const things = t.game.worldMap.things!.filter(({ kind }) => kind in fitted);
    const front = { x: LOT.x + 1, y: LOT.y + 4 };
    const near = things.filter((thing) => thing.area === undefined && withinReach(front, thing)).map((thing) => thing.kind).sort();
    expect([isWalkable(t.game.worldMap, front), near]).toEqual([true, ['counter', 'saw bench']]);
    t.p('p:1').position = front;
    expect(t.attempt('useDoor', { playerId: 'p:1' })).not.toBe('done');
  });

  test('the owner takes a site down and has back all that was brought; nobody else can', () => {
    const t = town([beside('p:1', { human: BRAM.character }), beside('p:2', { human: ROSA.character }, 2)], { placed: standing(at('mill', { plank: 30, nails: 7 }, 12)) });
    expect(t.attempt('takeDown', { playerId: 'p:2' })).toBe("Can't takeDown: notYours");
    expect(t.attempt('takeDown', { playerId: 'p:1' })).toBe('done');
    const count = (kind: string) => t.lying().filter((s) => s.kind === kind).reduce((n, s) => n + s.count, 0);
    expect([t.only(), count('plank'), count('nails')]).toEqual([[], 30, 7]);
  });
});

test('what they were answered is done and then was not is told in words, of each command', () => {
  const t = town([beside('p:1')]);
  const answered = { character: 'human p:1' };
  t.attempt('placeSite', { playerId: 'p:1', kind: 'smithy', x: 0, y: 0, answered });
  t.attempt('work', { playerId: 'p:1', thingId: 'smithy:1,1', answered });
  t.attempt('work', { playerId: 'p:1', site: { kind: 'fire pit', x: LOT.x + 5, y: LOT.y }, answered });
  t.attempt('takeDown', { playerId: 'p:1', answered });
  expect(t.told('p:1').filter((e) => e.kind === 'notDone').map((e) => notDoneText(e))).toEqual([
    expect.stringMatching(/^You did not mark the ground after all\. Why, at the time: (You can't see|A smithy can't stand)/),
    "You did not build after all. Why, at the time: There's no building site within reach.",
    expect.stringMatching(/^You did not build after all\. Why, at the time: A campfire is built where you are/),
    "You did not take the building site down after all. Why, at the time: There's nothing of yours to take down within reach.",
  ]);
});

describe('with bare hands: a campfire and a workbench (town-b4k.11, town-p59.7)', () => {
  const SPOT = { x: LOT.x + 2, y: LOT.y + 2 };
  const build = (t: ReturnType<typeof town>, id: string, kind: string, spot = SPOT) => t.attempt('work', { playerId: id, site: { kind, ...spot } });

  test('a campfire of 3 logs from the arms is nobody\'s, and stands unlit until a log is put in', () => {
    const t = town([person('p:1', SPOT.x - 1, SPOT.y, { carrying: wood(4) }), person('p:2', SPOT.x + 1, SPOT.y)]);
    expect(build(t, 'p:1', 'fire pit')).toBe('done');
    expect([t.p('p:1').carrying, t.only()[0].owner, t.only()[0].site]).toEqual([wood(1), undefined, { brought: [wood(3)], done: 0 }]);
    t.pass(3 * SECONDS + 1);
    const [fire] = t.only();
    expect([fire.site, t.game.world.things.get(fire.id)]).toEqual([undefined, undefined]);
    expect(t.told('p:1').find((e) => e.kind === 'worked')).toMatchObject({ reason: 'done', text: expect.stringContaining('not lit') });
    expect(t.attempt('put', { playerId: 'p:1', into: 'fire pit' })).toBe('done');
    expect(t.game.world.things.get(fire.id)?.burnsFor).toBe(FIRES['fire pit'].logMs);
  });

  test('two share the work on one', () => {
    const t = town([person('p:1', SPOT.x - 1, SPOT.y, { carrying: wood(3) }), person('p:2', SPOT.x + 1, SPOT.y)]);
    build(t, 'p:1', 'fire pit');
    expect(t.work('p:2')).toBe('done');
    t.pass(2 * SECONDS + 1);
    expect(t.only()[0].site).toBeUndefined();
  });

  test('a campfire is gone a day after it last burned, however long that was', () => {
    const t = town([person('p:1', SPOT.x - 1, SPOT.y)], { placed: standing({ kind: 'fire pit', ...SPOT, owner: undefined }) });
    const [{ id }] = t.only();
    t.game.world.things.set(id, { id, burnsFor: 2 * LAPSES_AFTER });
    t.skip(1.5 * LAPSES_AFTER);
    t.skip(1.5 * LAPSES_AFTER - 1);
    expect(t.only()).toHaveLength(1);
    t.skip(1);
    expect(t.only()).toEqual([]);
  });

  test('the time since it burned is the same counted in ticks and all at once, as a saved row is read', () => {
    const row = { id: 'fire-pit:1,1', kind: 'fire pit', x: 1, y: 1, idleFor: 700, state: { burnsFor: 1000 }, asOf: 0 };
    let ticked = row as Parameters<typeof passedPlaced>[0];
    for (let past = 0; past < 1600; past += 16) ticked = passedPlaced(ticked, 16);
    expect([ticked, passedPlaced(row, 1600)]).toEqual([{ ...row, state: undefined, idleFor: 600, asOf: 1600 }, { ...row, state: undefined, idleFor: 600, asOf: 1600 }]);
    expect(passedPlaced(row, 900).idleFor).toBe(0);
  });

  test('with fewer logs it is begun, and waits for more from anyone', () => {
    const t = town([person('p:1', SPOT.x - 1, SPOT.y, { carrying: wood(4) }), person('p:2', SPOT.x + 1, SPOT.y, { carrying: wood(9) })]);
    expect(build(t, 'p:1', 'workbench')).toBe('done');
    t.pass(4 * SECONDS + 1);
    expect([t.only()[0].site!.done, t.only()[0].owner?.character, t.told('p:1').find((e) => e.kind === 'worked')?.reason]).toEqual([4, 'human p:1', 'noMaterials']);
    expect(t.attempt('put', { playerId: 'p:2', into: 'building site' })).toBe('done');
    expect([t.p('p:2').carrying, t.work('p:2')]).toEqual([wood(3), 'done']);
    t.pass(6 * SECONDS + 1);
    expect(t.only()).toMatchObject([{ kind: 'workbench', owner: { character: 'human p:1' } }]);
    expect(t.only()[0].site).toBeUndefined();
  });

  test('it needs plain grass, a gap all round, and to be next to them; soil in the gap is fine', () => {
    const t = town([person('p:1', SPOT.x - 1, SPOT.y, { carrying: wood(9) })], { placed: standing({ kind: 'fire pit', x: SPOT.x + 1, y: SPOT.y, owner: undefined }), soil: [plotIn(SPOT.x - 2, SPOT.y, 'bare', 'wheat', 'human p:2')] });
    expect(build(t, 'p:1', 'fire pit')).toBe("Can't work: misfit");
    expect(build(t, 'p:1', 'fire pit', { x: SPOT.x - 2, y: SPOT.y })).toBe("Can't work: misfit");
    expect(build(t, 'p:1', 'fire pit', { x: SPOT.x + 3, y: SPOT.y })).toBe("Can't work: outOfReach");
    expect(build(t, 'p:1', 'smithy')).not.toBe('done');
    expect(build(t, 'p:1', 'fire pit', { x: SPOT.x - 1, y: SPOT.y - 1 })).toBe('done');
  });
});
