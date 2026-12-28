// The life of what stands (town-beo.5, town-b4k.10): wear, repair, what nobody uses for long, and taking it down, as the engine
// runs it. What the player API answers is in api/upkeep.test.ts, and that the engine and the API's replay agree in
// convex/commands.test.ts.
import { SMITHY_CONTRACT } from '../contract';
import { DAY_MS } from './clock';
import { FIRES } from './fires';
import { PIECE_ENERGY, PIECE_MS } from './building';
import { BUILDS } from './builds';
import { FITTINGS } from './fittings';
import { COOKED_FISH, PUMPKIN_SOUP, STACK_KINDS, freshness } from './stacks';
import { setHeld } from './containers';
import { takeNews } from './happenings';
import { Placed, addPlaced, fittingsOf, passRow, placedId, removePlaced } from './placed';
import { BRAM, LOTS, ROSA, map, person, placedTown, standing } from './placedTown.forTests';
import type { SerializedPlayer } from './player';
import { RECIPES } from './recipeTable';
import { notDoneText } from './refusals';
import { LAYOUTS, slotCorner } from './rooms';
import type { ThingState } from './things';
import { STOVE_WORN, UNUSED, WEARS, repairs, repairOf, usePlaced, wantsPiece, wearOf } from './upkeep';
import { repairRefusal } from './upkeepText';
import { WORN_OUT } from './wear';
import { lapsedText } from './builds';
import { MILL_MS } from './crafting';
import { shelfKey } from './shelves';
import { takingsText } from './takingsWords';
import { townOf } from './command';
import { storedRows, storesOfRows } from './stored';
import { Stores, countStored, loadStores, openToAnyone, setStored, storesOf } from './stores';
import { insideOf } from './takeDown';
import { NOTED_FROM } from './visits';

const [LOT, ELSEWHERE] = LOTS;
const MALLET = { kind: 'mallet', count: 1 };
const carries = (kind: string, count: number) => ({ carrying: { kind, count } });
const STOVE = map.things!.find((t) => t.kind === 'stove')!;
const AT_STOVE = { x: STOVE.cells[0][0], y: STOVE.cells[0][1] + 1 };
const cook = (id: string, extra: Partial<SerializedPlayer> = {}, dx = 0) => person(id, AT_STOVE.x + dx, AT_STOVE.y, { inside: STOVE.area, ...extra });
/** Someone beside the lot, west of its second row. */
const beside = (id: string, extra: Partial<SerializedPlayer> = {}, dy = 1) => person(id, LOT.x - 1, LOT.y + dy, extra);
const SMITHY = placedId('smithy', LOT.x, LOT.y);
const BENCH = placedId('workbench', LOT.x, LOT.y);
const BAKERY = placedId('bakery', LOT.x, LOT.y);
const OVEN_SPOT = LAYOUTS.bakeryRoom.spots.find((s) => s.kind === 'oven')!.at;
const OVEN_AT = { x: slotCorner(0).x + OVEN_SPOT[0], y: slotCorner(0).y + OVEN_SPOT[1] };
const OVEN = placedId('oven', OVEN_AT.x, OVEN_AT.y);

function town(players: SerializedPlayer[], opts: Parameters<typeof placedTown>[1] & { worn?: Record<string, number> } = {}) {
  const t = placedTown(players, opts);
  for (const [id, wear] of Object.entries(opts.worn ?? {})) t.game.world.things.set(id, { ...t.game.world.things.get(id), id, wear });
  const attempt = (name: string, args: object) => {
    try {
      t.input(name, args);
      return 'done';
    } catch (e) {
      return (e as Error).message;
    }
  };
  const logs = (kind: string) => t.game.events.map((e) => e.data as any).filter((e) => e.kind === kind);
  const lying = () => [...t.game.world.stacks.values()].reduce<Record<string, number>>((all, { kind, count }) => ({ ...all, [kind]: (all[kind] ?? 0) + count }), {});
  return {
    ...t, attempt, logs, lying,
    wear: (id: string) => wearOf(t.game.world.things, id),
    row: (id: string) => t.game.world.placed.get(id),
    /** Only the game time passes, without a tick of what else goes on. */
    skip: (ms: number) => t.game.happened(t.game.world.tickThings(ms)),
    name: (id: string) => t.game.worldMap.places!.find((p) => p.id === id)?.name,
  };
}

describe('the numbers', () => {
  test('equipment wears one in a hundred by a thing made, and a building by a day it is used; what repairs each is half of what it is built of', () => {
    expect([WEARS, STOVE_WORN]).toEqual([{ make: 1, day: 1 }, 50]);
    expect(repairs()).toEqual({
      workbench: { takes: { wood: 5 } },
      smithy: { takes: { wood: 30 }, tool: 'hammer' },
      sawmill: { takes: { wood: 20, 'copper blade': 1 }, tool: 'hammer' },
      mill: { takes: { plank: 45, nails: 10 }, tool: 'hammer' },
      bakery: { takes: { plank: 45, nails: 10 }, tool: 'hammer' },
      house: { takes: { plank: 15, nails: 3 }, tool: 'hammer' },
      stove: { takes: { wood: 10 } },
      furnace: { takes: { wood: 10 }, tool: 'hammer' },
      anvil: { takes: { wood: 10 }, tool: 'hammer' },
      'saw bench': { takes: { wood: 10 }, tool: 'hammer' },
      millstone: { takes: { plank: 10 }, tool: 'hammer' },
      oven: { takes: { plank: 10 }, tool: 'hammer' },
    });
    expect([...Object.keys(BUILDS), ...Object.keys(FITTINGS)].filter((kind) => !repairOf(kind))).toEqual(['fire pit', 'straw bed', 'lean-to', 'counter', 'fireplace', 'bed', 'chest', 'table', 'chair', 'candlestick', 'potted plant']);
    // Whatever goods are made at wears, but for a fire on the ground.
    for (const { at } of Object.values(RECIPES)) if (at && at !== 'fire pit') expect([at, !!repairOf(at)]).toEqual([at, true]);
    expect(UNUSED).toEqual({ workbench: { ms: 3 * DAY_MS, now: 'anyones' }, building: { ms: 7 * DAY_MS, now: 'abandoned' } });
  });
});

describe('the stove (town-b4k.10)', () => {
  const SOUP = RECIPES['pumpkin soup'].ms / 1000;
  const full = (more: Partial<ThingState> = {}): ThingState => ({ id: STOVE.id, burnsFor: DAY_MS, water: 9, holds: [{ kind: 'pumpkin', count: 9 }], ...more });

  test('each soup wears it by one, and at the last it stops, which its cook is told; then it cooks nothing until it is repaired', () => {
    const t = town([cook('p:1')], { world: { things: [full({ wear: WORN_OUT - 2 })] } });
    expect(t.attempt('cook', { playerId: 'p:1', food: 'pumpkin soup' })).toBe('done');
    t.pass(SOUP + 1);
    expect(t.wear(STOVE.id)).toBe(WORN_OUT - 1);
    t.pass(SOUP);
    expect(t.wear(STOVE.id)).toBe(WORN_OUT);
    expect(t.told('p:1').find((e) => e.kind === 'cooked')).toMatchObject({ count: 2, reason: 'wornOut' });
    // What is in it stays there.
    expect(t.game.world.things.get(STOVE.id)).toMatchObject({ water: 7, holds: [{ kind: 'pumpkin', count: 7 }] });
    expect(t.attempt('cook', { playerId: 'p:1', food: 'pumpkin soup' })).toBe("Can't cook: wornOut");
    t.p('p:1').carrying = { kind: 'wood', count: 1 };
    expect(t.attempt('repair', { playerId: 'p:1' })).toBe('done');
    t.pass(PIECE_MS / 1000 + 1);
    expect(t.wear(STOVE.id)).toBe(90);
    expect(t.attempt('cook', { playerId: 'p:1', food: 'pumpkin soup' })).toBe('done');
  });

  test('anyone repairs it with bare hands: a tenth by a log, out of the arms one by one, and what is not wanted stays there', () => {
    const t = town([cook('p:1', carries('wood', 9))], { world: { things: [{ id: STOVE.id, wear: 45 }] } });
    const { energy } = t.p('p:1');
    const before = energy!.value;
    expect(t.attempt('repair', { playerId: 'p:1' })).toBe('done');
    t.pass(PIECE_MS / 1000 + 1);
    expect([t.wear(STOVE.id), t.p('p:1').carrying]).toEqual([35, { kind: 'wood', count: 8 }]);
    t.pass((4 * PIECE_MS) / 1000 + 1);
    expect([t.wear(STOVE.id), t.p('p:1').carrying, t.p('p:1').crafting, t.p('p:1').commitment]).toEqual([0, { kind: 'wood', count: 4 }, undefined, undefined]);
    expect(before - t.p('p:1').energy!.value).toBeGreaterThanOrEqual(5 * PIECE_ENERGY);
    expect(t.told('p:1').find((e) => e.kind === 'worked')).toMatchObject({ doing: 'repairing', thing: 'stove', count: 5, reason: 'done', text: 'You worked 5 pieces into the stove: it is as good as new.' });
  });

  test('so many pieces as they set out to, or as they carry; walking off keeps what is done', () => {
    const t = town([cook('p:1', carries('wood', 2)), cook('p:2', carries('wood', 9), 1)], { world: { things: [{ id: STOVE.id, wear: 90 }] } });
    t.input('repair', { playerId: 'p:1' });
    t.input('repair', { playerId: 'p:2', count: 1 });
    t.pass((2 * PIECE_MS) / 1000 + 1);
    expect(t.told('p:1').find((e) => e.kind === 'worked')).toMatchObject({ count: 2, reason: 'noMaterials', text: 'You worked 2 pieces into the stove. You carry nothing more to repair it with. It wants more repair. The book "From Logs to Lodgings" (building), at the bookshelf in the public house, tells what a stove is repaired with.' });
    expect([t.wear(STOVE.id), t.p('p:2').carrying]).toEqual([60, { kind: 'wood', count: 8 }]);
    t.input('repair', { playerId: 'p:2' });
    t.pass(PIECE_MS / 1000 + 1);
    t.input('moveTo', { playerId: 'p:2', destination: null });
    t.pass(1);
    expect([t.wear(STOVE.id), t.p('p:2').carrying, t.p('p:2').crafting]).toEqual([50, { kind: 'wood', count: 7 }, undefined]);
  });

  test('a repair that was answered as begun and then was not is told in words', () => {
    const t = town([cook('p:1')], { world: { things: [{ id: STOVE.id, wear: 90 }] } });
    t.attempt('repair', { playerId: 'p:1', answered: { character: 'human p:1' } });
    expect(t.told('p:1').filter((e) => e.kind === 'notDone').map((e) => notDoneText(e, SMITHY_CONTRACT))).toEqual(['You did not repair it after all. Why, at the time: The stove is repaired with logs, and you carry none. The book "From Logs to Lodgings" (building), at the bookshelf in the public house, tells what a stove is repaired with.']);
  });

  test('fish left in it goes off as it does anywhere in a room: stale first, and then gone; pumpkins keep', () => {
    const { keepsMs } = STACK_KINDS[COOKED_FISH];
    const t = town([cook('p:1', carries(COOKED_FISH, 2))]);
    t.input('put', { playerId: 'p:1', into: 'stove' });
    t.p('p:1').carrying = { kind: 'pumpkin', count: 1 };
    t.input('put', { playerId: 'p:1', into: 'stove' });
    delete t.p('p:1').carrying;
    const back = (count?: number) => t.attempt('grab', { playerId: 'p:1', kind: COOKED_FISH, from: STOVE.id, ...(count ? { count } : {}) });
    const tick = (ms: number) => t.game.world.tickThings(ms, undefined, t.game.worldMap.isIndoors);
    tick(0.8 * keepsMs!);
    expect(back(1)).toBe('done');
    expect(t.p('p:1').carrying).toEqual({ kind: COOKED_FISH, count: 1, age: expect.closeTo(0.8 * keepsMs!) });
    expect(freshness(t.p('p:1').carrying!)).toBe('stale');
    delete t.p('p:1').carrying;
    tick(0.2 * keepsMs!);
    expect(back()).toBe("Can't grab: none");
    expect(t.game.world.things.get(STOVE.id)!.holds).toEqual([{ kind: 'pumpkin', count: 1 }]);
  });

  test('cooked food keeps longer in a stove, which is in a room, than on a campfire out in the town, as on the ground there', () => {
    const { keepsMs, keepsOutdoorsMs } = STACK_KINDS[PUMPKIN_SOUP];
    const pit = placedId('fire pit', LOT.x, LOT.y);
    const held = (id: string, ms: number) => {
      const t = town([], { placed: standing({ kind: 'fire pit', ...LOT, owner: undefined }) });
      t.game.world.things.set(id, { id, holds: [{ kind: PUMPKIN_SOUP, count: 1 }] });
      t.game.world.tickThings(ms, undefined, t.game.worldMap.isIndoors);
      return !!t.game.world.things.get(id)?.holds;
    };
    expect([held(STOVE.id, keepsMs! - 1), held(STOVE.id, keepsMs!)]).toEqual([true, false]);
    // The campfire is gone in a day, with nobody to light it: its food is looked at in its row.
    const row = { ...standing({ kind: 'fire pit', ...LOT, owner: undefined }).get(pit)!, state: { holds: [{ kind: PUMPKIN_SOUP, count: 1 }] }, asOf: 0 };
    expect([keepsOutdoorsMs! - 1, keepsOutdoorsMs!].map((ms) => !!passRow(row, ms).state)).toEqual([true, false]);
  });

  test('how worn it is stays as its fire goes out and it is emptied, and one that is mended stays so', () => {
    const t = town([], { world: { things: [{ id: STOVE.id, wear: 30, burnsFor: 1000, water: 1 }] } });
    setHeld(t.game.world.things, STOVE.id, 'water', 0);
    t.skip(FIRES.stove.logMs);
    expect(t.game.world.things.get(STOVE.id)).toEqual({ id: STOVE.id, wear: 30 });
    expect(t.game.world.serialize().things).toEqual([{ id: STOVE.id, wear: 30 }]);
  });
});

describe('what players built wears as it is used (town-beo.5)', () => {
  /** Rosa in Bram's bakery, at its oven, which is lit and has flour and water. */
  const baker = (worn: Record<string, number> = {}, row: Partial<Placed> = {}) => {
    const placed = standing({ kind: 'bakery', ...LOT });
    placed.set(BAKERY, { ...placed.get(BAKERY)!, ...row });
    const t = town([person('p:1', OVEN_AT.x, OVEN_AT.y + 1, { inside: BAKERY })], { placed, world: { rents: { day: 1, paid: [{ character: 'human p:1', thing: OVEN }] } }, worn });
    t.game.world.things.set(OVEN, { id: OVEN, flour: 20, water: 20, burnsFor: DAY_MS, ...(worn[OVEN] ? { wear: worn[OVEN] } : {}) });
    return t;
  };
  const LOAF = RECIPES.bread.ms / 1000;

  test('an oven by each bread, and the building once on the day', () => {
    const t = baker();
    t.input('bake', { playerId: 'p:1', count: 3 });
    t.pass(3 * LOAF + 1);
    expect([t.wear(OVEN), t.wear(BAKERY), t.row(BAKERY)!.usedDay]).toEqual([3, 1, 1]);
    t.game.world.clock.time += DAY_MS;
    t.game.world.rents = { day: 2, paid: [{ character: 'human p:1', thing: OVEN }] };
    t.input('bake', { playerId: 'p:1', count: 2 });
    t.pass(2 * LOAF + 1);
    expect([t.wear(OVEN), t.wear(BAKERY), t.row(BAKERY)!.usedDay]).toEqual([5, 2, 2]);
  });

  test('and a night in a bed there is a day of use of the building', () => {
    const placed = standing({ kind: 'bakery', ...LOT });
    placed.get(BAKERY)!.idleFor = DAY_MS;
    const spot = { x: slotCorner(0).x + 1, y: slotCorner(0).y + 5 };
    const bed = addPlaced({ placed }, { kind: 'bed', ...spot, area: BAKERY });
    const t = town([person('p:1', spot.x + 1, spot.y, { human: BRAM.character, inside: BAKERY, energy: { value: 5 } })], { placed });
    expect(t.attempt('sleep', { playerId: 'p:1' })).toBe('done');
    expect([t.p('p:1').sleep?.thingId, t.wear(BAKERY), t.wear(bed.id), t.row(BAKERY)!.idleFor]).toEqual([bed.id, 1, 0, 0]);
  });

  test('time alone wears nothing', () => {
    const t = baker();
    t.skip(6 * DAY_MS);
    expect([t.wear(OVEN), t.wear(BAKERY)]).toEqual([0, 0]);
  });

  test('worn out, a building lets nobody use what is in it, until it is repaired from outside with planks and a hammer', () => {
    const t = baker({ [BAKERY]: WORN_OUT });
    expect(t.attempt('bake', { playerId: 'p:1' })).toBe("Can't bake: wornOut");
    Object.assign(t.p('p:1'), { inside: undefined, position: { x: LOT.x - 1, y: LOT.y + 1 }, ...carries('plank', 2) });
    expect(t.attempt('repair', { playerId: 'p:1' })).toBe("Can't repair: noHammer");
    t.p('p:1').belt = [MALLET];
    expect(t.attempt('repair', { playerId: 'p:1' })).toBe('done');
    t.pass((2 * PIECE_MS) / 1000 + 1);
    // It wants nails too before it serves again (town-beo.1).
    expect(t.wear(BAKERY)).toBe(WORN_OUT);
    t.p('p:1').carrying = { kind: 'nails', count: 1 };
    expect(t.attempt('repair', { playerId: 'p:1' })).toBe('done');
    t.pass(PIECE_MS / 1000 + 1);
    expect(t.wear(BAKERY)).toBeCloseTo(100 - 200 / 45);
    expect(t.p('p:1').belt).toEqual([{ ...MALLET, wear: 1.5 }]);
    Object.assign(t.p('p:1'), { inside: BAKERY, position: { x: OVEN_AT.x, y: OVEN_AT.y + 1 } });
    expect(t.attempt('bake', { playerId: 'p:1' })).toBe('done');
  });

  test('with a better hammer it is faster, by as much as the hammer is', () => {
    const [mallet, iron] = ['mallet', 'iron hammer'].map((kind) => {
      const t = town([beside('p:1', { belt: [{ kind, count: 1 }], ...carries('wood', 5) })], { placed: standing({ kind: 'smithy', ...LOT }), worn: { [SMITHY]: 50 } });
      t.input('repair', { playerId: 'p:1' });
      return (t.p('p:1').crafting as { left: number }).left;
    });
    expect(mallet).toBe(PIECE_MS);
    expect(iron).toBeCloseTo((PIECE_MS * 1.25) / 2);
  });

  test('all of it is repaired by half of what it is built of, however worn it was', () => {
    const t = town([beside('p:1', { belt: [MALLET], ...carries('wood', 5) })], { placed: standing({ kind: 'smithy', ...LOT }), worn: { [SMITHY]: WORN_OUT } });
    t.p('p:1').carrying = { kind: 'wood', count: 31 };
    t.input('repair', { playerId: 'p:1' });
    t.pass((30 * PIECE_MS) / 1000 + 2);
    expect([t.wear(SMITHY), t.p('p:1').carrying, t.game.world.things.has(SMITHY)]).toEqual([0, { kind: 'wood', count: 1 }, false]);
  });

  test('a repair takes half of all that something is built of, each kind in proportion to the wear, in any order (town-beo.1)', () => {
    const t = town([beside('p:1', { belt: [MALLET] })], { placed: standing({ kind: 'bakery', ...LOT }), worn: { [BAKERY]: 50 } });
    /** Works in what they carry, and tells how many are left of it. */
    const work = (kind: string, count: number) => {
      t.p('p:1').carrying = { kind, count };
      const did = t.attempt('repair', { playerId: 'p:1' });
      t.pass((count * PIECE_MS) / 1000 + 2);
      return did === 'done' ? t.p('p:1').carrying?.count ?? 0 : did;
    };
    expect(work('nails', 9)).toBe(4);
    // The planks are as worn as before, and it is as worn as what is worn the most.
    expect(t.wear(BAKERY)).toBe(50);
    expect(t.told('p:1').filter((e) => e.kind === 'worked').at(-1)).toMatchObject({ count: 5, reason: 'done', text: 'You worked 5 pieces into the bakery. It wants more repair. The book "From Logs to Lodgings" (building), at the bookshelf in the public house, tells what a bakery is repaired with.' });
    expect(work('nails', 4)).toBe("Can't repair: enough");
    expect(repairRefusal({ reason: 'enough', kind: 'bakery' })).toBe('The bakery wants no more of what you carry, but something else. The book "From Logs to Lodgings" (building), at the bookshelf in the public house, tells what a bakery is repaired with.');
    // It wears on in all of it.
    usePlaced(t.game.world, OVEN);
    expect(t.wear(BAKERY)).toBe(51);
    const saved = t.game.world.things.get(BAKERY)!;
    expect(saved).toEqual({ id: BAKERY, wear: 51, mended: [{ kind: 'nails', wear: 1 }] });
    expect(work('plank', 23)).toBe(0);
    expect(t.wear(BAKERY)).toBe(1);
    expect(work('nails', 1)).toBe(0);
    expect(t.game.world.things.has(BAKERY)).toBe(false);
    expect(work('nails', 1)).toBe("Can't repair: notWorn");
  });

  test('a sawmill wants a blade once it is worn out; one can be put in before, and none of it is offered in vain', () => {
    const SAWMILL = placedId('sawmill', LOT.x, LOT.y);
    const offered = (wear: number, kind: string) => {
      const t = town([beside('p:1', { belt: [MALLET], carrying: { kind, count: 1 } })], { placed: standing({ kind: 'sawmill', ...LOT }), worn: { [SAWMILL]: wear } });
      return wantsPiece(t.game.world.things, { id: SAWMILL, kind: 'sawmill' }, kind);
    };
    expect([offered(50, 'copper blade'), offered(WORN_OUT, 'copper blade'), offered(50, 'wood'), offered(50, 'nails')]).toEqual([false, true, true, false]);
  });

  test('a furnace and an anvil by each thing made there; worn out, that ends it, and neither serves until it is repaired', () => {
    const placed = standing({ kind: 'smithy', ...LOT });
    const at = (kind: string) => fittingsOf(placed, SMITHY).find((f) => f.kind === kind)!;
    const [furnace, anvil] = [at('furnace'), at('anvil')];
    const holds = (...kinds: string[]) => ({ holds: kinds.map((kind) => ({ kind, count: 9 })) });
    const t = town([person('p:1', furnace.x + 1, furnace.y + 1, { human: BRAM.character, inside: SMITHY, belt: [MALLET] })], { placed });
    t.game.world.things.set(furnace.id, { id: furnace.id, wear: WORN_OUT - 2, ...holds('copper ore', 'wood') });
    t.game.world.things.set(anvil.id, { id: anvil.id, ...holds('copper', 'wood') });
    t.input('smelt', { playerId: 'p:1', food: 'copper' });
    t.pass((3 * RECIPES.copper.ms) / 1000);
    expect([t.wear(furnace.id), t.wear(SMITHY), t.p('p:1').carrying]).toEqual([WORN_OUT, 1, { kind: 'copper', count: 2 }]);
    expect(t.told('p:1').find((e) => e.kind === 'worked')).toMatchObject({ doing: 'smelting', count: 2, reason: 'wornOut', text: 'You smelted 2 copper. What you worked at is worn out now, and wants repair.' });
    delete t.p('p:1').carrying;
    expect(t.attempt('smelt', { playerId: 'p:1', food: 'copper' })).toBe("Can't smelt: wornOut");
    t.input('forge', { playerId: 'p:1', food: 'copper axe', count: 1 });
    t.pass(RECIPES['copper axe'].ms / 1000);
    expect(t.wear(anvil.id)).toBe(1);
    t.p('p:1').carrying = { kind: 'wood', count: 1 };
    t.input('repair', { playerId: 'p:1' });
    t.pass(PIECE_MS / 1000 + 1);
    expect(t.wear(furnace.id)).toBe(90);
  });

  test('a workbench by each tool', () => {
    const t = town([beside('p:1', carries('wood', 4), 0)], { placed: standing({ kind: 'workbench', ...LOT }), worn: { [BENCH]: 98 } });
    t.input('make', { playerId: 'p:1', food: 'wooden axe', count: 2 });
    t.pass(2 * (RECIPES['wooden axe'].ms / 1000) + 1);
    expect(t.wear(BENCH)).toBe(WORN_OUT);
    t.p('p:1').carrying = { kind: 'wood', count: 4 };
    expect(t.attempt('make', { playerId: 'p:1', food: 'wooden axe' })).toBe("Can't make: wornOut");
  });
});

describe('what nobody uses for long is given up (town-beo.5, town-p59.4)', () => {
  test('a building after seven days: it is nobody\'s, and called abandoned; its owner is told, and the town\'s log has it', () => {
    const t = town([beside('p:1', { human: BRAM.character })], { placed: standing({ kind: 'smithy', ...LOT }) });
    t.skip(UNUSED.building.ms - 1);
    expect([t.name(SMITHY), t.row(SMITHY)!.owner]).toEqual(["Bram's smithy", BRAM]);
    t.skip(1);
    expect([t.name(SMITHY), t.row(SMITHY)!.owner]).toEqual(['an abandoned smithy', undefined]);
    expect(t.logs('givenUp')).toMatchObject([{ character: BRAM.character, what: 'smithy', thing: SMITHY, now: 'abandoned' }]);
    expect(t.told('p:1').filter((e) => e.kind === 'lapsed')).toMatchObject([{ what: 'smithy', now: 'abandoned' }]);
    // Once.
    t.skip(DAY_MS);
    expect(t.told('p:1').filter((e) => e.kind === 'lapsed')).toEqual([]);
  });

  test('two that are abandoned have names of their own, and a second building of the owner keeps its name', () => {
    const third = LOTS[2];
    const placed = standing({ kind: 'smithy', ...LOT }, { kind: 'smithy', ...ELSEWHERE }, { kind: 'smithy', ...third });
    const [a, b, c] = [LOT, ELSEWHERE, third].map((l) => placedId('smithy', l.x, l.y));
    placed.get(a)!.idleFor = placed.get(c)!.idleFor = UNUSED.building.ms - 1;
    const t = town([], { placed });
    t.skip(1);
    expect([a, b, c].map(t.name)).toEqual(['an abandoned smithy', "Bram's second smithy", 'a second abandoned smithy']);
  });

  test('a workbench after three days; making a tool there begins them anew', () => {
    const t = town([beside('p:1', carries('wood', 2), 0)], { placed: standing({ kind: 'workbench', ...LOT }) });
    t.skip(UNUSED.workbench.ms - 100_000);
    t.input('make', { playerId: 'p:1', food: 'wooden axe' });
    t.pass(RECIPES['wooden axe'].ms / 1000 + 1);
    t.skip(UNUSED.workbench.ms - 100_000);
    expect(t.row(BENCH)!.owner).toEqual(BRAM);
    t.skip(100_000);
    expect(t.row(BENCH)!.owner).toBeUndefined();
  });

  test('using what is in a building, and repairing it, begins its days anew', () => {
    const placed = standing({ kind: 'smithy', ...LOT });
    placed.get(SMITHY)!.idleFor = UNUSED.building.ms - 100_000;
    const t = town([beside('p:1', { belt: [MALLET], ...carries('wood', 1) })], { placed, worn: { [SMITHY]: 20 } });
    t.input('repair', { playerId: 'p:1' });
    t.pass(PIECE_MS / 1000 + 1);
    expect(t.row(SMITHY)!.idleFor).toBeLessThan(5000);
    expect(t.row(SMITHY)!.usedDay).toBeUndefined();
  });

  test('a row says the same after days, whenever it is read', () => {
    const row = { ...standing({ kind: 'smithy', ...LOT }).get(SMITHY)!, state: { wear: 30 }, asOf: 0 };
    expect(passRow(row, 3 * DAY_MS)).toEqual({ ...row, idleFor: 3 * DAY_MS, asOf: 3 * DAY_MS });
  });

  describe('to be there is a use of it too, as whose it is', () => {
    const MILL = placedId('mill', ELSEWHERE.x, ELSEWHERE.y);
    const both = () => standing({ kind: 'bakery', ...LOT }, { kind: 'mill', ...ELSEWHERE });
    const floor = (slot: number, room = BUILDS.bakery.room!) => {
      const [x, y] = LAYOUTS[room].entry!;
      return { x: slotCorner(slot).x + x, y: slotCorner(slot).y + y };
    };
    const away = { inside: undefined, position: { x: LOT.x - 1, y: LOT.y + 1 } };
    const WEEK = UNUSED.building.ms;

    test('a mill and a bakery stand while their owner looks in once in seven days; two that nobody does are abandoned at seven', () => {
      const t = town([beside('p:1', { human: BRAM.character })], { placed: both() });
      const p = t.p('p:1');
      const lookIn = () => {
        for (const [id, at] of [[BAKERY, floor(0)], [MILL, floor(1, BUILDS.mill.room!)]] as const) {
          Object.assign(p, { inside: id, position: at });
          t.pass(1);
        }
        Object.assign(p, away);
      };
      for (let week = 0; week < 3; week++) {
        t.skip(WEEK - 5000);
        lookIn();
        expect([BAKERY, MILL].map((id) => t.row(id)!.owner)).toEqual([BRAM, BRAM]);
      }
      // It is no work done there.
      expect([t.wear(BAKERY), t.wear(MILL), t.row(MILL)!.usedDay]).toEqual([0, 0, undefined]);
      t.skip(WEEK - 5000);
      expect(t.name(MILL)).toBe("Bram's mill");
      t.skip(5000);
      expect([BAKERY, MILL].map(t.name)).toEqual(['an abandoned bakery', 'an abandoned mill']);
    });

    test('so is a guest who has paid, for an oven today or a bed tonight, and nobody else', () => {
      const stands = (who: string, more: { world?: object; guest?: Placed['guest'] } = {}) => {
        const placed = both();
        const { id } = addPlaced({ placed }, { kind: 'bed', x: floor(0).x, y: floor(0).y - 1, area: BAKERY });
        placed.set(id, { ...placed.get(id)!, ...(more.guest ? { guest: more.guest } : {}) });
        const t = town([person('p:1', floor(0).x, floor(0).y, { human: who, inside: BAKERY })], { placed, world: more.world });
        t.skip(WEEK);
        return !!t.row(BAKERY)!.owner;
      };
      const paid = (day: number) => ({ world: { rents: { day, paid: [{ character: ROSA.character, thing: OVEN }] } } });
      expect([stands(ROSA.character), stands(ROSA.character, paid(1)), stands(ROSA.character, paid(2)), stands('human p:9', paid(1))]).toEqual([false, true, false, false]);
      expect([DAY_MS, 0].map((until) => stands(ROSA.character, { guest: { character: ROSA.character, until } }))).toEqual([true, false]);
    });

    test('of a sawmill, which has no room, in its shed; of a workbench, next to it', () => {
      const stands = (kind: string, dx: number, dy: number, who = BRAM.character) => {
        const t = town([person('p:1', LOT.x + dx, LOT.y + dy, { human: who })], { placed: standing({ kind, ...LOT }) });
        t.skip(WEEK);
        return !!t.row(placedId(kind, LOT.x, LOT.y))!.owner;
      };
      expect([stands('sawmill', 1, 3), stands('sawmill', 1, 7), stands('sawmill', 1, 3, ROSA.character)]).toEqual([true, false, false]);
      expect([stands('workbench', -1, 1), stands('workbench', -2, 1), stands('workbench', -1, 1, ROSA.character)]).toEqual([true, false, false]);
      // Behind the wall of a building with a room is not in it.
      expect(stands('smithy', -1, 1)).toBe(false);
    });

    test('their row is written once a town hour, not at every step', () => {
      const t = town([person('p:1', floor(0).x, floor(0).y, { human: BRAM.character, inside: BAKERY })], { placed: both() });
      t.skip(NOTED_FROM - 1);
      expect(t.row(BAKERY)!.idleFor).toBe(NOTED_FROM - 1);
      t.skip(1);
      expect(t.row(BAKERY)!.idleFor).toBe(0);
    });
  });

  test('putting goods into what is in a building, and taking them out, is a day of use', () => {
    const placed = standing({ kind: 'bakery', ...LOT });
    const t = town([person('p:1', OVEN_AT.x, OVEN_AT.y + 1, { human: BRAM.character, inside: BAKERY, ...carries('flour', 3) })], { placed });
    const use = (name: string, args: object) => {
      Object.assign(t.row(BAKERY)!, { idleFor: 5000 });
      expect(t.attempt(name, { playerId: 'p:1', ...args })).toBe('done');
      return [t.row(BAKERY)!.idleFor, t.wear(BAKERY)];
    };
    expect(use('put', { into: 'oven' })).toEqual([0, 1]);
    t.game.world.clock.time += DAY_MS;
    expect(use('grab', { kind: 'flour', from: OVEN })).toEqual([0, 2]);
  });
});

describe('whose it is hears of it on their return', () => {
  const back = (t: ReturnType<typeof town>) => takeNews(t.game, { human: BRAM.character, knowsDebts: true, knowsTakings: true });

  test.each<[string, Placed['site'], number, string]>([
    ['a site that is gone', { brought: [], done: 0 }, DAY_MS, 'gone'],
    ['a building that is abandoned', undefined, UNUSED.building.ms, 'abandoned'],
  ])('%s', (_, site, ms, now) => {
    const t = town([], { placed: standing({ kind: 'smithy', ...LOT, site }) });
    t.skip(ms);
    expect(back(t)).toEqual([{ news: 'lapsed', thingId: SMITHY, what: 'smithy', now }]);
  });

  test.each<[string, string, number]>([
    ['smithy', SMITHY, UNUSED.building.ms],
    ['workbench', BENCH, UNUSED.workbench.ms],
  ])('that somebody took down the %s that they left; not if they did it themselves', (kind, id, ms) => {
    const left = (human: string) => {
      const t = town([beside('p:1', { human })], { placed: standing({ kind, ...LOT }) });
      t.skip(ms);
      t.told('p:1');
      back(t);
      t.input('takeDown', { playerId: 'p:1' });
      return t;
    };
    const news = { thingId: id, what: kind, now: 'pulledDown' as const };
    expect(back(left(ROSA.character))).toEqual([{ news: 'lapsed', ...news }]);
    expect(lapsedText(kind, 'pulledDown')).toBe(`Somebody took down the ${kind} that you had left unused for too long.`);
    const own = left(BRAM.character);
    expect([back(own), own.told('p:1').filter((e) => e.kind === 'lapsed')]).toEqual([[], []]);
  });

  test('a building that others finished; who worked on it is told as ever, and the town\'s log has it', () => {
    const site = { brought: [{ kind: 'wood', count: 60 }], done: 59 };
    const t = town([beside('p:1', { belt: [MALLET] })], { placed: standing({ kind: 'smithy', ...LOT, site }) });
    t.input('work', { playerId: 'p:1', thingId: SMITHY });
    t.pass(PIECE_MS / 1000 + 1);
    expect(back(t)).toEqual([{ news: 'built', thingId: SMITHY, what: 'smithy' }]);
    expect(t.events.filter((e) => e.kind === 'builtUp')).toMatchObject([{ character: BRAM.character, what: 'smithy', thing: SMITHY, by: ['human p:1'] }]);
    expect(t.told('p:1').filter((e) => e.kind === 'built')).toMatchObject([{ mine: false }]);
  });
});

describe('a sawmill, its counter and a mill (town-r1r)', () => {
  const SAWMILL = placedId('sawmill', LOT.x, LOT.y);
  /** Rosa and Bram in front of Bram's sawmill, who sells planks at its counter, and asks for wood. */
  const shop = () => {
    const front = { y: LOT.y + 4 };
    const t = town([person('p:1', LOT.x + 1, front.y, { human: BRAM.character }), person('p:2', LOT.x + 2, front.y, { human: ROSA.character, coins: 10 })], { placed: standing({ kind: 'sawmill', ...LOT }) });
    const counter = fittingsOf(t.game.world.placed, SAWMILL).find((f) => f.kind === 'counter')!.id;
    const shelf = (who: typeof BRAM, more: object) => t.game.world.counters.set(shelfKey(counter, who.character), { counter, who, wares: [], orders: [], waiting: [], ...more });
    shelf(BRAM, { wares: [{ kind: 'plank', price: 2, items: [{ kind: 'plank', count: 4 }] }], orders: [{ kind: 'wood', price: 1, left: 3 }] });
    return { ...t, counter };
  };

  test('as it is abandoned, the coins set aside at its counter are theirs again, which they are told; the goods are for whoever comes', () => {
    const t = shop();
    // Else it is used, as its owner is there.
    t.p('p:1').position = { x: LOT.x - 3, y: LOT.y };
    t.skip(UNUSED.building.ms);
    expect([t.name(SAWMILL), t.p('p:1').coins]).toEqual(['an abandoned sawmill', 3]);
    expect(t.logs('lapsed').map((e) => [e.playerId, lapsedText(e.what, e.now, e)])).toEqual([['p:1', 'Nobody used your sawmill for too long. It is abandoned: what is in it is for anyone, and anyone may take it down. The coins that you had set aside at its counter are yours again.']]);
    t.input('fetch', { playerId: 'p:2', count: 1 });
    expect(t.p('p:2').carrying).toEqual({ kind: 'plank', count: 1 });
    // The rest is lost with it.
    delete t.p('p:2').carrying;
    expect(t.attempt('takeDown', { playerId: 'p:2' })).toBe('done');
    expect([t.game.world.counters.size, t.game.world.kept.size, t.lying()]).toEqual([0, 0, { wood: 20 }]);
  });

  test('its owner takes it down once nothing is on its counter and nothing asked for there', () => {
    const t = shop();
    const down = () => t.attempt('takeDown', { playerId: 'p:1' });
    expect(down()).toBe("Can't takeDown: notEmpty");
    t.input('unstock', { playerId: 'p:1' });
    t.input('fetch', { playerId: 'p:1' });
    expect(down()).toBe("Can't takeDown: notEmpty");
    t.input('unwant', { playerId: 'p:1' });
    expect([down(), t.p('p:1').coins, t.p('p:1').carrying, t.lying()]).toEqual(['done', 3, { kind: 'plank', count: 4 }, { wood: 20 }]);
  });

  test('a deal at the counter is a day of use', () => {
    const t = shop();
    t.skip(UNUSED.building.ms - 1000);
    t.input('buyWare', { playerId: 'p:2', kind: 'plank', count: 1, price: 2 });
    expect([t.row(SAWMILL)!.idleFor, t.wear(SAWMILL)]).toEqual([0, 1]);
  });

  test('the saw bench wears by each plank, and the logs that were not sawn as it stopped are not lost', () => {
    const t = shop();
    const bench = fittingsOf(t.game.world.placed, SAWMILL).find((f) => f.kind === 'saw bench')!;
    Object.assign(t.p('p:1'), { position: { x: bench.x, y: bench.y + 1 }, carrying: { kind: 'wood', count: 5 } });
    t.game.world.things.set(bench.id, { id: bench.id, wear: WORN_OUT - 2 });
    t.input('saw', { playerId: 'p:1', food: 'plank' });
    t.pass((4 * RECIPES.plank.ms) / 1000);
    expect([t.wear(bench.id), t.wear(SAWMILL), t.p('p:1').crafting]).toEqual([WORN_OUT, 1, undefined]);
    const { carrying } = t.p('p:1');
    expect({ ...t.lying(), [carrying!.kind]: carrying!.count }).toEqual({ plank: 2, wood: 3 });
    expect(t.told('p:1').find((e) => e.kind === 'worked')).toMatchObject({ doing: 'sawing', count: 2, reason: 'wornOut' });
  });

  test('a millstone wears by each load, which is a use of the mill; worn out it grinds none', () => {
    const MILL = placedId('mill', LOT.x, LOT.y);
    const placed = standing({ kind: 'mill', ...LOT });
    placed.get(MILL)!.idleFor = DAY_MS;
    const stone = fittingsOf(placed, MILL).find((f) => f.kind === 'millstone')!;
    const wheat = { kind: 'wheat', count: 2 };
    const t = town([person('p:1', stone.x, stone.y + 1, { human: BRAM.character, inside: MILL, carrying: wheat })], { placed, worn: { [stone.id]: WORN_OUT - 1 } });
    t.input('mill', { playerId: 'p:1' });
    t.pass((2 * MILL_MS) / 1000 + 1);
    expect([t.p('p:1').carrying, t.wear(stone.id), t.wear(MILL)]).toEqual([{ kind: 'flour', count: 2 }, WORN_OUT, 1]);
    expect(t.row(MILL)!.idleFor).toBeLessThan(5000);
    t.p('p:1').carrying = wheat;
    expect(t.attempt('mill', { playerId: 'p:1' })).toMatch(/wornOut/);
  });
});

/** Bram beside their bakery, whose oven is let at 3 coins and a bed at 2, with Rosa at the oven and Cy (p:3) at the bed. */
const inn = (coins = 5) => {
  const placed = standing({ kind: 'bakery', ...LOT });
  placed.set(OVEN, { ...placed.get(OVEN)!, price: 3 });
  const spot = { x: slotCorner(0).x + 1, y: slotCorner(0).y + 5 };
  const { id: bed } = addPlaced({ placed }, { kind: 'bed', ...spot, area: BAKERY, price: 2 });
  const t = town([
    beside('p:1', { human: BRAM.character, coins }),
    person('p:2', OVEN_AT.x, OVEN_AT.y + 1, { human: ROSA.character, inside: BAKERY, coins: 3 }),
    person('p:3', spot.x + 1, spot.y, { inside: BAKERY, coins: 2 }),
  ], { placed });
  const coinsOf = (...ids: string[]) => ids.map((id) => t.p(id).coins);
  return { ...t, bed, coinsOf, pay: (id: string, thing: string) => t.attempt('rent', { playerId: id, thing }), down: () => {
    // The bed is taken out first, unless somebody has it for the night.
    if (!t.row(bed)?.guest) removePlaced(t.game.world, bed);
    return t.attempt('takeDown', { playerId: 'p:1' });
  } };
};

describe('what was paid for the use of something that goes (town-r1r.4)', () => {
  test('its owner gives a day\'s fee back as they take it down that day, and whoever paid is told', () => {
    const t = inn();
    expect(t.pay('p:2', OVEN)).toBe('done');
    expect(t.coinsOf('p:1', 'p:2')).toEqual([8, 0]);
    t.told('p:2');
    expect(t.down()).toBe('done');
    expect(t.coinsOf('p:1', 'p:2')).toEqual([5, 3]);
    const [told] = t.told('p:2').filter((e) => e.kind === 'takings');
    expect(takingsText(told)).toBe('What you had paid to use is no longer let, and you have 3 coins back.');
    // It is paid back once.
    expect(t.game.world.rents!.paid).toEqual([]);
  });

  test('no more than the owner has, so that no coin is made; and to one who is away, for their return', () => {
    const t = inn(0);
    t.pay('p:2', OVEN);
    t.p('p:1').coins = 1;
    t.input('leave', { playerId: 'p:2' });
    expect(t.down()).toBe('done');
    expect(t.coinsOf('p:1')).toEqual([0]);
    expect(t.game.world.kept.get(ROSA.character)).toMatchObject({ coins: { count: 1 }, news: [{ news: 'takings', for: 'refund', coins: 1 }] });
  });

  test('not the next day; and a night that is paid for keeps the house standing', () => {
    const t = inn();
    t.pay('p:2', OVEN);
    t.game.world.clock.time += DAY_MS;
    const night = inn();
    expect(night.pay('p:3', night.bed)).toBe('done');
    expect(night.down()).toBe("Can't takeDown: notEmpty");
    expect(t.down()).toBe('done');
    expect(t.coinsOf('p:1', 'p:2')).toEqual([8, 0]);
  });

  test('nor out of the coins of a new chapter: whoever paid before it still has the use of it, and of what was paid nobody is told', () => {
    const t = inn();
    expect([t.pay('p:2', OVEN), t.pay('p:3', t.bed)]).toEqual(['done', 'done']);
    t.input('leave', { playerId: 'p:3' });
    t.input('startChapter', {});
    expect([t.pay('p:2', OVEN), t.row(t.bed)!.guest]).toEqual(["Can't rent: paid", { character: 'human p:3', until: expect.any(Number) }]);
    t.p('p:1').coins = 9;
    t.told('p:2');
    t.game.world.clock.time = t.row(t.bed)!.guest!.until - 1;
    t.input('forgetCharacter', { character: BRAM.character });
    expect([t.coinsOf('p:1', 'p:2'), t.told('p:2').filter((e) => e.kind === 'takings'), t.game.world.kept.size]).toEqual([[9, 0], [], 0]);
    const same = inn();
    same.pay('p:2', OVEN);
    same.input('startChapter', {});
    same.p('p:1').coins = 9;
    // Nobody has a night there, so that it can go.
    expect(same.down()).toBe('done');
    expect(same.coinsOf('p:1', 'p:2')).toEqual([9, 0]);
  });

  test('an owner who comes back in a new chapter is told of what they were paid in it, and not before, when those coins were gone', () => {
    const back = (after: (t: ReturnType<typeof inn>) => void) => {
      const t = inn();
      t.input('leave', { playerId: 'p:1' });
      t.pay('p:2', OVEN);
      t.game.world.kept.get(BRAM.character)!.news!.push({ news: 'lapsed', thingId: 'house:1,1', what: 'house', now: 'abandoned', coins: 4 });
      t.input('startChapter', {});
      after(t);
      t.game.events.splice(0);
      t.input('join', { name: 'Bram', character: 'f1', description: '', tokenIdentifier: BRAM.character, coins: 0, deals: true, takings: true });
      return t.game.events.map((e: any) => e.data).filter((e) => e.kind === 'takings' || e.kind === 'lapsed').map((e) => [e.kind, e.coins]);
    };
    // What they had back is told of in the same way as what they were paid.
    const refunded = inn();
    refunded.pay('p:2', OVEN);
    refunded.input('leave', { playerId: 'p:2' });
    refunded.down();
    const news = () => refunded.game.world.kept.get(ROSA.character)?.news;
    expect(news()).toMatchObject([{ news: 'takings', for: 'refund', coins: 3 }]);
    refunded.input('startChapter', {});
    expect(news()).toBeUndefined();
    expect(back(() => {})).toEqual([['lapsed', undefined]]);
    expect(back((t) => (t.p('p:3').coins = 2, t.pay('p:3', t.bed)))).toEqual([['lapsed', undefined], ['takings', 2]]);
  });

  test('nor to a character who is deleted since: the owner keeps it, nothing is kept for nobody, and the bed they had is to let', () => {
    const t = inn();
    expect([t.pay('p:2', OVEN), t.pay('p:3', t.bed)]).toEqual(['done', 'done']);
    for (const [id, character] of [['p:2', ROSA.character], ['p:3', 'human p:3']]) {
      t.input('leave', { playerId: id });
      t.input('forgetCharacter', { character });
    }
    expect(t.row(t.bed)).not.toHaveProperty('guest');
    expect(t.down()).toBe('done');
    expect([t.coinsOf('p:1'), t.game.world.kept.size]).toEqual([[10], 0]);
  });

  test('paying is a use, so that nothing is abandoned while anyone has paid for it', () => {
    for (const [id, thing] of [['p:2', OVEN], ['p:3', '']]) {
      const t = inn();
      t.skip(UNUSED.building.ms - 1000);
      expect(t.pay(id, thing || t.bed)).toBe('done');
      t.skip(2 * DAY_MS);
      expect(t.row(BAKERY)!.owner).toEqual(BRAM);
    }
  });

  test('nothing is paid for what is worn out, or in a building that is; a bed is slept in all the same', () => {
    for (const worn of [OVEN, BAKERY]) {
      const t = inn();
      t.game.world.things.set(worn, { id: worn, wear: WORN_OUT });
      expect([t.pay('p:2', OVEN), t.pay('p:3', t.bed), t.coinsOf('p:2')]).toEqual(["Can't rent: wornOut", 'done', [3]]);
    }
  });

  test('once it is abandoned nothing is asked for the use of anything there', () => {
    const t = inn();
    t.skip(UNUSED.building.ms);
    expect([t.row(OVEN), t.row(t.bed)].map((row) => 'price' in row!)).toEqual([false, false]);
  });
});

describe('a character who is deleted leaves nothing that is theirs (town-gko.5)', () => {
  test('their building is abandoned at once: its oven is paid for by nobody, its chest is for anyone, and anyone may take it down', () => {
    const placed = standing({ kind: 'bakery', ...LOT });
    placed.set(OVEN, { ...placed.get(OVEN)!, price: 3 });
    const chest = addPlaced({ placed }, { kind: 'chest', x: slotCorner(0).x + 1, y: slotCorner(0).y + 5, area: BAKERY }).id;
    const t = town([beside('p:2', { human: ROSA.character }), person('p:3', OVEN_AT.x, OVEN_AT.y + 1, { inside: BAKERY, coins: 9 })], { placed });
    setStored(t.game.world.stores, chest, BRAM.character, 'flour', { kind: 'flour', count: 7 });
    setStored(t.game.world.stores, 'chest', BRAM.character, 'flour', { kind: 'flour', count: 7 });
    expect(t.attempt('rent', { playerId: 'p:3', thing: OVEN })).toBe('done');
    t.input('forgetCharacter', { character: BRAM.character });
    expect([t.name(BAKERY), t.row(BAKERY)!.owner]).toEqual(['an abandoned bakery', undefined]);
    expect(t.attempt('rent', { playerId: 'p:3', thing: OVEN })).toBe("Can't rent: none");
    expect(countStored(t.game.world.stores, chest, ROSA.character, 'flour')).toBe(7);
    expect(t.game.world.stores.size).toBe(1);
    expect(t.attempt('takeDown', { playerId: 'p:2' })).toBe('done');
    // Nothing is kept for one who will not come back.
    expect(t.game.world.kept.size).toBe(0);
  });

  test('what was paid for a day and for a night there is given back, out of what they were paid since they left', () => {
    const { bed, ...t } = inn();
    t.input('leave', { playerId: 'p:1' });
    expect([t.pay('p:2', OVEN), t.pay('p:3', bed), t.coinsOf('p:2', 'p:3')]).toEqual(['done', 'done', [0, 0]]);
    expect(t.game.world.kept.get(BRAM.character)).toMatchObject({ coins: { count: 5 } });
    t.told('p:2');
    t.input('forgetCharacter', { character: BRAM.character });
    expect(t.coinsOf('p:2', 'p:3')).toEqual([3, 2]);
    expect(t.game.events.map((e: any) => e.data).filter((e) => e.kind === 'takings').map((e) => [e.playerId, e.coins])).toEqual([['p:2', 3], ['p:3', 2]]);
    expect(t.game.world.kept.size).toBe(0);
    // The bed is still theirs for the night.
    expect(t.row(bed)!.guest).toMatchObject({ character: 'human p:3' });
  });

  test('their orders are off and their wares for anyone; what they were building is gone, and what was brought lies there; what they had left before is as it was', () => {
    const at = (n: number) => LOTS[n];
    const placed = standing({ kind: 'sawmill', ...at(0) }, { kind: 'smithy', ...at(1), site: { brought: [{ kind: 'wood', count: 8 }], done: 0 } }, { kind: 'workbench', ...at(2) }, { kind: 'smithy', ...at(3), owner: ROSA });
    const t = town([], { placed });
    const { world } = t.game;
    const counter = [...placed.values()].find((p) => p.kind === 'counter')!.id;
    const shelf = (id: string, who: typeof BRAM) => ({ counter: id, who, wares: [{ kind: 'plank', price: 2, items: [{ kind: 'plank', count: 4 }] }], orders: [{ kind: 'wood', price: 1, left: 3 }], waiting: [] });
    world.counters.set(shelfKey(counter, BRAM.character), shelf(counter, BRAM));
    world.counters.set(shelfKey('counter:market:1', BRAM.character), shelf('counter:market:1', BRAM));
    world.placed.get(placedId('workbench', at(2).x, at(2).y))!.idleFor = UNUSED.workbench.ms;
    t.skip(1);
    t.input('forgetCharacter', { character: BRAM.character });
    expect([...world.counters.values()]).toMatchObject([{ counter, wares: [], orders: [], waiting: [{ kind: 'plank', count: 4 }] }]);
    expect(t.lying()).toEqual({ wood: 8 });
    expect([...world.placed.values()].flatMap((p) => p.owner?.name ?? [])).toEqual(['Rosa']);
    expect(JSON.stringify([...world.placed.values()])).not.toContain(BRAM.character);
    expect(world.kept.size).toBe(0);
  });
});

describe('taking down what stands (town-beo.5)', () => {
  const down = (t: ReturnType<typeof town>, id = 'p:1') => t.attempt('takeDown', { playerId: id });

  test('its owner may at any time, for half of what it was built of; the ground is free, and the town\'s log has it', () => {
    const t = town([beside('p:1', { human: BRAM.character })], { placed: standing({ kind: 'bakery', ...LOT }) });
    expect(down(t)).toBe('done');
    expect([t.game.world.placed.size, t.lying()]).toEqual([0, { plank: 45, nails: 10 }]);
    expect(t.logs('pulledDown')).toMatchObject([{ playerId: 'p:1', character: BRAM.character, what: 'bakery', thing: BAKERY, owner: BRAM.character }]);
    expect(t.attempt('placeSite', { playerId: 'p:1', kind: 'bakery', ...LOT })).toBe('done');
  });

  test('another may not, until it is abandoned; then its chest is for anyone, whoever filled it, and what is left there goes with it', () => {
    const placed = standing({ kind: 'bakery', ...LOT });
    const cell = { x: slotCorner(0).x + 1, y: slotCorner(0).y + 5 };
    const chest = addPlaced({ placed }, { kind: 'chest', ...cell, area: BAKERY }).id;
    const t = town([beside('p:1', { human: ROSA.character }), person('p:2', cell.x, cell.y + 1, { human: 'human p:2', inside: BAKERY })], { placed });
    const { stores } = t.game.world;
    setStored(stores, chest, BRAM.character, 'flour', { kind: 'flour', count: 7 });
    setStored(stores, chest, BRAM.character, 'mallet', { kind: 'mallet', count: 1, wear: 40 });
    expect(t.attempt('withdraw', { playerId: 'p:2', store: chest, kind: 'flour' })).toBe("Can't withdraw: noStore");
    expect(down(t)).toBe("Can't takeDown: notYours");
    t.skip(UNUSED.building.ms);
    t.input('withdraw', { playerId: 'p:2', store: chest, kind: 'flour', count: 5 });
    t.input('withdraw', { playerId: 'p:2', store: chest, kind: 'mallet' });
    expect([t.p('p:2').carrying, t.p('p:2').belt]).toEqual([{ kind: 'flour', count: 5 }, [{ kind: 'mallet', count: 1, wear: 40 }]]);
    // It is nobody's to trade or to pay with, wherever they are.
    expect(storesOf(t.game.world.placed, { human: BRAM.character })).toEqual(['chest']);
    expect(down(t)).toBe('done');
    expect([t.lying(), stores.size, t.game.world.kept.get(BRAM.character)!.items]).toEqual([{ plank: 45, nails: 10 }, 0, []]);
  });

  test('a chest that was emptied stays for anyone: what one puts in, the next takes out', () => {
    const stores: Stores = new Map();
    openToAnyone(stores, 'chest:1,1');
    const again = loadStores(storesOfRows(storedRows(stores.values(), 0)));
    setStored(again, 'chest:1,1', 'human p:1', 'wood', { kind: 'wood', count: 2 });
    expect(countStored(again, 'chest:1,1', 'human p:2', 'wood')).toBe(2);
  });

  test('its owner may not while anyone has something in its chest', () => {
    const placed = standing({ kind: 'bakery', ...LOT });
    const chest = addPlaced({ placed }, { kind: 'chest', x: slotCorner(0).x + 1, y: slotCorner(0).y + 5, area: BAKERY }).id;
    const t = town([beside('p:1', { human: BRAM.character })], { placed });
    setStored(t.game.world.stores, chest, ROSA.character, 'flour', { kind: 'flour', count: 7 });
    expect(down(t)).toBe("Can't takeDown: notEmpty");
    expect(countStored(t.game.world.stores, chest, ROSA.character, 'flour')).toBe(7);
  });

  test('what lies in its furnace, on its anvil or in its oven stays there as it is abandoned, and is lost as it is taken down', () => {
    const all = (kind: string, at: Record<string, object>) => {
      const placed = standing({ kind, ...LOT });
      const t = town([beside('p:1', { human: ROSA.character })], { placed });
      for (const f of fittingsOf(placed, placedId(kind, LOT.x, LOT.y))) if (at[f.kind]) t.game.world.things.set(f.id, { id: f.id, ...at[f.kind] });
      t.skip(UNUSED.building.ms);
      expect(insideOf(townOf(t.game, 0), placedId(kind, LOT.x, LOT.y))).toHaveLength(Object.keys(at).length);
      const before = Object.keys(at).map((k) => t.game.world.things.get(fittingsOf(placed, placedId(kind, LOT.x, LOT.y)).find((f) => f.kind === k)!.id));
      expect(before).toMatchObject(Object.values(at));
      expect(down(t)).toBe('done');
      return t.lying();
    };
    const holds = (kind: string, count: number) => ({ holds: [{ kind, count }] });
    expect(all('smithy', { furnace: holds('copper ore', 3), anvil: holds('copper', 2) })).toEqual({ wood: 30 });
    expect(all('bakery', { oven: { flour: 6 } })).toEqual({ plank: 45, nails: 10 });
  });

  test('an owner takes out of their own oven whatever is in it, whoever put it there, and can then take the building down; nobody else can', () => {
    const at = (human: string) => person('p:1', OVEN_AT.x, OVEN_AT.y + 1, { inside: BAKERY, human });
    const start = (who: SerializedPlayer) => {
      const t = town([who], { placed: standing({ kind: 'bakery', ...LOT }), world: { putBy: [{ id: OVEN, what: 'flour', shares: [{ character: ROSA.character, count: 5 }, { character: BRAM.character, count: 1 }] }] } });
      t.game.world.things.set(OVEN, { id: OVEN, flour: 6, water: 2 });
      return t;
    };
    const grab = (t: ReturnType<typeof start>, count?: number) => t.attempt('grab', { playerId: 'p:1', kind: 'flour', from: OVEN, ...(count ? { count } : {}) });
    const t = start(at(BRAM.character));
    expect(down(t)).toBe("Can't takeDown: none");
    expect(grab(t, 7)).toBe("Can't grab: fewer");
    // Their own first.
    expect(grab(t, 2)).toBe('done');
    expect([...t.game.world.putBy.values()]).toMatchObject([{ shares: [{ character: ROSA.character, count: 4 }] }]);
    expect(grab(t)).toBe('done');
    expect(t.p('p:1').carrying).toMatchObject({ kind: 'flour', count: 6 });
    t.p('p:1').position = { x: LOT.x - 1, y: LOT.y + 1 };
    delete t.p('p:1').inside;
    expect(down(t)).toBe('done');

    expect(grab(start(at('human p:9')))).toBe("Can't grab: notYours");
    // Whoever put some in, theirs alone.
    const hers = start(at(ROSA.character));
    expect([grab(hers, 6), grab(hers)]).toEqual(["Can't grab: fewer", 'done']);
    expect(hers.p('p:1').carrying).toMatchObject({ count: 5 });
    // Once it is abandoned, it is for anyone.
    const left = start(at('human p:9'));
    left.skip(UNUSED.building.ms);
    expect(grab(left)).toBe('done');
    expect(left.p('p:1').carrying).toMatchObject({ kind: 'flour', count: 6 });
  });

  test('not while another sleeps or works in it; one who only stands there is put out in front of the door', () => {
    const inside = { inside: BAKERY };
    const at = (extra: Partial<SerializedPlayer>) => {
      const t = town([beside('p:1', { human: BRAM.character }), person('p:2', OVEN_AT.x, OVEN_AT.y + 1, { ...inside, ...extra })], { placed: standing({ kind: 'bakery', ...LOT }) });
      return [down(t), t.p('p:2').inside, t.told('p:2').map((e) => e.kind)];
    };
    expect(at({ sleep: { on: 'ground', since: 0 } })).toEqual(["Can't takeDown: inUse", BAKERY, []]);
    expect(at({ crafting: { doing: 'baking', thingId: OVEN, left: 9, done: 0 } })).toEqual(["Can't takeDown: inUse", BAKERY, []]);
    expect(at({})).toEqual(['done', undefined, ['movedAside']]);
  });
});
