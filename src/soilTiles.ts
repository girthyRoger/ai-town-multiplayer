import tables from '../data/art/tables.json';

// Which tile of the pack's soil set (ui/soil.png, 12x4 tiles) joins a tilled tile to its neighbours
// (town-ryd.7). The set is laid out as the grass set is, tile for tile, so grass's table (npm run
// art) serves for both: per tile, whether the fill reaches its NW N NE W C E SW S SE.
const byReach = new Map((tables.blobs.grass as [number, number, string][]).map(([col, row, reach]) => [reach, { col, row }]));

/** The tile for a tilled tile; `tilled(dx, dy)` says whether the one that far from it is tilled. */
export function soilTile(tilled: (dx: number, dy: number) => boolean) {
  const [n, w, e, s] = [tilled(0, -1), tilled(-1, 0), tilled(1, 0), tilled(0, 1)];
  // Soil fills a corner only when both sides and the tile across that corner are tilled.
  const corner = (dx: number, dy: number) => (dx < 0 ? w : e) && (dy < 0 ? n : s) && tilled(dx, dy);
  const reach = [corner(-1, -1), n, corner(1, -1), w, true, e, corner(-1, 1), s, corner(1, 1)];
  return byReach.get(reach.map((r) => (r ? '1' : '0')).join(''));
}
