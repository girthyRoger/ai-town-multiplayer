// Which book has what, and how a player who is stopped for want of materials is sent to it (town-beo). How much of anything a
// thing takes is for the books alone to tell (town-p59.9), so whoever words that something is lacking names the book that has
// the answer, in one sentence, by `bookTells`: its title, the word it is bought and read with, where it is, and whether the
// reader has a copy. What each book says is in bookText.ts, which may not be imported here: it imports the whole game.
import { SMITHY_CONTRACT, knows } from '../contract';
import { TITLES } from './books';
import { WORKBENCH, isBuild } from './builds';
import { worksAs } from './fires';
import { aThing } from './names';
import { ONCE_OPEN, PUBLIC_HOUSE, isBoarded } from './publicHouse';
import { BookId, RECIPES } from './recipeTable';
import { CROPS } from './soil';
import { BERRIES, RAW_FISH, WATER, WOOD, some } from './stacks';
import { TOOLS, isTool } from './tools';
import type { ThingState } from './things';
import type { WorkKind } from './works';

/** The trade of each kind of work. */
const WORK: Record<WorkKind, BookId> = {
  tilling: 'farming', planting: 'farming', harvesting: 'farming', watering: 'farming', milling: 'farming',
  baking: 'cooking', cooking: 'cooking',
  fishing: 'fishing', gutting: 'fishing',
  chopping: 'tools', toolmaking: 'tools',
  building: 'building', repairing: 'building', sawing: 'building',
  mining: 'mining',
  smelting: 'smithing', forging: 'smithing',
};
/** The goods that are neither made by a recipe, nor a crop, nor left of a tool. */
const otherGoods = (): Record<string, BookId> => ({
  flour: 'farming', [WATER]: 'farming', [RAW_FISH]: 'fishing', [BERRIES]: 'cooking', [WOOD]: 'tools', 'copper ore': 'mining', 'iron ore': 'mining',
});
const isScrap = (kind: string) => Object.values(TOOLS).some(({ scrap }) => scrap?.kind === kind);

/** By table, the one book that has a row of it; undefined: none has, and it is to be given one here. */
export const BOOK_OF = {
  recipes: (makes: string) => RECIPES[makes]?.book,
  // How it is repaired is told with what it is built of; so is what is repaired and was never built by itself.
  builds: (kind: string): BookId => (kind === WORKBENCH ? 'tools' : 'building'),
  fittings: (): BookId => 'building',
  tools: (): BookId => 'tools',
  works: (work: string): BookId | undefined => WORK[work as WorkKind],
  crops: (): BookId => 'farming',
  foods: (): BookId => 'cooking',
  fires: (): BookId => 'cooking',
  // What a thing holds is told with what is made there.
  containers: (container: string) => Object.values(RECIPES).find(({ at }) => at === worksAs(container))?.book,
  // How many of them the arms carry, how long they keep, and what the town's stand pays.
  goods: (kind: string): BookId | undefined => RECIPES[kind]?.book ?? (Object.hasOwn(CROPS, kind) ? 'farming' : isScrap(kind) ? 'smithing' : otherGoods()[kind]),
  stores: (): BookId => 'building',
  rocks: (): BookId => 'mining',
};

// ---------------------------------------------------------------------------
// In words
// ---------------------------------------------------------------------------

/** Whoever is told: the books they have bought, and whether the shelf is out of reach, as the public house is boarded up. */
export type Reader = { books?: string[]; isShut: boolean };
/** Someone as a reader, by the states of things: a player, or undefined for whoever it is. */
export const readerIn = (states: ReadonlyMap<string, ThingState>, who?: { books?: string[] }): Reader => ({ books: who?.books, isShut: isBoarded(states) });

/** Which book tells `what` ("what a smithy is built of"), and whether they have it. A copy too is read only next to a bookshelf. */
export const bookTells = (book: BookId, what: string, reader?: Reader) =>
  reader?.books?.includes(book)
    ? `Your copy of "${TITLES[book]}" (${book}) says ${what}: it is read at the bookshelf in ${PUBLIC_HOUSE}.`
    : reader?.isShut
      ? `The book "${TITLES[book]}" (${book}) tells ${what}, at the bookshelf in ${PUBLIC_HOUSE}, ${ONCE_OPEN}.`
      : `The book "${TITLES[book]}" (${book}), at the bookshelf in ${PUBLIC_HOUSE}, tells ${what}.`;

/** Of something that is made by a recipe. */
export const recipeTold = (makes: string, reader?: Reader) => bookTells(RECIPES[makes].book, `what to make ${isTool(makes) ? aThing(makes) : some(makes)} of`, reader);
/** Of something that is built, or built into a house; `name`: what players call it. */
export const buildTold = (kind: string, name: string, reader?: Reader) => bookTells(isBuild(kind) ? BOOK_OF.builds(kind) : BOOK_OF.fittings(), `what ${aThing(name)} is built of`, reader);
/** Of something that is repaired. */
export const repairTold = (kind: string, name: string, reader?: Reader) => bookTells(BOOK_OF.builds(kind), `what ${aThing(name)} is repaired with`, reader);

/** Whether a CLI is sent to the books: one that knows of them all. `contract` absent: it is written for the newest. */
export const isSentToBooks = (contract?: string) => contract === undefined || knows(contract, SMITHY_CONTRACT);
const TELLS = / (?:Your copy of|The book) "[^"]+" \(\w+\)[^.]*\./g;
/** A saved text as a CLI from before that was told it. */
export const withoutBooks = (text: string) => text.replace(TELLS, '');
