// A hard winter that is announced on the board (town-eno.39): when it comes, what the town will need, what it has, and what a warm
// bed takes. There is none unless a host announces it (`testing:announceWinter`), for the chapter running. It is words and counts
// alone: no rule of the town knows of a winter, and nothing happens on its day but that the board says no more of it.
//
// What the town has is counted as the board is written up, by the engine, which has all of the town at hand: once a town day, and
// never as someone looks, listens or reads.
import { Infer, v } from 'convex/values';
import { buildingOf } from './areas';
import { BUILDS, LEAN_TO } from './builds';
import { DAY_MS, PHASES } from './clock';
import { FIRES, FIRE_PIT, hasFire } from './fires';
import { FOODS, WHOLE_MEAL } from './foods';
import { isBed } from './furniture';
import { NEEDS } from './needs';
import type { Placed } from './placed';
import { RECIPES } from './recipeTable';
import { Shelves, goodsOn } from './shelves';
import { Carrying, GUTTED_FISH, RAW_FISH, WOOD, some, told } from './stacks';
import { CROPS } from './soil';
import type { Stores } from './stores';
import type { ThingState } from './things';
import { WORN_OUT } from './wear';

/** `day`: of the chapter, on which it comes; `people`: how many the town is to see through it; `was`: the day it was first announced for, if it has been moved. */
export const winterValidator = v.object({ day: v.number(), people: v.number(), was: v.optional(v.number()) });
export type Winter = Infer<typeof winterValidator>;

/** A winter announced in place of the one before, if that is still to come. */
export function announced({ day, people }: Omit<Winter, 'was'>, before: Winter | undefined): Winter {
  const was = before && (before.was ?? before.day);
  return { day, people, ...(was !== undefined && was !== day ? { was } : {}) };
}

/** What the town has for it. `food`: in whole meals. */
export const stockValidator = v.object({ food: v.number(), wood: v.number(), warmBeds: v.number() });
export type Stock = Infer<typeof stockValidator>;

/** How many town days it is to last: a trial number. */
export const WINTER_DAYS = 14;

/** The winter, while it is still to come: `today` is the day of the chapter running, if one is. */
export const stillToCome = (winter: Winter | undefined, today: { day: number } | undefined) => (winter && today && today.day < winter.day ? winter : undefined);

// ---------------------------------------------------------------------------
// What it takes
// ---------------------------------------------------------------------------

const NIGHT_MS = PHASES.filter((p) => p.dark).reduce((sum, p) => sum + p.ms, 0);
/** Meals that one who sleeps through the nights eats in a town day. */
const MEALS_A_DAY = (DAY_MS - NIGHT_MS + NIGHT_MS * NEEDS.hunger.asleepRate) / NEEDS.hunger.drainMs;
/** Logs that keep one fire lit through a night. */
const LOGS_A_NIGHT = Math.ceil(NIGHT_MS / FIRES[FIRE_PIT].logMs);
const upToTen = (n: number) => Math.ceil(n / 10) * 10;
/** Logs a day for the one fire at which all warm up by day, twice: a log cannot be taken out again, so each time burns one. */
const LOGS_BY_DAY = 2;
/** What it takes to see so many people through: their meals, a fire by each one's bed every night, and one for all by day. */
export const needed = ({ people }: Winter): Stock => ({
  food: upToTen(people * WINTER_DAYS * MEALS_A_DAY),
  wood: upToTen(WINTER_DAYS * (people * LOGS_A_NIGHT + LOGS_BY_DAY)),
  warmBeds: people,
});

// ---------------------------------------------------------------------------
// What there is
// ---------------------------------------------------------------------------

/** What is no meal yet, and makes one each. */
const MAKES_A_MEAL = ['wheat', 'flour', 'potato', 'pumpkin', RAW_FISH, GUTTED_FISH];
const mealsIn = ({ kind, count }: Pick<Carrying, 'kind' | 'count'>) => (MAKES_A_MEAL.includes(kind) ? count : (count * (FOODS[kind]?.fills ?? 0)) / WHOLE_MEAL);

type Holding = {
  players: Iterable<{ carrying?: Carrying }>;
  stores: Stores;
  kept: ReadonlyMap<string, { items: Carrying[] }>;
  counters: Shelves;
  stacks: ReadonlyMap<string, Pick<Carrying, 'kind' | 'count'>>;
  things: ReadonlyMap<string, ThingState>;
  placed: ReadonlyMap<string, Placed>;
};

/** All the goods there are: in arms, in stores, kept by the town, on counters, on the ground, and in what something is made in or set out on; not the logs of a fire. */
const goodsOf = ({ players, stores, kept, counters, stacks, things }: Holding): Array<Pick<Carrying, 'kind' | 'count'>> => [
  ...[...players].flatMap(({ carrying }) => carrying ?? []),
  ...[...stores.values(), ...kept.values()].flatMap(({ items }) => items),
  ...[...counters.values()].flatMap(goodsOn),
  ...stacks.values(),
  ...[...things.values()].flatMap(({ flour = 0, holds = [] }) => [{ kind: 'flour', count: flour }, ...holds]),
];

/** The beds in a building that has a fire, lit or not; what is worn out is none. */
function warmBeds({ placed, things }: Pick<Holding, 'placed' | 'things'>): number {
  const stands = (p: Placed | undefined) => !!p && !p.site && (things.get(p.id)?.wear ?? 0) < WORN_OUT;
  const heated = new Set([...placed.values()].filter((p) => hasFire(p.kind) && p.area !== undefined && stands(p)).map((p) => buildingOf(p.area)));
  return [...placed.values()].filter((p) => isBed(p.kind) && stands(p) && heated.has(buildingOf(p.area)) && stands(placed.get(buildingOf(p.area)!))).length;
}

export function stockOf(town: Holding): Stock {
  let [food, wood] = [0, 0];
  for (const goods of goodsOf(town)) {
    food += mealsIn(goods);
    if (goods.kind === WOOD) wood += goods.count;
  }
  return { food: Math.floor(food), wood, warmBeds: warmBeds(town) };
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const costs = (takes: Record<string, number>) => Object.entries(takes).map(([kind, count]) => told({ kind, count })).join(', ');

const days = (ms: number) => `${ms / DAY_MS} days`;
/** How long each crop takes: "wheat 7 days, potatoes 4 days". */
const ripening = Object.values(CROPS).map(({ names, ripensMs }) => `${names[names.length - 1]} ${days(ripensMs)}`).join(', ');

/** `asOf`: when what there is was counted, "this morning"; without `stock` it has not been yet. */
export function winterTexts(winter: Winter, stock: Stock | undefined, asOf: string): { text: string; lines: string[] } {
  const need = needed(winter);
  return {
    text: `A hard winter comes on day ${winter.day}, and lasts ${WINTER_DAYS} days. A ${LEAN_TO} will not be warm enough.${winter.was !== undefined ? ` It was first announced for day ${winter.was}.` : ''}`,
    lines: [
      'While it lasts nothing grows and nothing can be sown, the lake is frozen and nobody can fish, and the berry bushes are bare. Ripe crops can still be harvested, and trees felled.',
      'The cold can kill, and so can hunger. Whoever dies in the winter is gone until the next chapter.',
      `The town will need: ${need.food} food, ${need.wood} firewood, a warm bed for each of ${need.warmBeds}. The firewood is for a fire by each bed at night, and one fire for all by day.`,
      ...(stock ? [`The town has, as of ${asOf}: ${stock.food} food, ${stock.wood} firewood, ${stock.warmBeds} warm ${stock.warmBeds === 1 ? 'bed' : 'beds'}.`] : []),
      `A warm bed: a house (${costs(BUILDS.house.takes)}), a bed (${costs(RECIPES.bed.takes)}), a fire.`,
      `From sowing to ripe, while watered: ${ripening}.`,
      `Food counts meals, and wheat, flour, ${some('potato')}, ${some('pumpkin')} and fish as one meal each.`,
    ],
  };
}

/** What the morning's pointer to the board says of it. */
export const winterOnBoard = (day: number) => `It also says what the hard winter that comes on day ${day} will bring, and what the town will need.`;
