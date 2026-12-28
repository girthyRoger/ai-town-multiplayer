// The food that is set out on a table in a house (town-eno.23): anyone in view sees how much of what is there, and whoever is beside
// it eats it as they would eat what lies next to them. What a table holds is in containers.ts, who sits at it in seating.ts, and
// what a meal there does for those who share it in tableMeals.ts.
import { goodsHeld, heldIn, setHeld, thingsInReach } from './containers';
import { FOODS } from './foods';
import { TABLE } from './furniture';
import { listNames } from './names';
import { BREAD, Carrying, Stack, eatFood, foodFor, freshness, told } from './stacks';
import type { ThingDef, ThingState } from './things';

type Eater = Parameters<typeof foodFor>[1] & Parameters<typeof thingsInReach>[1];
type Larder = { stacks: Map<string, Stack>; things: Map<string, ThingState> };
type Found = 'arms' | Pick<Stack, 'id' | 'kind' | 'count'>;

/** The nearest table within reach that has this food on it. */
const tableWith = ({ things: states }: Larder, things: ThingDef[], who: Eater, food: string) => thingsInReach(things, who, (kind) => kind === TABLE).find((t) => heldIn(states, t.id, food) > 0);

/** Where the food is that someone would eat: what they carry, else what lies within reach, else what is on a table there. */
export function foodNear(larder: Larder, things: ThingDef[], who: Eater, food: string = BREAD): Found | undefined {
  const own = foodFor(larder.stacks.values(), who, food);
  if (own) return own;
  const table = tableWith(larder, things, who, food);
  return table && { id: table.id, kind: food, count: heldIn(larder.things, table.id, food) };
}

/** Takes one of it, eaten whole, and says where it was; undefined: there is none any more. */
export function eatOne(larder: Larder, things: ThingDef[], who: Eater, food: string = BREAD): Found | undefined {
  const from = foodNear(larder, things, who, food);
  if (from && !eatFood(larder.stacks, who, food)) {
    const { id, count } = from as Exclude<Found, 'arms'>;
    setHeld(larder.things, id, food, count - 1);
  }
  return from;
}

const KINDS = Object.keys(FOODS);
/** The food on a table, as anyone in view of it sees it, each kind in its place however it came there; of any other thing, none. */
export const tableFood = (states: Map<string, ThingState>, table: Pick<ThingDef, 'id' | 'kind'>): Carrying[] => (table.kind === TABLE ? goodsHeld(states, table).sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)) : []);
/** "On it: 3 bread and 1 stale pumpkin pie."; "There is no food on it." */
export function foodText(states: Map<string, ThingState>, table: Pick<ThingDef, 'id' | 'kind'>): string {
  const food = tableFood(states, table);
  return food.length ? `On it: ${listNames(food.map((f) => told(f, freshness(f) === 'stale' ? 'stale' : undefined)))}.` : 'There is no food on it.';
}
