// SPIKE (FND-0, Q6): the API's replay and the engine, with placed rows. The API's town is a double of carryState's. Throwaway.
import { defaultWorldMap } from '../map';
import { Town, command, replay, townOf } from './command';
import { COMMANDS } from './commands';
import { Game } from './game';
import { Placed, fittingCorners, mapNow } from './mapNow';
import { clearBlocked, inMainArea } from './mapRefresh';

const map = defaultWorldMap();
const [X, Y] = fittingCorners(map, { x0: 0, y0: 0, x1: 63, y1: 47 }).find(([x, y]) => inMainArea(map, { x: x + 2, y: y + 2 }))!;
const SITE: Placed = { id: 'site', kind: 'smithy', x: X, y: Y, site: true };
type Built = Town & { placed: Map<string, Placed>; rejoin: () => void };

// Two commands as the design has them: apply changes the rows and joins again.
const takeDown: any = command({ args: {}, plan: () => ({ ok: true }) as { ok: true }, apply: (town: Town) => { (town as Built).placed.delete('site'); (town as Built).rejoin(); } });
const build: any = command({ args: {}, plan: () => ({ ok: true }) as { ok: true }, apply: (town: Town) => { (town as Built).placed.set('site', SITE); (town as Built).rejoin(); } });
const LIST: Record<string, any> = { ...COMMANDS, takeDown, build };

function game() {
  const g = new Game({ _id: 'e', _creationTime: 0, generationNumber: 0, running: true } as any, 'w' as any, {
    world: {
      nextId: 100, conversations: [], agents: [],
      players: [{ id: 'p:1', human: 'h', lastInput: 0, position: { x: X + 2, y: Y + 2 }, facing: { dx: 1, dy: 0 }, speed: 0, hunger: { value: 100 }, energy: { value: 90 } }],
    },
    playerDescriptions: [], agentDescriptions: [], worldMap: map,
  } as any);
  return g;
}

/** How a town reads its map. frozen: as townOf and carryState have it today; getters: as the design has carryState. */
function townWith(how: 'engine, townOf as it is' | 'engine, getters' | 'replay, frozen' | 'replay, getters', placed: Map<string, Placed>) {
  const g = game();
  if (how.startsWith('engine')) {
    g.worldMap.rejoin(placed, g.world.things);
    const rejoin = () => { g.worldMap.rejoin(placed, g.world.things); clearBlocked(g, 1000); };
    const town: any = townOf(g, 1000);
    if (how === 'engine, getters') Object.defineProperty(town, 'things', { get: () => g.worldMap.things });
    return { g, town: Object.assign(town, { placed, rejoin }) as Built };
  }
  // The replay: no Game's map; the stored one joined by the closure.
  let joined = mapNow(map, placed, g.world.things);
  const town: any = { ...townOf(g, 1000), placed, things: joined.things, map: joined, rejoin: () => { joined = mapNow(map, placed, g.world.things); } };
  if (how === 'replay, getters') {
    Object.defineProperty(town, 'things', { get: () => joined.things, enumerable: true });
    Object.defineProperty(town, 'map', { get: () => joined, enumerable: true });
  }
  return { g, town: town as Built };
}
const till = { playerId: 'p:1', x: X + 2, y: Y + 2 };
const run = (how: Parameters<typeof townWith>[0], first: 'takeDown' | 'build') => {
  const { g, town } = townWith(how, new Map(first === 'takeDown' ? [['site', SITE]] : []));
  replay(LIST[first], town, {});
  const kinds = town.things.filter((t) => t.kind === 'building site').length;
  const plan = LIST.till.plan(town, till);
  replay(LIST.till, town, till);
  return { sites: kinds, till: plan.ok ? 'begun' : plan.reason, tilling: !!g.world.players.get('p:1' as any)!.tilling };
};

test('with getters on both sides, a site placed or taken down by a command before is seen by the one after, alike', () => {
  for (const how of ['engine, getters', 'replay, getters'] as const) {
    expect(run(how, 'takeDown')).toEqual({ sites: 0, till: 'begun', tilling: true });
    expect(run(how, 'build')).toEqual({ sites: 1, till: 'thing', tilling: false });
  }
});

test('with the map frozen as the replay begins, as now, it says the opposite of the engine', () => {
  expect(run('replay, frozen', 'takeDown')).toEqual({ sites: 1, till: 'thing', tilling: false });
  expect(run('replay, frozen', 'build')).toEqual({ sites: 0, till: 'begun', tilling: true });
});

test('in the engine townOf keeps the list of things it was made with: `map` is right after a rejoin and `things` is not', () => {
  const { g, town } = townWith('engine, townOf as it is', new Map());
  replay(build, town, {});
  expect(g.worldMap.things.filter((t) => t.kind === 'building site')).toHaveLength(1);
  expect(town.things.filter((t) => t.kind === 'building site')).toHaveLength(0);
  expect(town.map!.things!.filter((t) => t.kind === 'building site')).toHaveLength(1);
});

test('spreading a town with getters freezes it (as townFor does), and planning on the map of the saved world, not of the commands sent, misses them', () => {
  const { town } = townWith('replay, getters', new Map());
  const before = { ...town };
  replay(build, town, {});
  expect(LIST.till.plan(before, till).ok).toBe(true);
  expect(LIST.till.plan(town, till)).toMatchObject({ ok: false, reason: 'thing' });
  // townFor after the replay, with loadMap's map: the saved world has no site yet.
  const saved = mapNow(map, new Map(), new Map());
  expect(LIST.till.plan({ ...town, things: saved.things!, map: saved }, till).ok).toBe(true);
  // townFor after the replay, with only nameOf its own.
  expect(LIST.till.plan({ ...town, nameOf: () => 'x' }, till).ok).toBe(false);
});

test('a command whose apply raises a blocker moves people in the engine and not in the replay', () => {
  const at = (how: 'engine, getters' | 'replay, getters') => {
    const { g, town } = townWith(how, new Map());
    town.placed.set('b', { id: 'b', kind: 'smithy', x: X, y: Y });
    town.rejoin();
    return g.world.players.get('p:1' as any)!.position;
  };
  expect(at('replay, getters')).toEqual({ x: X + 2, y: Y + 2 });
  expect(at('engine, getters')).not.toEqual({ x: X + 2, y: Y + 2 });
});
