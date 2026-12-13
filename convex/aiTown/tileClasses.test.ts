import { execFileSync } from 'node:child_process';
import * as gentle from '../../data/gentle';
import { TILE_CLASS, TILE_CLASS_TREE, TILE_OVERRIDES, EMPTY_OVERLAY_TILES } from '../../data/tileClasses';
import { cellProps, classProps, tileProps, topTile } from './tileClasses';

const map = {
  width: gentle.mapwidth,
  height: gentle.mapheight,
  bgTiles: gentle.bgtiles as number[][][],
  objectTiles: gentle.objmap as number[][][],
};

describe('tile classes', () => {
  test('every tile visible on the map has a class with valid values', () => {
    const empty = new Set(EMPTY_OVERLAY_TILES);
    const missing: number[] = [];
    for (const layer of map.bgTiles)
      for (const col of layer)
        for (const t of col) {
          if (t === -1 || empty.has(t)) continue;
          const p = tileProps(t);
          if (!p) {
            missing.push(t);
            continue;
          }
          expect(typeof p.walkable).toBe('boolean');
          expect(typeof p.blocksSight).toBe('boolean');
          expect(Number.isInteger(p.height) && p.height >= 0 && p.height <= 4).toBe(true);
        }
    expect([...new Set(missing)]).toEqual([]);
  });

  test('every class resolves all properties and has a known parent', () => {
    const ids = new Set(TILE_CLASS_TREE.map((n) => n.id));
    for (const n of TILE_CLASS_TREE) {
      if (n.parent !== null) expect(ids.has(n.parent)).toBe(true);
      expect(classProps(n.id)).toEqual(expect.objectContaining({ walkable: expect.any(Boolean) }));
    }
    for (const id of Object.values(TILE_CLASS)) expect(ids.has(id)).toBe(true);
  });

  test('overrides only hold values that differ from the class', () => {
    for (const [t, o] of Object.entries(TILE_OVERRIDES)) {
      const base = classProps(TILE_CLASS[Number(t)]);
      for (const [k, v] of Object.entries(o)) expect(base[k as keyof typeof base]).not.toBe(v);
    }
  });

  // Spot checks against what the Map tile classes artifact shows.
  test.each([
    [844, 'prop.sign', { walkable: false, blocksSight: false, height: 1 }],
    [234, 'ground.pebbles', { walkable: true, blocksSight: false, height: 0 }],
    [233, 'rock.stone', { walkable: false, blocksSight: false, height: 1 }],
    [586, 'rock.caveMouth', { walkable: true, blocksSight: true, height: 2 }],
    [548, 'rock.cliffCorner', { walkable: false, blocksSight: true, height: 2 }],
    [360, 'water.shore', { walkable: true, blocksSight: false, height: 0 }],
    [406, 'water.open', { walkable: false, blocksSight: false, height: 0 }],
    [842, 'structure.tent', { walkable: true, blocksSight: true, height: 2 }],
    [1035, 'vegetation.forestFringe', { walkable: true, blocksSight: true, height: 2 }],
    [870, 'vegetation.forestFringe', { walkable: false, blocksSight: true, height: 2 }],
    [1000, 'ground.path', { walkable: true, blocksSight: false, height: 0 }],
    [729, 'ground.grass', { walkable: true, blocksSight: false, height: 0 }],
    [12, 'vegetation.greatTree', { walkable: false, blocksSight: true, height: 3 }],
    [383, 'vegetation.bush', { walkable: true, blocksSight: true, height: 1 }],
  ])('tile %i is %s', (tile, classId, props) => {
    expect(tileProps(tile)).toEqual({ tile, classId, ...props });
  });

  test('unknown tiles have no class', () => {
    expect(tileProps(-1)).toBeNull();
    expect(tileProps(99999)).toBeNull();
  });

  test('cellProps takes walkability from the collision layers and the rest from the class', () => {
    let blocked = 0;
    for (let x = 0; x < map.width; x++)
      for (let y = 0; y < map.height; y++) {
        const c = cellProps(map, x, y);
        const maskWalkable = map.objectTiles.every((l) => l[x][y] === -1);
        expect(c.walkable).toBe(maskWalkable);
        if (!maskWalkable) blocked++;
        const t = topTile(map, x, y);
        expect(c.tile).toBe(t);
        if (t !== -1) {
          const p = tileProps(t)!;
          expect(c.classId).toBe(p.classId);
          expect(c.height).toBe(p.height);
          expect(c.blocksSight).toBe(p.blocksSight);
        }
      }
    expect(blocked).toBeGreaterThan(0);
    // Fractional positions resolve to their cell.
    expect(cellProps(map, 10.6, 3.2)).toEqual(cellProps(map, 10, 3));
    expect(() => cellProps(map, -1, 0)).toThrow();
    expect(() => cellProps(map, map.width, 0)).toThrow();
  });

  test('empty overlay tiles are skipped in favour of the tile beneath', () => {
    const empty = new Set(EMPTY_OVERLAY_TILES);
    let found = 0;
    for (let x = 0; x < map.width; x++)
      for (let y = 0; y < map.height; y++) {
        const over = map.bgTiles[map.bgTiles.length - 1][x][y];
        if (empty.has(over)) {
          found++;
          expect(topTile(map, x, y)).not.toBe(over);
        }
      }
    expect(found).toBeGreaterThan(0);
  });
});

describe('generated data', () => {
  test('data/tileClasses.ts is up to date with tools/tile-classes', () => {
    // Throws (non-zero exit) when the generated file is stale or a map tile has no class.
    expect(() => execFileSync(process.execPath, ['tools/tile-classes/generate.mjs', '--check'], { stdio: 'pipe' })).not.toThrow();
  });
});
