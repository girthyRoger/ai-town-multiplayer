// SPIKE (FND-0, Q5): what it costs. Prints; the numbers are in SPIKE-RESULT.md. Throwaway.
import { defaultWorldMap } from '../map';
import { areaAt } from './areas';
import { groundProblem } from './farming';
import { Placed, badCells, fittingCorners, mapNow, openPatches, templateOf } from './mapNow';
import { inMainArea, nearestWalkable } from './mapRefresh';
import { shortestWalk } from './meeting';
import { approachCell } from './vision';
import { waterEdge } from './water';
import { SerializedWorldMap, WorldMap } from './worldMap';

const map = defaultWorldMap();
const templates = { bakery: templateOf(map, 'bakery'), 'west-house': templateOf(map, 'west-house') };
const spots = fittingCorners(map, { x0: 0, y0: 0, x1: 63, y1: 47 });
const forty = new Map<string, Placed>(Array.from({ length: 40 }, (_, i) => {
  const [x, y] = spots[(i * 7) % spots.length];
  return [`b${i}`, { id: `b${i}`, kind: i % 2 ? 'house' : 'smithy', x, y, room: i }];
}));
const NONE = new Map();
const round = (n: number) => Math.round(n * 1000) / 1000;
function time(what: string, f: () => unknown, n = 200) {
  const ms = Array.from({ length: n }, () => {
    const t = performance.now();
    f();
    return performance.now() - t;
  });
  const sorted = [...ms].sort((a, b) => a - b);
  const r = { first: round(ms[0]), median: round(sorted[n >> 1]), p95: round(sorted[Math.floor(n * 0.95)]) };
  process.stdout.write(`SPIKE ms ${what}: ${JSON.stringify(r)}\n`);
  return r;
}
const anew = (m: SerializedWorldMap) => ({ ...m, objectTiles: [...m.objectTiles] });

test('cost', () => {
  time('mapNow, 40 buildings with rooms', () => mapNow(map, forty, NONE, templates));
  time('mapNow, 40 buildings, no rooms', () => mapNow(map, new Map([...forty].map(([k, { room: _, ...p }]) => [k, p])), NONE, templates));
  time('mapNow, one building with a room', () => mapNow(map, new Map([...forty].slice(0, 1)), NONE, templates));
  const wide = mapNow(map, forty, NONE, templates);
  const views = [[10, 10], [32, 24], [50, 12], [20, 36], [46, 34]].map(([x, y]) => ({ x0: x - 12, y0: y - 12, x1: x + 12, y1: y + 12 }));
  let i = 0;
  const each = () => views[i++ % views.length];
  time('openPatches 25x25, fast grass test, committed map', () => openPatches(map, each()));
  time('openPatches 25x25, groundProblem, committed map', () => openPatches(map, each(), undefined, (x, y) => !!groundProblem(map, x, y)));
  time('openPatches 25x25, fast grass test, 40 buildings', () => openPatches(wide, each()));
  time('openPatches 25x25, groundProblem, 40 buildings', () => openPatches(wide, each(), undefined, (x, y) => !!groundProblem(wide, x, y)));
  time('of which badCells, fast', () => badCells(map, each(), new Set()));
  for (const [name, m] of [['108 wide', map], [`${wide.width} wide`, wide]] as const) {
    time(`main area, cache missed, ${name}`, () => inMainArea(anew(m), { x: 30, y: 30 }), 60);
    time(`water edge, cache missed, ${name}`, () => waterEdge(anew(m)), 60);
    const townOnly = { ...m, width: m.townWidth! };
    time(`main area, cache missed, scan ends at townWidth, ${name}`, () => inMainArea(anew(townOnly), { x: 30, y: 30 }), 60);
    time(`water edge, cache missed, scan ends at townWidth, ${name}`, () => waterEdge(anew(townOnly)), 60);
    time(`nearestWalkable, warm, ${name}`, () => nearestWalkable(m, { x: 30, y: 28 }));
    time(`shortestWalk across town, ${name}`, () => shortestWalk(m, { x: 20, y: 20 }, { x: 45, y: 30 }));
    time(`approachCell, ${name}`, () => approachCell(m, { x: 20, y: 20 }, [{ x: 45, y: 30 }]));
    time(`areaAt x1000, ${name}`, () => { for (let k = 0; k < 1000; k++) areaAt(m.areas, { x: 30, y: 28 }); });
    time(`new WorldMap, ${name}`, () => new WorldMap(m));
    const cells = m.width * m.height;
    const columns = new Set([...m.bgTiles, ...m.objectTiles].flat());
    process.stdout.write(`SPIKE size ${name}: ${JSON.stringify({ cells, int32: cells * 4, columns: (m.bgTiles.length + m.objectTiles.length) * m.width, ownColumns: columns.size, json: JSON.stringify(m).length, things: m.things!.length })}\n`);
  }
});
