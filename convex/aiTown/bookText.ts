// What the books say (town-0jt.2, town-p59.9, town-beo.9, town-r1r.6, town-p59.23): one book a trade, which shows the chain of its
// trade from the first step to the last, and where other trades come in, all in one layout (`laidOut`). Each is
// written from the game's own tables as it is read, so that it tells the numbers as they are: a new crop, recipe or
// building is in its book by its row. Nothing here is a number of the game; those that a later lane brings come by way of
// bookNumbers.ts. The shelf they stand on, and buying and reading them, is in books.ts,
// which may not import this: things.ts imports that, and much here comes of things.ts.
//
// Which book has a row is said once, in BOOK_OF (bookOf.ts). A recipe says it itself. The other tables are read by the whole game, and
// what a row of theirs is says already which trade it is of, so they have no field for it.
//
// A book states facts, and tells nobody what to do next. It names no price of the town's stand: whoever is in front of it sees
// them, and they may change. How long a thing takes comes of bookWork.ts.
//
// A book tells what there is to know, and no command: those are for help. It names no building or thing that a new town
// has none of and nobody can build (town-b4k.9), and says of what players build whose it would be: "a mill's millstone".
import { FURNITURE_CONTRACT, HOMES_CONTRACT, SERVER_VERSION, knows } from '../contract';
import { BELT } from './belt';
import { NUMBERS } from './bookNumbers';
import { FIELD, cellsFor, harvest, makingMs, waterings, workIn, workInAll } from './bookWork';
import { BOOK_OF } from './bookOf';
import { TITLES } from './books';
import { TRADE_SPEED } from './practice';
import { PUBLIC_HOUSE } from './publicHouse';
import type { Trade } from './works';
import { isBuild, BUILDS, LEAN_TO, STRAW_BED, WORKBENCH, homeSpotsOf, spotsOf } from './builds';
import { BUYERS } from './buyers';
import { whereText } from './cells';
import { CHOP_MS, YIELD } from './chopping';
import { DAY_MS } from './clock';
import { LACKS } from './body';
import { CURES, CURES_IN, CURING_HOLDS, PICKLING_BARREL, SALTING_BARREL } from './curing';
import { COVERS_MS, NUTRIENTS, carriedBy, nutrientsText } from './nutrients';
import { CONTAINERS, HOLDS_IN_ALL } from './containers';
import { MILL_MS } from './crafting';
import { TILL_ENERGY, TILL_MS } from './farming';
import { REAP_MS, SOW_MS, WATER_MS } from './fieldWork';
import { BUCKET_WATERS } from './tools';
import { BY_FIRE_CELLS, FIREPLACE, FIRES, FIRE_PIT, MAX_LOGS, OVEN, STOVE, burnsLogs } from './fires';
import { CATCH } from './fishing';
import { ANVIL, FITTINGS, FURNACE, MILLSTONE, SAW_BENCH } from './fittings';
import { LADDER } from './foodWear';
import { FURNITURE, LASTS, TABLE, isBetter, isFurniture } from './furniture';
import { FOODS, WHOLE_MEAL } from './foods';
import { isTreat } from './treats';
import { FEELINGS, FIRST_AT, SECOND_AT } from './mood';
import { aThing, capital, listNames } from './names';
import { REPAIR_SHARE, repairOf } from './upkeep';
import { BookId, RECIPES, Recipe } from './recipeTable';
import { SLEEP_SPOTS } from './rest';
import { isShelter } from './shelter';
import { CROPS, FALLOW_LASTS_MS, SOIL_LASTS_MS } from './soil';
import { BAKED_POTATO, BREAD, COOKED_FISH, FISH_STEW, GUTTED_FISH, PUMPKIN_PIE, PICKLED_CABBAGE, PUMPKIN_SOUP, RAW_FISH, SALT, SALTED_FISH, STACK_KINDS, WOOD, isOneThing, knowsStack, some as severalOf, stackLimit, told } from './stacks';
import { CHEST, storeHolds } from './stores';
import { kindName } from './telling';
import { placeBy } from './things';
import { COPPER_ROCK, IRON_ROCK, kindFor } from './toldKinds';
import { Job, TIERS, TOOLS, Tier } from './tools';
import { TREE_REGROW_MS } from './trees';
import { SALVAGE, WORN_OUT } from './wear';
import { MAKES_A_MEAL, MEALS_A_DAY, WINTER_DAYS } from './winter';
import type { SerializedWorldMap } from './worldMap';

/** One part of a book, as `read` tells it. */
export type BookSection = { kind: 'book'; text: string; lines: string[] };
/** Who reads, and where. `contract`: of their CLI, which has its own words for some things; absent: the newest. `map`: the town as it is now. `evenPaced`: mood changes nothing in how fast work goes (`moodSpeedsWork`). `winter`: false while no hard winter was announced, and then no book speaks of one. `nutrition`: false while what people eat does not count, and then none says what comes of going without. */
export type Reading = { contract?: string; map?: Pick<SerializedWorldMap, 'things' | 'places'> | null; evenPaced?: boolean; winter?: boolean; nutrition?: boolean };
const inWinter = ({ winter = true }: Reading, line: string) => (winter ? [line] : []);

/** Of the tools for each job: the book of the trade, which tells of them too, beside the one that tells of all; and what they are used on. */
export const JOBS: Record<Job, { book: BookId; work: string; uses: string }> = {
  felling: { book: 'woodcutting', work: 'Cutting trees', uses: 'trees' },
  tilling: { book: 'farming', work: 'Tilling', uses: 'cells' },
  watering: { book: 'farming', work: 'Watering', uses: 'cells' },
  fishing: { book: 'fishing', work: 'Fishing', uses: 'casts' },
  gutting: { book: 'fishing', work: 'Gutting', uses: 'fish' },
  mining: { book: 'mining', work: 'Mining', uses: 'rocks' },
  hammering: { book: 'tools', work: 'Hammering', uses: 'pieces' },
};

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const section = (text: string, lines: string[]): BookSection[] => (lines.length ? [{ kind: 'book', text, lines }] : []);
const some = (count: number, what: string) => `${count} ${what}${count === 1 ? '' : 's'}`;
/** Game time in words, exactly: "7 town days", "1 minute 30 seconds". */
export function timeText(ms: number): string {
  const days = ms / DAY_MS;
  if (days >= 1 && Number.isInteger(days * 2)) return some(days, 'town day');
  const seconds = Math.round(ms / 1000);
  const [minutes, rest] = [Math.floor(seconds / 60), seconds % 60];
  return [...(minutes ? [some(minutes, 'minute')] : []), ...(rest || !minutes ? [some(rest, 'second')] : [])].join(' ');
}
const usually = ({ evenPaced }: Reading) => `The times here are the usual ones${evenPaced ? ": a trade of one's own makes one quicker at its work" : ': high spirits make you quicker, and low ones slower'}. A town day is ${some(DAY_MS / 60_000, 'minute')}.`;
const percent = (share: number) => `${Math.round(share * 100)}%`;
const goodsText = (takes: Record<string, number>) => listNames(Object.entries(takes).map(([kind, count]) => told({ kind, count })));
/** "a, b or c" */
const anyOf = (names: string[]) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`);

/** Of each food, in a house (stores.ts). */
const HOUSE_KEEPS = 'an armful';

/** What is built or fitted, by the name that players give it; or else its kind. */
const nameOf = (kind: string) => (BUILDS[kind] ?? FITTINGS[kind])?.names[0] ?? kind;
/** The buildings that a kind of thing is part of; none: it stands by itself. */
const homesOf = (fitting: string) => Object.keys(BUILDS).filter((kind) => spotsOf(kind).some((spot) => spot.kind === fitting));
const homeOf = (fitting: string): string | undefined => homesOf(fitting)[0];
/** "a bakery's oven", "a workbench", "a campfire", as whoever reads calls it. */
function placeText({ contract = SERVER_VERSION }: Reading, kind: string, lit = ''): string {
  const home = homeOf(kind);
  const name = `${lit}${kindName(contract, kindFor(contract, kind) ?? kind)}`;
  return home ? `${aThing(home)}'s ${name}` : aThing(name);
}
const readyPlace = (on: Reading, kind: string) => placeText(on, kind, burnsLogs(kind) ? 'lit ' : '');

/** "7 town days in a room and 2 town days out in the town" */
function keepsText(kind: string): string {
  const { keepsMs = Infinity, keepsOutdoorsMs } = STACK_KINDS[kind];
  return keepsMs === keepsOutdoorsMs ? `${timeText(keepsMs)}, in a room or out in the town` : `${timeText(keepsMs)} in a room and ${timeText(keepsOutdoorsMs!)} out in the town`;
}

/** "Carries carbs and fibre." */
const carriesText = (kind: string) => `Carries ${nutrientsText(carriedBy(kind) ?? [])}.`;
/** What salt makes of something in a barrel. */
function cureLine(makes: string): string {
  const { of, at } = CURES[makes];
  return `${capital(makes)}: ${told({ kind: of, count: 1 })} and ${told({ kind: SALT, count: 1 })} for each, in ${aThing(at)}, ready after ${timeText(CURES_IN)}. One holds ${CURING_HOLDS} of a kind.`;
}

/** How many of a trade's goods the arms carry: of all but tools and furniture, which go one by one. */
function armsLine(book: BookId): string[] {
  const goods = Object.keys(STACK_KINDS).filter((kind) => !isTreat(kind) && BOOK_OF.goods(kind) === book && !isOneThing(kind));
  if (!goods.length) return [];
  return [`Your arms carry one kind of goods at a time: at most ${anyOf(goods.map((kind) => told({ kind, count: stackLimit(kind) })))}.`];
}
/** The least to take for a trade's goods: what the town pays. How much, one sees in front of its stand. */
const standPays = (book: BookId, but = '') =>
  Object.entries(BUYERS).flatMap(([buyer, { buys }]) => {
    const mine = Object.keys(buys).filter((kind) => BOOK_OF.goods(kind) === book);
    return mine.length
      ? [`The least to take: what the town's ${buyer} pays. It buys ${listNames(mine.map(severalOf))}${mine.some((kind) => STACK_KINDS[kind].keepsMs) ? ', and nothing stale' : ''}${but}. In front of it you see its prices, and how many it still takes today.`]
      : [];
  });

const toolsFor = (job: Job) => Object.entries(TOOLS).filter(([, tool]) => tool.job === job);
const lastsOf = (kind: string) => WORN_OUT / TOOLS[kind].wears;
/** How long each tool of a job lasts. What it does is told of the tool itself (toolWords.ts). */
function toolLine(job: Job): string {
  const { work, uses } = JOBS[job];
  return `${work}: ${toolsFor(job).map(([kind, { wears }]) => `${aThing(kind)} lasts ${WORN_OUT / wears} ${uses}`).join('; ')}.`;
}

/** "1 flour and 1 water"; with what does as well: "1 copper ore (or copper scrap) and 1 wood" */
const takesText = ({ takes, accepts = {} }: Recipe) =>
  listNames(Object.entries(takes).map(([kind, count]) => `${told({ kind, count })}${accepts[kind] ? ` (or ${anyOf(accepts[kind])})` : ''}`));
const recipesOf = (book: BookId) => Object.entries(RECIPES).filter(([, recipe]) => recipe.book === book);
/** What is made of the same in the same time, together: "Wooden axe, wooden hoe or mallet, at a workbench: 2 wood out of your arms, 1 minute." The times are with the slowest tool that does it. */
function madeLines(on: Reading, recipes: Array<[string, Recipe]>, more: (makes: string) => string = () => ''): string[] {
  const alike = new Map<string, string[]>();
  for (const [makes, recipe] of recipes) {
    const what = `${recipe.at ? `, at ${readyPlace(on, recipe.at)}` : ''}: ${takesText(recipe)}${recipe.from === 'arms' ? ' out of your arms' : ''}, ${timeText(makingMs(makes))}.${more(makes)}`;
    alike.set(what, [...(alike.get(what) ?? []), recipe.gives ? told({ kind: makes, count: recipe.gives }) : makes]);
  }
  return [...alike].map(([what, made]) => `${capital(anyOf(made))}${what}`);
}

// ---------------------------------------------------------------------------
// With other trades
// ---------------------------------------------------------------------------

/** The names of the parts that every book has, in this order. */
export const LAYOUT = { way: 'The way up', takes: 'What each thing takes', others: 'What other trades bring', wants: 'Who wants it', work: 'How the work is done', charge: 'What to charge', upkeep: 'Upkeep' } as const;
const laidOut = (parts: Record<keyof typeof LAYOUT, string[]>) => (Object.keys(LAYOUT) as Array<keyof typeof LAYOUT>).flatMap((part) => section(LAYOUT[part], parts[part]));

/** Game time as one says it of work that differs from time to time: "34 seconds", "2 and a half minutes", "1 hour 15 minutes". */
export function aboutText(ms: number): string {
  const seconds = ms / 1000;
  if (seconds < 60) return some(Math.round(seconds), 'second');
  if (seconds < 120) return timeText(Math.round(seconds / 5) * 5_000);
  if (seconds < 165) return seconds < 135 ? '2 minutes' : '2 and a half minutes';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return some(minutes, 'minute');
  const [hours, rest] = [Math.floor(minutes / 60), Math.round((minutes % 60) / 5) * 5];
  return rest === 60 ? some(hours + 1, 'hour') : `${some(hours, 'hour')}${rest ? ` ${rest} minutes` : ''}`;
}
/** By how much someone of the trade has to be quicker for a book to say that a thing is quickest from them. */
const WORTH_IT = 30_000;
const amount = (kind: string, count: number) => (count === 1 ? aThing(kind) : told({ kind, count }));
/** In a chapter in which people have trades (practice.ts), what is so because of them. */
const withTrades = ({ evenPaced }: Reading, said: string) => (evenPaced ? said : '');
/** "30 planks are about 25 minutes of your own work, and a sawmill to do it in. A woodcutter takes about 17 minutes, so they are quickest from one." */
function partnerLine(on: Reading, kind: string, count: number, trade: Trade): string {
  const [own, theirs] = [workIn(kind), workIn(kind, [trade])].map((ms) => ms * count);
  const [are, they] = count === 1 ? ['is', 'it is'] : ['are', 'they are'];
  const home = homeOf(RECIPES[kind]?.at ?? '');
  return `${capital(amount(kind, count))} ${are} about ${aboutText(own)} of your own work${home ? `, and ${aThing(nameOf(home))} to do it in` : ''}.${withTrades(on, ` ${capital(aThing(trade))} takes about ${aboutText(theirs)}${own - theirs >= WORTH_IT ? `, so ${they} quickest from one` : ''}.`)}`;
}
/** Where a tool of wood comes from: too little work for a partner to save much. */
const woodenLine = (kind: string) => `${capital(aThing(kind))} is made at a ${WORKBENCH}, about ${aboutText(workIn(kind))} with the cutting of its wood. "${TITLES.tools}" tells what of.`;
const raisingMs = (kind: string) => { const raising = NUMBERS.raising?.(); return raising ? raising.piecesOf(kind) * raising.pieceMs : 0; };
/** What the workplaces of a trade are built of: told here too, so that who needs one knows what to ask for. */
function workplaceLines(on: Reading, kinds: string[]): string[] {
  const alike = new Map<string, string[]>();
  for (const kind of kinds) {
    const what = `${goodsText(BUILDS[kind].takes)}, and ${timeText(raisingMs(kind))} with a mallet.${withTrades(on, ` The raising takes a builder about ${aboutText(raisingMs(kind) / TRADE_SPEED)}, so it is quickest with one.`)}`;
    alike.set(what, [...(alike.get(what) ?? []), aThing(nameOf(kind))]);
  }
  return [...alike].map(([what, names]) => `${capital(listNames(names))} ${names.length > 1 ? 'each take' : 'takes'} ${what}`);
}
const twoThirds = Math.abs(1 / TRADE_SPEED - 2 / 3) < 0.001 ? 'two thirds' : `${Math.round(100 / TRADE_SPEED)}%`;
/** That nobody has to have a partner, and what one is good for. */
const aloneLine = (on: Reading, more = '') =>
  on.evenPaced ? `Nobody needs a partner, but it is quickest with one: a trade's own work takes ${twoThirds} of the time, and nobody has two trades at once.${more} The notice board says who has which.` : 'Nobody needs a partner, but two can work at once.';
const IN_BETWEEN = ' Any price in between leaves both better off.';
/** What a buyer would spend on it themselves: "about 25 minutes for anyone, and 17 minutes for a woodcutter" */
const forAnyone = (on: Reading, kind: string, count: number, trade: Trade) =>
  `about ${aboutText(workIn(kind) * count)} for anyone${withTrades(on, `, and ${aboutText(workIn(kind, [trade]) * count)} for ${aThing(trade)}`)}`;
/** Of a full load of the arms. */
const armfuls = (goods: string) => `Bulk and regular orders: arms carry ${goods}, so a full armful or a standing order saves walks and is a sure sale. It can go for less each.`;
const armful = (kind: string) => told({ kind, count: stackLimit(kind) });
/** What mends equipment: "10 wood", or by kind where they differ. */
function wearLine(who: string, kinds: string[]): string[] {
  const upkeep = NUMBERS.upkeep?.();
  if (!upkeep) return [];
  const mends = kinds.map((kind) => goodsText(upkeep.repairs[kind]));
  return [`${who} Worn out, ${kinds.length > 1 ? 'one' : 'it'} is of no use until repaired, which takes ${new Set(mends).size === 1 ? mends[0] : listNames(kinds.map((kind, i) => `${mends[i]} for the ${kind}`))}, and less for what is less worn.`];
}
const makeWear = () => `${NUMBERS.upkeep?.().wears.make}%`;
/** Who may work in the buildings of a trade. */
const WHO_WORKS = 'by its owner, or by who pays what the owner asks';

/** "2 beds, 1 table and 4 chairs": of these places, those that furniture goes to, and not what comes with the building. */
const isPlace = (kind: string) => Object.values(FURNITURE).some(({ goes }) => goes === kind);
function placesText(spots: Array<{ kind: string }>): string {
  const places = spots.map(({ kind }) => kind).filter(isPlace);
  return listNames([...new Set(places)].map((kind) => some(places.filter((other) => other === kind).length, kind)));
}
/** "1 bed, 1 chest and 2 chairs": the places of the home above a workshop, of those that a house has more of. */
const fewerThanInAHouse = (kind: string) => {
  const count = (home: string, place: string) => homeSpotsOf(home).filter((spot) => spot.kind === place).length;
  return placesText(homeSpotsOf(kind).filter((spot) => count(kind, spot.kind) < count('house', spot.kind)));
};
/** What something is built of, how large it is, and what is in it. */
function buildLine(kind: string): string {
  const { size: [w, h], takes, tool } = BUILDS[kind];
  const raising = NUMBERS.raising?.();
  const pieces = raising?.piecesOf(kind);
  const comes = spotsOf(kind).filter((spot) => !isPlace(spot.kind)).map((spot) => aThing(spot.kind));
  const places = placesText(spotsOf(kind));
  return `${capital(aThing(nameOf(kind)))}: ${goodsText(takes)}, with ${tool ? `a ${tool}` : 'bare hands'}${pieces ? `, ${timeText(pieces * raising!.pieceMs)}` : ''}. On ${w * h === 1 ? 'one cell' : `${w} by ${h} cells`}${comes.length ? `, with ${listNames(comes)}` : ''}${places ? `, and places for ${places}` : ''}.`;
}
/** What comes back of the materials of what is taken down. */
const salvaged = (takes: Record<string, number>) => goodsText(Object.fromEntries(Object.entries(takes).map(([kind, count]) => [kind, Math.floor(count * SALVAGE)])));
/** How what players build wears, and what becomes of it unused: of what is in this book. */
function upkeepLines(book: BookId): string[] {
  const upkeep = NUMBERS.upkeep?.();
  if (!upkeep) return [];
  const { repairs, wears, unusedMs } = upkeep;
  /** Those in this book, by what is said of them: all of which the same is said, together. */
  const here = <T>(rows: Record<string, T>, say: (row: T) => string): Array<[said: string, kinds: string]> => {
    const alike = new Map<string, string[]>();
    for (const [kind, row] of Object.entries(rows)) if (BOOK_OF.builds(kind) === book) alike.set(say(row), [...(alike.get(say(row)) ?? []), aThing(nameOf(kind))]);
    return [...alike].map(([said, kinds]) => [said, anyOf(kinds)]);
  };
  // Rough shelter's is told for nothing, as all of it is (town-4rn.22).
  const unused = here(Object.fromEntries(Object.entries(unusedMs).filter(([kind]) => !isShelter(kind))), timeText);
  // Of the buildings it is the same share, which says it in fewer words than what each takes.
  const isShare = ([kind, takes]: [string, Record<string, number>]) => book === 'building' && isBuild(kind) && goodsText(takes) === goodsText(repairOf(kind)?.takes ?? {});
  const others = Object.fromEntries(Object.entries(repairs).filter((row) => !isShare(row)));
  const takes = [...(Object.entries(repairs).some(isShare) ? [`${share()} it was built of, rounded up, for a building or furniture`] : []), ...here(others, goodsText).map(([takes, kinds]) => `${takes} for ${kinds}`)];
  return [
    `What things are made at wears by ${wears.make}% with each${book === 'building' ? `, and a building by ${wears.day}% each town day it is used` : ''}. Worn out, it is of no use until repaired.`,
    `To mend what is worn out takes ${takes.join(', ')}, and less for what is less worn.`,
    `Unused for ${unused.map(([time, kinds]) => `${time}${unused.length > 1 ? ` (${kinds})` : ''}`).join(' or ')}, it is anyone's to take down. Used is: worked at, dealt at, goods put in or taken out, or its owner or a guest who paid is there.`,
  ];
}

// ---------------------------------------------------------------------------
// The books
// ---------------------------------------------------------------------------

function fishing(on: Reading): BookSection[] {
  const { mean, deviation, least, most } = CATCH;
  const fire = readyPlace(on, RECIPES[COOKED_FISH].at!);
  return laidOut({
    way: [
      'Bare hands: raw fish.',
      'A rod on the belt, which takes less time over each.',
      'A knife: gutted fish, which keep longer.',
      `${capital(fire)}: cooked fish, which fill you up and which the town's stand buys.`,
      `Salt and ${aThing(SALTING_BARREL)}: salted fish, which never spoil, cook as raw fish do, and can't be eaten uncooked.`,
      `How long a fish keeps: ${[RAW_FISH, GUTTED_FISH, COOKED_FISH].map((kind) => `${kind}, ${keepsText(kind)}`).join('; ')}.`,
    ],
    takes: [
      `Raw fish: a bite usually takes ${timeText(mean)}. Two in three come between ${timeText(mean - deviation)} and ${timeText(mean + deviation)}, none before ${timeText(least)} and none after ${timeText(most)}.`,
      ...recipesOf('fishing').map(([makes, recipe]) => `${capital(makes)}: ${takesText(recipe)} out of your arms, wherever you stand, ${timeText(makingMs(makes))} with a copper knife. It is done for the keeping; but for salting, no fish has to be gutted.`),
      cureLine(SALTED_FISH),
      `Fish of every kind carries ${nutrientsText(carriedBy(RAW_FISH)!)}.`,
      woodenLine('wooden rod'),
      partnerLine(on, 'copper knife', 1, 'smith'),
    ],
    others: ['A smith: the knife. A woodcutter: wood for a fire. The visiting merchant: salt.', aloneLine(on)],
    wants: [`A cook makes cooked fish of it, and fish stew. A baker makes fish tacos of cooked fish.`],
    work: [
      'Patience is most of it. Stand at a fishing spot with nothing in your arms but raw fish, and fish. A spot is for one at a time, and the water never runs out.',
      ...inWinter(on, 'In a hard winter the lake freezes, and nobody can fish.'),
      'A cast is a fish caught, or a try that ends with none.',
      ...armsLine('fishing'),
      `Cooked, a fish is a meal: "${TITLES.cooking}" tells how, at ${fire}.`,
    ],
    charge: [
      `What it cost you: your time at the water, ${forAnyone(on, RAW_FISH, 1, 'fisher')}, and the wear on your rod, which lasts ${lastsOf('wooden rod')} casts.`,
      "The least to take: for cooked fish, what the town's stand pays. In front of it you see its price, and how many it still takes today. It buys no raw or gutted fish.",
      `The most a buyer would pay: what the fish would cost them to catch.${withTrades(on, " Any price between a fisher's time and theirs leaves both better off.")}`,
      armfuls(armful(RAW_FISH)),
      'Raw or finished: gutted fish keep longer and cooked fish are a meal, so each step sells for more than what went into it.',
    ],
    upkeep: [toolLine('fishing'), toolLine('gutting'), usually(on)],
  });
}

/** How many a cell gives, by how many cells of its field touch it: those that give as many are told together. */
function yieldText(yields: (touching: number) => number): string {
  const byCount = new Map<number, number[]>();
  for (const touching of [0, 1, 2, 3, 4]) byCount.set(yields(touching), [...(byCount.get(yields(touching)) ?? []), touching]);
  if (byCount.size === 1) return `A cell gives ${yields(0)}, whatever is beside it.`;
  return `Count which of the 4 cells beside one are of the same field: ${[...byCount].map(([count, touching]) => `with ${anyOf(touching.map(String))} it gives ${count}`).join(', ')}.`;
}
/** "bean", of beans. */
const oneOf = (kind: string) => told({ kind, count: 1 }).slice(2);
/** "10 cells of wheat, 11 of potatoes or 5 of pumpkins" */
/** Those of which each makes a meal; beans are only a part of one. */
const FILLING = Object.keys(CROPS).filter((kind) => MAKES_A_MEAL.includes(kind));
const cellsText = (need: 'always' | 'winter') => anyOf(FILLING.map((kind, i) => `${cellsFor(kind)[need]} ${i ? '' : 'cells '}of ${severalOf(kind)}`));
const farming = (on: Reading): BookSection[] => {
  const straw = BUILDS[STRAW_BED].takes.wheat;
  return laidOut({
    way: [
      ...Object.entries(CROPS).sort(([a], [b]) => waterings(a) - waterings(b)).map(([kind, { ripensMs }]) => `${capital(severalOf(kind))}: ${some(waterings(kind), 'watering')}, ripe after ${timeText(ripensMs)}.`),
      ...(Object.keys(CROPS).some((kind) => STACK_KINDS[kind].keepsMs) ? [] : ['Raw crops never spoil, in a room or out in the town.']),
      'A hoe and a watering can on the belt take less time over each cell.',
    ],
    takes: [
      `The work in one, all in: ${listNames(Object.keys(CROPS).map((kind) => `${aThing(oneOf(kind))} about ${aboutText(workIn(kind))}`))}, in a field of ${FIELD} by ${FIELD}. That is sowing, watering and harvesting with bare hands; tilling and fetching the water come on top.`,
      `Wheat gives more in a block than in a row: ${FIELD ** 2} cells of ${FIELD} by ${FIELD} give ${harvest('wheat')}, and ${FIELD ** 2} cells in one row give ${harvest('wheat', FIELD ** 2, 1)}.`,
      `Whoever sleeps through the nights eats about ${Math.round(MEALS_A_DAY * 10) / 10} meals a town day, and one ${anyOf(FILLING)} makes one meal, once it is cooked, baked or pickled. To feed one person all the time takes about ${cellsText('always')}, watered in time and sown again at each harvest.`,
      ...inWinter(on, `To feed one person through a hard winter of ${WINTER_DAYS} town days takes about ${cellsText('winter')}, harvested once and kept.`),
      ...Object.entries(CROPS).map(
        ([kind, { ripensMs, waterLastsMs, withersMs, yields }]) =>
          `${capital(kind)} ${oneOf(kind) === kind ? 'is' : 'are'} ripe after ${timeText(ripensMs)} of being watered. A watering lasts ${timeText(waterLastsMs)}, and after ${timeText(withersMs)} without water it withers. ${yieldText(yields)}`,
      ),
      `What they carry: ${Object.keys(CROPS).map((kind) => `${severalOf(kind)}, ${nutrientsText(carriedBy(kind) ?? [])}`).join('; ')}.`,
      `A cell takes ${timeText(TILL_MS)} to till, and ${TILL_ENERGY}% of your energy; ${timeText(SOW_MS)} to sow, and the seed costs nothing; ${timeText(WATER_MS)} to water; and ${timeText(REAP_MS)} to harvest.`,
      woodenLine('wooden hoe'),
      `${partnerLine(on, 'copper watering can', 1, 'smith')} There is none of wood.`,
    ],
    others: ['A smith: the watering can. Anyone at all: a hand with the watering, which is nearly all the work of a field.', aloneLine(on)],
    wants: [
      `A cook makes food of potatoes, pumpkins, beans and cabbages. A baker needs 1 wheat for each flour, and ${told({ kind: 'pumpkin', count: RECIPES[PUMPKIN_PIE].takes.pumpkin })} for each pie.`,
      `${capital(aThing(STRAW_BED))} takes ${straw} wheat${isToldOfFurniture(on) ? `, and a cushioned chair ${RECIPES['cushioned chair'].takes.wheat}` : ''}.`,
    ],
    work: [
      'Water makes a field. A crop grows only while it is watered: newly sown it waits for its first watering, and when a watering runs out it stands still. A ripe one needs none.',
      ...inWinter(on, 'In a hard winter crops stop growing, watered or not.'),
      'Only plain grass out in the town can be tilled.',
      'A whole box can be tilled in one go, and the rest is done a field at a time. What you till is yours to sow and harvest, and anyone may water it. A strip of grass one cell wide stays between one owner\'s field and another\'s.',
      `Soil never planted is grass again after ${timeText(SOIL_LASTS_MS)}, and soil that has given a crop ${timeText(FALLOW_LASTS_MS)} after the harvest.`,
      `Buckets are filled at open water. One waters ${some(BUCKET_WATERS, 'cell')} by hand, and more with a watering can on your belt.`,
      ...armsLine('farming'),
    ],
    charge: [
      `What it cost you: your time, nearly all of it watering, and the wear on a hoe, which lasts ${lastsOf('wooden hoe')} cells, and on a watering can, which lasts ${lastsOf('copper watering can')}.`,
      ...standPays('farming'),
      `The most a buyer would pay: what it would cost them to grow. A wheat is ${forAnyone(on, 'wheat', 1, 'farmer')}; a pumpkin is ${forAnyone(on, 'pumpkin', 1, 'farmer')}.${withTrades(on, IN_BETWEEN)}`,
      armfuls(anyOf(Object.keys(CROPS).map(armful))),
      'Raw or finished: flour sells for more than wheat, and a cooked potato for more than a raw one.',
    ],
    upkeep: [toolLine('tilling'), toolLine('watering'), usually(on)],
  });
};

function woodcutting(on: Reading): BookSection[] {
  const planks = 30;
  return laidOut({
    way: ['Bare hands: wood.', 'An axe on the belt, which takes less time over each tree.', 'A sawmill: planks.'],
    takes: [
      `It begins with a tree. Cutting one down takes ${timeText(CHOP_MS)}, and leaves ${YIELD.least} to ${YIELD.most} wood where it stood, for anyone.`,
      ...madeLines(on, recipesOf('woodcutting')),
      `All in, a wood is about ${aboutText(workIn(WOOD))} of work, and a plank about ${aboutText(workIn('plank'))}.`,
      ...workplaceLines(on, ['sawmill']),
      partnerLine(on, 'copper blade', 1, 'smith'),
      woodenLine('wooden axe'),
    ],
    others: ['A smith: the copper blade. A builder: the raising of the sawmill.', `A sawmill is worked ${WHO_WORKS}.`, aloneLine(on)],
    wants: [
      `Wood: a builder needs ${BUILDS.smithy.takes.wood} for a smithy, a smith ${RECIPES.copper.takes.wood} for each bar of metal, and every fire burns it. A workbench takes ${BUILDS[WORKBENCH].takes.wood}, and a wooden tool ${RECIPES['wooden axe'].takes.wood}.`,
      `Planks: a builder needs ${BUILDS.house.takes.plank} for a house, ${BUILDS.mill.takes.plank} for a mill and ${BUILDS.bakery.takes.plank} for a bakery.${isToldOfFurniture(on) ? ' Most furniture is made of them.' : ''}`,
    ],
    work: [
      `The tree is back after ${timeText(TREE_REGROW_MS)}. It does not grow back while something is built on its ground or in the gap round it, and takes its full time once that is gone.`,
      ...inWinter(on, 'In a hard winter trees can still be cut down, and every fire needs wood.'),
      `Where a sawmill may stand is told in "${TITLES.building}".`,
      ...armsLine('woodcutting'),
    ],
    charge: [
      `What it cost you: your time, the wear on your axe, which lasts ${lastsOf('wooden axe')} trees, and for planks the wear on the saw bench or what its owner asks.`,
      ...standPays('woodcutting', ', and no planks'),
      `The most a buyer would pay: what it would cost them to make. ${planks} planks are ${forAnyone(on, 'plank', planks, 'woodcutter')}.${withTrades(on, IN_BETWEEN)} A buyer with no sawmill would have to build one, or pay to use one.`,
      armfuls(`${armful(WOOD)} or ${armful('plank')}`),
      'Raw or finished: a plank has the wood and the sawing in it, so it sells for more than a wood.',
    ],
    upkeep: [toolLine('felling'), ...wearLine(`The saw bench wears by ${makeWear()} with each plank.`, [SAW_BENCH]), usually(on)],
  });
}

/** What eating one does, and how long it keeps. */
function foodText(kind: string, keeps = true): string {
  const { fills, many, feeling } = FOODS[kind];
  const [it, fill, lift, leave, keep] = many ? ['They', 'fill', 'lift', 'leave', 'keep'] : ['It', 'fills', 'lifts', 'leaves', 'keeps'];
  const def = feeling && FEELINGS[feeling];
  const lifts = def ? `${lift} your spirits by ${def.strength} for ${timeText(def.lastsMs)}` : `${leave} no feeling`;
  return `${it} ${fill} ${fills >= WHOLE_MEAL ? 'you up' : `you ${percent(fills / WHOLE_MEAL)} of the way`}${keeps ? `, ${lifts}, and ${keep} ${keepsText(kind)}` : ` and ${lifts}`}. ${carriesText(kind)}`;
}
/** A house's fire is told of to a CLI that knows of houses (town-mzt.2). */
const isTold = ({ contract = SERVER_VERSION }: Reading, fire: string) => !FIRES[fire].as || knows(contract, HOMES_CONTRACT);
/** How long a log burns in it, and what it holds. */
function fireLine(on: Reading, kind: string): string {
  const [goods] = Object.entries(CONTAINERS[kind] ?? {}).filter(([what]) => what !== WOOD);
  return `${capital(placeText(on, kind))} burns a log in ${timeText(FIRES[kind].logMs)}, and holds up to ${MAX_LOGS} logs${goods ? ` and ${goods[1]} of each thing that food is made of there` : ''}.`;
}
/** Food, by what it is made at: "A lit campfire: cooked fish and baked potatoes." */
function foodByPlace(on: Reading, book: BookId): string[] {
  const recipes = recipesOf(book);
  const places = [...new Set(recipes.map(([, { at }]) => at!))].sort((a, b) => Number(!!homeOf(a)) - Number(!!homeOf(b)));
  return places.map((place) => `${capital(readyPlace(on, place))}: ${listNames(recipes.filter(([, { at }]) => at === place).map(([makes]) => severalOf(makes)))}.`);
}
const fireLines = (on: Reading, book: BookId) => [...new Set(Object.keys(FIRES).filter((kind) => BOOK_OF.fires(kind) === book && isTold(on, kind)).map((kind) => fireLine(on, kind)))];
/** How many of a kind are made while a log burns. */
const perLog = (makes: string) => Math.floor(FIRES[RECIPES[makes].at!].logMs / RECIPES[makes].ms);

function cooking(on: Reading): BookSection[] {
  const made = recipesOf('cooking');
  const found = Object.keys(FOODS).filter((kind) => !RECIPES[kind] && !isTreat(kind));
  return laidOut({
    way: [
      ...foodByPlace(on, 'cooking'),
      ...(isTold(on, FIREPLACE) ? [`There is a ${STOVE} in ${PUBLIC_HOUSE}.`] : []),
      `Each fills you up, and lifts your spirits: ${listNames(made.map(([makes]) => `${FOODS[makes].one} by ${FEELINGS[FOODS[makes].feeling!].strength}`))}.`,
      `How long food keeps, in a room and out in the town: ${[...made.map(([makes]) => makes), ...found.filter((kind) => STACK_KINDS[kind].keepsMs)].map((kind) => `${kind}, ${timeText(STACK_KINDS[kind].keepsMs!)} and ${timeText(STACK_KINDS[kind].keepsOutdoorsMs!)}`).join('; ')}. Raw crops, salt and ${PICKLED_CABBAGE} never spoil.`,
      ...inWinter(on, 'In a hard winter the berry bushes are bare.'),
    ],
    takes: [
      ...madeLines(on, made, (makes) => ` ${foodText(makes, false)}`),
      ...found.map((kind) => `${capital(kind)}: ${foodText(kind, false).replace(/^\w+ /, '')}`),
      cureLine(PICKLED_CABBAGE),
      partnerLine(on, 'pumpkin', 1, 'farmer'),
      partnerLine(on, 'potato', 1, 'farmer'),
      partnerLine(on, RAW_FISH, 1, 'fisher'),
      `A wood is about ${aboutText(workIn(WOOD))} of work, and burns for as long as ${perLog(BAKED_POTATO)} potatoes take to bake.`,
    ],
    others: ['A farmer: potatoes, pumpkins, beans and cabbages. A fisher: fish. A woodcutter: wood. The visiting merchant: salt.', aloneLine(on)],
    wants: ['Everyone eats. A baker makes fish tacos of cooked fish.'],
    work: [
      'Put wood in and it is lit. Then put in what the food is made of, unless it is cooked out of your arms.',
      ...fireLines(on, 'cooking'),
      ...(on.nutrition === false ? [] : [`Food carries ${nutrientsText(NUTRIENTS)}, and a meal covers what it carries for ${timeText(COVERS_MS)}. What comes of going without: ${NUTRIENTS.map((n) => `no ${n}, ${LACKS[n] === 'bad stomach' ? aThing(LACKS[n]) : LACKS[n]}`).join('; ')}. It goes again with eating what was lacking.`]),
      `The feelings of different foods add up. Used to little, you are content once all you feel together has lifted you to ${FIRST_AT}, and happy at ${SECOND_AT}; used to better, it takes more. Your mood follows what you feel slowly, over a day or two.`,
      `The same food again lifts you less: the first gives all it can, and the next ones ${listNames(LADDER.slice(1).map((share) => (share ? percent(share) : 'nothing')))}. Eaten while its feeling lasts it adds nothing, and counts all the same. Each town day without it takes it one step back.`,
      ...(isToldOfFurniture(on)
        ? [
            `A table in a house holds ${HOLDS_IN_ALL[TABLE]} pieces of food in all (town put table), and anyone there may sit, eat and take of it. Food keeps on it as it does on the floor of a room.`,
            'A meal shared with someone lifts you, and one shared at a table lifts you twice as much if you sit there.',
          ]
        : []),
      ...armsLine('cooking'),
    ],
    charge: [
      'What it cost you: what the food is made of, the wood for the fire, and your time at it.',
      ...standPays('cooking'),
      `The most a buyer would pay: what the meal would cost them, from the field or the water. For anyone, a baked potato is about ${aboutText(workIn(BAKED_POTATO))}, a fish stew about ${aboutText(workIn(FISH_STEW))} and a pumpkin soup about ${aboutText(workIn(PUMPKIN_SOUP))}.`,
      'Bulk and regular orders: one fire cooks many meals, so a big batch burns less wood for each. A standing order is a sure sale before the food goes stale. Both can go for less each.',
      'Raw or finished: a meal sells for more than what went into it, and one that lifts the spirits more for more than one that lifts them less.',
    ],
    upkeep: [...(isTold(on, FIREPLACE) ? wearLine(`The ${STOVE} wears by ${makeWear()} with each thing made on it.`, [STOVE]) : []), usually(on)],
  });
}

function baking(on: Reading): BookSection[] {
  const { mill } = BUILDS;
  const helped = workIn(COOKED_FISH, ['fisher', 'cook']);
  const alone = (kind: string) => workInAll(BUILDS[kind].takes) + raisingMs(kind);
  return laidOut({
    way: [
      `Wheat and ${placeText(on, MILLSTONE)}: flour.`,
      ...foodByPlace(on, 'baking'),
      `Flour and water: bread. With a berry as well: a blueberry muffin. With a cooked fish: fish tacos. With a pumpkin: pumpkin pie.${lifts(PUMPKIN_PIE) > Math.max(...Object.keys(FOODS).filter((kind) => kind !== PUMPKIN_PIE && !isTreat(kind)).map(lifts)) ? ' Nothing else that is cooked or baked lifts your spirits as much as the pie.' : ''}`,
    ],
    takes: [
      `Flour is ground from wheat, one for one, out of your arms at ${placeText(on, MILLSTONE)}: ${timeText(MILL_MS)} each. Whoever has no mill pays the miller for the use of it, or sells them the wheat.`,
      ...madeLines(on, recipesOf('baking'), (makes) => ` ${foodText(makes)}`),
      partnerLine(on, 'wheat', 1, 'farmer'),
      partnerLine(on, 'pumpkin', 1, 'farmer'),
      `A cooked fish is about ${aboutText(workIn(COOKED_FISH))} of your own work${withTrades(on, `, and about ${aboutText(helped)} when a fisher catches it and a cook cooks it, so it is quickest from them`)}.`,
      ...workplaceLines(on, ['mill', 'bakery']),
      partnerLine(on, 'plank', mill.takes.plank, 'woodcutter'),
      partnerLine(on, 'nails', mill.takes.nails, 'smith'),
    ],
    others: [
      'A farmer: wheat and pumpkins. A fisher and a cook: cooked fish. A woodcutter: planks, and wood for the oven. A smith: nails. A builder: the raising.',
      'A mill and a bakery are each worked by their owner, or by who pays what the owner asks.',
      aloneLine(on),
    ],
    wants: ['Everyone eats.'],
    work: [
      'Put wood in and it is lit. Then put in what the food is made of.',
      ...fireLines(on, 'baking'),
      `One log burns for as long as ${perLog(BREAD)} breads take to bake.`,
      `Where a mill and a bakery may stand is told in "${TITLES.building}".`,
      ...armsLine('baking'),
    ],
    charge: [
      'What it cost you: the flour and what else goes in, the wood for the oven, your time, and the wear on the millstone and the oven, or what their owners ask.',
      ...standPays('baking'),
      `The most a buyer would pay: what it would cost them to make. A bread is about ${aboutText(workIn(BREAD))} from the field, but only for who has the use of a mill and a bakery, and the two together take about ${aboutText(alone('mill') + alone('bakery'))} of work to build alone.`,
      `Bulk and regular orders: one log bakes ${perLog(BREAD)} breads, so a big batch burns less wood for each. A standing order is a sure sale before the food goes stale. Both can go for less each.`,
      'Raw or finished: flour sells for more than wheat, bread for more than flour, and a pie for more than bread.',
    ],
    upkeep: [
      ...wearLine(`The oven wears by ${makeWear()} with each thing baked, and the millstone by ${makeWear()} with each grinding, however much is ground.`, [OVEN, MILLSTONE]),
      usually(on),
    ],
  });
}
const lifts = (food: string) => (FOODS[food].feeling ? FEELINGS[FOODS[food].feeling!].strength : 0);

const tools = (on: Reading): BookSection[] => {
  const wood = BUILDS[WORKBENCH].takes.wood;
  const wooden = Object.keys(TOOLS).filter((kind) => TOOLS[kind].tier === 'wooden');
  const forWooden = RECIPES['wooden axe'].takes.wood;
  return laidOut({
    way: ['Bare hands: a workbench.', `A workbench: tools of wood. They are the ${listNames(wooden.map((kind) => kind.replace(/^wooden /, '')))}.`, 'A smithy: tools of copper, then of iron.'],
    takes: [
      buildLine(WORKBENCH),
      ...madeLines(on, recipesOf('tools')),
      `Tools of metal are forged: "${TITLES.smithing}" tells what of.`,
      partnerLine(on, WOOD, wood, 'woodcutter'),
      `The ${forWooden} for a tool of wood are about ${aboutText(workIn(WOOD) * forWooden)}, too little for a partner to save much.`,
      partnerLine(on, 'copper axe', 1, 'smith'),
    ],
    others: ['A woodcutter: wood. A smith: tools of metal.', aloneLine(on, " Making wooden tools is of the builder's trade.")],
    wants: ['A farmer uses a hoe, a fisher a rod, a woodcutter an axe, a miner a pickaxe, and a builder and a smith a mallet. Each wears out in the end.'],
    work: [
      `A workbench stands by itself. ${GROUND}, ${GAP}.`,
      `Anyone may work at anyone's, for nothing. Whose it is may take it down, and has ${salvaged(BUILDS[WORKBENCH].takes)} back.`,
      `Your belt holds ${BELT} tools, and a tool does its job only there: in your arms it does nothing. Of two for one job the faster is used.`,
    ],
    charge: [
      `What it cost you: ${forWooden} wood and your time, about ${aboutText(workIn('wooden axe'))} in all.`,
      "The least to take: what the wood and the time are worth to you. The town's stand buys no tools.",
      `The most a buyer would pay: what it would cost them to make. For a wooden tool that is the same ${aboutText(workIn('wooden axe'))}, as anyone may use a workbench. For one of metal it is about ${aboutText(workIn('copper axe'))}, and the use of a smithy.`,
      'Bulk and regular orders: tools wear out, so whoever works with one needs the next. A standing order is a sure sale, and can go for less each.',
      'Raw or finished: a tool sells for more than the wood in it.',
    ],
    upkeep: [
      'A tool wears with each use, and works as well as new until it breaks. You are told when it is nearly worn out. It cannot be repaired, so have the next one ready.',
      ...(Object.keys(JOBS) as Job[]).map(toolLine),
      ...upkeepLines('tools'),
      usually(on),
    ],
  });
};

/** Of what something is made of, as much as mends it once it is worn out. */
const share = () => `${percent(REPAIR_SHARE)} of what`;

/** Where something may be built (ground.ts, gap.ts). */
const GROUND = 'It may stand on grass, with flowers in it or none, and on ground where trees were cut down';
const GAP = 'with a gap one cell wide all round that can be walked';

/** An older CLI is told nothing of furniture that is made (town-eno.24). */
const isToldOfFurniture = ({ contract = SERVER_VERSION }: Reading) => knows(contract, FURNITURE_CONTRACT);
/** Which goods whoever reads is told of. */
const isKnownTo = ({ contract = SERVER_VERSION }: Reading) => (kind: string) => knowsStack(contract, kind);

function furnitureTold(on: Reading): { takes: string[]; work: string[]; upkeep: string[] } {
  if (!isToldOfFurniture(on)) return { takes: [], work: [], upkeep: [] };
  const known = isKnownTo(on);
  const elsewhere = Object.keys(FURNITURE).filter((kind) => RECIPES[kind].book !== 'building' && known(kind));
  const above = Object.keys(BUILDS).filter((kind) => BUILDS[kind].upper);
  return {
    takes: [
      ...madeLines(on, recipesOf('building').filter(([makes]) => isFurniture(makes) && known(makes))),
      `The times of furniture are with a mallet. ${capital(listNames([...elsewhere.filter((kind) => !isBetter(kind)).map(aThing), ...(elsewhere.some(isBetter) ? ['better pieces of metal'] : [])]))}: in "${TITLES.smithing}".`,
    ],
    work: [`For furniture, put into ${readyPlace(on, WORKBENCH)} up to ${Math.max(...Object.values(CONTAINERS[WORKBENCH]))} of a kind. It takes a hammer.`],
    upkeep: [`In your house, or upstairs in your ${anyOf(above.map(nameOf))} (only ${fewerThanInAHouse(above[0])}), furniture lasts ${LASTS.simple} nights slept there${elsewhere.some(isBetter) ? `, or ${LASTS.better} for a cushioned chair and better pieces` : ''}. Worn out, it adds nothing until repaired, but a bed still rests you.`],
  };
}

function building(on: Reading): BookSection[] {
  const raising = NUMBERS.raising?.();
  const furniture = furnitureTold(on);
  const { sleptInBed, sleptByFire, sleptOnGround } = FEELINGS;
  /** Beside what a building takes, how long that is for one alone. */
  const bring: Record<string, string[]> = {
    smithy: [partnerLine(on, WOOD, BUILDS.smithy.takes.wood, 'woodcutter')],
    sawmill: [partnerLine(on, 'copper blade', 1, 'smith')],
    bakery: [partnerLine(on, 'plank', BUILDS.bakery.takes.plank, 'woodcutter'), partnerLine(on, 'nails', BUILDS.bakery.takes.nails, 'smith')],
    house: [partnerLine(on, 'plank', BUILDS.house.takes.plank, 'woodcutter'), partnerLine(on, 'nails', BUILDS.house.takes.nails, 'smith')],
  };
  return laidOut({
    way: [
      `Bare hands: a ${nameOf(FIRE_PIT)} and a lean-to of wood, a straw bed of wheat, and a workbench ("${TITLES.tools}" tells what of).`,
      'Planks: a salting barrel and a pickling barrel, in which food is put by.',
      'A mallet and wood: a smithy.',
      'A copper blade out of a smithy: a sawmill.',
      `Planks out of a sawmill and nails out of a smithy: a house, a mill, a bakery${isToldOfFurniture(on) ? ', and furniture' : ''}.`,
    ],
    takes: [...Object.keys(BUILDS).filter((kind) => BOOK_OF.builds(kind) === 'building').flatMap((kind) => [buildLine(kind), ...(bring[kind] ?? [])]), ...furniture.takes],
    others: [
      'A woodcutter: wood and planks. A smith: nails, the blade and pieces of metal. A farmer: wheat for a straw bed.',
      'A smithy and a sawmill are each worked by their owner, or by who pays what the owner asks.',
      aloneLine(on),
    ],
    wants: ['A smith works in a smithy, a woodcutter saws in a sawmill, a baker needs a mill and a bakery, and anyone can live in a house.'],
    work: [
      `Name the top left cell. ${GROUND}, ${GAP}: no tree, rock, water or other building, but a field or road may run through, and two buildings may share it. No tree grows back there.`,
      `All but a ${nameOf(FIRE_PIT)} asks you to confirm. Doors face south.`,
      ...(raising ? [`A site that nobody works on or brings anything to for ${timeText(raising.lapsesAfterMs)} is gone, and what was brought is anyone's. So is a ${nameOf(FIRE_PIT)} unlit for as long.`] : []),
      'Anyone may bring materials to a site and work there. Two halve the time. Whoever marked the ground owns it. A mallet does for a hammer.',
      ...(raising ? [`Each log or plank takes ${timeText(raising.pieceMs)} with a mallet, or with bare hands where they will do, and ${raising.pieceEnergy}% of your energy. Nails and a blade can wait for the last piece.`] : []),
      ...furniture.work,
      `A night in a bed lifts your spirits by ${sleptInBed.strength}, on the ground lowers them by ${-sleptOnGround.strength}. A lit fire within ${some(BY_FIRE_CELLS, 'cell')}, or below you, as you fall asleep adds ${sleptByFire.strength}.`,
      `${capital(aThing(STRAW_BED))} rests you to ${SLEEP_SPOTS[STRAW_BED].fillTo}%, with ${aThing(LEAN_TO)} ${SLEEP_SPOTS[LEAN_TO].fillTo}%.`,
      `A chest of your own holds all you like${on.nutrition === false ? '' : `, but of each food a house keeps no more than ${HOUSE_KEEPS} in all its chests`}. For each, the town's holds ${storeHolds(CHEST, WOOD) / stackLimit(WOOD)} armfuls of a kind.`,
      'Anyone may walk in: the fire and what is on the floor are for all. The rest is for the owner, or who pays what they ask: a bed by the night, a workplace by the town day. With none asked, only the owner may. What was paid for the day is given back if the thing is taken down, and else not.',
    ],
    charge: [
      `What it cost you: the materials, your time, and the wear on your mallet, which lasts ${lastsOf('mallet')} pieces.`,
      "The least to take: what the materials and the time are worth to you. The town's stand buys nothing that a builder makes.",
      `The most a buyer would pay: what it would cost them to build. Raising a mill is ${timeText(raisingMs('mill'))} for anyone${withTrades(on, `, and about ${aboutText(raisingMs('mill') / TRADE_SPEED)} for a builder`)}.${withTrades(on, IN_BETWEEN)} Its materials are about ${aboutText(workInAll(BUILDS.mill.takes))} more for who makes them alone.`,
      'Bulk and regular orders: several pieces of furniture, or a building and its furniture together, are one agreement and a sure sale. They can go for less each.',
      'Raw or finished: a house or a bed sells for more than the planks and nails in it.',
    ],
    upkeep: [
      ...furniture.upkeep,
      ...upkeepLines('building'),
      `Its owner may take a building down once it is empty, its furniture too, with no coins set aside there and no bed paid for tonight. ${percent(SALVAGE)} of each material, rounded down, is left where it stood.`,
      'What is in an abandoned one is anyone\'s, and lost as it is taken down.',
      usually(on),
    ],
  });
}

const mining = (on: Reading): BookSection[] => {
  const rocks = Object.entries(NUMBERS.rocks?.() ?? {});
  return laidOut({
    way: [...rocks.map(([, { ore, tier }]) => `${capital(aThing(toolOf('mining', tier)))}: ${ore}.`), 'Bare hands mine nothing.'],
    takes: [
      ...rocks.map(
        ([kind, { ore, gives, ms, backMs, tier }]) => `${capital(aThing(kind))}: ${told({ kind: ore, count: gives })}, ${timeText(ms / TIERS[tier].speed)} with ${aThing(toolOf('mining', tier))}. A better one takes less time. The rock is back after ${timeText(backMs)}.`,
      ),
      woodenLine('wooden pickaxe'),
      `A copper pickaxe is about ${aboutText(workIn('copper pickaxe'))} of work, and a smithy to do it in. Without one there is no iron.`,
    ],
    others: [
      "A smithy's owner: the copper pickaxe, or the use of the smithy for what they ask.",
      ...(on.evenPaced
        ? [`Mining, smelting and forging are one trade, the smith's: whoever has it takes ${twoThirds} of the time over all three. A miner and a smith who are partners are no quicker at each other's work, but they can do both at once.`, 'Nobody has two trades at once. The notice board says who has which.']
        : ['Nobody needs a partner, but a miner and a smith can work at once.']),
    ],
    wants: [`A smith needs ${RECIPES.copper.takes['copper ore']} ore for each bar of metal: ${RECIPES.nails.takes.copper} copper ore for ${told({ kind: 'nails', count: RECIPES.nails.gives! })}, ${RECIPES['copper blade'].takes.copper} for a sawmill's blade, and ${RECIPES['copper axe'].takes.copper} of either ore for a tool of that metal.`],
    work: [
      'Copper ore comes out of a copper rock, and iron ore out of an iron rock. Other rocks have none.',
      ...[COPPER_ROCK, IRON_ROCK].flatMap((kind) => {
        const there = (on.map?.things ?? []).filter((t) => t.kind === kind);
        const by = there.length ? placeBy(there[0], on.map?.places ?? []) : null;
        return there.length ? [`There ${there.length === 1 ? 'is' : 'are'} ${some(there.length, kind)}${by ? `, by ${by.name}` : ''}. Row by row, y before x: ${whereText(there.flatMap((t) => t.cells))}.`] : [];
      }),
      'One works at a rock at a time, and the ore lies at your feet, for anyone. A rock that is mined out is rubble until it is back, and still bars the way.',
      ...armsLine('mining'),
      `Ore is smelted in a smithy: build one, or trade with a smith. "${TITLES.smithing}" tells the rest.`,
    ],
    charge: [
      `What it cost you: about ${aboutText(workIn('copper ore'))} for each ore, and the wear on your pickaxe, which lasts ${lastsOf('wooden pickaxe')} rocks.`,
      ...standPays('mining'),
      `The most a buyer would pay: what it would cost them to mine.${withTrades(on, " Mining is a smith's own trade, so what you save a smith is time for forging.")} Without a copper pickaxe they can mine no iron at all.`,
      armfuls(`${stackLimit('copper ore')} ore`),
      'Raw or finished: a bar of metal sells for more than the ore and the wood in it.',
    ],
    upkeep: [toolLine('mining'), usually(on)],
  });
};
const toolOf = (job: Job, tier: Tier) => toolsFor(job).find(([, tool]) => tool.tier === tier)![0];

function smithing(on: Reading): BookSection[] {
  const recipes = recipesOf('smithing').filter(([makes]) => !isFurniture(makes) || isKnownTo(on)(makes));
  // What tools are made of that leaves something as they break.
  const metals = (Object.keys(TIERS) as Tier[]).flatMap((tier) => {
    const scrap = Object.values(TOOLS).find((tool) => tool.tier === tier)?.scrap;
    return scrap ? [{ tier, scrap }] : [];
  });
  const boards = RECIPES['iron bed'].takes.plank;
  return laidOut({
    way: [
      'A mallet and wood: a smithy.',
      'Copper ore and wood: copper.',
      'Copper: nails, a copper blade, and tools of copper, the pickaxe for iron among them.',
      `Iron ore and wood: iron, and tools${isToldOfFurniture(on) ? ' and furniture' : ''} of it.`,
    ],
    takes: [
      ...workplaceLines(on, ['smithy']),
      partnerLine(on, WOOD, BUILDS.smithy.takes.wood, 'woodcutter'),
      ...madeLines(on, recipes),
      'The times at the anvil are with a mallet.',
      `With the ore and the wood, a bar of copper is about ${aboutText(workIn('copper'))} of work, and one of iron about ${aboutText(workIn('iron'))}.`,
      ...(isToldOfFurniture(on) ? [partnerLine(on, 'plank', boards, 'woodcutter')] : []),
    ],
    others: [
      `A woodcutter: wood, ${RECIPES.copper.takes.wood} for each bar and ${RECIPES['copper axe'].takes.wood} for each tool, and planks. A builder: the raising of the smithy.`,
      aloneLine(on),
      ...(on.evenPaced ? ["Mining, smelting and forging are one trade, the smith's. A miner is no quicker at the ore than a smith is, but the two can work at once."] : []),
    ],
    wants: [
      `A builder needs nails: ${BUILDS.house.takes.nails} for a house, ${BUILDS.mill.takes.nails} for a mill, ${BUILDS.bakery.takes.nails} for a bakery${isToldOfFurniture(on) ? ` and ${RECIPES.chest.takes.nails} for a chest` : ''}.`,
      "A woodcutter's sawmill needs a copper blade.",
      "A farmer's watering can, a fisher's knife and a miner's copper pickaxe are made nowhere else.",
      `Tools of metal are of use to every trade: "${TITLES.tools}" tells how long each lasts.`,
    ],
    work: [
      `All that a smith works at is in a smithy, and only its owner works there, or whoever pays them for it. "${TITLES.building}" tells how one is raised.`,
      ...[...new Set(recipes.map(([, { at }]) => at!))].map((at) => {
        const holds = Object.values(CONTAINERS[at] ?? {});
        return [
          `At ${readyPlace(on, at)}: ${recipes.some(([, recipe]) => recipe.at === at && recipe.needs) ? 'put in what a thing is made of, and have a hammer on your belt. A mallet will do.' : 'put in the ore, and the wood that it burns.'}`,
          ...(FIRES[at]?.fedBy ? [`The work lights it, and it stays lit for ${timeText(FIRES[at].logMs)} after the last bar.`] : []),
          ...(holds.length ? [`It holds up to ${Math.max(...holds)} of a kind.`] : []),
        ].join(' ');
      }),
      ...armsLine('smithing'),
    ],
    charge: [
      'What it cost you: the ore and the wood, your time, and the wear on the furnace, the anvil and your mallet.',
      "The least to take: what the ore and the time are worth to you. The town's stand buys ore, and nothing made of metal.",
      `The most a buyer would pay: what it would cost them to make. ${told({ kind: 'nails', count: BUILDS.mill.takes.nails })} are ${forAnyone(on, 'nails', BUILDS.mill.takes.nails, 'smith')}.${withTrades(on, IN_BETWEEN)} A buyer with no smithy would have to build one, or pay to use one.`,
      `Bulk and regular orders: a mill or a bakery takes ${told({ kind: 'nails', count: BUILDS.mill.takes.nails })} at once, and tools wear out and are wanted again. A big batch or a standing order is a sure sale, and can go for less each.`,
      'Raw or finished: nails and tools sell for more than the bars in them, and a bar for more than its ore.',
    ],
    upkeep: [
      `Of a tool that breaks there is left, at the feet of whoever used it, ${metals.map(({ tier, scrap }) => `${told(scrap)} if it was of ${tier}`).join(', and ')}. Scrap goes into the furnace in place of ore, one for one.`,
      ...wearLine(`The furnace and the anvil wear by ${makeWear()} with each thing made there.`, [FURNACE, ANVIL]),
      usually(on),
    ],
  });
}

const WRITERS: Record<BookId, (on: Reading) => BookSection[]> = { fishing, farming, woodcutting, cooking, baking, tools, building, mining, smithing };
/** All that a book says to whoever reads it. */
export const writeBook = (book: string, on: Reading): BookSection[] => WRITERS[book as BookId](on);
