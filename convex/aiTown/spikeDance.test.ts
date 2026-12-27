// SPIKE (FND-0): two walkers who meet head on in the one-cell gap round a building. Throwaway.
import { jest } from '@jest/globals';
import { defaultWorldMap } from '../map';
import { Game } from './game';
import { inMainArea } from './mapRefresh';
import { Placed, fittingCorners, footprint } from './mapNow';

const map = defaultWorldMap();
const spots = fittingCorners(map, { x0: 0, y0: 0, x1: 63, y1: 47 });

/** Pairs walk to where the other set out from, across a building; how long until both have ended, and how it went. */
function swap(placed: Placed | undefined, a: number[], b: number[], seed0: number, limit = 300) {
  let seed = seed0 * 7919;
  jest.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const players = [a, b].map(([x, y], i) => ({ id: `p:${i + 1}`, human: `h${i}`, lastInput: 0, position: { x, y }, facing: { dx: 1, dy: 0 }, speed: 0 }));
  const game = new Game({ _id: 'e', _creationTime: 0, generationNumber: 0, running: true } as any, 'w' as any, {
    world: { nextId: 100, players, conversations: [], agents: [] }, playerDescriptions: [], agentDescriptions: [], worldMap: map,
  });
  if (placed) game.worldMap.rejoin(new Map([[placed.id, placed]]), new Map());
  let now = 1000;
  [b, a].forEach(([x, y], i) => game.handleInput(now, 'moveTo', { playerId: `p:${i + 1}`, destination: { x, y } }));
  const ps = [...game.world.players.values()];
  const trail: string[] = [];
  let s = 0;
  for (; s < limit && ps.some((p) => p.pathfinding); s++) {
    game.beginStep(now);
    for (const p of ps) p.lastInput = now;
    for (const end = now + 1000; now < end; ) game.tick((now += 16));
    trail.push(ps.map((p) => `${p.position.x.toFixed(1)},${p.position.y.toFixed(1)}`).join(' | '));
  }
  return { seconds: s, over: !ps.some((p) => p.pathfinding), trail };
}

test('two who swap sides of a building at (44, 6), by the sign at (42, 7), step out of each other\'s way for minutes; without it they are there in seconds', () => {
  for (const how of ['log', 'warn', 'debug'] as const) jest.spyOn(console, how).mockImplementation(() => {});
  const p: Placed = { id: 'b', kind: 'smithy', x: 44, y: 6 };
  const over = [1, 2, 3].map((seed) => [p, undefined].map((built) => swap(built, [46, 5], [45, 12], seed, 600)).map(({ seconds, over }) => ({ seconds, over })));
  process.stdout.write(`SPIKE dance: ${JSON.stringify(over)}\n`);
  expect(over.every(([built]) => built.seconds > 120)).toBe(true);
  expect(over.every(([, never]) => never.over && never.seconds < 60)).toBe(true);
}, 600000);

// 204 pairs over 17 places took 51 s: 1 endless (300 s), 10 longer than a minute; none of either without the building.
test.skip('two who swap sides across a building, at every fourth place', () => {
  for (const how of ['log', 'warn', 'debug'] as const) jest.spyOn(console, how).mockImplementation(() => {});
  const say = (what: unknown) => process.stdout.write(`SPIKE dance: ${JSON.stringify(what)}\n`);
  let shown = 0;
  for (const built of [true, false]) {
    let [n, endless, long] = [0, 0, 0];
    const at = new Set<string>();
    for (const [x, y] of spots.filter((_, i) => i % 4 === 0)) {
      const p: Placed = { id: 'b', kind: 'smithy', x, y };
      const own = new Set(footprint(p).map(String));
      // On the ring's middle, side against side.
      for (const [a, b] of [[[x - 1, y + 2], [x + 5, y + 2]], [[x + 2, y - 1], [x + 2, y + 6]], [[x - 1, y + 2], [x + 5, y + 3]], [[x + 2, y - 1], [x + 1, y + 6]]]) {
        if (![a, b].every(([cx, cy]) => inMainArea(map, { x: cx, y: cy }) && !own.has(String([cx, cy])))) continue;
        for (const seed of [1, 2, 3]) {
          const r = swap(built ? p : undefined, a, b, seed);
          n++;
          if (r.seconds > 60) long++;
          if (!r.over) { endless++; at.add(`${x},${y}`); if (built && shown++ < 1) say({ x, y, a, b, trail: r.trail.slice(0, 40), later: r.trail.slice(-12) }); }
        }
      }
    }
    say({ built, n, long, endless, at: [...at] });
  }
}, 600000);
