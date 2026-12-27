// Open water (town-ryd.4): the pond, the stream and the lake, where a player fills their buckets. It
// is a smart object from the moment a mechanic gives it an action (town-a4x.3), and `look` lists its
// nearest edge in view once, not tile by tile. It never runs out.
//
// Where it is comes from the map's tiles, so it is worked out once for each map, and again as a tree falls or grows back
// (town-8lk.2): then other ground can be got to, and the object layers are new ones.

import { distance } from '../util/geometry';
import { Point } from '../util/types';
import { townWidth } from './areas';
import { inMainArea } from './mapRefresh';
import { tileProps, topTile } from './tileClasses';
import { sightRange } from './vision';
import type { SerializedWorldMap } from './worldMap';

type MapLike = Pick<SerializedWorldMap, 'width' | 'height' | 'bgTiles' | 'objectTiles' | 'places' | 'townWidth'>;
type Edge = { x: number; y: number; range: number };
type Who = { position: Point; inside?: string };

function nearest(from: Point, found: Edge[]): Point | undefined {
  const first = found.sort((a, b) => distance(from, a) - distance(from, b) || a.y - b.y || a.x - b.x)[0];
  return first && { x: first.x, y: first.y };
}

const edges = new WeakMap<number[][][], Edge[]>();

/**
 * The water's edge: the tiles of open water next to ground players can get to. `range`: how far each
 * is seen from, which is as far as the place it is part of ("the lake"), so water is never told of
 * from where that is out of view.
 */
export function waterEdge(map: MapLike): Edge[] {
  const known = edges.get(map.objectTiles);
  if (known) return known;
  const ranges = new Map<string, number>();
  for (const { height, cells } of map.places ?? []) {
    for (const [x, y] of cells) ranges.set(`${x},${y}`, sightRange(height, cells.length));
  }
  const found: Edge[] = [];
  for (let x = 0; x < townWidth(map); x++) {
    for (let y = 0; y < map.height; y++) {
      if (tileProps(topTile(map, x, y))?.classId !== 'water.open') continue;
      const bank = [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => inMainArea(map, { x: x + dx, y: y + dy })));
      if (bank) found.push({ x, y, range: ranges.get(`${x},${y}`) ?? sightRange(0, 1) });
    }
  }
  edges.set(map.objectTiles, found);
  return found;
}

/** The nearest water's edge a player can see, ties north first; none from a room. */
export function waterInView(map: MapLike, who: Who): Point | undefined {
  if (who.inside) return undefined;
  return nearest(who.position, waterEdge(map).filter((e) => distance(who.position, e) <= e.range));
}

/** The nearest open water within a player's reach (the 8 tiles around theirs), ties north first. */
export function waterInReach(map: MapLike, who: Who): Point | undefined {
  if (who.inside) return undefined;
  const x = Math.round(who.position.x);
  const y = Math.round(who.position.y);
  return nearest(who.position, waterEdge(map).filter((e) => Math.abs(e.x - x) <= 1 && Math.abs(e.y - y) <= 1));
}
