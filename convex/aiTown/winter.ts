// A hard winter that is announced on the board (town-eno.39): when it comes, what the town will need, what it has, and what a warm
// bed takes. There is none unless a host announces it (`testing:announceWinter`), for the chapter running. This is what it takes, what
// there is, and the words of it. How cold it is while it lasts is in cold.ts, and what comes and goes with it in winterWork.ts.
//
// What the town has is counted as the board is written up, by the engine, which has all of the town at hand: once a town day, and
// never as someone looks, listens or reads.
import { Infer, v } from 'convex/values';
import { buildingOf } from './areas';
import { BUILDS, LEAN_TO } from './builds';
import { DAY_MS, PHASES } from './clock';
import { Cause, OF, degreesAt } from './cold';
import { FIRES, FIRE_PIT, hasFire } from './fires';
import { FOODS, WHOLE_MEAL } from './foods';
import { isBed } from './furniture';
import { NEEDS } from './needs';
import type { Placed } from './placed';
import { RECIPES } from './recipeTable';
import { Shelves, goodsOn } from './shelves';
import { CABBAGE, Carrying, GUTTED_FISH, RAW_FISH, SALTED_FISH, WOOD, some, told } from './stacks';
import { CROPS } from './soil';
import type { Stores } from './stores';
import type { ThingState } from './things';
import { WORN_OUT } from './wear';

const causeValidator = v.union(v.literal('cold'), v.literal('hunger'), v.literal('both'), v.literal('wasting'), v.literal('scurvy'));
// Who died in it: on which day of the chapter, and of what.
const deadValidator = v.object({ character: v.string(), name: v.string(), day: v.number(), of: causeValidator });
type Dead = Pick<Infer<typeof deadValidator>, 'name' | 'day' | 'of'>;
/**
 * `day`: of the chapter, on which it comes; `people`: how many the town is to see through it; `was`: the day it was first announced for, if it has been moved.
 * `begun`: it has come; `over`: and gone, or was called off (`isCold`, cold.ts).
 */
export const winterValidator = v.object({ day: v.number(), people: v.number(), was: v.optional(v.number()), begun: v.optional(v.boolean()), over: v.optional(v.boolean()), dead: v.optional(v.array(deadValidator)) });
export type Winter = Infer<typeof winterValidator>;

/** A winter announced in place of the one before, if that is not over. Whoever died in that stays dead. */
export function announced({ day, people }: Pick<Winter, 'day' | 'people'>, before: Winter | undefined): Winter {
  const was = before && !before.over ? (before.was ?? before.day) : undefined;
  return { day, people, ...(was !== undefined && was !== day ? { was } : {}), ...(before?.dead ? { dead: before.dead } : {}) };
}

/** Kept with the character of who died in one: until another chapter than this one runs, they can't come back. */
export const goneValidator = v.object({ chapter: v.number(), day: v.number(), of: causeValidator });
export type Gone = Infer<typeof goneValidator>;

/** What the town has for it. `food`: in whole meals. */
export const stockValidator = v.object({ food: v.number(), wood: v.number(), warmBeds: v.number() });
export type Stock = Infer<typeof stockValidator>;

/** How many town days it is to last: a trial number. */
export const WINTER_DAYS = 14;

/** The winter, while it is still to come: `today` is the day of the chapter running, if one is. */
export const stillToCome = (winter: Winter | undefined, today: { day: number } | undefined) => (winter && !winter.over && today && today.day < winter.day ? winter : undefined);
/** Which day of it today is, from 1; undefined: it is not on. */
export function dayOfWinter(winter: Winter | undefined, today: { day: number } | undefined): number | undefined {
  if (!winter || winter.over || !today) return undefined;
  const day = today.day - winter.day + 1;
  return day >= 1 && day <= WINTER_DAYS ? day : undefined;
}

// ---------------------------------------------------------------------------
// What it takes
// ---------------------------------------------------------------------------

const NIGHT_MS = PHASES.filter((p) => p.dark).reduce((sum, p) => sum + p.ms, 0);
/** Meals that one who sleeps through the nights eats in a town day. */
export const MEALS_A_DAY = (DAY_MS - NIGHT_MS + NIGHT_MS * NEEDS.hunger.asleepRate) / NEEDS.hunger.drainMs;
/** Logs that keep one fire lit through a night. */
const LOGS_A_NIGHT = Math.ceil(NIGHT_MS / FIRES[FIRE_PIT].logMs);
const upToTen = (n: number) => Math.ceil(n / 10) * 10;
/** Logs a day for the one fire at which all warm up by day, twice: a log cannot be taken out again, so each time burns one. */
const LOGS_BY_DAY = 2;
/** What it takes to see so many people through: their meals, a fire by each one's bed every night, and one for all by day. */
export const needed = ({ people }: Partial<Winter> & Pick<Winter, 'people'>, days = WINTER_DAYS): Stock => ({
  food: upToTen(people * days * MEALS_A_DAY),
  wood: upToTen(days * (people * LOGS_A_NIGHT + LOGS_BY_DAY)),
  warmBeds: people,
});

/** And from its day `day` on, today with it, for those who have not died; undefined: nobody is left. */
export function neededFrom({ people, dead = [] }: Winter, day: number): Stock | undefined {
  const left = Math.max(0, people - dead.length);
  return left ? needed({ people: left }, WINTER_DAYS - day + 1) : undefined;
}

// ---------------------------------------------------------------------------
// What there is
// ---------------------------------------------------------------------------

/** What is no meal yet, and makes one each. */
export const MAKES_A_MEAL = ['wheat', 'flour', 'potato', 'pumpkin', CABBAGE, RAW_FISH, GUTTED_FISH, SALTED_FISH];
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
const ripening = Object.entries(CROPS).map(([kind, { ripensMs }]) => `${some(kind)} ${days(ripensMs)}`).join(', ');

export const STOPS = 'While it lasts nothing grows and nothing can be sown, the lake is frozen and nobody can fish, and the berry bushes are bare. Ripe crops can still be harvested, and trees felled.';
export const KILLS = 'The cold can kill, and so can hunger. Whoever dies in the winter is gone until the next chapter.';
const hasText = (stock: Stock, asOf: string) => `The town has, as of ${asOf}: ${stock.food} food, ${stock.wood} firewood, ${stock.warmBeds} warm ${stock.warmBeds === 1 ? 'bed' : 'beds'}.`;
const COUNTS = `Food counts meals, and wheat, flour, ${some('potato')}, ${some('pumpkin')}, ${some(CABBAGE)} and fish as one meal each.`;
export const deadText = (dead: Dead[]) => `Died in the winter: ${dead.map(({ name, day, of }) => `${name}, on day ${day}, ${OF[of]}`).join('; ')}.`;

/** While it is on, `day` days into it. */
export function winterOnTexts(winter: Winter, day: number, stock: Stock | undefined, asOf: string): { text: string; lines: string[] } {
  const dead = winter.dead ?? [];
  const need = neededFrom(winter, day);
  return {
    text: `The hard winter: day ${day} of ${WINTER_DAYS}. It ends on the morning of day ${winter.day + WINTER_DAYS}.`,
    lines: [
      STOPS,
      KILLS,
      ...(stock ? [hasText(stock, asOf)] : []),
      ...(need ? [`${need.warmBeds} ${need.warmBeds === 1 ? 'person needs' : 'people need'}, for the days left with today: ${need.food} food, ${need.wood} firewood, a warm bed each.`] : []),
      COUNTS,
      ...(dead.length ? [deadText(dead)] : []),
    ],
  };
}
/** Once it is over: only if someone died in it. */
export const winterOverTexts = ({ dead = [] }: Winter): { text: string; lines: string[] } | undefined => (dead.length ? { text: 'The hard winter is over.', lines: [deadText(dead), 'They are gone until the next chapter.'] } : undefined);

/** `asOf`: when what there is was counted, "this morning"; without `stock` it has not been yet. */
export function winterTexts(winter: Winter, stock: Stock | undefined, asOf: string): { text: string; lines: string[] } {
  const need = needed(winter);
  return {
    text: `A hard winter comes on day ${winter.day}, and lasts ${WINTER_DAYS} days. A ${LEAN_TO} will not be warm enough.${winter.was !== undefined ? ` It was first announced for day ${winter.was}.` : ''}`,
    lines: [
      STOPS,
      KILLS,
      `The town will need: ${need.food} food, ${need.wood} firewood, a warm bed for each of ${need.warmBeds}. The firewood is for a fire by each bed at night, and one fire for all by day.`,
      ...(stock ? [hasText(stock, asOf)] : []),
      `A warm bed: a house (${costs(BUILDS.house.takes)}), a bed (${costs(RECIPES.bed.takes)}), a fire.`,
      `From sowing to ripe, while watered: ${ripening}.`,
      COUNTS,
    ],
  };
}

/** What the morning's pointer to the board says of it. */
export const winterOnBoard = (day: number) => `The notice board says what the hard winter that comes on day ${day} will bring, and what the town will need.`;
/** And while it is on. */
export const winterOnToday = (day: number) => `It is day ${day} of the hard winter, which lasts ${WINTER_DAYS} days. The notice board says what the town has left for it.`;

/** What everyone in the town is told of it as it happens. `where`: "inside Ada's house", "at (4, 12)". */
export type WinterNews =
  | { what: 'came' }
  // `next`: the day for which it is announced again.
  | { what: 'over'; next?: number }
  | { what: 'dying' | 'died'; name: string; where: string; of: Cause };
export function winterNewsText(news: WinterNews): string {
  if (news.what === 'came') {
    const [day, night] = [{ time: 0 }, { time: DAY_MS - 1 }].map((clock) => degreesAt('open', clock, true));
    return `The hard winter has come, and lasts ${WINTER_DAYS} days. Out in the open it is ${day} °C by day and ${night} °C at night. The ground and the lake are frozen, nothing grows, and the berry bushes are bare.`;
  }
  if (news.what === 'over') return `The hard winter ${news.next === undefined ? 'is over' : `has lifted for now, and comes again on day ${news.next}`}. The ground and the lake have thawed, crops grow on, and the bushes have berries again.`;
  const { name, where, of } = news;
  return news.what === 'dying' ? `${name} is dying ${OF[of]}, ${where}.` : `${name} has died ${OF[of]}, ${where}, and is gone until the next chapter.`;
}

/** What someone who died in it is told of themselves, whatever they ask for. */
export const goneText = ({ day, of }: { day: number; of: Cause }) => `You died in the hard winter, on day ${day}, ${OF[of]}. You can come back to the town when the next chapter starts.`;
