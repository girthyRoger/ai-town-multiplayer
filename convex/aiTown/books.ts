// The bookshelf (town-0jt.2): next to it a character buys a book for coins and reads those they have bought, whenever they
// like; neither takes any time. A book is no goods: it is not carried, traded or stored. That a character has bought it
// is kept with them, as coins are, through leaving, dying and a chapter's end, until the town starts over.
//
// What a book says is written from the game's own tables as it is read, so that it tells the numbers as they are: a new
// crop, recipe or food is in it by its row. Nothing here is a number of the game.
//
// The rules here work on plain data, as in buyers.ts, so the engine and the player API (which answers before the
// engine has applied the command) decide in the same way. The command is in bookCommands.ts.
import type { Actor } from './actor';
import { BOOKSHELF } from './board';
import { coinsText } from './chapter';
import { DAY_MS } from './clock';
import { thingsInReach } from './containers';
import { MILL_MS, WINDMILL } from './crafting';
import { TILL_MS } from './farming';
import { BUCKET_WATERS, REAP_MS, SOW_MS, WATER_MS } from './fieldWork';
import { hasFire } from './fires';
import { LADDER } from './foodWear';
import { FOODS, Food, WHOLE_MEAL } from './foods';
import { FEELINGS, FIRST_AT, SECOND_AT } from './mood';
import { aThing, capital, listNames } from './names';
import { BookId, RECIPES } from './recipeTable';
import { CROPS, FALLOW_LASTS_MS, SOIL_LASTS_MS } from './soil';
import { STACK_KINDS, told } from './stacks';
import type { ThingDef } from './things';

/** One part of a book, as `read` tells it. */
export type BookSection = { kind: 'book'; text: string; lines: string[] };
const section = (text: string, lines: string[]): BookSection => ({ kind: 'book', text, lines });

// ---------------------------------------------------------------------------
// What the books say
// ---------------------------------------------------------------------------

const some = (count: number, what: string) => `${count} ${what}${count === 1 ? '' : 's'}`;
/** Game time in words, exactly: "7 town days", "1 minute 30 seconds". */
export function timeText(ms: number): string {
  const days = ms / DAY_MS;
  if (days >= 1 && Number.isInteger(days * 2)) return some(days, 'town day');
  const seconds = Math.round(ms / 1000);
  const [minutes, rest] = [Math.floor(seconds / 60), seconds % 60];
  return [...(minutes ? [some(minutes, 'minute')] : []), ...(rest || !minutes ? [some(rest, 'second')] : [])].join(' ');
}
const DAY_LINE = `A town day is ${some(DAY_MS / 60_000, 'minute')}.`;

/** How many a cell gives, by how many cells of its field touch it: those that give as many are told together. */
function yieldText(kind: string, yields: (touching: number) => number): string {
  const byCount = new Map<number, number[]>();
  for (const touching of [0, 1, 2, 3, 4]) byCount.set(yields(touching), [...(byCount.get(yields(touching)) ?? []), touching]);
  if (byCount.size === 1) return `A cell of ${kind} gives ${yields(0)}, whatever is beside it.`;
  const each = [...byCount].map(([count, touching]) => `${count} with ${listNames(touching.map(String)).replace(/ and /, ' or ')}`);
  return `What a cell of ${kind} gives goes by how many of the 4 cells beside it are of the same field: ${each.join(', ')}.`;
}

const farmingBook = (): BookSection[] => [
  section('Crops', [
    DAY_LINE,
    'A crop grows only while it is watered. One newly sown waits for its first watering, and one whose watering has run out waits as it is; a ripe one needs no water.',
    ...Object.entries(CROPS).flatMap(([kind, { ripensMs, waterLastsMs, withersMs, yields }]) => [
      `${capital(kind)} is ripe after ${timeText(ripensMs)} of being watered. A watering lasts ${timeText(waterLastsMs)}, and after ${timeText(withersMs)} without water it withers.`,
      yieldText(kind, yields),
    ]),
  ]),
  section('Soil', [
    `Tilling a cell usually takes ${timeText(TILL_MS)}, sowing one ${timeText(SOW_MS)}, watering one ${timeText(WATER_MS)}, and harvesting one ${timeText(REAP_MS)}. A bucket waters ${some(BUCKET_WATERS, 'cell')}.`,
    `Soil that was never planted is grass again after ${timeText(SOIL_LASTS_MS)}, and soil that has grown a crop ${timeText(FALLOW_LASTS_MS)} after it was harvested.`,
  ]),
];

/** How long what spoils keeps, in a room and out in the town. */
const keepsText = (kind: string, keepsMs: number, keepsOutdoorsMs = keepsMs) =>
  `${capital(kind)} ${FOODS[kind]?.many ? 'keep' : 'keeps'} ${timeText(keepsMs)} in a room${keepsOutdoorsMs === keepsMs ? ' or out in the town' : `, and ${timeText(keepsOutdoorsMs)} out in the town`}.`;

/** What eating one does. */
const mealText = (kind: string, { fills, many, feeling }: Food) => {
  const [fill, lift, leave] = many ? ['fill', 'lift', 'leave'] : ['fills', 'lifts', 'leaves'];
  const def = feeling && FEELINGS[feeling];
  return `${capital(kind)} ${fill} ${fills >= WHOLE_MEAL ? 'you up' : `${Math.round((100 * fills) / WHOLE_MEAL)}% of you`} and ${def ? `${lift} your spirits by ${def.strength}, for ${timeText(def.lastsMs)}` : `${leave} no feeling`}.`;
};
const wearLines = () => {
  const shares = LADDER.slice(1).map((share) => (share ? `${Math.round(share * 100)}%` : 'nothing'));
  return [
    `The same food again and again lifts your spirits less: the first gives all it can, and the next ones ${listNames(shares)}. Eaten again while its feeling lasts, it adds nothing to it, and counts all the same.`,
    'Each town day without that food takes it one step back. The town day that begins with eating it is not one without it.',
  ];
};

const recipesIn = (book: BookId) => Object.entries(RECIPES).filter(([, recipe]) => recipe.book === book);
/** Of goods that nothing is made into, as what is caught or picked, the cookbook tells how long they keep. */
const keptIn = (kind: string) => RECIPES[kind]?.book ?? 'cooking';
const cookingBook = (): BookSection[] => [
  section('Recipes', [
    `Flour, at ${aThing(WINDMILL)}: 1 wheat out of your arms. Each usually takes ${timeText(MILL_MS)}.`,
    ...recipesIn('cooking').map(([makes, { at, takes, from, ms }]) => {
      const where = !at ? 'wherever you are' : `at ${hasFire(at) ? `a lit ${at}` : aThing(at)}`;
      return `${capital(makes)}, ${where}: ${listNames(Object.entries(takes).map(([kind, count]) => told({ kind, count })))} ${from === 'arms' ? 'out of your arms' : 'put into it'}. Each usually takes ${timeText(ms)}.`;
    }),
  ]),
  section('How long food keeps', [DAY_LINE, ...Object.entries(STACK_KINDS).flatMap(([kind, { keepsMs, keepsOutdoorsMs }]) => (keepsMs === undefined || keptIn(kind) !== 'cooking' ? [] : [keepsText(kind, keepsMs, keepsOutdoorsMs)]))]),
  section('What food does for you', [
    `The feelings that different foods leave add up. All your feelings together make you content from ${FIRST_AT}, and happy from ${SECOND_AT}.`,
    ...Object.entries(FOODS).map(([kind, food]) => mealText(kind, food)),
    ...wearLines(),
  ]),
];

/** Every book, by the word it is bought and read with. Another is a row here. */
export const BOOKS: Record<string, { title: string; price: number; write: () => BookSection[] }> = {
  farming: { title: 'Farming', price: 10, write: farmingBook },
  cooking: { title: 'Cooking', price: 10, write: cookingBook },
};
export type Book = { book: string; title: string; price: number };
const bookOf = (book: string): Book => ({ book, title: BOOKS[book].title, price: BOOKS[book].price });
/** The book a player names: "farming", "the Farming book"; undefined: there is none. */
export function bookNamed(name: string): string | undefined {
  const asked = name.trim().toLowerCase().replace(/^the\s+/, '').replace(/\s+book$/, '');
  return Object.keys(BOOKS).find((book) => book === asked || BOOKS[book].title.toLowerCase() === asked);
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

const atShelf = (things: ThingDef[], who: Actor) => thingsInReach(things, who, (kind) => kind === BOOKSHELF).length > 0;
const hasBought = (who: { books?: string[] }, book: string) => !!who.books?.includes(book);

// Why not: no bookshelf in reach; no such book; they have it already; too few coins; not theirs to read.
type NoShelf = { ok: false; reason: 'noShelf' } | { ok: false; reason: 'noBook'; name: string };
export type BuyPlan = ({ ok: true } & Book) | NoShelf | ({ ok: false; reason: 'bought' } & Book) | ({ ok: false; reason: 'coins'; coins: number } & Book);
export type ReadPlan = ({ ok: true } & Book) | NoShelf | ({ ok: false; reason: 'notBought' } & Book);

function shelved(things: ThingDef[], who: Actor, name: string): ({ ok: true } & Book) | NoShelf {
  if (!atShelf(things, who)) return { ok: false, reason: 'noShelf' };
  const book = bookNamed(name);
  return book ? { ok: true, ...bookOf(book) } : { ok: false, reason: 'noBook', name };
}

export function planBuy(things: ThingDef[], who: Actor, name: string): BuyPlan {
  const found = shelved(things, who, name);
  if (!found.ok) return found;
  if (hasBought(who, found.book)) return { ...found, ok: false, reason: 'bought' };
  const { coins = 0 } = who;
  return coins < found.price ? { ...found, ok: false, reason: 'coins', coins } : found;
}

/** Does it: the coins are the town's, and the book is theirs to read. */
export function applyBuy(who: Actor, { book, price }: BuyPlan & { ok: true }) {
  who.coins = (who.coins ?? 0) - price;
  who.books = [...(who.books ?? []), book];
}

export function planRead(things: ThingDef[], who: Actor, name: string): ReadPlan {
  const found = shelved(things, who, name);
  return found.ok && !hasBought(who, found.book) ? { ...found, ok: false, reason: 'notBought' } : found;
}

/** The books on the shelf as a player sees them; and what they can do with each now, in reach of it. */
export type BookView = Book & { bought: boolean };
export const booksView = (who: { books?: string[] }): BookView[] => Object.keys(BOOKS).map((book) => ({ ...bookOf(book), bought: hasBought(who, book) }));
/** The shelf in a line: "Farming, 10 coins; Cooking, bought". */
export const shelfText = (books: BookView[]) => books.map(({ title, price, bought }) => `${title}, ${bought ? 'bought' : coinsText(price)}`).join('; ');
export const bookActions = (shelf: ThingDef, who: Actor): string[] =>
  Object.keys(BOOKS).flatMap((book) => (planRead([shelf], who, book).ok ? [`read ${book}`] : planBuy([shelf], who, book).ok ? [`buy ${book}`] : []));

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

export const boughtBookText = ({ book, title, price }: Book) => `You bought the book "${title}" for ${coinsText(price)}. Next to the bookshelf, town read ${book} reads it.`;

export function bookRefusal(plan: (BuyPlan | ReadPlan) & { ok: false }): string {
  switch (plan.reason) {
    case 'noShelf':
      return "There's no bookshelf within reach.";
    case 'noBook':
      return `There is no book "${plan.name.trim()}" on the bookshelf. The books are: ${Object.keys(BOOKS).join(', ')}.`;
    case 'bought':
      return `You have bought the book "${plan.title}" already: town read ${plan.book}.`;
    case 'coins':
      return `The book "${plan.title}" costs ${coinsText(plan.price)}, and you have ${plan.coins ? `only ${coinsText(plan.coins)}` : 'none'}.`;
    case 'notBought':
      return `You haven't bought the book "${plan.title}": town buy ${plan.book}, ${coinsText(plan.price)}.`;
  }
}
/** Reading next to a bookshelf without saying what. */
export const WHICH_BOOK = `Say which book: ${Object.keys(BOOKS).map((book) => `town read ${book}`).join(', ')}.`;

/** What the bookshelf is, for the player API's EFFECTS. */
export const shelfEffect = () => `A bookshelf has books for sale: ${Object.keys(BOOKS).map((book) => `${BOOKS[book].title} (${coinsText(BOOKS[book].price)})`).join(' and ')}. Next to it, town buy <book> buys one, and town read <book> reads one you have bought, as often as you like.`;
