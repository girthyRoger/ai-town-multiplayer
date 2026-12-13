import { execFileSync } from 'node:child_process';
import * as gentle from '../../data/gentle';
import { EMPTY_OVERLAY_TILES } from '../../data/tileClasses';
import { cellProps, spriteProps, tileProps, topTile } from './tileClasses';
import exceptions from '../../tools/tile-classes/collision-exceptions.json';

const map = {
  width: gentle.mapwidth,
  height: gentle.mapheight,
  bgTiles: gentle.bgtiles as number[][][],
  objectTiles: gentle.objmap as number[][][],
  animatedSprites: gentle.animatedsprites,
  tileDim: gentle.tiledim,
};

describe('tile classes', () => {
  test('generated data is up to date and every map tile has a class', () => {
    // The generator's --check exits non-zero if data/tileClasses.ts is stale, a map tile is
    // unclassified, or the class tree is invalid.
    expect(() =>
      execFileSync(process.execPath, ['tools/tile-classes/generate.mjs', '--check'], {
        stdio: 'pipe',
      }),
    ).not.toThrow();
  });

  test('tile and sprite properties match the artifact, including per-tile edits', () => {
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
    expect(spriteProps('windmill.json')).toEqual({
      classId: 'structure.windmill',
      walkable: false,
      blocksSight: true,
      height: 4,
    });
    expect(spriteProps('campfire')).toEqual({
      classId: 'prop.campfire',
      walkable: false,
      blocksSight: false,
      height: 1,
    });
    expect(spriteProps('gentlesplash.json')).toBeNull(); // water effects: the water beneath counts
  });

  test('cellProps: walkability from the collision layers; the tile and the sprites over it stack', () => {
    const empty = new Set(EMPTY_OVERLAY_TILES);
    let skippedEmpty = 0;
    for (let x = 0; x < map.width; x++)
      for (let y = 0; y < map.height; y++) {
        const c = cellProps(map, x, y);
        expect(c.walkable).toBe(map.objectTiles.every((l) => l[x][y] === -1));
        const p = tileProps(topTile(map, x, y))!;
        expect([c.classId, c.blocksSight, c.height]).toEqual([
          p.classId,
          p.blocksSight || c.sprites.some((s) => s.blocksSight),
          Math.max(p.height, ...c.sprites.map((s) => s.height)),
        ]);
        if (empty.has(map.bgTiles[map.bgTiles.length - 1][x][y])) {
          skippedEmpty++;
          expect(empty.has(c.tile)).toBe(false);
        }
      }
    expect(skippedEmpty).toBeGreaterThan(0);
    const sprites = (x: number, y: number) => cellProps(map, x, y).sprites.map((s) => s.sheet);
    // Windmill tower over grass (the roof, above the blocked base; top-left cell (52, 18)): hides what is
    // behind it and is height 4, but stays walkable. A blade cell is drawn over but changes nothing.
    expect(cellProps(map, 54, 19)).toMatchObject({
      classId: 'ground.grass',
      walkable: true,
      blocksSight: true,
      height: 4,
    });
    expect(sprites(54, 19)).toEqual(['windmill']);
    expect(cellProps(map, 52, 20)).toMatchObject({
      classId: 'ground.grass',
      blocksSight: false,
      height: 0,
    });
    expect(cellProps(map, 52, 20).sprites).toEqual([
      {
        sheet: 'windmill',
        classId: 'structure.windmill',
        walkable: true,
        blocksSight: false,
        height: 0,
      },
    ]);
    // The campfire blocks walking, is low and does not block sight.
    expect(cellProps(map, 45, 11)).toMatchObject({
      walkable: false,
      blocksSight: false,
      height: 1,
    });
    // A splash over a waterfall over water: both reported; the water's properties count.
    expect(cellProps(map, 23, 12)).toMatchObject({
      classId: tileProps(topTile(map, 23, 12))!.classId,
      walkable: false,
      blocksSight: false,
      height: 0,
    });
    expect(sprites(23, 12)).toEqual(['gentlewaterfall', 'gentlesplash']);
    expect(cellProps(map, 10.6, 3.2)).toEqual(cellProps(map, 10, 3));
    expect(() => cellProps(map, map.width, 0)).toThrow();
  });

  test("the map's walkability agrees with the tile classes and sprites, apart from recorded exceptions", () => {
    // Expected: the tile's class says walkable and no sprite's walk footprint blocks the cell.
    const disagree: string[] = [];
    for (let x = 0; x < map.width; x++)
      for (let y = 0; y < map.height; y++) {
        const c = cellProps(map, x, y);
        const expected =
          tileProps(topTile(map, x, y))!.walkable && c.sprites.every((s) => s.walkable);
        if (c.walkable !== expected) disagree.push(`${x},${y}`);
      }
    const recorded = exceptions.cells.map((c: { x: number; y: number }) => `${c.x},${c.y}`);
    expect(disagree.sort()).toEqual(recorded.sort());
  });
});
