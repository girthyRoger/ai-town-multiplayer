// The fire pit (town-8lk.3): the rules of a fire that burns wood, and what the engine does with them. What the player
// API answers and shows is in convex/town.test.ts, and the engine and the API's replay agreeing in
// convex/commands.test.ts.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DAY_MS } from './clock';
import { coinsTown, makeMap } from './coinsTown.forTests';
import { FIRE_PIT, MAX_LOGS, fireShown, fireView } from './fires';

const HOUR = DAY_MS / 24;
const PIT = { id: 'fire-pit:1', kind: FIRE_PIT, cells: [[10, 6]] };
/** Players around the pit, with this much wood in their arms. */
function camp(wood: Record<string, number> = { 'p:1': 5 }, logs = 0) {
  const spots = [[9, 5], [11, 7], [10, 5], [13, 6]];
  const players = Object.entries(wood).map(([id, count], i) => ({ id, position: { x: spots[i][0], y: spots[i][1] }, ...(count ? { carrying: { kind: 'wood', count } } : {}) }));
  const t = coinsTown(players, { things: [PIT] });
  if (logs) t.input('setContents', { thingId: PIT.id, wood: logs });
  t.events();
  const put = (id = 'p:1', count?: number) => t.attempt('put', { playerId: id, into: FIRE_PIT, ...(count === undefined ? {} : { count }) });
  const view = () => fireView(t.game.world.things, PIT);
  const run = (ms: number) => {
    for (let left = ms; left > 0; left -= 1000) t.pass(Math.min(left, 1000));
  };
  return { ...t, put, view, run };
}

test('town-8lk.3, criterion 6: a character next to the pit puts in the wood they carry, up to 5 logs in it, and that lights it', () => {
  const t = camp({ 'p:1': 3, 'p:2': 15, 'p:3': 2, 'p:4': 5 });
  expect(t.view()).toEqual({ lit: false, logs: 0, left: 0, hours: 0 });
  expect(t.put('p:1')).toBe('done');
  expect(t.view()).toEqual({ lit: true, logs: 3, left: 3, hours: 18 });
  expect(t.p('p:1').carrying).toBeUndefined();
  // What there is no room for stays in the arms.
  expect(t.put('p:2')).toBe('done');
  expect([t.view().logs, t.p('p:2').carrying]).toEqual([MAX_LOGS, { kind: 'wood', count: 13 }]);
  expect(t.put('p:3')).toBe("Can't put: full");
  expect(t.put('p:4')).toBe("Can't put: none");
  expect(t.events('woodPut').map((e) => e.data)).toMatchObject([
    { playerId: 'p:1', character: 'human p:1', thing: FIRE_PIT, count: 3, day: 1 },
    { playerId: 'p:2', count: 2 },
  ]);
});

test('town-8lk.3, criterion 6: as many as named, and only wood', () => {
  const t = camp({ 'p:1': 4 });
  expect(t.put('p:1', 5)).toBe("Can't put: tooMany");
  expect(t.put('p:1', 1)).toBe('done');
  expect([t.view().logs, t.p('p:1').carrying?.count]).toEqual([1, 3]);
  t.p('p:1').carrying = { kind: 'flour', count: 2 };
  expect(t.put('p:1')).toBe("Can't put: wrongKind");
});

test('town-8lk.3, criterion 7: each log burns for 6 town hours, one at a time, so a full pit burns for 30, and then it is out', () => {
  const t = camp({ 'p:1': 5 });
  t.put();
  t.run(6 * HOUR - 1000);
  expect(t.view()).toMatchObject({ lit: true, logs: 5, hours: 24 });
  t.run(1000);
  expect(t.view()).toMatchObject({ lit: true, logs: 4 });
  t.run(24 * HOUR - 1000);
  expect(t.view()).toMatchObject({ lit: true, logs: 1, hours: 1 });
  t.run(1000);
  expect(t.view()).toMatchObject({ lit: false, logs: 0 });
  // Out, it is as the map starts it: nothing is saved of it.
  expect(t.game.world.serialize().things ?? []).toEqual([]);
});

test('town-8lk.3, criterion 7: the log that burns counts, so there is room for one more only once it is burnt; a log put in burns after those there', () => {
  const t = camp({ 'p:1': 6 });
  t.put('p:1', 5);
  t.run(HOUR);
  expect(t.put()).toBe("Can't put: full");
  t.run(5 * HOUR);
  expect(t.put()).toBe('done');
  expect(t.view()).toMatchObject({ logs: 5, hours: 30 });
});

test('town-8lk.3, criterion 8: how long it will burn is told in words, by how much of a day is left', () => {
  const told = (hours: number) => fireShown(new Map([[PIT.id, { id: PIT.id, burnsFor: hours * HOUR }]]), PIT);
  expect(fireShown(new Map(), PIT)).toEqual({ fire: 'out' });
  expect([0.1, 6, 6.1, 12, 12.1, 24, 24.1, 30].map((h) => told(h).burns)).toEqual([
    'up to a quarter of a day', 'up to a quarter of a day', 'up to half a day', 'up to half a day', 'up to a day', 'up to a day', 'more than a day', 'more than a day',
  ]);
  expect(told(1).fire).toBe('lit');
});

test('a new map keeps the fire by the id of its pit, and one without the pit has no fire', () => {
  const t = camp({ 'p:1': 2 });
  t.put();
  t.input('refreshMap', { map: makeMap([{ ...PIT, cells: [[3, 3]] }]) });
  expect(t.view().logs).toBe(2);
  t.input('refreshMap', { map: makeMap([]) });
  expect([...t.game.world.things]).toEqual([]);
});

describe('town-8lk.3, criterion 5: the map has one place for a fire', () => {
  // The generator run on a copy, so that the map itself stays as it is.
  const generated = (...more: object[]) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'town-map-'));
    try {
      for (const part of ['data', 'tools', 'package.json']) cpSync(path.resolve(part), path.join(dir, part), { recursive: true });
      const file = path.join(dir, 'data/map/objects.json');
      const objects = JSON.parse(readFileSync(file, 'utf8')).filter((o: { kind: string }) => o.kind !== 'firepit');
      writeFileSync(file, JSON.stringify([...objects, ...more]));
      execFileSync('node', [path.join(dir, 'tools/map/generate.mjs')], { cwd: dir, stdio: 'pipe' });
      return readFileSync(path.join(dir, 'data/town-map.js'), 'utf8').match(/^.*kind: "fire pit".*$/gm);
    } catch (e: any) {
      return String(e.stderr).trim();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  test('one tile of open ground, a thing of the world; a second one, or one where nothing can stand, is refused', () => {
    const pit = { kind: 'firepit', x: 34, y: 31 };
    expect(generated(pit)).toEqual(['  { id: "fire-pit:1", kind: "fire pit", cells: [[34,31]] },']);
    expect(generated(pit, { ...pit, x: 35 })).toContain('there is one firepit at most, not 2');
    // Under the stand.
    expect(generated({ ...pit, x: 36, y: 25 })).toContain('the firepit cell (36, 25) is no open ground');
  });
});
