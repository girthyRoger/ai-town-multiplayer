// For tests only (not deployed, as its name has more than one dot): how much of a map some work reads. Its time can't be held to
// a budget in jest, which runs it several times slower than the server does, and never twice alike; but the time grows with
// what is read, and that is the same each time.
import type { SerializedWorldMap } from './worldMap';

/** The map, and how many of its cells have been read of it, `most` times one of them, and how often a thing was asked for its cells. */
export function countReads(map: SerializedWorldMap) {
  const reads = { cells: 0, most: 0, things: 0 };
  const column = (cells: number[]) => {
    const times: Record<string, number> = {};
    return new Proxy(cells, {
      get(of, key, self) {
        if (typeof key === 'string' && /^\d+$/.test(key)) {
          reads.cells++;
          times[key] = (times[key] ?? 0) + 1;
          reads.most = Math.max(reads.most, times[key]);
        }
        return Reflect.get(of, key, self);
      },
    });
  };
  const layers = (all: number[][][]) => all.map((layer) => layer.map(column));
  const things = map.things?.map((thing) => ({ ...thing, get cells() { return reads.things++, thing.cells; } }));
  return { counted: { ...map, bgTiles: layers(map.bgTiles), objectTiles: layers(map.objectTiles), ...(things ? { things } : {}) }, reads: () => reads };
}
