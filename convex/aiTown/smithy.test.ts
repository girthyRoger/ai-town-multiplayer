// What is done in a smithy (town-beo.7) and with a knife (town-beo.8), run by the engine. The amounts are those of
// recipeTable.test.ts; how fast each hammer and knife is, and how it wears, is in toolmaking.test.ts.
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { allIn, capacityOf } from './containers';
import { litFireNear } from './fires';
import { fittingsOf } from './placed';
import { BRAM, LOTS, ROSA, person, placedTown, standing } from './placedTown.forTests';
import { RECIPES } from './recipes';
import { notDoneText } from './refusals';
import { Carrying, Stack, aged, tickStacks } from './stacks';
import { Stores, allStored, setStored, tickStores } from './stores';
import { isTool } from './tools';

const FORGED = Object.keys(RECIPES).filter((makes) => RECIPES[makes].doing === 'forging');
const MINUTE = 60_000;
const [lot] = LOTS;
type Holds = Array<{ kind: string; count: number }>;
const goods = (all: Record<string, number>): Holds => Object.entries(all).map(([kind, count]) => ({ kind, count }));
const hammer = { belt: [{ kind: 'mallet', count: 1 }] };

/** Bram's smithy, with someone between the furnace and the anvil; `is`: who. */
function smithy({ player = {}, furnace = {}, anvil = {}, is = BRAM, nobodys = false }: { player?: object; furnace?: Record<string, number>; anvil?: Record<string, number>; is?: typeof BRAM; nobodys?: boolean } = {}) {
  const placed = standing({ kind: 'smithy', ...lot, owner: nobodys ? undefined : BRAM });
  const [{ id }] = placed.values();
  const at = (kind: string) => fittingsOf(placed, id).find((f) => f.kind === kind)!;
  const { x, y } = at('furnace');
  const things = [{ id: at('furnace').id, holds: goods(furnace) }, { id: at('anvil').id, holds: goods(anvil) }];
  const t = placedTown([person('p:1', x + 1, y + 1, { human: is.character, inside: id, ...player })], { placed, world: { things } });
  const holds = (kind: string) => t.game.world.things.get(at(kind).id)?.holds ?? [];
  const doing = (name: string, args: object = {}) => t.input(name, { playerId: 'p:1', ...args });
  return { ...t, holds, doing, ended: () => t.told('p:1').filter((e: { kind: string }) => e.kind === 'worked'), me: () => t.p('p:1') };
}

describe('at the furnace', () => {
  test('ore and wood become metal, a minute each, in the arms, until there is not enough left', () => {
    const t = smithy({ furnace: { 'copper ore': 3, wood: 2 } });
    t.doing('smelt', { food: 'copper' });
    t.pass(MINUTE / 1000 - 1);
    expect(t.me().carrying).toBeUndefined();
    t.pass(2);
    expect(t.me().carrying).toEqual({ kind: 'copper', count: 1 });
    t.pass(MINUTE / 1000);
    expect([t.me().carrying, t.holds('furnace'), t.me().crafting]).toEqual([{ kind: 'copper', count: 2 }, goods({ 'copper ore': 1 }), undefined]);
    expect(t.ended()).toMatchObject([{ doing: 'smelting', thing: 'furnace', count: 2, reason: 'ranOut', text: 'You smelted 2 copper. There is not enough left for another. The book "Hammer and Tongs" (smithing), at the bookshelf in the public house, tells what to make copper of.' }]);
  });

  test('scrap does as well as ore, and goes in first; as many are made as were asked for', () => {
    const t = smithy({ furnace: { 'iron ore': 2, 'iron scrap': 1, wood: 5 } });
    t.doing('smelt', { food: 'iron', count: 2 });
    t.pass((2 * MINUTE) / 1000 + 1);
    expect(t.me().carrying).toEqual({ kind: 'iron', count: 2 });
    expect(t.holds('furnace')).toEqual(expect.arrayContaining(goods({ 'iron ore': 1, wood: 3 })));
    expect(t.holds('furnace')).toHaveLength(2);
    expect(t.ended()).toMatchObject([{ count: 2, reason: 'done' }]);
  });

  test('smelting lights it, and it is a fire to sleep by until a quarter of a town day after the last bar', () => {
    const t = smithy({ furnace: { 'copper ore': 2, wood: 3 } });
    const lit = () => litFireNear(t.game.worldMap.things, t.game.world.things, t.me());
    t.pass(60);
    expect([lit(), t.holds('furnace')]).toEqual([false, goods({ 'copper ore': 2, wood: 3 })]);
    t.doing('smelt', { food: 'copper' });
    expect(lit()).toBe(true);
    t.pass((2 * MINUTE) / 1000);
    expect([t.me().carrying, t.me().crafting, t.holds('furnace')]).toEqual([{ kind: 'copper', count: 2 }, undefined, goods({ wood: 1 })]);
    // Each bar sets how long it burns, and adds nothing to it; the wood left in it is goods still.
    const furnace = t.game.worldMap.things.find(({ kind }) => kind === 'furnace')!;
    expect(allIn(t.game.world.things, furnace)).toEqual(goods({ wood: 1 }));
    t.pass(DAY_MS / 4 / 1000 - 20);
    expect(lit()).toBe(true);
    t.pass(30);
    expect([lit(), t.holds('furnace')]).toEqual([false, goods({ wood: 1 })]);
  });

  test('ore, scrap and wood are put in, and at the anvil metal and wood; neither takes anything else', () => {
    const t = smithy({ player: { carrying: { kind: 'copper scrap', count: 2 } } });
    t.doing('put', {});
    expect(t.holds('furnace')).toEqual(goods({ 'copper scrap': 2 }));
    t.me().carrying = { kind: 'wood', count: 9 };
    // Both take wood.
    expect(() => t.doing('put', {})).toThrow('which');
    t.doing('put', { into: 'anvil', count: 4 });
    t.doing('put', { into: 'furnace' });
    expect([t.holds('anvil'), t.holds('furnace')]).toEqual([goods({ wood: 4 }), goods({ 'copper scrap': 2, wood: 5 })]);
    t.me().carrying = { kind: 'wheat', count: 1 };
    expect(() => t.doing('put', {})).toThrow('wrongKind');
    // And all of it comes out again as the smithy is taken down.
    const { id } = t.game.worldMap.things.find(({ kind }) => kind === 'furnace')!;
    expect(allIn(t.game.world.things, { id, kind: 'furnace' })).toEqual(goods({ 'copper scrap': 2, wood: 5 }));
    expect([capacityOf('furnace', 'iron ore'), capacityOf('anvil', 'copper ore'), capacityOf('furnace', 'copper')]).toEqual([25, 0, 0]);
  });
});

describe('at the anvil', () => {
  test.each(FORGED)('%s: with a hammer, out of what is on it, to the belt if it is a tool and else into the arms', (kind) => {
    const { takes, ms, gives = 1 } = RECIPES[kind];
    expect(() => smithy({ anvil: takes }).doing('forge', { food: kind })).toThrow("Can't forge: noTool");
    const t = smithy({ anvil: takes, player: hammer });
    t.doing('forge', { food: kind });
    t.pass(ms / 1.25 / 1000 + 1);
    expect([t.holds('anvil'), t.me().crafting]).toEqual([[], undefined]);
    const made = { kind, count: gives };
    expect(isTool(kind) ? t.me().belt![1] : t.me().carrying).toEqual(made);
    expect(t.me().belt![0]).toEqual({ kind: 'mallet', count: 1, wear: 0.5 });
    expect(t.ended()).toMatchObject([{ doing: 'forging', thing: 'anvil', count: gives, reason: 'done' }]);
  });

  test('with less than it takes, or none, nothing is begun', () => {
    for (const anvil of [{}, { copper: 1, wood: 1 }, { copper: 2 }] as Array<Record<string, number>>) expect(() => smithy({ anvil, player: hammer }).doing('forge', { food: 'copper axe' })).toThrow("Can't forge: lacks");
  });

  test('tools go to the belt, then into empty arms, then on the ground beside', () => {
    const t = smithy({ anvil: { copper: 6, wood: 3 }, player: hammer });
    t.doing('forge', { food: 'copper axe', count: 3 });
    t.pass((3 * 2 * MINUTE) / 1.25 / 1000 + 2);
    const axe = { kind: 'copper axe', count: 1 };
    expect([t.me().belt![1], t.me().carrying]).toEqual([axe, axe]);
    expect([...t.game.world.stacks.values()]).toMatchObject([axe]);
    expect(t.ended()[0].text).toBe('You made 3 copper axes. Where they are: 1 on your belt, 1 in your arms and 1 on the ground beside you. On your belt a copper axe cuts down trees 50% faster than bare hands. It wears with use.');
  });

  test('a hammer that breaks ends it: what was made is kept, and so is the metal not used', () => {
    const t = smithy({ anvil: { copper: 3 }, player: { belt: [{ kind: 'copper hammer', count: 1, wear: 99.5 }] } });
    t.doing('forge', { food: 'nails', count: 10 });
    t.pass(60);
    expect([t.me().carrying, t.holds('anvil')]).toEqual([{ kind: 'nails', count: 5 }, goods({ copper: 2 })]);
    expect([...t.game.world.stacks.values()]).toMatchObject([{ kind: 'copper scrap', count: 1 }]);
    expect(t.ended()).toMatchObject([{ count: 5, reason: 'noTool' }]);
  });
});

describe('whose it is (town-8lk.32)', () => {
  const full = { furnace: { 'copper ore': 1, wood: 1 }, anvil: { copper: 1 }, player: hammer };
  test("anyone may walk in, and only its owner smelts and forges there; nobody's is anyone's", () => {
    const stranger = smithy({ ...full, is: ROSA });
    expect(() => stranger.doing('smelt', { food: 'copper' })).toThrow("Can't smelt: notLet");
    expect(() => stranger.doing('forge', { food: 'nails' })).toThrow("Can't forge: notLet");
    for (const t of [smithy(full), smithy({ ...full, is: ROSA, nobodys: true })]) {
      t.me().carrying = { kind: 'wood', count: 1 };
      t.doing('put', { into: 'furnace' });
      expect(t.me().carrying).toBeUndefined();
      t.doing('smelt', { food: 'copper' });
      expect(t.me().crafting).toMatchObject({ doing: 'smelting' });
      t.doing('forge', { food: 'nails' });
      expect(t.me().crafting).toMatchObject({ doing: 'forging' });
    }
  });
});

test('what a stranger may not use they put nothing into, so nothing of theirs is stuck there; once let in and paid, they put it in and work it (town-r1r.4)', () => {
  const t = smithy({ is: ROSA, player: { ...hammer, coins: 9 } });
  const put = (into: string, kind: string, count: number) => {
    t.me().carrying = { kind, count };
    return () => t.doing('put', { into });
  };
  const untouched = (kind: string, count: number) => expect([t.me().carrying, t.holds('furnace'), t.holds('anvil')]).toEqual([{ kind, count }, [], []]);
  expect(put('furnace', 'copper ore', 2)).toThrow("Can't put: notLet");
  untouched('copper ore', 2);
  expect(put('anvil', 'copper', 1)).toThrow("Can't put: notLet");
  untouched('copper', 1);
  const fittings = [...t.game.world.placed.values()].filter(({ kind }) => kind === 'furnace' || kind === 'anvil');
  for (const fitting of fittings) fitting.price = 2;
  expect(put('furnace', 'copper ore', 2)).toThrow("Can't put: unpaid");
  untouched('copper ore', 2);
  for (const { id } of fittings) t.doing('rent', { thing: id });
  expect(t.me().coins).toBe(5);
  put('furnace', 'wood', 2)();
  put('furnace', 'copper ore', 2)();
  t.doing('smelt', { food: 'copper' });
  t.pass((2 * MINUTE) / 1000 + 1);
  expect([t.me().carrying, t.holds('furnace')]).toEqual([{ kind: 'copper', count: 2 }, []]);
  t.doing('put', { into: 'anvil', count: 1 });
  delete t.me().carrying;
  t.doing('forge', { food: 'nails' });
  t.pass(MINUTE / 1000 + 1);
  expect([t.me().carrying?.kind, t.holds('anvil')]).toEqual(['nails', []]);
});

test('what they were answered is done and then was not is told in words, of each command (town-gko.5)', () => {
  const t = smithy({ is: ROSA });
  const answered = { character: ROSA.character };
  const refused: Array<[string, object]> = [['mine', { answered }], ['smelt', { food: 'copper', answered }], ['forge', { food: 'nails', answered: { ...answered, what: 'nails', count: 5 } }], ['gut', { answered: { ...answered, what: 'raw fish', count: 3 } }]];
  for (const [name, args] of refused) expect(() => t.doing(name, args)).toThrow("Can't");
  expect(t.told('p:1').filter((e: { kind: string }) => e.kind === 'notDone').map((e: Parameters<typeof notDoneText>[0]) => notDoneText(e))).toEqual([
    "You did not mine after all. Why, at the time: There's no rock to mine within reach.",
    "You did not smelt after all. Why, at the time: That is Bram's furnace, and Bram lets nobody else use it.",
    "You did not forge 5 nails after all. Why, at the time: That is Bram's anvil, and Bram lets nobody else use it.",
    'You did not gut 3 raw fish after all. Why, at the time: A fish is gutted with a knife, and there is none on your belt.',
  ]);
});

describe('gutting (town-beo.8)', () => {
  const knife = { belt: [{ kind: 'copper knife', count: 1 }] };
  const fish = (count: number, more: Partial<Carrying> = {}): Carrying => ({ kind: 'raw fish', count, ...more });
  const PIT = { id: 'fire-pit:1', kind: 'fire pit', cells: [[9, 4]] };
  const shore = (player: object) => {
    const t = coinsTown([{ id: 'p:1', ...player }], { things: [PIT], world: { things: [{ id: PIT.id, burnsFor: DAY_MS }] } });
    t.events();
    return t;
  };
  const ms = RECIPES['gutted fish'].ms / 1.5;

  test('all the raw fish in the arms, wherever they stand, one after another', () => {
    const t = shore({ ...knife, carrying: fish(3), position: { x: 3, y: 15 } });
    t.input('gut', { playerId: 'p:1' });
    t.pass(ms + 1);
    expect(t.p('p:1').carrying).toMatchObject({ kind: 'gutted fish', count: 1 });
    t.pass(2 * ms);
    expect([t.p('p:1').carrying, t.p('p:1').belt]).toMatchObject([{ kind: 'gutted fish', count: 3 }, [{ wear: 3 }]]);
    expect(t.events('worked')[0].data).toEqual({ kind: 'worked', playerId: 'p:1', doing: 'gutting', count: 3, reason: 'done', text: 'You gutted 3 fish, all you had.' });
  });

  test('as many as asked for, and the rest is raw fish still', () => {
    const t = shore({ ...knife, carrying: fish(3) });
    t.input('gut', { playerId: 'p:1', count: 2 });
    t.pass(3 * ms);
    expect([t.p('p:1').carrying, [...t.game.world.stacks.values()]]).toMatchObject([{ kind: 'gutted fish', count: 2 }, [fish(1)]]);
    expect(t.events('worked')[0].data).toMatchObject({ count: 2, reason: 'done', text: 'You gutted 2 fish, as many as you set out to. The 1 raw fish that was not gutted lies on the ground where you were.' });
  });

  test('no knife, no fish: refused', () => {
    expect(shore({ carrying: fish(3) }).attempt('gut', { playerId: 'p:1' })).toBe("Can't gut: noTool");
    expect(shore(knife).attempt('gut', { playerId: 'p:1' })).toBe("Can't gut: notCarried");
    expect(shore({ ...knife, carrying: { kind: 'gutted fish', count: 1 } }).attempt('gut', { playerId: 'p:1' })).toBe("Can't gut: notCarried");
  });

  test('cut short, the fish not gutted is raw fish still: in the arms, or on the ground if they hold a gutted one', () => {
    const t = shore({ ...knife, carrying: fish(2, { age: 7 }) });
    t.input('gut', { playerId: 'p:1' });
    t.pass(1);
    t.input('moveTo', { playerId: 'p:1', destination: null });
    expect(t.p('p:1').carrying).toMatchObject(fish(2));
    t.input('gut', { playerId: 'p:1' });
    t.pass(ms + 1);
    t.input('moveTo', { playerId: 'p:1', destination: null });
    expect([t.p('p:1').carrying, [...t.game.world.stacks.values()]]).toMatchObject([{ kind: 'gutted fish', count: 1 }, [fish(1)]]);
    expect(t.events('worked')[1].data).toMatchObject({ count: 1, reason: 'stopped', text: expect.stringMatching(/^You gutted 1 fish\. .* The 1 raw fish that was not gutted lies on the ground where you were\.$/) });
  });

  test('a gutted fish cooks as a raw one does, and one that was not cooked is a gutted fish still', () => {
    const t = shore({ carrying: { kind: 'gutted fish', count: 2 } });
    t.input('cook', { playerId: 'p:1' });
    t.pass(1);
    t.input('moveTo', { playerId: 'p:1', destination: null });
    expect(t.p('p:1').carrying).toMatchObject({ kind: 'gutted fish', count: 2 });
    expect(t.events('cooked')[0].data).toMatchObject({ count: 0, held: 2, raw: 'gutted fish' });
    t.input('cook', { playerId: 'p:1' });
    t.pass(2 * MINUTE + 1);
    expect(t.p('p:1').carrying).toMatchObject({ kind: 'cooked fish', count: 2 });
  });

  test('it keeps three times as long as raw fish: in the arms, on the ground and in a store', () => {
    /** The town days until one has spoiled. */
    const lasts = (kind: string, goesOn: () => boolean) => {
      let quarters = 0;
      while (goesOn()) quarters++;
      return [kind, quarters / 4];
    };
    const quarter = DAY_MS / 4;
    const places = (kind: string) => {
      let carried: Carrying | undefined = { kind, count: 1 };
      const stacks = new Map<string, Stack>([['s', { id: 's', kind, count: 1, x: 0, y: 0 }]]);
      const stores: Stores = new Map();
      setStored(stores, 'chest', 'rosa', kind, { kind, count: 1 });
      return [
        lasts(kind, () => !!(carried = aged(carried!, quarter, false))),
        lasts(kind, () => (tickStacks(stacks, quarter), stacks.size > 0)),
        lasts(kind, () => (tickStores(stores, quarter), allStored(stores, 'chest', 'rosa').length > 0)),
      ];
    };
    const [raw, gutted] = ['raw fish', 'gutted fish'].map((kind) => places(kind).map(([, days]) => days as number));
    // The last quarter is the one it spoils in.
    expect(raw).toEqual([1.75, 1.75, 1.75]);
    expect(gutted).toEqual([5.75, 5.75, 5.75]);
  });
});
