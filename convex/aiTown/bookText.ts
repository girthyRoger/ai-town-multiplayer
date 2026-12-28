// What the books say (town-0jt.2, town-p59.9, town-beo.9, town-r1r.6): one book a trade, and all of its trade in it. Each is
// written from the game's own tables as it is read, so that it tells the numbers as they are: a new crop, recipe or
// building is in its book by its row. Nothing here is a number of the game; those that a later lane brings come by way of
// bookNumbers.ts. The shelf they stand on, and buying and reading them, is in books.ts,
// which may not import this: things.ts imports that, and much here comes of things.ts.
//
// Which book has a row is said once, in BOOK_OF (bookOf.ts). A recipe says it itself. The other tables are read by the whole game, and
// what a row of theirs is says already which trade it is of, so they have no field for it.
//
// A book tells what there is to know, and no command: those are for help. It names no building or thing that a new town
// has none of and nobody can build (town-b4k.9), and says of what players build whose it would be: "a mill's millstone".
import { FURNITURE_CONTRACT, HOMES_CONTRACT, SERVER_VERSION, knows } from '../contract';
import { BELT } from './belt';
import { NUMBERS } from './bookNumbers';
import { BOOK_OF } from './bookOf';
import { TITLES } from './books';
import { isBuild, BUILDS, LEAN_TO, STRAW_BED, WORKBENCH, homeSpotsOf, spotsOf } from './builds';
import { BUYERS } from './buyers';
import { whereText } from './cells';
import { coinsText } from './chapter';
import { CHOP_MS, YIELD } from './chopping';
import { DAY_MS } from './clock';
import { CONTAINERS, HOLDS_IN_ALL } from './containers';
import { MILL_MS } from './crafting';
import { TILL_ENERGY, TILL_MS } from './farming';
import { BUCKET_WATERS, REAP_MS, SOW_MS, WATER_MS } from './fieldWork';
import { BY_FIRE_CELLS, FIRES, FIRE_PIT, MAX_LOGS, burnsLogs } from './fires';
import { CATCH } from './fishing';
import { FITTINGS, MILLSTONE } from './fittings';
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
import { COOKED_FISH, GUTTED_FISH, RAW_FISH, STACK_KINDS, WOOD, isOneThing, knowsStack, some as severalOf, stackLimit, told } from './stacks';
import { CHEST, storeHolds } from './stores';
import { kindName } from './telling';
import { placeBy } from './things';
import { COPPER_ROCK, IRON_ROCK, kindFor } from './toldKinds';
import { Job, TIERS, TOOLS, Tier } from './tools';
import { TREE_REGROW_MS } from './trees';
import { SALVAGE, WORN_OUT } from './wear';
import type { SerializedWorldMap } from './worldMap';

/** One part of a book, as `read` tells it. */
export type BookSection = { kind: 'book'; text: string; lines: string[] };
/** Who reads, and where. `contract`: of their CLI, which has its own words for some things; absent: the newest. `map`: the town as it is now. `evenPaced`: mood changes nothing in how fast work goes (`moodSpeedsWork`). */
export type Reading = { contract?: string; map?: Pick<SerializedWorldMap, 'things' | 'places'> | null; evenPaced?: boolean };

/** Of the tools for each job: the book of the trade, which tells of them too, beside the one that tells of all; and what they are used on. */
export const JOBS: Record<Job, { book: BookId; work: string; uses: string; byHand: boolean }> = {
  felling: { book: 'tools', work: 'Cutting trees', uses: 'trees', byHand: true },
  tilling: { book: 'farming', work: 'Tilling', uses: 'cells', byHand: true },
  watering: { book: 'farming', work: 'Watering', uses: 'cells', byHand: true },
  fishing: { book: 'fishing', work: 'Fishing', uses: 'casts', byHand: true },
  gutting: { book: 'fishing', work: 'Gutting', uses: 'fish', byHand: false },
  mining: { book: 'mining', work: 'Mining', uses: 'rocks', byHand: false },
  hammering: { book: 'tools', work: 'Hammering', uses: 'pieces', byHand: false },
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

/** How many of a trade's goods the arms carry: of all but tools and furniture, which go one by one. */
function armsLine(book: BookId): string {
  const goods = Object.keys(STACK_KINDS).filter((kind) => !isTreat(kind) && BOOK_OF.goods(kind) === book && !isOneThing(kind));
  return `Your arms carry one kind of goods at a time: at most ${anyOf(goods.map((kind) => told({ kind, count: stackLimit(kind) })))}.`;
}
/** What the town pays for them. */
const buyerLines = (book: BookId) =>
  Object.entries(BUYERS).flatMap(([buyer, { buys }]) => {
    const mine = Object.entries(buys).filter(([kind]) => BOOK_OF.goods(kind) === book);
    return mine.length
      ? [`The town's ${buyer} pays for each: ${mine.map(([kind, { price, limit }]) => `${severalOf(kind)} ${coinsText(price)} (${limit})`).join(', ')}. In brackets is how many it takes a town day, from everyone together.${mine.some(([kind]) => STACK_KINDS[kind].keepsMs) ? ' It takes nothing stale.' : ''}`]
      : [];
  });

const toolsFor = (job: Job) => Object.entries(TOOLS).filter(([, tool]) => tool.job === job);
/** What the tools of a job do for it, and how long each lasts. */
function toolLine(job: Job): string {
  const { work, uses, byHand } = JOBS[job];
  const each = toolsFor(job).map(([kind, { tier, wears }]) => `${aThing(kind)} is ${TIERS[tier].speed} times as fast and lasts ${WORN_OUT / wears} ${uses}`);
  return `${work} ${byHand ? 'can be done with bare hands, and goes faster' : 'can only be done'} with a tool on your belt. Reckoned against bare hands, ${each.join('; ')}.`;
}

/** "1 flour and 1 water"; with what does as well: "1 copper ore (or copper scrap) and 1 wood" */
const takesText = ({ takes, accepts = {} }: Recipe) =>
  listNames(Object.entries(takes).map(([kind, count]) => `${told({ kind, count })}${accepts[kind] ? ` (or ${anyOf(accepts[kind])})` : ''}`));
const recipesOf = (book: BookId) => Object.entries(RECIPES).filter(([, recipe]) => recipe.book === book);
/** What is made of the same in the same time, together: "Wooden axe, wooden hoe or mallet: 2 wood, 1 minute." */
function madeLines(recipes: Array<[string, Recipe]>): string[] {
  const alike = new Map<string, string[]>();
  for (const [makes, recipe] of recipes) {
    const what = `${takesText(recipe)}, ${timeText(recipe.ms)}`;
    alike.set(what, [...(alike.get(what) ?? []), recipe.gives ? told({ kind: makes, count: recipe.gives }) : makes]);
  }
  return [...alike].map(([what, made]) => `${capital(anyOf(made))}: ${what}.`);
}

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
  return [
    ...section('Waiting for a bite', [
      'Patience is most of it. Stand at a fishing spot with nothing in your arms but raw fish, and fish. A spot is for one at a time, and the water never runs out.',
      `A bite usually takes ${timeText(mean)}. Two in three come between ${timeText(mean - deviation)} and ${timeText(mean + deviation)}, none before ${timeText(least)} and none after ${timeText(most)}.`,
      armsLine('fishing'),
    ]),
    ...section('Rod and knife', [toolLine('fishing'), 'A cast is a fish caught, or a try that ends with none.', toolLine('gutting')]),
    ...section('Gutting', recipesOf('fishing').map(([makes, recipe]) => `${capital(makes)}: ${takesText(recipe)} out of your arms, wherever you stand, ${timeText(recipe.ms)}. It is done for the keeping; no fish has to be gutted.`)),
    ...section('How long a fish keeps', [RAW_FISH, GUTTED_FISH, COOKED_FISH].map((kind) => `${capital(kind)}: ${keepsText(kind)}.`)),
    ...section('Last of all', [`Cooked, a fish is a meal: "${TITLES.cooking}" tells how, at ${readyPlace(on, RECIPES[COOKED_FISH].at!)}.`, usually(on)]),
  ];
}

/** How many a cell gives, by how many cells of its field touch it: those that give as many are told together. */
function yieldText(yields: (touching: number) => number): string {
  const byCount = new Map<number, number[]>();
  for (const touching of [0, 1, 2, 3, 4]) byCount.set(yields(touching), [...(byCount.get(yields(touching)) ?? []), touching]);
  if (byCount.size === 1) return `A cell gives ${yields(0)}, whatever is beside it.`;
  return `Count which of the 4 cells beside one are of the same field: ${[...byCount].map(([count, touching]) => `with ${anyOf(touching.map(String))} it gives ${count}`).join(', ')}.`;
}
const farming = (on: Reading): BookSection[] => [
  ...section('Crops', [
    'Water makes a field. A crop grows only while it is watered: newly sown it waits for its first watering, and when a watering runs out it stands still. A ripe one needs none.',
    ...Object.entries(CROPS).map(
      ([kind, { ripensMs, waterLastsMs, withersMs, yields }]) =>
        `${capital(kind)} is ripe after ${timeText(ripensMs)} of being watered. A watering lasts ${timeText(waterLastsMs)}, and after ${timeText(withersMs)} without water it withers. ${yieldText(yields)}`,
    ),
  ]),
  ...section('Working the soil', [
    `Only plain grass out in the town can be tilled. A cell takes ${timeText(TILL_MS)} to till, and ${TILL_ENERGY}% of your energy; ${timeText(SOW_MS)} to sow, and the seed costs nothing; ${timeText(WATER_MS)} to water; and ${timeText(REAP_MS)} to harvest.`,
    'A whole box can be tilled in one go, and the rest is done a field at a time. What you till is yours to sow and harvest, and anyone may water it. A strip of grass one cell wide stays between one owner\'s field and another\'s.',
    `Soil never planted is grass again after ${timeText(SOIL_LASTS_MS)}, and soil that has given a crop ${timeText(FALLOW_LASTS_MS)} after the harvest.`,
  ]),
  ...section('Hoe and watering can', [
    toolLine('tilling'),
    toolLine('watering'),
    `Buckets are filled at open water. One waters ${some(BUCKET_WATERS, 'cell')} by hand, and ${toolsFor('watering').map(([kind, { holds }]) => `${holds} with ${aThing(kind)}`).join(', ')}.`,
  ]),
  ...section('Milling', [`Flour is ground from wheat, one for one, out of your arms at ${placeText(on, MILLSTONE)}: ${timeText(MILL_MS)} each. Whoever has no mill pays the miller for the use of it, or sells them the wheat.`]),
  ...section('Carrying and selling', [armsLine('farming'), ...buyerLines('farming'), usually(on)]),
];

/** What eating one does, and how long it keeps. */
function foodText(kind: string): string {
  const { fills, many, feeling } = FOODS[kind];
  const [it, fill, lift, leave, keep] = many ? ['They', 'fill', 'lift', 'leave', 'keep'] : ['It', 'fills', 'lifts', 'leaves', 'keeps'];
  const def = feeling && FEELINGS[feeling];
  const lifts = def ? `${lift} your spirits by ${def.strength} for ${timeText(def.lastsMs)}` : `${leave} no feeling`;
  return `${it} ${fill} ${fills >= WHOLE_MEAL ? 'you up' : `you ${percent(fills / WHOLE_MEAL)} of the way`}, ${lifts}, and ${keep} ${keepsText(kind)}.`;
}
/** A house's fire is told of to a CLI that knows of houses (town-mzt.2). */
const isTold = ({ contract = SERVER_VERSION }: Reading, fire: string) => !FIRES[fire].as || knows(contract, HOMES_CONTRACT);
/** How long a log burns in it, and what it holds. */
function fireLine(on: Reading, kind: string): string {
  const [goods] = Object.entries(CONTAINERS[kind] ?? {}).filter(([what]) => what !== WOOD);
  return `${capital(placeText(on, kind))} burns a log in ${timeText(FIRES[kind].logMs)}, and holds up to ${MAX_LOGS} logs${goods ? ` and ${goods[1]} of each thing that food is made of there` : ''}.`;
}
function cooking(on: Reading): BookSection[] {
  const recipes = recipesOf('cooking').map(([makes, recipe]) => ({ makes, recipe, place: readyPlace(on, recipe.at!) }));
  // First what is cooked at a fire that stands by itself: it needs nobody's building.
  const places = [...new Set([...recipes].sort((a, b) => Number(!!homeOf(a.recipe.at!)) - Number(!!homeOf(b.recipe.at!))).map(({ place }) => place))];
  const homes = [...new Set(recipes.flatMap(({ recipe }) => homeOf(recipe.at!) ?? []))];
  return [
    ...section('Fires', [
      'Put wood in and it is lit. Then put in what the food is made of, unless it is cooked out of your arms.',
      ...new Set(Object.keys(FIRES).filter((kind) => burnsLogs(kind) && isTold(on, kind)).map((kind) => fireLine(on, kind))),
      ...homes.map((home) => `Before there is ${aThing(home)}, somebody has to build one.`),
    ]),
    ...places.flatMap((place) =>
      section(
        `At ${place}`,
        recipes.filter((r) => r.place === place).map(({ makes, recipe }) => `${capital(makes)}: ${takesText(recipe)}${recipe.from === 'arms' ? ' out of your arms' : ''}, ${timeText(recipe.ms)}.${FOODS[makes] ? ` ${foodText(makes)}` : ''}`),
      ),
    ),
    ...section('As it is found', Object.keys(FOODS).filter((kind) => !RECIPES[kind] && !isTreat(kind)).map((kind) => `${capital(kind)}: ${foodText(kind).replace(/^\w+ /, '')}`)),
    ...section('A varied table', [
      `The feelings of different foods add up. Used to little, you are content once all you feel together has lifted you to ${FIRST_AT}, and happy at ${SECOND_AT}; used to better, it takes more. Your mood follows what you feel slowly, over a day or two.`,
      `The same food again lifts you less: the first gives all it can, and the next ones ${listNames(LADDER.slice(1).map((share) => (share ? percent(share) : 'nothing')))}. Eaten while its feeling lasts it adds nothing, and counts all the same. Each town day without it takes it one step back.`,
    ]),
    ...(isToldOfFurniture(on)
      ? section('In company', [
          `A table in a house holds ${HOLDS_IN_ALL[TABLE]} pieces of food in all (town put table), and anyone there may sit, eat and take of it. Food keeps on it as it does on the floor of a room.`,
          'A meal shared with someone lifts you, and one shared at a table lifts you twice as much if you sit there.',
        ])
      : []),
    ...section('Carrying and selling', [armsLine('cooking'), ...buyerLines('cooking'), usually(on)]),
  ];
}

const tools = (on: Reading): BookSection[] => [
  ...section('Wood', [
    `It begins with a tree. Cutting one down takes ${timeText(CHOP_MS)}, and leaves ${YIELD.least} to ${YIELD.most} wood where it stood, for anyone. The tree is back after ${timeText(TREE_REGROW_MS)}. It does not grow back while something is built on its ground or in the gap round it, and takes its full time once that is gone.`,
    armsLine('tools'),
    ...buyerLines('tools'),
  ]),
  ...section('The workbench', [
    `${buildLine(WORKBENCH)} ${GROUND}, ${GAP}.`,
    `Anyone may work at anyone's, for nothing. Whose it is may take it down, and has ${salvaged(BUILDS[WORKBENCH].takes)} back.`,
    ...upkeepLines('tools'),
  ]),
  ...section(`Made at ${readyPlace(on, WORKBENCH)}, out of your arms`, [...madeLines(recipesOf('tools')), `Tools of metal are forged: "${TITLES.smithing}" tells what of.`]),
  ...section('What each does', (Object.keys(JOBS) as Job[]).map(toolLine)),
  ...section('The belt', [
    `Your belt holds ${BELT} tools, and a tool does its job only there: in your arms it does nothing. Of two for one job the faster is used.`,
    'A tool wears with each use, and works as well as new until it breaks. You are told when it is nearly worn out. It cannot be repaired, so have the next one ready.',
    usually(on),
  ]),
];

/** Of what something is made of, as much as mends it once it is worn out. */
const share = () => `${percent(REPAIR_SHARE)} of what`;

/** Where something may be built (ground.ts, gap.ts). */
const GROUND = 'It may stand on grass, with flowers in it or none, and on ground where trees were cut down';
const GAP = 'with a gap one cell wide all round that can be walked';

/** An older CLI is told nothing of furniture that is made (town-eno.24). */
const isToldOfFurniture = ({ contract = SERVER_VERSION }: Reading) => knows(contract, FURNITURE_CONTRACT);
/** Which goods whoever reads is told of. */
const isKnownTo = ({ contract = SERVER_VERSION }: Reading) => (kind: string) => knowsStack(contract, kind);

function furnitureTold(on: Reading): BookSection[] {
  const known = isKnownTo(on);
  const elsewhere = Object.keys(FURNITURE).filter((kind) => RECIPES[kind].book !== 'building' && known(kind));
  const above = Object.keys(BUILDS).filter((kind) => BUILDS[kind].upper);
  return section(`Furniture, made at ${readyPlace(on, WORKBENCH)}`, [
    `Put in up to ${Math.max(...Object.values(CONTAINERS[WORKBENCH]))} of a kind. It takes a hammer.`,
    ...madeLines(recipesOf('building').filter(([makes]) => isFurniture(makes) && known(makes))),
    `${capital(listNames([...elsewhere.filter((kind) => !isBetter(kind)).map(aThing), ...(elsewhere.some(isBetter) ? ['better pieces of metal'] : [])]))}: in "${TITLES.smithing}".`,
    `In your house, or upstairs in your ${anyOf(above.map(nameOf))} (only ${fewerThanInAHouse(above[0])}), it lasts ${LASTS.simple} nights slept there${elsewhere.some(isBetter) ? `, or ${LASTS.better} for a cushioned chair and better pieces` : ''}. Worn out, it adds nothing until repaired, but a bed still rests you.`,
  ]);
}

function building(on: Reading): BookSection[] {
  const raising = NUMBERS.raising?.();
  const { sleptInBed, sleptByFire, sleptOnGround } = FEELINGS;
  return [
    ...section('Choosing the ground', [
      `Name the top left cell. ${GROUND}, ${GAP}: no tree, rock, water or other building, but a field or road may run through, and two buildings may share it. No tree grows back there.`,
      `All but a ${nameOf(FIRE_PIT)} asks you to confirm. Doors face south.`,
      ...(raising ? [`A site that nobody works on or brings anything to for ${timeText(raising.lapsesAfterMs)} is gone, and what was brought is anyone's. So is a ${nameOf(FIRE_PIT)} unlit for as long.`] : []),
    ]),
    ...section('What each takes', Object.keys(BUILDS).filter((kind) => BOOK_OF.builds(kind) === 'building').map(buildLine)),
    ...section('Raising it', [
      'Anyone may bring materials to a site and work there. Two halve the time. Whoever marked the ground owns it. A mallet does for a hammer.',
      ...(raising ? [`Each log or plank takes ${timeText(raising.pieceMs)} with a mallet, or with bare hands where they will do, and ${raising.pieceEnergy}% of your energy. Nails and a blade can wait for the last piece.`] : []),
    ]),
    ...section('Sawing', [...recipesOf('building').filter(([, { doing }]) => doing === 'sawing').map(([makes, recipe]) => `${capital(makes)}: ${takesText(recipe)} out of your arms at ${readyPlace(on, recipe.at!)}, ${timeText(recipe.ms)}.`), armsLine('building')]),
    ...(isToldOfFurniture(on) ? furnitureTold(on) : []),
    ...section('Beds and chests', [
      `A night in a bed lifts your spirits by ${sleptInBed.strength}, on the ground lowers them by ${-sleptOnGround.strength}. A lit fire within ${some(BY_FIRE_CELLS, 'cell')}, or below you, as you fall asleep adds ${sleptByFire.strength}.`,
      `${capital(aThing(STRAW_BED))} rests you to ${SLEEP_SPOTS[STRAW_BED].fillTo}%, with ${aThing(LEAN_TO)} ${SLEEP_SPOTS[LEAN_TO].fillTo}%.`,
      `A chest of your own holds all you like. For each, the town's holds ${storeHolds(CHEST, WOOD) / stackLimit(WOOD)} armfuls of a kind.`,
    ]),
    ...section('Owners and guests', [
      'Anyone may walk in: the fire and what is on the floor are for all. The rest is for the owner, or who pays what they ask: a bed by the night, a workplace by the town day. With none asked, only the owner may. What was paid for the day is given back if the thing is taken down, and else not.',
    ]),
    ...section('Wear and taking down', [...upkeepLines('building'), `Its owner may take a building down once it is empty, its furniture too, with no coins set aside there and no bed paid for tonight. ${percent(SALVAGE)} of each material, rounded down, is left where it stood.`,
      'What is in an abandoned one is anyone\'s, and lost as it is taken down.', usually(on)]),
  ];
}

const mining = (on: Reading): BookSection[] => [
  ...section('Where to look', [
    'Copper ore comes out of a copper rock, and iron ore out of an iron rock. Other rocks have none.',
    ...[COPPER_ROCK, IRON_ROCK].flatMap((kind) => {
      const there = (on.map?.things ?? []).filter((t) => t.kind === kind);
      const by = there.length ? placeBy(there[0], on.map?.places ?? []) : null;
      return there.length ? [`There ${there.length === 1 ? 'is' : 'are'} ${some(there.length, kind)}${by ? `, by ${by.name}` : ''}. Row by row, y before x: ${whereText(there.flatMap((t) => t.cells))}.`] : [];
    }),
  ]),
  ...section('The pickaxe', [toolLine('mining')]),
  ...section('What a rock gives', [
    ...Object.entries(NUMBERS.rocks?.() ?? {}).map(
      ([kind, { ore, gives, ms, backMs, tier }]) => `${capital(aThing(kind))}: ${told({ kind: ore, count: gives })}, ${timeText(ms)} at the pace of bare hands, with ${aThing(toolOf('mining', tier))} or better. The rock is back after ${timeText(backMs)}.`,
    ),
    'One works at a rock at a time, and the ore lies at your feet, for anyone. A rock that is mined out is rubble until it is back, and still bars the way.',
  ]),
  ...section('Bringing it home', [armsLine('mining'), ...buyerLines('mining'), `Ore is smelted in a smithy: build one, or trade with a smith. "${TITLES.smithing}" tells the rest.`, usually(on)]),
];
const toolOf = (job: Job, tier: Tier) => toolsFor(job).find(([, tool]) => tool.tier === tier)![0];

function smithing(on: Reading): BookSection[] {
  const recipes = recipesOf('smithing').filter(([makes]) => !isFurniture(makes) || isKnownTo(on)(makes));
  // What tools are made of that leaves something as they break.
  const metals = (Object.keys(TIERS) as Tier[]).flatMap((tier) => {
    const scrap = Object.values(TOOLS).find((tool) => tool.tier === tier)?.scrap;
    return scrap ? [{ tier, scrap }] : [];
  });
  return [
    ...section('The trade', [`All that a smith works at is in a smithy, and only its owner works there, or whoever pays them for it. "${TITLES.building}" tells how one is raised.`]),
    ...[...new Set(recipes.map(([, { at }]) => at!))].flatMap((at) => {
      const made = recipes.filter(([, recipe]) => recipe.at === at);
      const holds = Object.values(CONTAINERS[at] ?? {});
      return section(`At ${readyPlace(on, at)}`, [
        made.some(([, { needs }]) => needs) ? 'Put in what a thing is made of, and have a hammer on your belt. A mallet will do.' : 'Put in the ore, and the wood that it burns.',
        ...madeLines(made),
        ...(FIRES[at]?.fedBy ? [`The work lights it, and it stays lit for ${timeText(FIRES[at].logMs)} after the last bar.`] : []),
        ...(holds.length ? [`It holds up to ${Math.max(...holds)} of a kind.`] : []),
      ]);
    }),
    ...section('What metal is good for', [
      `Against bare hands, ${metals.map(({ tier }) => `a tool of ${tier} is ${TIERS[tier].speed} times as fast`).join(', and ')}. "${TITLES.tools}" tells what each is for, and how long it lasts.`,
      'Builders want nails, and a copper blade for a sawmill.',
    ]),
    ...section('Scrap', [`Of a tool that breaks there is left, at the feet of whoever used it, ${metals.map(({ tier, scrap }) => `${told(scrap)} if it was of ${tier}`).join(', and ')}. Scrap goes into the furnace in place of ore, one for one.`]),
    ...section('Carrying it', [armsLine('smithing'), usually(on)]),
  ];
}

const WRITERS: Record<BookId, (on: Reading) => BookSection[]> = { fishing, farming, cooking, tools, building, mining, smithing };
/** All that a book says to whoever reads it. */
export const writeBook = (book: string, on: Reading): BookSection[] => WRITERS[book as BookId](on);
