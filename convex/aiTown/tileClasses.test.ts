import { execFileSync } from 'node:child_process';
import * as gentle from '../../data/gentle';
import { EMPTY_OVERLAY_TILES } from '../../data/tileClasses';
import { cellProps, tileProps, topTile } from './tileClasses';
import exceptions from '../../tools/tile-classes/collision-exceptions.json';

const map = {
  width: gentle.mapwidth,
  height: gentle.mapheight,
  bgTiles: gentle.bgtiles as number[][][],
  objectTiles: gentle.objmap as number[][][],
};

describe('tile classes', () => {
  test('generated data is up to date and every map tile has a class', () => {
    // The generator's --check exits non-zero if data/tileClasses.ts is stale, a map tile is
    // unclassified, or the class tree is invalid.
    expect(() =>
      execFileSync(process.execPath, ['tools/tile-classes/generate.mjs', '--check'], { stdio: 'pipe' }),
    ).not.toThrow();
  });

  test('tile properties match the artifact, including per-tile edits', () => {
    const expected: [number, string, boolean, boolean, number][] = [
      // tile, class, walkable, blocksSight, height
      [844, 'prop.sign', false, false, 1],
      [234, 'ground.pebbles', true, false, 0],
      [406, 'water.open', false, false, 0],
      [12, 'vegetation.greatTree', false, true, 3],
      [1035, 'vegetation.forestFringe', true, true, 2],
      [586, 'rock.caveMouth', true, true, 2], // edit: walkable
      [548, 'rock.cliffCorner', false, true, 2], // edit: back to blocking
      [383, 'vegetation.bush', true, true, 1], // edit: walkable
    ];
    for (const [tile, classId, walkable, blocksSight, height] of expected) {
      expect(tileProps(tile)).toEqual({ tile, classId, walkable, blocksSight, height });
    }
    expect(tileProps(99999)).toBeNull();
  });

  test('cellProps: walkability from the collision layers, the rest from the visible tile', () => {
    const empty = new Set(EMPTY_OVERLAY_TILES);
    let skippedEmpty = 0;
    for (let x = 0; x < map.width; x++)
      for (let y = 0; y < map.height; y++) {
        const c = cellProps(map, x, y);
        expect(c.walkable).toBe(map.objectTiles.every((l) => l[x][y] === -1));
        const p = tileProps(topTile(map, x, y))!;
        expect([c.classId, c.blocksSight, c.height]).toEqual([p.classId, p.blocksSight, p.height]);
        if (empty.has(map.bgTiles[map.bgTiles.length - 1][x][y])) {
          skippedEmpty++;
          expect(empty.has(c.tile)).toBe(false);
        }
      }
    expect(skippedEmpty).toBeGreaterThan(0);
    expect(cellProps(map, 10.6, 3.2)).toEqual(cellProps(map, 10, 3));
    expect(() => cellProps(map, map.width, 0)).toThrow();
  });

  test("the map's walkability agrees with the tile classes, apart from recorded exceptions", () => {
    const disagree: string[] = [];
    for (let x = 0; x < map.width; x++)
      for (let y = 0; y < map.height; y++)
        if (cellProps(map, x, y).walkable !== tileProps(topTile(map, x, y))!.walkable) disagree.push(`${x},${y}`);
    const recorded = exceptions.cells.map((c: { x: number; y: number }) => `${c.x},${c.y}`);
    expect(disagree.sort()).toEqual(recorded.sort());
  });
});
