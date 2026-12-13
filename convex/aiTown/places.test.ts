import { execFileSync } from 'node:child_process';
import * as gentle from '../../data/gentle';
import { IGNORED_AREAS, PLACES } from '../../data/places';
import { cellProps } from './tileClasses';
import { placeRange } from './vision';
import labels from '../../tools/tile-classes/places.json';

const map = {
  width: gentle.mapwidth,
  height: gentle.mapheight,
  bgTiles: gentle.bgtiles as number[][][],
  objectTiles: gentle.objmap as number[][][],
  animatedSprites: gentle.animatedsprites,
  tileDim: gentle.tiledim,
};

describe('places', () => {
  test('data/places.ts is up to date with places.json and every candidate is named or ignored', () => {
    // --check exits non-zero if the file is stale, a candidate has no name, names clash or a cell is uncovered.
    expect(() =>
      execFileSync(process.execPath, ['tools/tile-classes/places.mjs', '--check'], { stdio: 'pipe' }),
    ).not.toThrow();
  });

  test('unique names, footprints inside the map, every blocked cell covered or ignored, heights from the cells', () => {
    const names = PLACES.map((p) => p.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    const owner = new Map<string, string>();
    for (const area of [...PLACES, ...IGNORED_AREAS])
      for (const [x, y] of area.cells) {
        expect(x >= 0 && y >= 0 && x < map.width && y < map.height).toBe(true);
        expect(owner.get(`${x},${y}`)).toBeUndefined();
        owner.set(`${x},${y}`, area.id);
      }
    const uncovered: string[] = [];
    for (let x = 0; x < map.width; x++)
      for (let y = 0; y < map.height; y++)
        if (!cellProps(map, x, y).walkable && !owner.has(`${x},${y}`)) uncovered.push(`${x},${y}`);
    expect(uncovered).toEqual([]);
    // height: the tallest height on at least a tenth of the cells unless places.json sets one; blocksSight:
    // most cells block sight (tile and sprites stacked, as cellProps reports them).
    const set = labels.places as Record<string, { height?: number }>;
    for (const p of PLACES) {
      const cells = p.cells.map(([x, y]) => cellProps(map, x, y));
      const auto = Math.max(
        0,
        ...cells
          .map((c) => c.height)
          .filter((h) => cells.filter((c) => c.height === h).length * 10 >= cells.length),
      );
      expect([p.id, p.height]).toEqual([p.id, set[p.id]?.height ?? auto]);
      expect([p.id, p.blocksSight]).toEqual([
        p.id,
        cells.filter((c) => c.blocksSight).length * 2 > cells.length,
      ]);
    }
    expect(PLACES.find((p) => p.name === 'the east windmill')).toMatchObject({ height: 4, blocksSight: true });
  });

  test('a description names only places seen from at least as far away as the place itself', () => {
    // Otherwise a player who sees the place may be told about one they cannot see yet.
    const mentions: string[] = [];
    for (const p of PLACES)
      for (const q of PLACES) {
        const named = new RegExp(`\\b${q.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
        if (q !== p && named.test(p.description) && placeRange(q) < placeRange(p))
          mentions.push(`${p.name} mentions ${q.name}`);
      }
    expect(mentions).toEqual([]);
  });
});
