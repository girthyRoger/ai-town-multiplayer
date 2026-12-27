import { execFileSync } from 'node:child_process';
import * as townMap from '../../data/town-map';
import { IGNORED_AREAS, PLACES } from '../../data/places';
import { cellProps, classProps } from './tileClasses';
import { approachCell, placeRange } from './vision';
import { inMainArea } from './mapRefresh';
import labels from '../../tools/tile-classes/places.json';

const map = {
  width: townMap.mapwidth,
  height: townMap.mapheight,
  bgTiles: townMap.bgtiles as number[][][],
  objectTiles: townMap.objmap as number[][][],
  animatedSprites: townMap.animatedsprites,
  tileDim: townMap.tiledim,
};
const place = (name: string) => PLACES.find((p) => p.name === name)!;

// Agreed with the user 2026-12-14 (bead town-vwx, PLACE NAMES); the bakery 2026-12-22 (town-ryd.7);
// no oak grove, cleared for the campfire, 2026-12-24; the public building and the east road for the houses, the bakery and the
// windmill of the town before, 2026-12-26 (town-b4k.9).
const AGREED = [
  'the bridge',
  'the cave',
  'the cliffs at the falls',
  'the copse',
  'the crossroads',
  'the east green',
  'the east road',
  'the high pool',
  'the hollow',
  'the knoll',
  'the lake',
  'the meadow',
  'the north road',
  'the north-east woods',
  'the north-west woods',
  'the pond',
  'the public house',
  'the south cliffs',
  'the south road',
  'the south treeline',
  'the south woods',
  'the south-east woods',
  'the stream',
  'the thicket',
  'the waterfall',
  'the west cliffs',
  'the west road',
  'the west woods',
];
const RETIRED = [
  'the west tent',
  'the east tent',
  'the campfire',
  'the fallen log',
  'the great oak',
  'the hollow oak',
  'the north trail',
  'the woodland path',
  'the dirt track',
  'the east windmill',
  'the south windmill',
  'the west windmill',
  'the oak grove',
  'the bakery',
  'the east house',
  'the west house',
  'the windmill',
];

describe('places', () => {
  test('data/places.ts is up to date with places.json and every blocked cell is in a place or ignored', () => {
    // --check exits non-zero if the file is stale, an entry is unnamed, names clash, a selector claims
    // nothing or a blocked cell is in no place and no ignored area.
    expect(() =>
      execFileSync(process.execPath, ['tools/tile-classes/places.mjs', '--check'], { stdio: 'pipe' }),
    ).not.toThrow();
  });

  test('the town has the agreed place names and none of the retired ones', () => {
    expect(PLACES.map((p) => p.name).sort()).toEqual([...AGREED].sort());
    for (const name of RETIRED) expect(PLACES.some((p) => p.name === name)).toBe(false);
    const cells = (name: string) => place(name).cells.map(([x, y]) => `${x},${y}`).sort();
    expect(cells('the bridge')).toEqual(
      [23, 24, 25, 26, 27].flatMap((x) => [`${x},26`, `${x},27`]).sort(),
    );
    expect(cells('the crossroads')).toEqual(['34,26', '34,27', '35,26', '35,27']);
    for (const name of ['the bridge', 'the crossroads'])
      for (const [x, y] of place(name).cells) expect(cellProps(map, x, y).walkable).toBe(true);
    // The green south of the crossroads is open: its wood was cleared, and stands south of the lake.
    for (let x = 31; x <= 37; x++) for (let y = 28; y <= 32; y++) expect(cellProps(map, x, y)).toMatchObject({ walkable: true, blocksSight: false });
    for (const [, y] of place('the south treeline').cells) expect(y).toBeGreaterThanOrEqual(44);
    expect(place('the south treeline')).toMatchObject({ classId: 'vegetation.tree', height: 2, blocksSight: true });
  });

  test('unique names, footprints inside the map, every blocked cell covered (by a place, an ignored area or a thing) or ignored, heights from the cells', () => {
    const names = PLACES.map((p) => p.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    const owner = new Map<string, string>();
    // Things (berry bushes, town-3xm.2) are found by kind, not named: their cells count as covered.
    // The town only: the rooms inside buildings are beyond it (areas.test.ts), and a door into one
    // stands on its building's doorstep, a cell of that place. Each tree of a wood is a thing in it (town-8lk.2), and
    // some of the rocks with ore lie in the hollow (town-beo.6).
    const townThings = (townMap.things as Array<{ id: string; kind: string; cells: number[][]; area?: string }>).filter(
      (t) => !t.area && t.kind !== 'door' && t.kind !== 'tree' && !(t.kind === 'copper rock' && place('the hollow').cells.some(([x, y]) => String([x, y]) === String(t.cells[0]))),
    );
    for (const area of [...PLACES, ...IGNORED_AREAS, ...townThings])
      for (const [x, y] of area.cells) {
        expect(x >= 0 && y >= 0 && x < map.width && y < map.height).toBe(true);
        expect(owner.get(`${x},${y}`)).toBeUndefined();
        owner.set(`${x},${y}`, area.id);
      }
    const uncovered: string[] = [];
    for (let x = 0; x < townMap.townwidth; x++)
      for (let y = 0; y < map.height; y++)
        if (!cellProps(map, x, y).walkable && !owner.has(`${x},${y}`)) uncovered.push(`${x},${y}`);
    expect(uncovered).toEqual([]);
    // height: the tallest height on at least a tenth of the cells unless places.json sets one; blocksSight:
    // most cells block sight (tile and sprites stacked, as cellProps reports them). Of one that the page draws, the map shows
    // nothing: both are its class's.
    const entries = new Map((labels.places as { id: string; height?: number; classId?: string; byPage?: true }[]).map((e) => [e.id, e]));
    expect([...entries.values()].filter((e) => e.byPage).map((e) => e.id)).toEqual(['public-house']);
    for (const p of PLACES) {
      const entry = entries.get(p.id)!;
      if (entry.byPage) {
        const { height, blocksSight } = classProps(entry.classId!);
        expect([p.id, p.height, p.blocksSight]).toEqual([p.id, height, blocksSight]);
        continue;
      }
      const cells = p.cells.map(([x, y]) => cellProps(map, x, y));
      const auto = Math.max(
        0,
        ...cells
          .map((c) => c.height)
          .filter((h) => cells.filter((c) => c.height === h).length * 10 >= cells.length),
      );
      expect([p.id, p.height]).toEqual([p.id, entry.height ?? auto]);
      expect([p.id, p.blocksSight]).toEqual([
        p.id,
        cells.filter((c) => c.blocksSight).length * 2 > cells.length,
      ]);
    }
    expect(place('the public house')).toMatchObject({ classId: 'structure.house', height: 2, blocksSight: true });
    expect(place('the north-west woods')).toMatchObject({ height: 2, blocksSight: true });
    expect(place('the lake')).toMatchObject({ height: 0, blocksSight: false });
  });

  test("'move to' reaches every place; places on a cliff top are reached at the foot of the cliff", () => {
    const start = { x: 34, y: 26 }; // the crossroads
    const stranded: string[] = [];
    for (const p of PLACES) {
      const cells = p.cells.map(([x, y]) => ({ x, y }));
      const spot = approachCell(map, start, cells);
      expect([p.name, spot !== null]).toEqual([p.name, true]);
      expect(cellProps(map, spot!.x, spot!.y).walkable && inMainArea(map, spot!)).toBe(true);
      if (spot!.stranded) stranded.push(p.name);
    }
    // Every place has a walkable spot on or right next to it, except the high pool: it lies on the cliffs
    // at the falls, ringed by their plateau, so the walk ends at the foot of those cliffs, 3 cells away.
    expect(stranded).toEqual(['the high pool']);
    const pool = approachCell(map, start, place('the high pool').cells.map(([x, y]) => ({ x, y })))!;
    expect(pool.gap).toBe(3);
    const cliffs = place('the cliffs at the falls').cells;
    expect(cliffs.some(([x, y]) => Math.max(Math.abs(x - pool.x), Math.abs(y - pool.y)) === 1)).toBe(true);
    // Cliff tops are blocked: the walk ends on open ground right next to the cliff.
    for (const name of ['the knoll', 'the cliffs at the falls', 'the cave', 'the west cliffs', 'the south cliffs']) {
      const cells = place(name).cells.map(([x, y]) => ({ x, y }));
      for (const c of cells) expect(cellProps(map, c.x, c.y).walkable).toBe(false);
      const spot = approachCell(map, start, cells)!;
      expect([name, spot.gap]).toEqual([name, 1]);
    }
  });

  test('a description says what a place is, not where, which its cells tell, and names nothing that is no longer there (town-b4k.9)', () => {
    const where = /\b(north|south|east|west|middle|centre|corner|map)\b|\bnear(by)?\b/i;
    expect(PLACES.filter((p) => where.test(p.description)).map((p) => p.id)).toEqual([]);
    const gone = /\b(windmill|bakery|oven|fire pit|campfire|(west|east) house)\b/i;
    expect(PLACES.filter((p) => gone.test(`${p.name} ${p.description}`)).map((p) => p.id)).toEqual([]);
    // What someone in the middle of the town is told of the ten places around them, all new to them, has room in a first view
    // that is no longer than it was before cells were told (town-zy8.7).
    const around = ['the meadow', 'the public house', 'the north road', 'the south road', 'the east road', 'the crossroads', 'the copse', 'the east green', 'the pond', 'the bridge'];
    expect(around.reduce((sum, name) => sum + place(name).description.length, 0)).toBeLessThan(420);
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
