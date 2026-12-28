// What a player is told a command is about is what the engine does it to, whatever has become the nearest meanwhile: they walked on,
// or it is gone. In each case two things would do, and the command is about the one that is further off.
import { COMMANDS, Aimed } from './commands';
import { townOf } from './command';
import { Placed, placedId } from './placed';
import { LOTS, person, placedTown, standing } from './placedTown.forTests';
import type { SerializedPlayer } from './player';
import type { ThingState } from './things';
import { wearOf } from './upkeep';

const [LOT] = LOTS;
const owner = { character: 'human p:1', name: 'Bram' };
const CY = { character: 'human p:3', name: 'Cy' };
const [NEAR, FAR] = [{ x: LOT.x, y: LOT.y }, { x: LOT.x + 2, y: LOT.y }];
/** Between the two, and nearer the first. */
const HERE = { x: LOT.x + 1, y: LOT.y + 1 };

type Case = { kind: string; who?: Partial<SerializedPlayer>; state?: Omit<ThingState, 'id'>; row?: Partial<Placed>; args?: object };
const carrying = (kind: string, count: number) => ({ carrying: { kind, count } });
const belt = (kind: string) => ({ belt: [{ kind, count: 1 }] });
const holds = (...kinds: string[]) => ({ holds: kinds.map((kind) => ({ kind, count: 9 })) });
// The type checker asks for every command that is about one thing within reach.
const CASES: Record<Aimed, Case> = {
  takeDown: { kind: 'workbench' },
  repair: { kind: 'workbench', who: carrying('wood', 5), state: { wear: 60 } },
  put: { kind: 'oven', who: carrying('flour', 3), args: { into: 'oven' } },
  mine: { kind: 'copper rock', who: belt('wooden pickaxe') },
  make: { kind: 'workbench', who: carrying('wood', 5), args: { food: 'wooden axe' } },
  saw: { kind: 'saw bench', who: carrying('wood', 5), args: { food: 'plank' } },
  smelt: { kind: 'furnace', state: holds('copper ore', 'wood'), args: { food: 'copper' } },
  forge: { kind: 'anvil', who: belt('mallet'), state: holds('copper', 'wood'), args: { food: 'nails' } },
  woodwork: { kind: 'workbench', who: belt('mallet'), state: holds('plank'), args: { food: 'chair' } },
  takeUp: { kind: 'chair', row: { area: 'house:1,1' }, args: { piece: 'chair' } },
  mill: { kind: 'millstone', who: carrying('wheat', 5) },
  bake: { kind: 'oven', state: { burnsFor: 1e9, flour: 5, water: 5 }, args: { food: 'bread' } },
  cook: { kind: 'fire pit', who: carrying('raw fish', 2), state: { burnsFor: 1e9 }, args: { food: 'cooked fish' } },
  stock: { kind: 'counter', who: carrying('wood', 5), args: { kind: 'wood', count: 1, price: 2 } },
  unstock: { kind: 'counter' },
  want: { kind: 'counter', who: { coins: 9 }, args: { kind: 'wood', count: 1, price: 2 } },
  unwant: { kind: 'counter' },
  buyWare: { kind: 'counter', who: { coins: 9 }, row: { owner: CY }, args: { kind: 'plank', count: 1, price: 2 } },
  fill: { kind: 'counter', who: carrying('bread', 2), row: { owner: CY }, args: { kind: 'bread', count: 1, price: 1 } },
  fetch: { kind: 'counter' },
};

function twoOf({ kind, who = {}, state, row = {} }: Case) {
  const rows = [NEAR, FAR].map((at): Placed => ({ id: placedId(kind, at.x, at.y), kind, ...at, owner, idleFor: 0, ...row }));
  const t = placedTown([person('p:1', HERE.x - 0.2, HERE.y, who)], { placed: new Map(rows.map((r) => [r.id, r])) });
  const { world, worldMap } = t.game;
  if (kind === 'copper rock') {
    world.placed.clear();
    for (const { id, x, y } of rows) worldMap.things.push({ id, kind, cells: [[x, y]] });
  }
  // In a room, which the map has once its house is there.
  if (kind === 'chair') for (const { id, x, y } of rows) worldMap.things.push({ id, kind, cells: [[x, y]] });
  for (const { id, owner: whose } of rows) {
    if (state) world.things.set(id, { id, ...state });
    if (kind !== 'counter') continue;
    const goods = (what: string) => [{ kind: what, count: 3 }];
    world.counters.set(`${id}|${whose!.character}`, { counter: id, who: whose!, wares: [{ kind: 'plank', price: 1, items: goods('plank') }], orders: [{ kind: 'bread', price: 1, left: 2 }], waiting: goods('wood') });
  }
  return { ...t, near: rows[0].id, far: rows[1].id };
}

/** What a plan is about. */
const about = (plan: any) => plan.reason ?? plan.thing?.id ?? plan.id ?? plan.shelf.counter;

test.each(Object.entries(CASES) as Array<[Aimed, Case]>)('%s is done to the thing that its player was told of', (name, on) => {
  const t = twoOf(on);
  const plan = (at?: string) => about(COMMANDS[name].plan(townOf(t.game, 1000), { playerId: 'p:1', ...on.args, ...(at ? { at } : {}) } as any));
  // One queued by the release before says none, and is for the nearest, as ever.
  expect([plan(), plan(t.near), plan(t.far)]).toEqual([t.near, t.near, t.far]);
  // Another is not taken in its place.
  expect([t.near, t.far]).not.toContain(plan('gone:1,1'));
});

// Older than the commands that are declared, so that the type checker does not ask for it (commands.ts).
test('sleep is in the bed that its player was told of, or not at all; one that says none is for the nearest', () => {
  const lies = (pick: (t: ReturnType<typeof twoOf>) => string | undefined) => {
    const t = twoOf({ kind: 'bed', who: { energy: { value: 15 } } });
    const at = pick(t);
    try {
      t.input('sleep', { playerId: 'p:1', ...(at ? { at } : {}) });
    } catch (e: any) {
      return e.message;
    }
    return Object.entries({ near: t.near, far: t.far }).find(([, id]) => id === t.p('p:1').sleep?.thingId)?.[0];
  };
  expect([lies(() => undefined), lies((t) => t.near), lies((t) => t.far), lies(() => 'bed:1,1')]).toEqual(['near', 'near', 'far', "Can't sleep: none"]);
});

test('someone who walks on past two workbenches of theirs has the one taken down that they were told of, or is told that it was not', () => {
  const [A, B] = [NEAR, FAR].map(({ x, y }) => placedId('workbench', x, y));
  const beside = (x: number) => placedTown([person('p:1', x, LOT.y + 1)], { placed: standing(...[NEAR, FAR].map((at) => ({ kind: 'workbench', ...at, owner }))) });
  const down = (t: ReturnType<typeof beside>) => t.input('takeDown', { playerId: 'p:1', at: A, answered: { character: owner.character } });
  const t = beside(FAR.x - 0.6);
  down(t);
  expect([t.game.world.placed.has(A), t.game.world.placed.has(B)]).toEqual([false, true]);
  const far = beside(FAR.x + 1);
  expect(() => down(far)).toThrow("Can't takeDown: none");
  expect([...far.game.world.placed.keys()]).toEqual([A, B]);
  expect(far.told('p:1')).toEqual([expect.objectContaining({ kind: 'notDone', command: 'takeDown', reason: 'none' })]);
});

test('to mine the rock they were told of first leaves how many they were told as it was', () => {
  const t = twoOf(CASES.mine);
  expect(COMMANDS.mine.plan(townOf(t.game, 1000), { playerId: 'p:1', count: 2, at: t.far })).toMatchObject({ ok: true, count: 2, thing: { id: t.far } });
  expect(wearOf(t.game.world.things, t.far)).toBe(0);
});
