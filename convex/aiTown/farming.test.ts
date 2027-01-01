// Farming: tilling (town-ryd.2) and wheat (town-ryd.3), the rules and what the engine does with
// them. What players are told by their commands is in convex/town.test.ts.
import { jest } from '@jest/globals';
import { Game } from './game';
import { appendEvents, tellEvent } from './eventLog';
import { SerializedPlayer } from './player';
import { SerializedWorld } from './world';
import { SerializedWorldMap } from './worldMap';
import { Stack, stackId } from './stacks';
import { SHIELDS, activityIn } from './commitment';
import { baseScore, endsActivity } from './salience';
import { workOf } from './crafting';
import { memoryDb } from '../util/memoryDb.forTests';
import { TILE_CLASS } from '../../data/tileClasses';
import { DAY_MS } from './clock';
import { FARMING_CONTRACT, FIELDS_CONTRACT, GROUND_CONTRACT, REST_CONTRACT } from '../contract';
import { parseShape } from './cells';
import { REAP_MS, SOW_MS, WATER_MS } from './fieldWork';
import { BUCKET_WATERS } from './tools';
import { TILL_ENERGY, TILL_MS, cellsToTill, cropToPlant, groundProblem } from './farming';
import { tillRefusal } from './refusals';
import { Soil, fieldText, fieldsInView, yieldOf } from './fields';
import { BEFORE_FIELDS, BEFORE_STAGES, CROPS, Cell as Soiled, FALLOW_LASTS_MS, Plot, Planted, SOIL_LASTS_MS, SOIL_WORDS, inWordsBefore, pass, plotId, plotOf, reap, soilWord, sow, stageOf, tilled, water } from './soil';
import { plotIn } from './soil.forTests';
import { blocksOf } from './soilBlocks';

const GRASS = 1;
const FLOWERS = Number(Object.entries(TILE_CLASS).find(([, c]) => c === 'ground.flowers')![0]);
const PATH = Number(Object.entries(TILE_CLASS).find(([, c]) => c === 'ground.path')![0]);
const SIZE = 40;
type Cell = [number, number];
// A meadow; `tiles`: other ground on some cells; `blocked`: something stands there.
const makeMap = (opts: { tiles?: Array<[...Cell, number]>; blocked?: Cell[] } & Partial<SerializedWorldMap> = {}): SerializedWorldMap => {
  const { tiles = [], blocked = [], ...extra } = opts;
  const layer = (fill: number) => Array.from({ length: SIZE }, () => Array(SIZE).fill(fill));
  const ground = layer(GRASS);
  for (const [x, y, tile] of tiles) ground[x][y] = tile;
  const objects = layer(-1);
  for (const [x, y] of blocked) objects[x][y] = 1;
  return { width: SIZE, height: SIZE, tileSetUrl: '', tileSetDimX: 32, tileSetDimY: 32, tileDim: 32, bgTiles: [ground], objectTiles: [objects], animatedSprites: [], ...extra };
};
const plot = (x: number, y: number, state: Parameters<typeof plotIn>[2] = 'bare', whose = 'p:1'): Plot => plotIn(x, y, state, 'wheat', whose);
const block = (x0: number, y0: number, x1: number, y1: number, state: Parameters<typeof plotIn>[2] = 'bare', whose = 'p:1') => {
  const out: Plot[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push(plot(x, y, state, whose));
  return out;
};
/** Wheat that has grown for `age`, with water for all of its life. */
const drenched = (age: number): Planted => ({ is: 'growing', crop: 'wheat', age, water: 99 * DAY_MS });
const soilOf = (plots: Plot[]) => Soil.of(plots);
const stack = (kind: string, count: number, x: number, y: number): Stack => ({ id: stackId(x, y), kind, count, x, y });

// A game with CLI players (and a built-in one, whose id is p:9).
function town(
  players: Array<Partial<SerializedPlayer> & { id: string; at: Cell }>,
  opts: { soil?: Plot[]; stacks?: Stack[]; map?: SerializedWorldMap } = {},
) {
  const world: SerializedWorld = {
    nextId: 100,
    conversations: [],
    agents: [],
    players: players.map(({ at: [x, y], ...p }) => ({
      ...(p.id === 'p:9' ? {} : { human: p.id, energy: { value: 90 } }),
      lastInput: 1e12,
      position: { x, y },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      ...p,
    })),
    ...(opts.stacks ? { stacks: opts.stacks } : {}),
  };
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const game = new Game(engine, 'world' as any, { world, soil: blocksOf(opts.soil ?? [], 0), playerDescriptions: [], agentDescriptions: [], worldMap: opts.map ?? makeMap() });
  let now = 1000;
  const input = (name: any, args: any) => game.handleInput(now, name, args);
  const pass = (ms: number) => {
    // As at the start of each step of the engine: so many routes are looked for in one.
    game.numPathfinds = 0;
    game.tick((now += ms));
  };
  const p = (id: string) => game.world.players.get(id as any)!;
  // In steps short enough to walk in, until someone has done their work.
  const work = (id: string, most = 60 * 60_000) => {
    for (let ms = 0; ms < most && workOf(p(id)); ms += 200) pass(200);
  };
  // The sentences of the farm work that ended so far.
  const told = (contract = FIELDS_CONTRACT) =>
    game.events
      .filter((e) => ['tilled', 'planted', 'harvested', 'watered'].includes(e.data.kind))
      .map((e) => tellEvent(1, { at: 0, data: e.data } as any, e.to[0], (id) => ({ playerId: id, name: id }), 0, { bandsOnly: true, contract }).text);
  // The soil as words, by tile.
  const soil = () => Object.fromEntries([...game.world.soil.values()].map((s) => [`${s.x},${s.y}`, soilWord(s.cell)]));
  const doing = (id: string) => activityIn({ conversations: [] }, p(id), () => '');
  pass(0);
  return { game, input, pass, work, p, told, soil, doing };
}
const SOIL_MADE = 'You tilled the soil.';
const NO_SOIL = "You didn't finish tilling, and no soil was made.";

describe('tilling (town-ryd.2)', () => {
  test('one tile takes 20 seconds, costs 2 energy when it is done, and its end wakes the player (criteria 1, 4, 6, 8)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }, { id: 'p:2', at: [15, 15] }]);
    t.input('till', { playerId: 'p:1', x: 6, y: 4, because: 'for wheat' });
    expect(t.doing('p:1')).toEqual({ kind: 'tilling', text: 'tilling', because: 'for wheat' });
    expect(SHIELDS.tilling).toBe(SHIELDS.eating);
    t.pass(TILL_MS - 1);
    expect(t.soil()).toEqual({});
    const before = t.p('p:1').energy!.value;
    expect(before).toBeCloseTo(t.p('p:2').energy!.value);
    t.pass(1);
    expect(t.soil()).toEqual({ '6,4': 'bare' });
    expect(before - t.p('p:1').energy!.value).toBeCloseTo(TILL_ENERGY, 3);
    expect(t.told()).toEqual([SOIL_MADE]);
    expect(endsActivity(t.game.events[0].data)).toBe(true);
    expect(t.doing('p:1').kind).toBe('nothing');
    // Out of reach: not the engine's to do either.
    expect(() => t.input('till', { playerId: 'p:1', x: 7, y: 5 })).toThrow('reach');
  });

  test('getting tired by it is told; at 0 they collapse as ever (criterion 6)', () => {
    const t = town([{ id: 'p:1', at: [5, 5], energy: { value: 51 } }, { id: 'p:2', at: [15, 15], energy: { value: 2, level: 2 } }]);
    t.input('till', { playerId: 'p:1', x: 5, y: 5 });
    t.input('till', { playerId: 'p:2', x: 15, y: 15 });
    t.pass(TILL_MS);
    expect(t.game.events.filter((e) => e.data.kind === 'energy').map((e) => [e.to[0], (e.data as any).state])).toEqual([['p:1', 'tired']]);
    expect(t.told()).toEqual([SOIL_MADE, SOIL_MADE]);
    t.pass(16);
    expect(t.p('p:2').sleep).toMatchObject({ on: 'ground', collapsed: true });
  });

  test('cut short, no soil is made and no energy spent, and the player is told why (criterion 5)', () => {
    const cut = (end: (t: ReturnType<typeof town>) => void, extra: Partial<SerializedPlayer> = {}) => {
      const t = town([{ id: 'p:1', at: [5, 5], ...extra }, { id: 'p:2', at: [6, 6] }]);
      t.input('till', { playerId: 'p:1', x: 5, y: 5 });
      t.pass(1000);
      const energy = t.p('p:1').energy!.value;
      end(t);
      t.pass(100);
      expect(t.soil()).toEqual({});
      expect(t.p('p:1').tilling).toBeUndefined();
      expect(energy - (t.p('p:1').energy?.value ?? 0)).toBeLessThan(TILL_ENERGY / 2);
      const [text] = t.told();
      expect(t.told()).toHaveLength(1);
      return text;
    };
    expect(cut((t) => t.input('moveTo', { playerId: 'p:1', destination: null }))).toBe(`${NO_SOIL} You stopped.`);
    expect(cut((t) => t.input('moveTo', { playerId: 'p:1', destination: { x: 9, y: 5 } }))).toBe(`${NO_SOIL} You moved away.`);
    expect(cut((t) => t.input('wait', { playerId: 'p:1', condition: { kind: 'while' } }))).toBe(`${NO_SOIL} You stopped.`);
    expect(cut((t) => t.input('startConversation', { playerId: 'p:1', invitee: 'p:2' }))).toBe(`${NO_SOIL} A conversation started.`);
    expect(cut((t) => t.input('sleep', { playerId: 'p:1' }), { energy: { value: 40, level: 1 } })).toBe(`${NO_SOIL} You fell asleep.`);
    // Something came onto the tile, or into the arms, in the meantime.
    expect(cut((t) => (t.input('placeStack', { kind: 'bread', count: 1, to: { x: 5, y: 5 } }), t.pass(TILL_MS)))).toBe(`${NO_SOIL} That cell can't be tilled any more.`);
    expect(cut((t) => t.input('placeStack', { kind: 'bread', count: 1, to: { playerId: 'p:1' } }))).toBe(`${NO_SOIL} Your arms are full.`);
  });

  test('only plain grass out in the town can be tilled (criterion 3)', () => {
    const map = makeMap({
      tiles: [[1, 1, FLOWERS], [2, 1, PATH]],
      blocked: [[3, 1]],
      things: [{ id: 'bush:1', kind: 'berry bush', cells: [[4, 1]] }],
      areas: [{ id: 'house', name: 'the house', rect: [32, 2, 34, 4] }],
      townWidth: 30,
    });
    expect([0, 1, 2, 3, 4, 33, -1].map((x) => groundProblem(map, x, x === 33 ? 3 : 1)?.reason)).toEqual([
      undefined, 'notGrass', 'notGrass', 'blocked', 'thing', 'indoors', 'outside',
    ]);
  });

  test('refused: soil, a stack, a tile another is tilling, full arms, out cold, and built-in characters (criteria 3, 7, 19, 21)', () => {
    const t = town(
      [
        { id: 'p:1', at: [5, 5] },
        { id: 'p:2', at: [7, 5] },
        { id: 'p:3', at: [15, 5], carrying: { kind: 'wheat', count: 1 } },
        { id: 'p:4', at: [15, 15], energy: { value: 20, level: 2 }, sleep: { on: 'ground', since: 0 } },
        { id: 'p:9', at: [20, 5] },
      ],
      { soil: [plot(5, 4)], stacks: [stack('wheat', 3, 4, 5)] },
    );
    const refused = (playerId: string, x: number, y: number) => {
      try {
        t.input('till', { playerId, x, y });
        return undefined;
      } catch (e) {
        return (e as Error).message;
      }
    };
    expect(refused('p:1', 5, 4)).toBe("Can't till: soil");
    expect(refused('p:1', 4, 5)).toBe("Can't till: stack");
    // Two at one tile in one step: the first has it.
    expect(refused('p:1', 6, 5)).toBeUndefined();
    expect(refused('p:2', 6, 5)).toBe("Can't till: taken");
    expect(refused('p:3', 15, 5)).toBe("Can't till: armsFull");
    expect(refused('p:4', 15, 15)).toBe("Can't work while asleep");
    expect(refused('p:9', 20, 5)).toBe('No CLI player p:9');
  });
});

describe('tilling several cells (town-8lk.10)', () => {
  const till = (t: ReturnType<typeof town>, count?: number, playerId = 'p:1') => t.input('till', { playerId, ...(count ? { count } : {}) });

  test('the nearest first, ties north first, each at its cost, and told once at the end (criteria 1, 2)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }]);
    const energy = t.p('p:1').energy!.value;
    till(t, 5);
    t.pass(TILL_MS);
    expect(t.soil()).toEqual({ '5,5': 'bare' });
    t.pass(TILL_MS);
    expect(Object.keys(t.soil())).toEqual(['5,5', '5,4']);
    expect(t.told()).toEqual([]);
    for (let i = 0; i < 3; i++) t.pass(TILL_MS);
    expect(Object.keys(t.soil())).toEqual(['5,5', '5,4', '4,5', '6,5', '5,6']);
    expect(t.told()).toEqual(['You tilled 5 cells.']);
    // Besides being awake for it: 100 seconds at a point a minute.
    expect(energy - t.p('p:1').energy!.value).toBeCloseTo(5 * TILL_ENERGY + 100 / 60);
    // One, if no number is given.
    till(t);
    t.pass(TILL_MS);
    expect([Object.keys(t.soil()).length, t.told()[1]]).toEqual([6, 'You tilled 1 cell.']);
  });

  test('they walk to those out of reach, untold, and what they till is one field (criteria 2, 4)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }]);
    till(t, 20);
    t.work('p:1');
    expect(t.game.world.soil.fields().map((f) => f.plots.length)).toEqual([20]);
    expect(t.game.events.map((e) => e.data.kind).filter((k) => k !== 'energy' && k !== 'social')).toEqual(['tilled']);
    expect(t.p('p:1').lastStop).toBeUndefined();
  });

  test('it passes over what cannot be tilled, and says how many could not be (criterion 3)', () => {
    // Grass on (5, 5), (5, 4) and (6, 4) alone, and a stack on (6, 4).
    const tiles = block(3, 2, 8, 7).filter(({ x, y }) => !['5,5', '5,4', '6,4'].includes(`${x},${y}`)).map(({ x, y }): [number, number, number] => [x, y, PATH]);
    const t = town([{ id: 'p:1', at: [5, 5] }], { map: makeMap({ tiles }), stacks: [stack('wheat', 1, 6, 4)] });
    till(t, 3);
    t.work('p:1');
    expect(t.told()).toEqual(['You tilled 2 cells. 1 more could not be tilled here.']);
    expect(() => till(t, 3)).toThrow("Can't till: noGrass");
    expect(tillRefusal({ ok: false, reason: 'noGrass' }, (id) => id)).toBe("There's no plain grass to till here. Tilling needs it where you stand, right beside you, or beside a field of yours within reach.");
  });

  test('what a run tilled is told by its cells as it ends, and to an older CLI as ever (town-zy8.4)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }]);
    till(t, 5);
    t.work('p:1');
    const { where } = t.game.events.find((e) => e.data.kind === 'tilled')!.data as { where: string };
    expect(parseShape(where)!.map(([x, y]) => `${x},${y}`).sort()).toEqual(Object.keys(t.soil()).sort());
    expect(t.told(GROUND_CONTRACT)).toEqual([`You tilled 5 cells: ${where} (rows y: columns x).`]);
    expect(t.told()).toEqual(['You tilled 5 cells.']);
    const one = town([{ id: 'p:1', at: [5, 5] }]);
    one.input('till', { playerId: 'p:1', x: 6, y: 4 });
    one.work('p:1');
    expect([one.told(GROUND_CONTRACT), one.told()]).toEqual([['You tilled 1 cell: (6, 4).'], [SOIL_MADE]]);
  });

  test('how many cells it will come to is known from the start, and as it goes on', () => {
    // A pocket of grass with a stack in it, another's field at one end, and soil of their own between its two halves.
    const tiles = block(0, 0, 20, 12).filter(({ x, y }) => x < 3 || x > 14 || y < 4 || y > 8 || (x === 8 && y !== 6)).map(({ x, y }): [number, number, number] => [x, y, PATH]);
    const soil = [plot(8, 6), plot(13, 5, 'bare', 'p:2')];
    const t = town([{ id: 'p:1', at: [5, 5] }], { map: makeMap({ tiles }), soil, stacks: [stack('wheat', 1, 10, 6)] });
    const { map, stacks } = { map: t.game.worldMap, stacks: t.game.world.stacks };
    const left = () => cellsToTill({ map, soil: t.game.world.soil, stacks, others: [] }, { human: 'p:1' }, { from: { x: 5, y: 5 } }, 999);
    const all = left();
    expect(cellsToTill({ map, soil: t.game.world.soil, stacks, others: [] }, { human: 'p:1' }, { from: { x: 5, y: 5 } }, 7)).toBe(7);
    till(t, 999);
    while (t.game.world.soil.size < soil.length + 6) t.pass(200);
    expect(left()).toBe(all - 6);
    t.p('p:1').energy = undefined;
    t.work('p:1');
    expect(t.game.events.filter((e) => e.data.kind === 'tilled').map((e) => e.data)).toMatchObject([{ asked: 999, tiles: all, reason: 'done' }]);
  });

  test('a strip of grass stays between fields of different owners, corner to corner too, and round a cell another is tilling (criterion 5)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }, { id: 'p:2', at: [12, 5] }], { soil: [plot(7, 4, 'bare', 'p:2')] });
    for (const y of [4, 5]) expect(() => t.input('till', { playerId: 'p:1', x: 6, y })).toThrow("Can't till: beside");
    till(t, 12);
    t.work('p:1');
    const touching = [...t.game.world.soil.values()].filter((p) => p.owner!.character === 'p:1' && Math.abs(p.x - 7) <= 1 && Math.abs(p.y - 4) <= 1);
    expect([t.game.world.soil.size, touching]).toEqual([13, []]);
    // Another's cell in the making keeps them off as well; nobody's does not.
    t.input('till', { playerId: 'p:2', x: 12, y: 5 });
    t.p('p:1').position = { x: 13, y: 7 };
    expect(() => t.input('till', { playerId: 'p:1', x: 13, y: 6 })).toThrow("Can't till: besideWork");
    t.game.world.soil.set(plotId(13, 8), plotOf(13, 8, tilled()));
    expect(() => t.input('till', { playerId: 'p:1', x: 13, y: 7 })).not.toThrow();
  });

  test('stopped early, the cells done are kept; on the way to the next, they stop there (criterion 3)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }]);
    till(t, 12);
    while (!t.p('p:1').pathfinding) t.pass(200);
    const done = Object.keys(t.soil()).length;
    expect([done > 5, t.doing('p:1').kind]).toEqual([true, 'tilling']);
    t.input('moveTo', { playerId: 'p:1', destination: null });
    expect([t.p('p:1').pathfinding, t.told()]).toEqual([undefined, [`You tilled ${done} cells. You stopped.`]]);
  });

  test('a cell nobody can get to is passed over (criterion 3)', () => {
    // A fence across the meadow, and the cell they are at is beyond it.
    const t = town([{ id: 'p:1', at: [5, 5] }], { map: makeMap({ blocked: block(0, 4, 39, 4).map((p): Cell => [p.x, p.y]) }), soil: block(5, 5, 5, 5).concat(plot(5, 3)) });
    t.p('p:1').tilling = { x: 5, y: 2, left: TILL_MS, run: { from: { x: 5, y: 5 }, count: 2, done: 0 } };
    t.work('p:1');
    expect(t.soil()['5,2']).toBeUndefined();
    expect(t.told()).toEqual(['You tilled 2 cells.']);
  });
});

describe('soil (town-ryd.2)', () => {
  test('bare soil shows it is growing over, and is grass again after a day, or a week if it has been reaped, its owner there or not, untold; planted soil never is (criteria 10, 11; town-ryd.3 criterion 9; town-8lk.13)', () => {
    const t = town([], { soil: [plot(5, 5), plot(6, 5, 'sown')] });
    t.pass(SOIL_LASTS_MS * 0.6);
    expect(t.soil()).toEqual({ '5,5': 'bare', '6,5': 'sown' });
    t.pass(SOIL_LASTS_MS * 0.1);
    expect(t.soil()['5,5']).toBe('growing over');
    t.pass(SOIL_LASTS_MS * 0.3);
    expect(t.soil()).toEqual({ '6,5': 'sown' });
    expect(JSON.stringify(t.game.events)).not.toMatch(/soil|tilled|thingChanged/);
    // After a crop, and that shows no sooner before its end. The field is one cell less.
    const after = (days: number) => { const cell = pass(reap(), days * DAY_MS); return cell && soilWord(cell); };
    expect([SOIL_LASTS_MS, FALLOW_LASTS_MS]).toEqual([DAY_MS, 7 * DAY_MS]);
    expect([after(0), after(6.6), after(6.7), after(7)]).toEqual(['bare', 'bare', 'growing over', undefined]);
    const field = town([], { soil: [plot(5, 5, 'sown'), plotOf(6, 5, reap(), plot(6, 5).owner), plot(7, 5, 'ripe')] });
    expect(field.game.world.soil.fields().map((f) => f.plots.length)).toEqual([3]);
    for (let day = 0; day < 7; day++) field.pass(DAY_MS);
    expect(field.game.world.soil.fields().map((f) => f.plots.length)).toEqual([1, 1]);
    // What withers leaves is as if never planted.
    expect(field.soil()['5,5']).toBe('bare');
    field.pass(DAY_MS);
    expect(field.soil()).toEqual({ '7,5': 'ripe' });
  });

  test('time stands still while the town is stopped: soil and crops come back as they were saved (criterion 18; town-ryd.3 criterion 10)', () => {
    const t = town([], { soil: [plot(5, 5), plot(6, 5, 'sown')] });
    t.pass(60_000);
    const saved = t.game.world.serialize();
    const { soil } = t.game.world.rows();
    expect(soil.flatMap((b) => b.plots)).toEqual([
      { ...plot(5, 5), cell: { is: 'bare', left: SOIL_LASTS_MS - 60_000 } },
      { ...plot(6, 5), cell: { is: 'sown', crop: 'wheat', left: CROPS.wheat.withersMs - 60_000 } },
    ]);
    // An engine started again much later goes on from its own clock.
    const later = 1000 + 5 * DAY_MS;
    const game = new Game({ _id: 'engine', _creationTime: 0, generationNumber: 0, running: true, currentTime: later } as any, 'world' as any, {
      world: saved,
      soil,
      playerDescriptions: [],
      agentDescriptions: [],
      worldMap: makeMap(),
    });
    game.tick(later);
    expect(game.world.rows().soil).toEqual(soil);
    expect(town([]).game.world.rows().soil).toEqual([]);
  });

  test("a field is one owner's cells that touch side by side, not corner to corner: it joins, splits and shrinks (town-8lk.9 criterion 2)", () => {
    const soil = soilOf([plot(6, 6), plot(5, 5), plot(6, 5), plot(7, 7), plot(4, 6), plot(5, 4, 'bare', 'p:2'), plot(6, 4, 'ripe', 'p:2')]);
    const fields = () => soil.fields().map((f) => [f.id, f.owner?.name, f.plots.length]);
    expect(fields()).toEqual([['soil:5,4', 'p:2', 2], ['soil:5,5', 'p:1', 3], ['soil:4,6', 'p:1', 1], ['soil:7,7', 'p:1', 1]]);
    soil.set(plotId(5, 6), plot(5, 6));
    expect(fields().slice(1)).toEqual([['soil:5,5', 'p:1', 5], ['soil:7,7', 'p:1', 1]]);
    // A cell in the middle turns to grass.
    for (const id of [plotId(5, 6), plotId(6, 5)]) soil.delete(id);
    expect(fields().slice(1)).toEqual([['soil:5,5', 'p:1', 1], ['soil:4,6', 'p:1', 1], ['soil:6,6', 'p:1', 1], ['soil:7,7', 'p:1', 1]]);
  });

  test('a field is seen whole with any of it in view, and not from a room (town-8lk.9 criterion 4)', () => {
    const soil = soilOf(block(5, 5, 34, 5));
    for (const x of [1, 20]) {
      const [field, ...others] = fieldsInView(soil, { position: { x, y: 5 } });
      expect([field.id, field.plots.length, others]).toEqual(['soil:5,5', 30, []]);
    }
    expect(fieldsInView(soil, { position: { x: 5, y: 30 } })).toEqual([]);
    expect(fieldsInView(soil, { position: { x: 5, y: 5 }, inside: 'house' })).toEqual([]);
  });

  test("soil is kept while its owner is away and as they die; a deleted character's is nobody's and turns to grass (town-8lk.9 criteria 6, 7)", () => {
    const t = town([{ id: 'p:1', at: [5, 5] }], { soil: [plot(5, 4, 'ripe'), plot(20, 4, 'ripe', 'p:2')] });
    const whose = () => [...t.game.world.soil.values()].map((p) => [p.id, p.owner?.name, soilWord(p.cell)]);
    t.input('leave', { playerId: 'p:1' });
    const kept = [['soil:5,4', 'p:1', 'ripe'], ['soil:20,4', 'p:2', 'ripe']];
    expect(whose()).toEqual(kept);
    t.input('forgetCharacter', { character: 'p:2' });
    expect(whose()).toEqual([kept[0], ['soil:20,4', undefined, 'bare']]);
    t.pass(SOIL_LASTS_MS);
    expect(whose()).toEqual([kept[0]]);
  });

  test('a map refresh removes soil from a tile that is no longer grass (criterion 18)', () => {
    const t = town([], { soil: [plot(5, 5), plot(6, 5, 'ripe'), plot(7, 5)] });
    t.input('refreshMap', { map: makeMap({ tiles: [[6, 5, PATH]], blocked: [[7, 5]] }) });
    expect(t.soil()).toEqual({ '5,5': 'bare' });
  });
});

describe('wheat (town-ryd.3)', () => {
  test('planting sows every bare cell of the field in reach, nearest first, 5 seconds a cell, walking to those out of reach (town-ryd.3 criteria 1, 2, 5; town-8lk.12)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }], { soil: [...block(4, 4, 12, 5), plot(5, 4, 'growing'), plot(5, 7)] });
    const energy = t.p('p:1').energy!.value;
    t.input('plant', { playerId: 'p:1', crop: 'wheat' });
    expect(t.doing('p:1')).toEqual({ kind: 'planting', text: 'planting' });
    t.pass(SOW_MS);
    expect(t.soil()).toMatchObject({ '5,5': 'sown', '4,5': 'bare' });
    t.pass(SOW_MS);
    expect(t.soil()).toMatchObject({ '4,5': 'sown', '6,5': 'bare' });
    // All of it takes no energy beyond being awake.
    expect(energy - t.p('p:1').energy!.value).toBeCloseTo(10 / 60);
    t.work('p:1');
    // The other field, also in view, is left as it is.
    expect(Object.entries(t.soil()).filter(([, word]) => word === 'bare')).toEqual([['5,7', 'bare']]);
    expect(t.told()).toEqual(['You sowed 17 cells. Wheat grows only while it is watered. No bare soil is left in your field.']);
    // How long it takes is in the farming book (town-0jt.2); a CLI that can't buy one is told.
    expect(t.told(FARMING_CONTRACT)).toEqual(['You sowed 17 cells. Wheat grows only while it is watered, and ripens after about 7 town days of that. No bare soil is left in your field.']);
    expect(t.p('p:1').farming).toBeUndefined();
    expect(t.game.events.map((e) => e.data.kind).filter((k) => k !== 'social')).toEqual(['planted']);
  });

  test('harvest walks the whole field until the arms are full, and keeps to one crop (town-8lk.12)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }], { soil: block(5, 5, 24, 5, 'ripe') });
    t.input('harvest', { playerId: 'p:1' });
    t.work('p:1');
    const { count } = t.p('p:1').carrying!;
    expect(count).toBeGreaterThan(22);
    const reaped = Object.values(t.soil()).filter((word) => word === 'bare').length;
    expect(t.told()).toEqual([`You harvested ${reaped} cells: ${count} wheat. Your arms have no room for more.`]);
    expect(reaped).toBeGreaterThan(7);
  });

  test('cut short, what is sown stays sown and what is reaped is kept (criteria 5, 15)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }, { id: 'p:2', at: [15, 5] }], { soil: [...block(4, 4, 6, 6), ...block(14, 4, 16, 6, 'ripe', 'p:2')] });
    t.input('plant', { playerId: 'p:1', crop: 'wheat' });
    t.input('harvest', { playerId: 'p:2' });
    t.pass(SOW_MS * 2);
    t.input('moveTo', { playerId: 'p:1', destination: null });
    t.p('p:2').energy = { value: 0.0001, level: 2 };
    t.pass(16);
    expect(t.told()).toEqual(['You sowed 2 cells. Wheat grows only while it is watered. You stopped.', 'You harvested 5 cells: 11 wheat. You fell asleep.']);
    expect(Object.values(t.soil()).filter((w) => w === 'sown')).toHaveLength(2);
    // Falling asleep drops it, as ever.
    expect([...t.game.world.stacks.values()]).toEqual([stack('wheat', 11, 15, 5)]);
  });

  test('watered, wheat ripens a week of town time after its first watering, in words, and stays ripe (criteria 6, 7, 8)', () => {
    const t = town([], { soil: [plotOf(5, 5, drenched(0))] });
    const after = (ms: number) => (t.pass(ms), t.soil()['5,5']);
    expect(CROPS.wheat.ripensMs).toBe(7 * DAY_MS);
    expect(after(DAY_MS / 2)).toBe('sown');
    expect(after(DAY_MS / 2)).toBe('sprouting');
    expect(after(6 * DAY_MS - 1)).toBe('turning gold');
    expect(after(1)).toBe('ripe');
    expect(after(50 * DAY_MS)).toBe('ripe');
  });

  test('each stage begins at its share of the way to ripe (town-3fb.12 criterion 1)', () => {
    const { ripensMs, stages } = CROPS.wheat;
    expect(stages).toEqual([
      { word: 'sown', from: 0 },
      { word: 'sprouting', from: 0.1 },
      { word: 'growing', from: 0.35 },
      { word: 'tall and green', from: 0.6 },
      { word: 'turning gold', from: 0.85 },
      { word: 'ripe', from: 1 },
    ]);
    const at = (age: number) => (age < ripensMs ? stageOf(drenched(age)) : 'ripe');
    stages.forEach(({ word, from }, i) => {
      expect(at(from * ripensMs)).toBe(word);
      if (i) expect(at(from * ripensMs - 1)).toBe(stages[i - 1].word);
    });
  });

  test('a field in the words of an older CLI: sprouting is sown, tall and green and turning gold are growing (town-3fb.12 criterion 6)', () => {
    const field = { states: {}, plots: SOIL_WORDS.map((state) => ({ state })) };
    const wheats = { bare: 1, 'growing over': 1, sown: 1, sprouting: 1, 'tall and green': 1, 'turning gold': 1, ripe: 1 };
    // Spreading, bushy and in flower are of the crops after wheat.
    expect(inWordsBefore(field, BEFORE_FIELDS).states).toEqual({ ...wheats, growing: 4 });
    expect(inWordsBefore(field, BEFORE_STAGES).states).toEqual({ bare: 1, 'growing over': 1, sown: 2, growing: 6, ripe: 1 });
    const barrel: { kind: string; plots?: [] } = { kind: 'barrel' };
    expect(inWordsBefore(barrel, BEFORE_STAGES)).toBe(barrel);
  });

  test('a tile yields 1, 2 with two or three tilled neighbours, 3 with four, whatever is on them (criterion 17)', () => {
    const words = ['bare', 'sown', 'growing', 'ripe'] as const;
    const beside: Cell[] = [[5, 4], [4, 5], [6, 5], [5, 6]];
    const corners = [plot(4, 4), plot(6, 6)];
    const yields = [0, 1, 2, 3, 4].map((n) => {
      const ripe = plot(5, 5, 'ripe');
      return yieldOf(soilOf([ripe, ...corners, ...beside.slice(0, n).map(([x, y], i) => plot(x, y, words[i]))]), ripe);
    });
    expect(yields).toEqual([1, 1, 2, 2, 3]);
  });

  test('harvesting reaps nearest first, 2 seconds a tile, counting neighbours as each tile is reaped; reaped tiles are bare anew (criteria 11, 16, 18)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }], { soil: [plot(5, 5, 'ripe'), plot(5, 4, 'ripe'), plotOf(4, 5, { is: 'bare', left: 3000 }, plot(4, 5).owner), plot(6, 5, 'sown')] });
    t.input('harvest', { playerId: 'p:1' });
    expect(t.doing('p:1').kind).toBe('harvesting');
    t.pass(1000);
    expect(t.p('p:1').carrying).toBeUndefined();
    t.pass(1000);
    // Three tilled neighbours: 2.
    expect(t.p('p:1').carrying).toEqual({ kind: 'wheat', count: 2 });
    expect(t.game.world.soil.get('soil:5,5')).toMatchObject({ cell: { is: 'fallow', left: FALLOW_LASTS_MS } });
    t.pass(REAP_MS);
    expect(t.told()).toEqual(['You harvested 2 cells: 3 wheat. No ripe wheat is left in your field.']);
    // The same tile again, with a neighbour that turns back to grass before it is reaped: 1.
    const s = town([{ id: 'p:1', at: [5, 5] }], { soil: [plot(5, 5, 'ripe'), plotOf(4, 5, { is: 'bare', left: 1500 }, plot(4, 5).owner), plot(6, 5, 'sown')] });
    s.input('harvest', { playerId: 'p:1' });
    s.pass(1500);
    s.pass(500);
    expect(s.p('p:1').carrying).toEqual({ kind: 'wheat', count: 1 });
    // And planted again without tilling.
    s.input('drop', { playerId: 'p:1' });
    s.input('plant', { playerId: 'p:1', crop: 'wheat' });
    s.pass(SOW_MS);
    expect(s.soil()['5,5']).toBe('sown');
  });

  test('a tile is reaped whole or not at all: it stops when the next would not fit (criteria 13, 14)', () => {
    const field = block(4, 4, 6, 6, 'ripe');
    const t = town([{ id: 'p:1', at: [5, 5], carrying: { kind: 'wheat', count: 18 } }], { soil: field });
    t.input('harvest', { playerId: 'p:1' });
    t.pass(60_000);
    // The middle (3), north and west (2 each: three neighbours); 25 is as much as they carry.
    expect(t.told()).toEqual(['You harvested 3 cells: 7 wheat. Your arms have no room for more.']);
    expect(t.p('p:1').carrying).toEqual({ kind: 'wheat', count: 25 });
    expect(Object.values(t.soil()).filter((w) => w === 'ripe')).toHaveLength(6);
    const refused = (carrying: SerializedPlayer['carrying'], soil: Plot[]) => {
      const s = town([{ id: 'p:1', at: [5, 5], carrying }], { soil });
      return () => s.input('harvest', { playerId: 'p:1' });
    };
    expect(refused({ kind: 'wheat', count: 25 }, block(4, 4, 6, 6, 'ripe'))).toThrow("Can't harvest: full");
    expect(refused({ kind: 'wheat', count: 23 }, block(4, 4, 6, 6, 'ripe'))).toThrow("Can't harvest: noRoom");
    expect(refused({ kind: 'bread', count: 1 }, block(4, 4, 6, 6, 'ripe'))).toThrow("Can't harvest: otherKind");
    expect(refused(undefined, block(4, 4, 6, 6, 'growing'))).toThrow("Can't harvest: none");
  });

  test('only the owner plants and harvests a field, though another stands nearer (town-8lk.9 criterion 5)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }, { id: 'p:2', at: [7, 5] }], { soil: [plot(6, 5, 'ripe'), plot(6, 6), plot(8, 5, 'ripe', 'p:2')] });
    t.input('harvest', { playerId: 'p:2' });
    t.pass(REAP_MS);
    expect(t.told()).toEqual(['You harvested 1 cell: 1 wheat. No ripe wheat is left in your field.']);
    expect(t.soil()).toEqual({ '6,5': 'ripe', '6,6': 'bare', '8,5': 'bare' });
    t.game.world.soil.delete('soil:8,5');
    t.input('drop', { playerId: 'p:2' });
    for (const [name, args] of [['harvest', {}], ['plant', { crop: 'wheat' }]] as const) expect(() => t.input(name, { playerId: 'p:2', ...args })).toThrow('notYours');
  });

  test('built-in characters do neither, nor does anyone with full arms plant (criteria 4, 26)', () => {
    const t = town([{ id: 'p:9', at: [5, 5] }, { id: 'p:1', at: [6, 6], carrying: { kind: 'wheat', count: 1 } }], { soil: block(4, 4, 6, 6) });
    expect(() => t.input('plant', { playerId: 'p:9', crop: 'wheat' })).toThrow('No CLI player');
    expect(() => t.input('harvest', { playerId: 'p:9' })).toThrow('No CLI player');
    expect(() => t.input('plant', { playerId: 'p:1', crop: 'wheat' })).toThrow('armsFull');
  });

  test('the crop is named, or is the only one there is (criterion 1)', () => {
    const one = { wheat: CROPS.wheat };
    expect([cropToPlant(undefined, one), cropToPlant('the Wheat', CROPS), cropToPlant('potatoes', CROPS)]).toEqual(['wheat', 'wheat', 'potato']);
    expect(cropToPlant('rocks', one)).toEqual({ problem: 'You can\'t plant "rocks". What can be planted: town plant wheat.' });
    const two = { wheat: { names: ['wheat'] }, beans: { names: ['beans', 'bean'] } };
    expect(cropToPlant(undefined, two)).toEqual({ problem: 'Say what to plant. What can be planted: town plant wheat, town plant beans.' });
    expect(cropToPlant('bean', two)).toBe('beans');
  });
});

describe('watering (town-8lk.11)', () => {
  const buckets = (count: number) => ({ carrying: { kind: 'water', count } });
  const cellAt = (t: ReturnType<typeof town>, x: number, y: number) => t.game.world.soil.get(plotId(x, y))!.cell;
  const by = { character: 'p:1', name: 'someone' };

  test('wheat grows for two town days on a watering, waits where it is, and withers after seven without; ripe wheat waits for ever (criteria 1, 2, 3)', () => {
    const at = (cell: Soiled, days: number) => pass(cell, days * DAY_MS);
    const [day, wheat] = [DAY_MS, 'wheat'];
    expect(at(sow(wheat), 6.5)).toEqual({ is: 'sown', crop: wheat, left: day / 2 });
    expect(at(sow(wheat), 7)).toEqual(tilled());
    const watered = water(sow(wheat), by);
    expect(at(watered, 1.5)).toEqual({ is: 'growing', crop: wheat, age: 1.5 * day, water: day / 2, by });
    // Again starts it afresh, and adds nothing.
    expect(water(at(watered, 1.5)!, by)).toEqual({ is: 'growing', crop: wheat, age: 1.5 * day, water: 2 * day, by });
    const dry = at(watered, 3)!;
    expect(dry).toEqual({ is: 'dry', crop: wheat, age: 2 * day, left: 6 * day, by });
    expect(water(dry)).toEqual({ is: 'growing', crop: wheat, age: 2 * day, water: 2 * day });
    expect(at(water(dry), 2)).toMatchObject({ is: 'dry', age: 4 * day, left: 7 * day });
    // As one long wait or many short ones: dry after 2 days, withered after 9, and grass once bare soil is.
    let cell: Soiled | undefined = watered;
    for (let i = 0; i < 90; i++) cell = pass(cell!, day / 10);
    expect([at(watered, 9), cell]).toEqual([tilled(), expect.objectContaining({ is: 'bare' })]);
    expect(at(watered, 9 + SOIL_LASTS_MS / day)).toBeUndefined();
    // It ripens as the last of its water goes, and needs none from then on.
    expect(at({ is: 'growing', crop: wheat, age: 5 * day, water: 2 * day }, 100)).toEqual({ is: 'ripe', crop: wheat });
  });

  test("a bucket waters five cells of anybody's field, a minute each, waiting ones first; told once, to them alone (criteria 4, 5, 6, 8)", () => {
    const soil = block(4, 4, 7, 6, 'sown', 'p:2');
    const t = town([{ id: 'p:1', at: [5, 5], ...buckets(2) }, { id: 'p:2', at: [9, 5] }], { soil });
    const energy = t.p('p:1').energy!.value;
    t.input('water', { playerId: 'p:1' });
    t.pass(WATER_MS - 1);
    expect(cellAt(t, 5, 5).is).toBe('sown');
    t.pass(1);
    // The first bucket is taken as it is opened.
    expect([cellAt(t, 5, 5), t.p('p:1').carrying]).toEqual([{ is: 'growing', crop: 'wheat', age: 0, water: 2 * DAY_MS, by }, { kind: 'water', count: 1 }]);
    t.work('p:1');
    expect(t.told()).toEqual(['You watered 10 cells. Your buckets are empty. 2 cells of this field still wait.']);
    expect(t.p('p:1').carrying).toBeUndefined();
    expect(energy - t.p('p:1').energy!.value).toBeLessThan(12);
    expect(t.game.events.filter((e) => e.data.kind === 'watered').map((e) => e.to)).toEqual([['p:1']]);
  });

  test('then the soonest to run out; ripe cells and those with more than a fifth of their water left are passed over (criterion 4)', () => {
    const grown = (x: number, days: number) => plotOf(x, 5, { is: 'growing', crop: 'wheat', age: 0, water: days * DAY_MS }, plot(x, 5).owner);
    const t = town([{ id: 'p:1', at: [5, 5], ...buckets(1) }], { soil: [grown(4, 0.4), grown(5, 0.6), grown(6, 0.2), plot(7, 5, 'ripe'), plot(8, 5, 'sown')] });
    t.input('water', { playerId: 'p:1' });
    const order = () => [4, 5, 6, 8].filter((x) => { const c = cellAt(t, x, 5); return c.is === 'growing' && c.by; });
    const seen: number[][] = [];
    for (let ms = 0; ms < 6 * WATER_MS && workOf(t.p('p:1')); ms += 200) {
      t.pass(200);
      if (order().length > (seen[seen.length - 1]?.length ?? 0)) seen.push(order());
    }
    expect(seen).toEqual([[8], [6, 8], [4, 6, 8]]);
    expect(t.told()).toEqual(['You watered 3 cells. Nothing else in this field needs water now. What was left in the bucket you had opened is gone.']);
    expect(() => t.input('water', { playerId: 'p:1' })).toThrow("Can't water: noWater");
  });

  test('two at one field water different cells, and stopping early keeps those done (criterion 5)', () => {
    const t = town([{ id: 'p:1', at: [5, 5], ...buckets(2) }, { id: 'p:2', at: [5, 5], ...buckets(2) }], { soil: block(4, 5, 6, 5, 'sown') });
    for (const playerId of ['p:1', 'p:2']) t.input('water', { playerId });
    t.pass(WATER_MS);
    expect([...t.game.world.soil.values()].filter((p) => p.cell.is === 'growing')).toHaveLength(2);
    t.input('moveTo', { playerId: 'p:1', destination: null });
    // The other finds nothing left but the cell the first was at.
    const spilt = 'What was left in the bucket you had opened is gone. 1 cell of this field still waits.';
    expect(t.told()).toEqual([`You watered 1 cell. ${spilt}`, `You watered 1 cell. You stopped. ${spilt}`]);
  });

  test('a field says how it stands and who watered it, to anyone (criterion 7)', () => {
    const clover = { character: 'p:3', name: 'Clover' };
    const soil = soilOf([...block(4, 4, 7, 5), ...block(4, 6, 7, 6, 'sown')]);
    for (const p of soil.values()) if (p.y < 6) p.cell = water(sow('wheat'), clover);
    for (const p of soil.values()) Object.assign(p, { owner: { character: 'p:2', name: 'Rowan' } });
    const [field] = soil.fields();
    expect(fieldText(field)).toBe("Rowan's field, 12 cells: 8 sown, watered by Clover; 4 waiting for water.");
    expect(fieldText(field, { human: 'p:2' })).toMatch(/^Your field, 12 cells: 8 sown, watered by Clover;/);
    expect(fieldText(field, { human: 'p:3' })).toMatch('watered by you');
    // Watered, but a fifth of it or less is left: they still grow, and could take water now, as those that wait do.
    const running = (count: number) => [...soil.values()].slice(0, count).forEach((p) => Object.assign(p.cell, { water: 0.4 * DAY_MS }));
    running(1);
    expect(fieldText(field)).toBe("Rowan's field, 12 cells: 8 sown, watered by Clover; 4 waiting for water. 1 of the watered cells is running low.");
    running(3);
    expect(fieldText(field)).toMatch(/; 4 waiting for water\. 3 of the watered cells are running low\.$/);
  });
});

describe('crops (town-eno.9)', () => {
  const at = (cell: Soiled, days: number) => pass(cell, days * DAY_MS);

  test('each ripens in its own time, for as long as it is watered, and withers without (criteria 2, 4)', () => {
    // [days to ripe, days a watering lasts]
    const rows = { wheat: [7, 2], potato: [4, 4], pumpkin: [10, 1], beans: [7, 2], cabbage: [6, 2] };
    expect(Object.keys(CROPS)).toEqual(Object.keys(rows));
    for (const [crop, [ripens, lasts]] of Object.entries(rows)) {
      let cell = sow(crop);
      for (let days = 0; days < ripens; days += lasts) cell = at(water(cell), Math.min(lasts, ripens - days))!;
      expect(cell).toEqual({ is: 'ripe', crop });
      expect(at(water(sow(crop)), lasts + 1)!.is).toBe(lasts >= ripens ? 'ripe' : 'dry');
      expect(at(sow(crop), 7)).toEqual(tilled());
      const { stages, ripensMs } = CROPS[crop];
      expect(stages.map((s) => stageOf({ is: 'growing', crop, age: s.from * ripensMs, water: 1 }))).toEqual(stages.map((s) => s.word));
    }
  });

  test('a cell gives 2 potatoes or 5 pumpkins, whatever touches it; each harvest is of one crop, as much as the arms hold, and neither spoils (criteria 1, 3)', () => {
    const crop = (kind: string, x: number) => block(x, 4, x + 2, 6, 'ripe').map((p) => plotOf(p.x, p.y, { is: 'ripe', crop: kind }, p.owner));
    const t = town([{ id: 'p:1', at: [5, 5] }], { soil: [...crop('potato', 4), ...crop('pumpkin', 7)] });
    expect(t.game.world.soil.fields()).toHaveLength(1);
    expect(fieldText(t.game.world.soil.fields()[0], { human: 'p:1' })).toBe('Your field, 18 cells: 9 of potatoes ripe; 9 of pumpkins ripe.');
    t.input('harvest', { playerId: 'p:1' });
    t.work('p:1');
    expect(t.p('p:1').carrying).toEqual({ kind: 'potato', count: 18 });
    expect(() => t.input('eat', { playerId: 'p:1', food: 'potato' })).toThrow();
    t.input('drop', { playerId: 'p:1' });
    t.input('harvest', { playerId: 'p:1' });
    t.work('p:1');
    expect(t.p('p:1').carrying).toEqual({ kind: 'pumpkin', count: 25 });
    expect(t.told()).toEqual(['You harvested 9 cells: 18 potatoes. No ripe potatoes are left in your field.', 'You harvested 5 cells: 25 pumpkins. Your arms have no room for more.']);
    t.pass(30 * DAY_MS);
    expect([...t.game.world.stacks.values()]).toMatchObject([{ kind: 'potato', count: 18 }, { kind: 'pumpkin', count: 25 }]);
  });
});

describe('tilling a box of cells (town-zy8.5)', () => {
  const box = (t: ReturnType<typeof town>, cells: string, playerId = 'p:1') => t.input('till', { playerId, box: cells });
  const mine = (t: ReturnType<typeof town>, id = 'p:1') => [...t.game.world.soil.values()].filter((p) => p.owner!.character === id).map((p) => `${p.x},${p.y}`).sort();
  const cellsOf = (shape: string) => parseShape(shape)!.map(([x, y]) => `${x},${y}`).sort();
  const HOUSE = { id: 'east-house', name: 'the east house', classId: 'structure.house', description: '', height: 3, blocksSight: true, cells: block(7, 7, 9, 8).map(({ x, y }) => [x, y]) };

  test('all of it that can be tilled is, wherever it is, row by row; a house and what else is in it is passed over', () => {
    const map = makeMap({
      tiles: [[10, 9, PATH]], blocked: block(7, 7, 9, 8).map(({ x, y }): Cell => [x, y]),
      places: [HOUSE], things: [{ id: 'east-house', kind: 'house', cells: HOUSE.cells }, { id: 'pit:1', kind: 'fire pit', cells: [[6, 9]] }],
    });
    const t = town([{ id: 'p:1', at: [5, 5] }], { map, soil: [plot(6, 6)], stacks: [stack('bread', 3, 11, 9)] });
    box(t, '6-11 6-9');
    // The nearer edge first, and to and fro.
    const order: string[] = [];
    while (t.p('p:1').tilling) {
      const { x, y } = t.p('p:1').tilling!;
      if (order.at(-1) !== `${x},${y}`) order.push(`${x},${y}`);
      t.pass(200);
    }
    expect(order).toEqual(['7,6', '8,6', '9,6', '10,6', '11,6', '11,7', '10,7', '6,7', '6,8', '10,8', '11,8', '9,9', '8,9', '7,9']);
    expect(mine(t)).toEqual(cellsOf('6: 6-11; 7-8: 6, 10-11; 9: 7-9'));
    expect(t.told(GROUND_CONTRACT)).toEqual(['You tilled 14 cells: 6: 7-11; 7-8: 6, 10-11; 9: 7-9 (rows y: columns x).']);
    expect(t.told()).toEqual(['You tilled 14 cells.']);
  });

  test("a neighbour's field in it, and the strip of grass round that, are passed over; and a box of nothing else is refused, with the reasons", () => {
    const start = () => town([{ id: 'p:1', at: [5, 5] }], { soil: block(9, 5, 9, 7, 'bare', 'p:2') });
    const t = start();
    box(t, '6-9 5-7');
    t.work('p:1');
    expect(mine(t)).toEqual(cellsOf('5-7: 6-7'));
    const other = start();
    expect(() => box(other, '8-9 5')).toThrow("Can't till: noneInBox");
    expect(tillRefusal({ ok: false, reason: 'noneInBox', box: '8-9 5', passed: [{ where: '(8, 5)', why: "beside p:2's field, where a strip of grass stays" }, { where: '(9, 5)', why: "p:2's field already" }] }, (id) => id))
      .toBe("Nothing in the box 8-9 5 can be tilled. Not tilled: (8, 5) is beside p:2's field, where a strip of grass stays; (9, 5) is p:2's field already.");
    expect(() => box(other, '38 to 42')).toThrow("Can't till: noBox");
    expect(() => box(other, '40-50 1-2')).toThrow("Can't till: outsideTown");
  });

  test('two tilling boxes that overlap keep a strip between them, and each is told what was left of theirs', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }, { id: 'p:2', at: [12, 5] }]);
    box(t, '6-11 5-6');
    box(t, '6-11 5-6', 'p:2');
    t.work('p:1');
    t.work('p:2');
    const [a, b] = ['p:1', 'p:2'].map((id) => mine(t, id).map((c) => c.split(',').map(Number)));
    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBeGreaterThan(0);
    expect(Math.min(...a.flatMap(([x, y]) => b.map(([u, w]) => Math.max(Math.abs(x - u), Math.abs(y - w)))))).toBe(2);
    for (const text of t.told(GROUND_CONTRACT)) expect(text).toMatch(/^You tilled \d cells: .+\. Not tilled: .+ is beside someone's field, where a strip of grass stays/);
  });

  test('what they find no way to is passed over as they come to it, and told at the end; a cell that is taken on the way too', () => {
    // A ring of rocks round four cells of grass.
    const t = town([{ id: 'p:1', at: [5, 5] }], { map: makeMap({ blocked: block(8, 3, 11, 6).filter(({ x, y }) => x === 8 || x === 11 || y === 3 || y === 6).map(({ x, y }): Cell => [x, y]) }) });
    box(t, '6-10 5');
    expect(t.p('p:1').tilling!.run).toMatchObject({ count: 4, box: { asked: '6-10 5', left: '5: 6-7, 9-10' } });
    t.input('placeStack', { kind: 'bread', count: 3, to: { x: 7, y: 5 } });
    t.work('p:1');
    expect(t.told(GROUND_CONTRACT)).toEqual(['You tilled 1 cell: (6, 5). Not tilled: (7, 5) is under a stack of 3 bread; 5: 9-10 (rows y: columns x) is cut off, with no way there.']);
    expect(t.told()).toEqual(['You tilled 1 cell. 3 more could not be tilled here.']);
  });

  test('cut short, what is tilled by then stays, and is told; what they had not come to is not called passed over', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }]);
    box(t, '6-9 5');
    while (t.game.world.soil.size < 2) t.pass(200);
    t.input('moveTo', { playerId: 'p:1', destination: null });
    expect(t.told(GROUND_CONTRACT)).toEqual(['You tilled 2 cells: 5: 6-7 (rows y: columns x). You stopped.']);
  });
});

test('a box of 1,600 cells is tilled to the last of them, and the job is a few words all the while (town-zy8.5)', () => {
  const t = town([{ id: 'p:1', at: [20, 20], energy: undefined }]);
  t.input('till', { playerId: 'p:1', box: '0-99 0-99' });
  let most = 0;
  for (let done = 0; t.p('p:1').tilling && done < 2000; done++) {
    most = Math.max(most, JSON.stringify(t.p('p:1').serialize().tilling).length);
    // The time it takes is left out: long before the end of it, what was tilled first is grass again.
    const { tilling } = t.p('p:1');
    t.p('p:1').position = { x: tilling!.x, y: tilling!.y };
    tilling!.left = 0;
    t.pass(1);
  }
  expect(t.game.world.soil.fields().map((f) => f.plots.length)).toEqual([1600]);
  expect(most).toBeLessThan(300);
  expect(t.game.events.map((e) => e.data).filter((e) => e.kind === 'tilled')).toMatchObject([{ tiles: 1600, asked: 1600, where: '0-39: 0-39' }]);
}, 60_000);

describe('a long job, run by the steps of the engine themselves', () => {
  // As `runStep` runs them: a second at a time, ticks and all, so many routes looked for in each.
  const engineOf = ({ game }: ReturnType<typeof town>) => {
    // A coarser tick than the town's 16 ms, for the test to be quick.
    game.tickDuration = 100;
    game.engine.currentTime = 1000;
    game.saveStep = async () => void game.takeDiff();
    let number = 0;
    let [now, inputs]: [number, object[]] = [1000, []];
    const step = async () => {
      await game.runStep({ runQuery: async () => inputs } as any, (now += game.stepDuration));
      inputs = [];
    };
    return {
      send: (name: string, args: object) => inputs.push({ _id: `i${number}`, number: number++, name, args, received: now }),
      /** The time until all of them have done their work. */
      work: async (...ids: string[]) => {
        const start = now;
        do await step();
        while (ids.some((id) => workOf(game.world.players.get(id as any)!)) && now - start < 2 * DAY_MS);
        return now - start;
      },
    };
  };
  beforeAll(() => void jest.spyOn(console, 'debug').mockImplementation(() => undefined));
  afterAll(() => jest.restoreAllMocks());

  test('till 40 comes to one field of 40 cells, and little of the time is walking (town-8lk.10)', async () => {
    const t = town([{ id: 'p:1', at: [20, 20], energy: { value: 100 } }]);
    const engine = engineOf(t);
    engine.send('till', { playerId: 'p:1', count: 40 });
    expect(await engine.work('p:1')).toBeLessThan(40 * TILL_MS * 1.25);
    expect(t.game.world.soil.fields().map((f) => f.plots.length)).toEqual([40]);
    expect(t.p('p:1').farming ?? t.p('p:1').tilling ?? t.p('p:1').sleep).toBeUndefined();
  });

  test('30 cells are watered in one go, with the water for it (town-8lk.11)', async () => {
    const t = town([{ id: 'p:1', at: [20, 20], carrying: { kind: 'water', count: 30 / BUCKET_WATERS } }], { soil: block(20, 20, 25, 24, 'sown') });
    const engine = engineOf(t);
    engine.send('water', { playerId: 'p:1' });
    expect(await engine.work('p:1')).toBeLessThan(30 * WATER_MS * 1.1);
    expect([...t.game.world.soil.values()].map((p) => p.cell.is)).toEqual(Array(30).fill('growing'));
  });

  test('two who till towards each other keep a strip of grass between them (town-8lk.10 criterion 5)', async () => {
    const t = town([{ id: 'p:1', at: [18, 20] }, { id: 'p:2', at: [22, 20] }]);
    const engine = engineOf(t);
    for (const playerId of ['p:1', 'p:2']) engine.send('till', { playerId, count: 20 });
    await engine.work('p:1', 'p:2');
    const soil = [...t.game.world.soil.values()];
    const [mine, theirs] = ['p:1', 'p:2'].map((id) => soil.filter((p) => p.owner!.character === id));
    expect([mine.length, theirs.length]).toEqual([20, 20]);
    expect(Math.min(...mine.flatMap((a) => theirs.map((b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)))))).toBe(2);
  });
});

describe('what others notice of farming', () => {
  // Players seeing what happens in one step, as their events tell it.
  const step = (t: ReturnType<typeof town>, act: () => void) => {
    t.game.events = [];
    t.game.beginStep(0);
    act();
    return (t.game.takeDiff().events ?? []) as typeof t.game.events;
  };
  const aged = (x: number, y: number, left: number) => plotOf(x, y, drenched(CROPS.wheat.ripensMs - left), plot(x, y).owner);
  const nearlyRipe = (x: number, y: number) => aged(x, y, 100);

  test('someone tilling, planting or harvesting is seen at it, as one eating is (town-ryd.2 criterion 4, town-ryd.3 criterion 22)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }, { id: 'p:2', at: [8, 5] }], { soil: [plot(5, 4), plot(6, 4, 'ripe')] });
    const seen = (act: () => void) => step(t, act).filter((e) => e.data.kind === 'activityChanged').map((e) => [e.to[0], (e.data as any).activity]);
    expect(seen(() => t.input('till', { playerId: 'p:1', x: 5, y: 5 }))).toEqual([['p:2', 'tilling']]);
    expect(seen(() => t.input('plant', { playerId: 'p:1', crop: 'wheat' }))).toEqual([['p:2', 'planting']]);
    expect(seen(() => t.input('harvest', { playerId: 'p:1' }))).toEqual([['p:2', 'harvesting']]);
    expect(seen(() => t.pass(REAP_MS))).toEqual([['p:2', 'standing']]);
  });

  test('no change of stage is told but wheat ripening, to someone beside it the whole time (town-3fb.12 criteria 3, 4)', () => {
    const { ripensMs, stages } = CROPS.wheat;
    // They never tire, so they are awake for all of it.
    const t = town([{ id: 'p:1', at: [5, 5], energy: undefined }], { soil: [plotOf(5, 6, drenched(0))] });
    const told = stages.slice(1).map(({ word, from }, i) => {
      const events = step(t, () => t.pass((from - stages[i].from) * ripensMs + 1));
      expect(t.soil()['5,6']).toBe(word);
      return events.filter((e) => /thingChanged|soil|wheat|gold|green/.test(JSON.stringify(e.data))).map((e) => (e.data as any).change);
    });
    expect(told).toEqual([[], [], [], [], ['ripe']]);
  });

  test('wheat ripening in view is told once for its field, and to nobody who cannot see it (criterion 21)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }, { id: 'p:2', at: [30, 30] }], { soil: [nearlyRipe(5, 8), nearlyRipe(6, 8), plot(5, 9, 'sown')] });
    const events = step(t, () => t.pass(200));
    expect(events.map((e) => [e.to, e.data])).toEqual([
      [['p:1'], { kind: 'thingChanged', viewer: 'p:1', thingId: 'soil:5,8', thing: 'the wheat', change: 'ripe', crop: 'wheat', direction: 'south', cells: 3, spot: { x: 5, y: 8 } }],
    ]);
    const tell = tellEvent(1, { at: 0, data: events[0].data } as any, 'p:1', (id) => ({ playerId: id, name: id }), 0, { bandsOnly: true, contract: FARMING_CONTRACT });
    expect(tell.text).toBe('The wheat is ripe.');
    // To someone waiting for wheat it matters as much as berries to someone waiting for those.
    const waiter = { id: 'p:1', position: { x: 5, y: 5 }, commitment: { kind: 'wait' as const, since: 0, condition: { kind: 'wheat' as const } } };
    const score = (crop: string) => baseScore({ ...events[0].data, crop } as any, waiter, () => 0, () => undefined).base;
    expect(score('wheat')).toBeGreaterThan(SHIELDS.waiting);
    expect(score('potato')).toBeLessThan(score('wheat'));
    expect(step(t, () => t.pass(200))).toEqual([]);
  });

  test('a field sown tile by tile is told ripe once, and again only after none in it was ripe (criterion 21)', () => {
    const sown = block(4, 7, 6, 9).map((p, i) => aged(p.x, p.y, 1000 + i * SOW_MS));
    const t = town([{ id: 'p:1', at: [5, 5] }], { soil: sown });
    const ripe = (ms: number) => step(t, () => t.pass(ms)).filter((e) => e.data.kind === 'thingChanged').length;
    const told = [];
    for (let s = 0; s < 50; s++) told.push(ripe(1000));
    expect(Object.values(t.soil())).toEqual(Array(9).fill('ripe'));
    expect(told.reduce((a, b) => a + b)).toBe(1);
    expect(told[0]).toBe(1);
    // All reaped but one tile that is sown again: its ripening is news.
    for (const p of sown) t.game.world.soil.set(p.id, plot(p.x, p.y));
    t.game.world.soil.set(plotId(5, 8), nearlyRipe(5, 8));
    expect(ripe(200)).toBe(1);
  });

  test('ripe wheat out of view does not end a wait, however near a larger field could be seen from (criterion 21)', () => {
    // A lone tile is seen from 9 cells; one of a field as large as all this soil, from 14.
    const t = town([{ id: 'p:1', at: [5, 5] }], { soil: [plot(5, 17, 'ripe'), ...block(30, 30, 35, 35), plot(39, 5, 'ripe')] });
    t.input('wait', { playerId: 'p:1', condition: { kind: 'wheat' } });
    t.pass(1000);
    expect(t.doing('p:1').kind).toBe('waiting');
    t.p('p:1').position = { x: 5, y: 8 };
    t.pass(1000);
    expect(t.p('p:1').commitment).toBeUndefined();
  });

  test('wait until wheat ends when ripe wheat is in view (criterion 21)', () => {
    const t = town([{ id: 'p:1', at: [5, 5] }], { soil: [nearlyRipe(5, 8), plot(35, 35, 'ripe')] });
    t.input('wait', { playerId: 'p:1', condition: { kind: 'wheat' } });
    t.pass(50);
    expect(t.doing('p:1').text).toBe('waiting until wheat is ripe');
    t.pass(50);
    expect(t.p('p:1').commitment).toBeUndefined();
    const ended = t.game.events.find((e) => e.data.kind === 'waitEnded')!;
    expect(tellEvent(1, { at: 0, data: ended.data } as any, 'p:1', (id) => ({ playerId: id, name: id }), 0).text).toBe('There is ripe wheat in view: you stop waiting.');
  });

  test('an older CLI is told only what it always was: someone working the soil is standing there (town-ryd.2 criteria 21, 23; town-ryd.3 criteria 26, 28)', async () => {
    const { db, rows } = memoryDb();
    const keys: Record<string, string> = {
      'p:1': await db.insert('characters', { contract: REST_CONTRACT }),
      'p:2': await db.insert('characters', { contract: FARMING_CONTRACT }),
    };
    const change = (activity: string, was: string) =>
      ({ kind: 'activityChanged', viewer: 'x', other: 'p:3', activity, was, direction: 'east', cells: 2 }) as const;
    const to = ['p:1', 'p:2'];
    const news = [
      { kind: 'tilled', playerId: 'x', x: 1, y: 1, reason: 'done' },
      { kind: 'thingChanged', viewer: 'x', thingId: 'soil:1,1', thing: 'the wheat', change: 'ripe', crop: 'wheat', direction: 'east', cells: 2 },
      change('tilling', 'standing'),
      change('planting', 'tilling'),
      change('harvesting', 'walking'),
      change('walking', 'standing'),
    ] as const;
    await appendEvents(db as any, 'world' as any, news.map((data) => ({ data, players: to, to })), (id) => keys[id]);
    const listed = (id: string) => rows('playerEvents').filter((r) => r.player === keys[id]).map((r) => rows('gameEvents').find((e) => e._id === r.event).data);
    expect(listed('p:2')).toHaveLength(news.length);
    expect(listed('p:1')).toEqual([change('harvesting', 'walking'), change('walking', 'standing')]);
    const tell = (contract: string) => tellEvent(1, { at: 0, data: news[4] } as any, 'p:1', (id) => ({ playerId: id, name: id }), 0, { bandsOnly: true, contract });
    expect(tell(REST_CONTRACT)).toMatchObject({ activity: 'standing', was: 'walking' });
    expect(tell(FARMING_CONTRACT)).toMatchObject({ activity: 'harvesting', was: 'walking' });
  });
});
