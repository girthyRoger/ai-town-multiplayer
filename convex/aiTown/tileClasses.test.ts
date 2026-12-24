import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as townMap from '../../data/town-map';
import { cellProps, spriteProps, tileProps, topTile } from './tileClasses';
import exceptions from '../../tools/tile-classes/collision-exceptions.json';

const map = {
  width: townMap.mapwidth,
  height: townMap.mapheight,
  bgTiles: townMap.bgtiles as number[][][],
  objectTiles: townMap.objmap as number[][][],
  animatedSprites: townMap.animatedsprites,
  tileDim: townMap.tiledim,
};
// The design the map is generated from (tools/map/generate.mjs): design[y][x] is a cell character.
const design = readFileSync('data/map/design.txt', 'utf8')
  .split(/\r?\n/)
  .map((r) => r.trimEnd())
  .filter((r) => r.length);
const trees = map.animatedSprites.filter((s) => s.sheet === 'tiny-trees.json');
// Cells under a tree's trunk or lower canopy (its bottom two rows).
const underTree = new Set<string>();
for (const t of trees)
  for (let dx = 0; dx < 2; dx++)
    for (let dy = 1; dy < 3; dy++) underTree.add(`${t.x / map.tileDim + dx},${t.y / map.tileDim + dy}`);

describe('tile classes', () => {
  test('the generated map and tile classes are up to date, and every map tile has a class', () => {
    // Each --check exits non-zero if its output is stale; the tile-class one also if an atlas group or a
    // map tile has no class, or the class tree is invalid. Neither needs the art pack.
    for (const script of ['tools/map/generate.mjs', 'tools/tile-classes/generate.mjs']) {
      expect(() => execFileSync(process.execPath, [script, '--check'], { stdio: 'pipe' })).not.toThrow();
    }
  });

  test('tiles and sprites of the new town have the agreed properties', () => {
    const props = (x: number, y: number) => {
      const { classId, walkable, blocksSight, height } = cellProps(map, x, y);
      return { classId, walkable, blocksSight, height };
    };
    // The bridge is walkable; the stream either side of it is not.
    for (let x = 23; x <= 27; x++) for (const y of [26, 27]) expect(props(x, y)).toMatchObject({ classId: 'ground.bridge', walkable: true });
    for (let x = 24; x <= 26; x++) {
      expect(props(x, 25)).toMatchObject({ classId: 'water.open', walkable: false, blocksSight: false, height: 0 });
      expect(props(x, 28)).toMatchObject({ classId: 'water.open', walkable: false });
    }
    // A plateau top (the knoll) and the rock face under its south edge: blocked, tall, hide what is behind.
    expect(props(5, 33)).toEqual({ classId: 'rock.cliffTop', walkable: false, blocksSight: true, height: 2 });
    expect(props(7, 37)).toEqual({ classId: 'rock.cliffFace', walkable: false, blocksSight: true, height: 2 });
    // The east house (top-left cell (37, 14)): it blocks wherever it is drawn, roof included (players are
    // drawn above the map, so they must not stand on a roof); all of it hides.
    expect(props(38, 20 - 1)).toEqual({ classId: 'structure.house', walkable: false, blocksSight: true, height: 2 });
    expect(props(39, 20)).toMatchObject({ classId: 'structure.house', walkable: false });
    expect(props(39, 16)).toEqual({ classId: 'structure.house', walkable: false, blocksSight: true, height: 2 });
    // The windmill (top-left cell (40, 23)): the tower blocks, roof to door; a cell only the sails
    // are drawn over stays walkable; height 4.
    expect(props(42, 28)).toEqual({ classId: 'structure.windmill', walkable: false, blocksSight: true, height: 4 });
    expect(props(42, 25)).toEqual({ classId: 'structure.windmill', walkable: false, blocksSight: true, height: 4 });
    expect(props(42, 23).walkable).toBe(true);
    // A sign: it blocks; low, see-through.
    expect(props(8, 12)).toMatchObject({ classId: 'prop.sign', walkable: false, blocksSight: false, height: 1 });
    expect(props(5, 11)).toMatchObject({ classId: 'rock.stone', walkable: false, blocksSight: false, height: 1 });
    // The waterfall: water falling over the cliffs, blocked and tall.
    expect(cellProps(map, 24, 12)).toMatchObject({ walkable: false, blocksSight: true, height: 2 });
    expect(cellProps(map, 24, 12).sprites.map((s) => s.sheet)).toEqual(['tiny-waterfall']);
    expect(spriteProps('tiny-trees.json')).toEqual({ classId: 'vegetation.tree', walkable: false, blocksSight: true, height: 2 });
    expect(spriteProps('tiny-windmill')).toBeNull(); // the sails: the mill body beneath counts
    expect(tileProps(99999)).toBeNull();
    expect(cellProps(map, 10.6, 3.2)).toEqual(cellProps(map, 10, 3));
    expect(() => cellProps(map, map.width, 0)).toThrow();
  });

  test('trees block their trunk and lower canopy; forest cells with no tree drawn are open; woods hide', () => {
    // A tree of the south treeline covering cells (28..29, 43..45).
    const [x, y] = [28, 43];
    expect(trees.some((t) => t.x === x * map.tileDim && t.y === y * map.tileDim)).toBe(true);
    expect(cellProps(map, x, y)).toMatchObject({ walkable: true, blocksSight: true, height: 2 }); // treetop
    expect(cellProps(map, x + 1, y + 1)).toMatchObject({ walkable: false, blocksSight: true }); // lower canopy
    expect(cellProps(map, x, y + 2)).toMatchObject({ walkable: false, blocksSight: true }); // trunk
    expect(cellProps(map, x, y + 2).sprites.map((s) => s.classId)).toContain('vegetation.tree');
    let forest = 0;
    let bare = 0;
    for (let cy = 0; cy < map.height; cy++)
      for (let cx = 0; cx < map.width; cx++) {
        const blocked = !cellProps(map, cx, cy).walkable;
        if (underTree.has(`${cx},${cy}`)) expect([cx, cy, blocked]).toEqual([cx, cy, true]);
        if (design[cy][cx] !== 'T') continue;
        forest++;
        const face = cy > 0 && design[cy - 1][cx] === '^'; // rock face under a plateau: blocked anyway
        const bush = cellProps(map, cx, cy).classId === 'vegetation.bush'; // bush art drawn over it: blocks
        const building = cellProps(map, cx, cy).classId === 'structure.house'; // the east house stands on the copse's edge: blocks
        if (!underTree.has(`${cx},${cy}`) && !face && !bush && !building) {
          bare++;
          expect([cx, cy, blocked]).toEqual([cx, cy, false]);
        }
      }
    expect(forest).toBe(639);
    expect(bare).toBeGreaterThan(100); // e.g. along the edges of the woods
    expect(cellProps(map, 10, 2)).toMatchObject({ classId: 'ground.grass', walkable: true });
  });

  test('bushes block where their art is drawn, not by their design cells, and stay off paths', () => {
    // Grass under the bush art at the thicket: blocked. A bush cell (b) beside it with no bush drawn: open.
    expect([design[24][15], cellProps(map, 15, 24)]).toMatchObject(['.', { classId: 'vegetation.bush', walkable: false }]);
    expect([design[26][16], cellProps(map, 16, 26)]).toMatchObject(['b', { classId: 'ground.grass', walkable: true }]);
    // The path past the thicket shows no bush.
    expect(cellProps(map, 17, 24)).toMatchObject({ classId: 'ground.path', walkable: true });
  });

  test('water, cliffs and plateau tops block; paths, flowers and grass do not', () => {
    const bridge = (x: number, y: number) => x >= 23 && x <= 27 && y >= 26 && y <= 27;
    for (let y = 0; y < map.height; y++)
      for (let x = 0; x < townMap.townwidth; x++) {
        const ch = design[y][x];
        const { walkable } = cellProps(map, x, y);
        const face = ch !== '^' && ch !== '~' && y > 0 && design[y - 1][x] === '^';
        if (ch === '~' || ch === '^' || face) expect([x, y, walkable]).toEqual([x, y, bridge(x, y)]);
        if (ch === ':' || ch === '=') expect([x, y, walkable]).toEqual([x, y, true]);
      }
  });

  test('cellProps: walkability from the collision layers; the tile and the sprites over it stack', () => {
    for (let x = 0; x < townMap.townwidth; x++)
      for (let y = 0; y < map.height; y++) {
        const c = cellProps(map, x, y);
        expect(c.walkable).toBe(map.objectTiles.every((l) => l[x][y] === -1));
        const p = tileProps(topTile(map, x, y))!;
        expect([c.classId, c.blocksSight, c.height]).toEqual([
          p.classId,
          p.blocksSight || c.sprites.some((s) => s.blocksSight),
          Math.max(p.height, ...c.sprites.map((s) => s.height)),
        ]);
      }
  });

  test("the map's walkability agrees with the tile classes and sprites, apart from recorded exceptions", () => {
    // Expected: the tile's class says walkable and no sprite's walk footprint blocks the cell.
    // The fire pit (town-8lk.3) blocks its cell and is no tile: the page draws it.
    const pit = townMap.things.filter((t: { kind: string }) => t.kind === 'fire pit').flatMap((t: { cells: number[][] }) => t.cells.map(String));
    const disagree: string[] = [];
    for (let x = 0; x < townMap.townwidth; x++)
      for (let y = 0; y < map.height; y++) {
        const c = cellProps(map, x, y);
        const expected = tileProps(topTile(map, x, y))!.walkable && c.sprites.every((s) => s.walkable);
        if (c.walkable !== (expected && !pit.includes(`${x},${y}`))) disagree.push(`${x},${y}`);
      }
    const recorded = exceptions.cells.map((c: { x: number; y: number }) => `${c.x},${c.y}`);
    expect(disagree.sort()).toEqual(recorded.sort());
  });
});
