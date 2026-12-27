// What a CLI from before buildings (0.19.1, on contract 0.4.17) is sent with what players built in view (town-beo): the things
// and places that it knows how to print, and nothing that is stored in them. olderCli.test.ts holds the rest of the spot to the letter.
import { jest } from '@jest/globals';
import { BUSY_NOW, RELEASED_CONTRACT, busySpot } from './aiTown/busySpot.forTests';
import { footprint } from './aiTown/builds';
import { DAY_MS } from './aiTown/clock';
import { groundProblem } from './aiTown/farming';
import { misfits } from './aiTown/ground';
import { oldTown } from './aiTown/oldTown.forTests';
import { standing } from './aiTown/placedTown.forTests';
import { storedRows } from './aiTown/stored';
import { look, moveTo } from './town';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(BUSY_NOW));
afterEach(() => void jest.restoreAllMocks());

const TESS = { x: 39, y: 21 };
const TOWN = { map: oldTown(), soil: new Map() };
/** The nearest to Tess where it fits, with no flowers there either, clear of what was put up before. */
const nearest = (kind: string, taken: Array<{ x: number; y: number }>) => {
  const all = Array.from({ length: 41 * 41 }, (_, i) => ({ x: TESS.x - 20 + (i % 41), y: TESS.y - 20 + Math.floor(i / 41) }));
  const far = (p: { x: number; y: number }) => Math.hypot(p.x - TESS.x, p.y - TESS.y);
  return all.sort((a, b) => far(a) - far(b)).find((p) => taken.every((q) => Math.abs(q.x - p.x) > 7 || Math.abs(q.y - p.y) > 7) && !misfits(kind, p, TOWN).length && footprint({ kind, ...p }).every(([x, y]) => !groundProblem(TOWN.map, x, y)))!;
};
const smithy = nearest('smithy', []);
const site = nearest('smithy', [smithy]);
const fire = nearest('fire pit', [smithy, site]);
const AS_OF = { asOf: 11.25 * DAY_MS };
const placed = [...standing({ kind: 'smithy', ...smithy }, { kind: 'smithy', ...site, site: { brought: [], done: 0 } }, { kind: 'fire pit', ...fire, owner: undefined }).values()].map((p) => ({ ...p, ...AS_OF }));
const stored = storedRows([{ store: placed[0].id, character: 'character:bram', items: [{ kind: 'flour', count: 77 }] }], AS_OF.asOf);
// But for what stands in the smithy's room.
const [SMITHY, SITE, FIRE] = placed.filter((p) => !p.area).map((p) => p.id);
const DOOR_IN = `door:${SMITHY}:in`;

test('a building, a building site and a campfire in view: as the things and places it knows; all else it is sent is as without them', async () => {
  const [without, withThem] = [await busySpot(), await busySpot({ placed, stored })];
  const [then, now] = [await without.on(RELEASED_CONTRACT)('Tess', look), await withThem.on(RELEASED_CONTRACT)('Tess', look)];
  const mine = new Set([SMITHY, SITE, FIRE]);
  expect(Object.keys(now)).toEqual(Object.keys(then));
  const added = [...now.things, ...now.places].filter((x: any) => mine.has(x.id));
  // It has no word for a smithy or a building site as a thing: it is told of them as places, by their names, the nearest first.
  expect(added.map((x: any) => x.name ?? x.kind)).toEqual(['fire pit', "Bram's building site (a smithy)", "Bram's smithy"]);
  // And of the door of the one that is finished, which it can go through.
  expect(now.things.find((x: any) => x.id === DOOR_IN)).toMatchObject({ kind: 'door', leadsTo: "Bram's smithy" });
  expect([now.things.length, now.places.length]).toEqual([then.things.length + 2, then.places.length + 2]);
  // Every field of theirs is one that it is sent of a thing or a place of the map's own.
  const fields = (all: object[]) => new Set(all.flatMap((x) => Object.keys(x)));
  for (const list of ['things', 'places'] as const) {
    const known = fields(then[list]);
    for (const x of now[list].filter((y: any) => mine.has(y.id) || y.id === DOOR_IN)) expect(Object.keys(x).filter((k) => !known.has(k))).toEqual([]);
  }
  expect(now.players).toEqual(then.players);
  expect(JSON.stringify(now)).not.toMatch(/77|character:bram|idleFor|asOf|brought/);
});

test('it walks to one by its name', async () => {
  const { on } = await busySpot({ placed, stored });
  expect(await on(RELEASED_CONTRACT)('Tess', moveTo, { target: "Bram's smithy" })).toMatchObject({ kind: 'place' });
});

test('no request reads what is stored in what players put up, unless it is about that', async () => {
  const { db, on } = await busySpot({ placed, stored });
  const read = new Set<string>();
  const query = db.query;
  db.query = (table: string) => (read.add(table), query(table));
  await on(RELEASED_CONTRACT)('Tess', look);
  await on(RELEASED_CONTRACT)('Tess', moveTo, { target: "Bram's smithy" });
  expect([read.has('placed'), read.has('stored')]).toEqual([true, false]);
});
