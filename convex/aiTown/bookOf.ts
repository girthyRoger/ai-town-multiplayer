// Which book has what, and how a player who is stopped for want of materials is sent to it (town-beo). How much of anything a
// thing takes is for the books alone to tell (town-p59.9), so whoever words that something is lacking names the book that has
// the answer, in one sentence, by `bookTells`: its title, the word it is bought and read with, where it is, and whether the
// reader has a copy. What each book says is in bookText.ts, which may not be imported here: it imports the whole game.
import { SMITHY_CONTRACT, knows } from '../contract';
import { TITLES, hasBought } from './books';
import { BUILDS, WORKBENCH, isBuild } from './builds';
import { CURES, PICKLING_BARREL, SALTING_BARREL } from './curing';
import { OVEN, burnsLogs, worksAs } from './fires';
import { isFurniture } from './furniture';
import { aThing, capital, listNames } from './names';
import { TABLE } from './furniture';
import { PUBLIC_HOUSE } from './publicHouse';
import { BookId, RECIPES } from './recipeTable';
import { CROPS } from './soil';
import { BERRIES, PICKLED_CABBAGE, RAW_FISH, SALT, SALTED_FISH, WATER, WOOD, isOneThing, some, told } from './stacks';
import { isShelter } from './shelter';
import { TOOLS } from './tools';
import type { WorkKind } from './works';

/** The trade of each kind of work. */
const WORK: Record<WorkKind, BookId> = {
  tilling: 'farming', planting: 'farming', harvesting: 'farming', watering: 'farming',
  milling: 'baking', baking: 'baking', cooking: 'cooking',
  fishing: 'fishing', gutting: 'fishing',
  chopping: 'woodcutting', sawing: 'woodcutting', toolmaking: 'tools',
  building: 'building', repairing: 'building', woodworking: 'building',
  mining: 'mining',
  smelting: 'smithing', forging: 'smithing',
};
/** The goods that are neither made by a recipe, nor a crop, nor left of a tool. */
const otherGoods = (): Record<string, BookId> => ({
  flour: 'baking', [WATER]: 'farming', [RAW_FISH]: 'fishing', [BERRIES]: 'cooking', [SALT]: 'cooking', [SALTED_FISH]: 'fishing', [PICKLED_CABBAGE]: 'cooking', [WOOD]: 'woodcutting', 'copper ore': 'mining', 'iron ore': 'mining',
});
const isScrap = (kind: string) => Object.values(TOOLS).some(({ scrap }) => scrap?.kind === kind);

/** By table, the one book that has a row of it; undefined: none has, and it is to be given one here. */
export const BOOK_OF = {
  recipes: (makes: string) => RECIPES[makes]?.book,
  // How it is repaired is told with what it is built of; so is what is repaired and was never built by itself.
  builds: (kind: string): BookId => (kind === WORKBENCH ? 'tools' : 'building'),
  // Furniture that is forged is in the book that has how.
  fittings: (fitting: string): BookId => (isFurniture(fitting) ? RECIPES[fitting].book : 'building'),
  tools: (): BookId => 'tools',
  works: (work: string): BookId | undefined => WORK[work as WorkKind],
  crops: (): BookId => 'farming',
  foods: (food: string): BookId => RECIPES[food]?.book ?? 'cooking',
  // What salt keeps is told by whoever brings it in: fish by the fisher's book.
  cures: (makes: string): BookId => (CURES[makes].at === SALTING_BARREL ? 'fishing' : 'cooking'),
  fires: (fire: string): BookId => (fire === OVEN ? 'baking' : burnsLogs(fire) ? 'cooking' : 'smithing'),
  // What a thing holds is told with what is made there, or eaten there.
  containers: (container: string): BookId | undefined => container === TABLE || container === PICKLING_BARREL ? 'cooking' : container === SALTING_BARREL ? 'fishing' : Object.values(RECIPES).find(({ at, from }) => at === worksAs(container) && from === 'thing')?.book,
  // How many of them the arms carry, how long they keep, and what the town's stand pays.
  goods: (kind: string): BookId | undefined => RECIPES[kind]?.book ?? (Object.hasOwn(CROPS, kind) ? 'farming' : isScrap(kind) ? 'smithing' : otherGoods()[kind]),
  stores: (): BookId => 'building',
  rocks: (): BookId => 'mining',
};

// ---------------------------------------------------------------------------
// In words
// ---------------------------------------------------------------------------

/** Whoever is told: the books they have bought. */
export type Reader = { books?: string[] };

/** Which book tells `what` ("what a smithy is built of"), and whether they have it. A copy too is read only next to a bookshelf. */
export const bookTells = (book: BookId, what: string, reader?: Reader) =>
  reader && hasBought(reader, book)
    ? `Your copy of "${TITLES[book]}" (${book}) says ${what}: it is read at the bookshelf in ${PUBLIC_HOUSE}.`
    : `The book "${TITLES[book]}" (${book}), at the bookshelf in ${PUBLIC_HOUSE}, tells ${what}.`;

/** Of something that is made by a recipe. */
export const recipeTold = (makes: string, reader?: Reader) => bookTells(RECIPES[makes].book, `what to make ${isOneThing(makes) ? aThing(makes) : some(makes)} of`, reader);
/** What rough shelter takes is told for nothing (town-4rn.22): "A straw bed is built of 5 wheat, with bare hands." */
export const shelterTold = (kind: string) => `${capital(aThing(kind))} is built of ${listNames(Object.entries(BUILDS[kind].takes).map(([goods, count]) => told({ kind: goods, count })))}, with bare hands.`;
/** Of something that is built, or built into a house; `name`: what players call it. */
export const buildTold = (kind: string, name: string, reader?: Reader) => isShelter(kind) ? shelterTold(kind) : bookTells(isBuild(kind) ? BOOK_OF.builds(kind) : BOOK_OF.fittings(kind), `what ${aThing(name)} is built of`, reader);
/** Of something that is repaired. */
export const repairTold = (kind: string, name: string, reader?: Reader) => bookTells(BOOK_OF.builds(kind), `what ${aThing(name)} is repaired with`, reader);

/** Whether a CLI is sent to the books: one that knows of them all. `contract` absent: it is written for the newest. */
export const isSentToBooks = (contract?: string) => contract === undefined || knows(contract, SMITHY_CONTRACT);
const TELLS = / (?:Your copy of|The book) "[^"]+" \(\w+\)[^.]*\./g;
/** A saved text as a CLI from before that was told it. */
export const withoutBooks = (text: string) => text.replace(TELLS, '');
