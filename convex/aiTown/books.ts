// The bookshelf (town-0jt.2): next to it a character buys a book for coins and reads those they have bought, whenever they
// like; neither takes any time. A book is no goods: it is not carried, traded or stored. That a character has bought it
// is kept with them, as coins are, through leaving, dying and a chapter's end, until the town starts over. A book tells how
// the game works, and never unlocks anything (town-0jt.4). What each says is in bookText.ts, which
// imports this and not the other way: things.ts needs the shelf, and the writing needs things.ts.
//
// The rules here work on plain data, as in buyers.ts, so the engine and the player API (which answers before the
// engine has applied the command) decide in the same way. The command is in bookCommands.ts.
import { ECONOMY_CONTRACT, SMITHY_CONTRACT, TOOLS_CONTRACT, knows } from '../contract';
import type { Actor } from './actor';
import { BOOKSHELF } from './board';
import { coinsText } from './chapter';
import { thingsInReach } from './containers';
import { listNames } from './names';
import type { BookId } from './recipeTable';
import type { ThingDef } from './things';

/** Titles as real books have them (the owner, 26 Dec 2026). */
export const TITLES: Record<BookId, string> = {
  fishing: "Still Waters: An Angler's Notes",
  farming: "The Tiller's Almanac",
  woodcutting: 'From Stump to Plank',
  cooking: 'The Hearth Cookbook',
  baking: 'Daily Bread',
  tools: "A Toolmaker's Primer",
  building: 'From Logs to Lodgings',
  mining: "Veins and Seams: A Prospector's Guide",
  smithing: 'Hammer and Tongs',
};

/** The coins for each, and the first contract that knows of it: a CLI from before a trade has no use for its book. */
const FOR_SALE: Record<BookId, { price: number; since: string }> = {
  fishing: { price: 5, since: TOOLS_CONTRACT },
  farming: { price: 10, since: ECONOMY_CONTRACT },
  // Of the contract of the book that it was a part of, so that no CLI is told less than before (town-p59.23).
  woodcutting: { price: 10, since: TOOLS_CONTRACT },
  cooking: { price: 10, since: ECONOMY_CONTRACT },
  baking: { price: 10, since: ECONOMY_CONTRACT },
  tools: { price: 10, since: TOOLS_CONTRACT },
  building: { price: 10, since: SMITHY_CONTRACT },
  mining: { price: 10, since: SMITHY_CONTRACT },
  smithing: { price: 25, since: SMITHY_CONTRACT },
};
/** Every book, one a trade (town-p59.11), by the word it is bought and read with. */
export const BOOKS: Record<string, { title: string; price: number; since: string }> = Object.fromEntries(
  (Object.keys(FOR_SALE) as BookId[]).map((book) => [book, { title: TITLES[book], ...FOR_SALE[book] }]),
);
/** Whether a CLI is told of a book. The engine leaves none out. */
export const knowsBook = (contract: string | undefined) => (book: string) => knows(contract, BOOKS[book].since);
type Known = (book: string) => boolean;
const shelved = (known: Known = () => true) => Object.keys(BOOKS).filter(known);

export type Book = { book: string; title: string; price: number };
const bookOf = (book: string): Book => ({ book, title: BOOKS[book].title, price: BOOKS[book].price });
const plain = (name: string) => name.trim().toLowerCase().replace(/’/g, "'").replace(/^(the|a)\s+/, '').replace(/\s+book$/, '');
/** The book a player names: "farming", "the farming book", or by its title or either half of it, "Still Waters"; undefined: there is none. */
export function bookNamed(name: string, known?: Known): string | undefined {
  const asked = plain(name);
  return shelved(known).find((book) => [book, BOOKS[book].title, ...BOOKS[book].title.split(': ')].some((called) => plain(called) === asked));
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

const atShelf = (things: ThingDef[], who: Actor) => thingsInReach(things, who, (kind) => kind === BOOKSHELF).length > 0;
/**
 * The books that a part was taken out of, by where it went (town-p59.23). Whoever bought one of them before that has what they
 * paid for: the new book is theirs. A copy bought since is kept by another word (`keptAs`), which gives no other book.
 */
const PARTS: Partial<Record<BookId, BookId[]>> = { baking: ['farming', 'cooking'], woodcutting: ['tools', 'building'] };
const isCutDown = (book: string) => Object.values(PARTS).some((from) => (from as string[]).includes(book));
/** The word that a book bought now is kept by, with its character. */
export const keptAs = (book: string) => (isCutDown(book) ? `${book} 2` : book);
/** Whether a book is theirs: bought, or a part of one that they bought while it was. */
export const hasBought = ({ books = [] }: { books?: string[] }, book: string) => [book, keptAs(book), ...(PARTS[book as BookId] ?? [])].some((kept) => books.includes(kept));

// Why not: no bookshelf in reach; no such book; they have it already; it costs more than they were told; too few coins; not theirs to read.
type NoShelf = { ok: false; reason: 'noShelf' } | { ok: false; reason: 'noBook'; name: string };
export type BuyPlan = ({ ok: true } & Book) | NoShelf | ({ ok: false; reason: 'bought' | 'dearer' } & Book) | ({ ok: false; reason: 'coins'; coins: number } & Book);
export type ReadPlan = ({ ok: true } & Book) | NoShelf | ({ ok: false; reason: 'notBought' } & Book);

function named(things: ThingDef[], who: Actor, name: string, known?: Known): ({ ok: true } & Book) | NoShelf {
  if (!atShelf(things, who)) return { ok: false, reason: 'noShelf' };
  const book = bookNamed(name, known);
  return book ? { ok: true, ...bookOf(book) } : { ok: false, reason: 'noBook', name };
}

/** `told`: the price that they know of, which is the most that they pay. */
export function planBuy(things: ThingDef[], who: Actor, name: string, known?: Known, told = Infinity): BuyPlan {
  const found = named(things, who, name, known);
  if (!found.ok) return found;
  if (hasBought(who, found.book)) return { ...found, ok: false, reason: 'bought' };
  if (found.price > told) return { ...found, ok: false, reason: 'dearer' };
  const { coins = 0 } = who;
  return coins < found.price ? { ...found, ok: false, reason: 'coins', coins } : found;
}

/** Does it: the coins are the town's, and the book is theirs to read. */
export function applyBuy(who: Actor, { book, price }: BuyPlan & { ok: true }) {
  who.coins = (who.coins ?? 0) - price;
  who.books = [...(who.books ?? []), keptAs(book)];
}

export function planRead(things: ThingDef[], who: Actor, name: string, known?: Known): ReadPlan {
  const found = named(things, who, name, known);
  return found.ok && !hasBought(who, found.book) ? { ...found, ok: false, reason: 'notBought' } : found;
}

/** The books on the shelf as a player sees them; and what they can do with each now, in reach of it. */
export type BookView = Book & { bought: boolean };
export const booksView = (who: { books?: string[] }): BookView[] => shelved().map((book) => ({ ...bookOf(book), bought: hasBought(who, book) }));
/** The shelf in a line, with the word each is bought by: "Hammer and Tongs (smithing), 25 coins; The Tiller's Almanac (farming), bought". */
export const shelfText = (books: BookView[]) => books.map(({ book, title, price, bought }) => `${title} (${book}), ${bought ? 'bought' : coinsText(price)}`).join('; ');
export const bookActions = (shelf: ThingDef, who: Actor): string[] =>
  shelved().flatMap((book) => (planRead([shelf], who, book).ok ? [`read ${book}`] : planBuy([shelf], who, book).ok ? [`buy ${book}`] : []));

/** A thing in view as a CLI is told of it: a bookshelf with the books that it knows of. */
export function shelfFor<T extends { books?: BookView[]; text?: string; actions: string[] }>(thing: T, contract: string | undefined): T {
  if (!thing.books) return thing;
  const books = thing.books.filter(({ book }) => knowsBook(contract)(book));
  return { ...thing, books, text: shelfText(books), actions: thing.actions.filter((action) => books.some(({ book }) => action.split(' ')[1] === book)) };
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

export const boughtBookText = ({ book, title, price }: Book) => `You bought the book "${title}" for ${coinsText(price)}. Next to the bookshelf, town read ${book} reads it.`;

export function bookRefusal(plan: (BuyPlan | ReadPlan) & { ok: false }, known?: Known): string {
  switch (plan.reason) {
    case 'noShelf':
      return "There's no bookshelf within reach.";
    case 'noBook':
      return `There is no book "${plan.name.trim()}" on the bookshelf. The books are: ${shelved(known).join(', ')}.`;
    case 'bought':
      return `You have bought the book "${plan.title}" already: town read ${plan.book}.`;
    case 'dearer':
      return `The book "${plan.title}" costs ${coinsText(plan.price)} now.`;
    case 'coins':
      return `The book "${plan.title}" costs ${coinsText(plan.price)}, and you have ${plan.coins ? `only ${coinsText(plan.coins)}` : 'none'}.`;
    case 'notBought':
      return `You haven't bought the book "${plan.title}": town buy ${plan.book}, ${coinsText(plan.price)}.`;
  }
}
/** Reading next to a bookshelf without saying what: of those they have bought. */
export function whichBook(who: { books?: string[] }, known?: Known): string {
  const mine = shelved(known).filter((book) => hasBought(who, book));
  return mine.length ? `Say which book: ${mine.map((book) => `town read ${book}`).join(', ')}.` : "You haven't bought a book yet: town buy <book> buys one.";
}

/** What the bookshelf is, for the player API's EFFECTS. */
export const shelfEffect = (contract: string | undefined) =>
  `A bookshelf has books for sale, one a trade: ${listNames(shelved(knowsBook(contract)).map((book) => `${book} (${coinsText(BOOKS[book].price)})`))}. Next to it, town buy <book> buys one, and town read <book> reads one you have bought, as often as you like.`;
