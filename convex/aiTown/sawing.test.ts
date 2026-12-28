// Work at what stands in a character's own building (epic town-r1r), as the engine does it: logs sawn at the saw bench, wheat
// ground at the millstone, bread baked in the oven; and that what the stand buys can all be made. What it costs others to use them is
// in rents.test.ts, and what players are told as they begin in convex/api/trade.test.ts.
import { jest } from '@jest/globals';
import { BUYERS, STAND } from './buyers';
import { MILL_MS } from './crafting';
import { ROCKS } from './mining';
import { BRAM, LOTS, ROSA, person, placedTown, standing } from './placedTown.forTests';
import type { SerializedPlayer } from './player';
import { RECIPES } from './recipeTable';
import { lettingTo } from './rents';
import { CROPS } from './soil';
import { SAWMILL_CONTRACT } from '../contract';
import { thingsInView } from './things';

beforeEach(() => {
  for (const how of ['log', 'warn'] as const) jest.spyOn(console, how).mockImplementation(() => {});
});
afterEach(() => void jest.restoreAllMocks());

const [LOT] = LOTS;
const wood = (count: number) => ({ carrying: { kind: 'wood', count } });
/** Bram in front of a fitting of a building of his own, and Rosa in the town. */
function at(kind: string, fitting: string, bram: Partial<SerializedPlayer> = {}) {
  const t = placedTown([person('p:1', LOT.x, LOT.y + 8, { human: BRAM.character, ...bram }), person('p:2', LOT.x + 1, LOT.y + 8, { human: ROSA.character })], { placed: standing({ kind, ...LOT }) });
  const thing = t.game.worldMap.things.find((x) => x.kind === fitting && (x.area?.startsWith(kind) || t.game.world.placed.get(x.id)?.area?.startsWith(kind)))!;
  const [[x, y]] = thing.cells;
  const enter = (id: string) => Object.assign(t.p(id), { position: { x, y: y + 1 }, ...(thing.area ? { inside: thing.area } : {}) });
  enter('p:1');
  return { ...t, thing, enter, worked: () => t.told('p:1').filter((e) => ['worked', 'milled', 'baked'].includes(e.kind)) };
}

describe('sawing logs into planks (town-r1r.2)', () => {
  test('a plank comes of each log, one after another, and the end is told', () => {
    const t = at('sawmill', 'saw bench', wood(3));
    t.input('saw', { playerId: 'p:1', food: 'plank' });
    expect([t.p('p:1').carrying, t.p('p:1').commitment?.kind]).toEqual([undefined, 'saw']);
    t.pass(RECIPES.plank.ms / 1000 + 1);
    expect(t.p('p:1').carrying).toEqual({ kind: 'plank', count: 1 });
    t.pass((2 * RECIPES.plank.ms) / 1000);
    expect([t.p('p:1').carrying, t.p('p:1').crafting]).toEqual([{ kind: 'plank', count: 3 }, undefined]);
    expect(t.worked()).toMatchObject([{ kind: 'worked', doing: 'sawing', thing: 'saw bench', count: 3, reason: 'done', text: 'You sawed 3 planks.' }]);
  });

  test('cut short, or for fewer planks than there are logs, the other logs are not lost', () => {
    const t = at('sawmill', 'saw bench', wood(3));
    t.input('saw', { playerId: 'p:1', food: 'plank' });
    t.input('moveTo', { playerId: 'p:1', destination: null });
    expect(t.p('p:1').carrying).toEqual({ kind: 'wood', count: 3 });
    expect(t.worked()).toMatchObject([{ count: 0, text: expect.stringMatching(/^You sawed no planks\. .*You carry the 3 wood that were not used\.$/) }]);
    t.input('saw', { playerId: 'p:1', food: 'plank', count: 1 });
    t.pass(RECIPES.plank.ms / 1000 + 1);
    expect(t.p('p:1').carrying).toEqual({ kind: 'plank', count: 1 });
    expect([...t.game.world.stacks.values()]).toMatchObject([{ kind: 'wood', count: 2 }]);
    expect(t.worked()).toMatchObject([{ count: 1, reason: 'done', text: 'You sawed 1 plank. The 2 wood that were not used lie on the ground where you were.' }]);
  });

  test('one who leaves the town as they saw leaves their logs there', () => {
    const t = at('sawmill', 'saw bench', wood(3));
    t.input('saw', { playerId: 'p:1', food: 'plank' });
    t.input('leave', { playerId: 'p:1' });
    expect([...t.game.world.stacks.values()]).toMatchObject([{ kind: 'wood', count: 3 }]);
  });

  test('answered as begun and then refused, they are told so', () => {
    const t = at('sawmill', 'saw bench', wood(3));
    t.p('p:1').position = { x: LOT.x, y: LOT.y + 9 };
    expect(() => t.input('saw', { playerId: 'p:1', food: 'plank', answered: { character: BRAM.character } })).toThrow("Can't saw: none");
    expect(t.told('p:1').find((e) => e.kind === 'notDone')).toMatchObject({ command: 'saw', reason: 'none', why: "There's no saw bench within reach." });
  });
});

test("wheat is ground at the millstone of one's own mill, and bread baked in the oven of one's own bakery; nobody else may without a price (town-r1r.3)", () => {
  const mill = at('mill', 'millstone', { carrying: { kind: 'wheat', count: 2 } });
  mill.input('mill', { playerId: 'p:1' });
  mill.pass((2 * MILL_MS) / 1000 + 1);
  expect(mill.p('p:1').carrying).toEqual({ kind: 'flour', count: 2 });
  mill.enter('p:2');
  mill.p('p:2').carrying = { kind: 'wheat', count: 2 };
  expect(() => mill.input('mill', { playerId: 'p:2' })).toThrow("Can't mill: notLet");

  const bakery = at('bakery', 'oven');
  bakery.game.world.things.set(bakery.thing.id, { id: bakery.thing.id, flour: 1, water: 1, burnsFor: 9_000_000 });
  bakery.input('bake', { playerId: 'p:1' });
  bakery.pass(RECIPES.bread.ms / 1000 + 1);
  expect(bakery.p('p:1').carrying).toMatchObject({ kind: 'bread', count: 1 });
  bakery.game.world.things.set(bakery.thing.id, { id: bakery.thing.id, flour: 1, water: 1, burnsFor: 9_000_000 });
  bakery.enter('p:2');
  expect(() => bakery.input('bake', { playerId: 'p:2' })).toThrow("Can't bake: notLet");
});

test('look offers sawing and milling to who may do it now, and says what the bench and the stone are for', () => {
  const seen = (kind: string, fitting: string, carrying: object, id: string) => {
    const t = at(kind, fitting, carrying);
    t.enter(id);
    Object.assign(t.p(id), carrying);
    const { position, inside, human } = t.p(id);
    const all = thingsInView({
      from: position, inside, meId: id, things: t.game.worldMap.things, states: t.game.world.things, placed: t.game.world.placed, places: [], eaterOf: () => undefined, canSeePlayer: () => true, nameOf: (p) => p,
      contract: SAWMILL_CONTRACT, lettingOf: lettingTo(t.game.world, human), character: human, ...carrying,
    } as Parameters<typeof thingsInView>[0]);
    return all.find((x) => x.kind === fitting)!;
  };
  expect(seen('sawmill', 'saw bench', wood(2), 'p:1')).toMatchObject({ text: 'Logs are sawn into planks here. It is yours. Nobody else may use it.', actions: ['saw', 'price'] });
  expect(seen('sawmill', 'saw bench', wood(2), 'p:2')).toMatchObject({ text: "Logs are sawn into planks here. Bram's saw bench. Bram lets nobody else use it.", actions: [] });
  expect(seen('mill', 'millstone', { carrying: { kind: 'wheat', count: 1 } }, 'p:1')).toMatchObject({ actions: ['mill', 'price'] });
  expect(seen('mill', 'millstone', {}, 'p:1')).toMatchObject({ actions: ['price'] });
});

test('all that the stand buys can be made in the town: grown, ground, or by a recipe, out of what can be (town-r1r.3)', () => {
  // What is found or caught, with nothing but time.
  const got = new Set(['water', 'wood', 'berries', 'raw fish', ...Object.values(ROCKS).map(({ ore }) => ore), ...Object.keys(CROPS)]);
  const made = () => {
    if (got.has('wheat')) got.add('flour');
    for (const [kind, { takes }] of Object.entries(RECIPES)) if (Object.keys(takes).every((t) => got.has(t))) got.add(kind);
    return got.size;
  };
  for (let before = 0; before !== got.size; ) {
    before = got.size;
    made();
  }
  expect(Object.keys(BUYERS[STAND].buys).filter((kind) => !got.has(kind))).toEqual([]);
});
