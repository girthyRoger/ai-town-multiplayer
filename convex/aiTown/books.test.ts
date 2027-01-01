// The books (town-0jt.2, town-p59.9, town-beo.9, town-r1r.6): that each trade's tells all of it, out of the game's own tables,
// and what no other does; what can be bought; and what stays with a character. What players are told by the
// commands is in convex/town.test.ts.
import { conditionAt } from './body';
import { TREAT_KINDS, isTreat } from './treats';
import { ECONOMY_CONTRACT } from '../contract';
import { defaultWorldMap } from '../map';
import { NUMBERS } from './bookNumbers';
import { BOOK_OF } from './bookOf';
import { JOBS, LAYOUT, aboutText, timeText, writeBook } from './bookText';
import { harvest, makingMs } from './bookWork';
import { BOOKS, TITLES, bookNamed, booksView, hasBought, knowsBook, shelfFor, shelfText, whichBook } from './books';
import { PIECE_MS, piecesOf } from './building';
import { BUILDS, spotsOf } from './builds';
import { RELEASED_CONTRACT } from './busySpot.forTests';
import { BUYERS } from './buyers';
import { CHOP_MS } from './chopping';
import { DAY_MS } from './clock';
import { CURES, CURES_IN } from './curing';
import { coinsTown } from './coinsTown.forTests';
import { BARREL, CONTAINERS, HOLDS_IN_ALL } from './containers';
import { MILL_MS } from './crafting';
import { TILL_MS } from './farming';
import { REAP_MS, SOW_MS, WATER_MS } from './fieldWork';
import { FIRES, burnsLogs } from './fires';
import { CATCH } from './fishing';
import { FITTINGS } from './fittings';
import { FOODS } from './foods';
import { goneKinds, isInTown } from './goneKinds.forTests';
import { FEELINGS } from './mood';
import { aThing } from './names';


import { BookId, RECIPES } from './recipeTable';
import { CROPS } from './soil';
import { isOneThing, STACK_KINDS, WOOD, some as severalOf, stackLimit, told } from './stacks';
import { STORES, storeHolds } from './stores';
import { THING_KINDS, thingsInView } from './things';
import { COPPER_ROCK, IRON_ROCK } from './toldKinds';
import { TIERS, TOOLS, isTool } from './tools';
import { WORKS } from './works';

const SHELF = { id: 'bookshelf:1', kind: 'bookshelf', cells: [[9, 4]] };
const map = defaultWorldMap();
const ALL = Object.keys(BOOKS) as BookId[];

/** What an agent can afford to read, in characters. */
const LONGEST = 7500;
/** What the least that a trade may take is told by: other books name goods for other ends. */
const BUYS = 'It buys';

type Line = { under: string; line: string };
const linesOf = (book: string, contract?: string): Line[] => writeBook(book, { map, contract }).flatMap(({ text, lines }) => lines.map((line) => ({ under: text, line })));
const wholeText = (book: string, contract?: string) => writeBook(book, { map, contract }).flatMap(({ text, lines }) => [text, ...lines]).join('\n');

/** What else a word begins, which it then is not: "copper" is not told of by "copper ore". */
const longer = (text: string) => {
  const last = text.replace(/^\d+ /, '').toLowerCase();
  return [...Object.keys(STACK_KINDS), ...Object.keys(THING_KINDS)].filter((kind) => kind.startsWith(`${last} `)).map((kind) => kind.slice(last.length));
};
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const has = (line: string, text: string) => new RegExp(`(?<![\\w.])${escaped(text)}(?!\\w|\\.\\d${longer(text).map((rest) => `|${escaped(rest)}\\b`).join('')})`, 'i').test(line);

// ---------------------------------------------------------------------------
// Every row there is, and what a book has to say of it
// ---------------------------------------------------------------------------

const some = (what: string, count: number) => (count === 1 ? what : `${count} ${what}s`);
const goodsIn = (takes: Record<string, number>) => Object.entries(takes).map(([kind, count]) => told({ kind, count }));
const nameOf = (kind: string) => (BUILDS[kind] ?? FITTINGS[kind])?.names[0] ?? kind;
const homeOf = (fitting: string) => Object.keys(BUILDS).find((kind) => spotsOf(kind).some((spot) => spot.kind === fitting));

/** What each kind of work is called, and how long one piece of it takes; undefined: a later lane says. */
const WORK_TOLD: Record<keyof typeof WORKS, [word: string, ms?: number]> = {
  tilling: ['till', TILL_MS], planting: ['sow', SOW_MS], harvesting: ['harvest', REAP_MS], watering: ['water', WATER_MS], milling: ['wheat', MILL_MS],
  baking: ['oven', RECIPES.bread.ms], cooking: ['campfire', RECIPES['cooked fish'].ms], fishing: ['bite', CATCH.mean], gutting: ['gutted fish', makingMs('gutted fish')],
  chopping: ['cutting', CHOP_MS], toolmaking: ['wooden axe', RECIPES['wooden axe'].ms], sawing: ['plank', RECIPES.plank.ms],
  smelting: ['copper ore', RECIPES.copper.ms], forging: ['nails', makingMs('nails')], building: ['piece', PIECE_MS], repairing: ['repaired'], mining: ['ore'], woodworking: ['chair', makingMs('chair')],
};

/** By table, its rows: of each, the things that are told together in a line, or under one heading. */
const ROWS: Record<keyof typeof BOOK_OF, () => Record<string, string[][]>> = {
  recipes: () => mapOf(RECIPES, ([makes, { at, takes, gives, ms }]) => [[makes, ...goodsIn(takes), timeText(makingMs(makes)), ...(at ? [nameOf(at)] : []), ...(gives ? [told({ kind: makes, count: gives })] : [])]]),
  builds: () => mapOf(BUILDS, ([kind, { takes, size: [w, h], tool }]) => [[nameOf(kind), ...goodsIn(takes), w * h === 1 ? 'one cell' : `${w} by ${h}`, tool ?? 'bare hands', timeText(piecesOf(kind) * PIECE_MS), ...spotsOf(kind).map((s, _, all) => some(s.kind, all.filter((other) => other.kind === s.kind).length))]]),
  fittings: () => mapOf(FITTINGS, ([kind, { goes }]) => (goes || homeOf(kind) ? [[nameOf(kind)]] : [])),
  tools: () => mapOf(TOOLS, ([kind]) => [toolFacts(kind)]),
  works: () => mapOf(WORK_TOLD, ([, [word, ms]]) => [[word, ...(ms ? [timeText(ms)] : [])]]),
  crops: () => mapOf(CROPS, ([kind, { ripensMs, waterLastsMs, withersMs, yields }]) => [[kind, ...[ripensMs, waterLastsMs, withersMs].map(timeText), ...[0, 4].map((beside) => `${yields(beside)}`)]]),
  // What the visiting merchant sells is in no book: nobody makes it, and what it does shows once it is had (town-3fb.18).
  foods: () => mapOf(noTreats(FOODS), ([kind, { fills, feeling }]) => [[kind, ...(feeling ? ['you up', `${FEELINGS[feeling].strength}`] : [`${fills}%`])]]),
  fires: () => mapOf(FIRES, ([kind, { logMs }]) => [[nameOf(kind), timeText(logMs)]]),
  // A barrel is of the old town, and in no book: the new one has none (town-b4k.9).
  // Where there is no fire, the number is one for all it holds, and told as such: the time that a smithy takes to build is the same number.
  containers: () =>
    Object.fromEntries(
      Object.entries(CONTAINERS)
        .filter(([kind]) => isInTown(kind) && kind !== BARREL)
        .map(([kind, holds]) => [kind, [[nameOf(kind), ...new Set(Object.values(holds).map((most) => (kind in FIRES && burnsLogs(kind) ? `${most}` : kind in HOLDS_IN_ALL ? `${most} pieces` : `${most} of a kind`)))]]]),
    ),
  goods: () =>
    mapOf(noTreats(STACK_KINDS), ([kind, { keepsMs, keepsOutdoorsMs }]) => [
      ...(isOneThing(kind) ? [[kind]] : [[told({ kind, count: stackLimit(kind) }), 'arms carry']]),
      ...(keepsMs === undefined ? [] : [[kind, timeText(keepsMs), timeText(keepsOutdoorsMs!)]]),
      // That the town buys it, and not for how much (town-p59.23).
      ...Object.values(BUYERS).flatMap(({ buys }) => (buys[kind] ? [[BUYS, severalOf(kind)]] : [])),
    ]),
  cures: () => mapOf(CURES, ([makes, { of, at }]) => [[makes, told({ kind: of, count: 1 }), told({ kind: 'salt', count: 1 }), timeText(CURES_IN), at]]),
  // One of somebody's own has no limit (stores.ts).
  stores: () => mapOf(STORES, ([store]) => [[store, `${storeHolds(store, WOOD) / stackLimit(WOOD)} armfuls`]]),
  rocks: () => mapOf({ [COPPER_ROCK]: 0, [IRON_ROCK]: 0 }, ([kind]) => [[kind]]),
};
const mapOf = <T, U>(table: Record<string, T>, facts: (row: [string, T]) => U): Record<string, U> => Object.fromEntries(Object.entries(table).map((row) => [row[0], facts(row)]));
const noTreats = <T,>(table: Record<string, T>) => Object.fromEntries(Object.entries(table).filter(([kind]) => !isTreat(kind)));
const toolFacts = (kind: string) => [kind, `${100 / TOOLS[kind].wears} ${JOBS[TOOLS[kind].job].uses}`];

/** Every row that no book has, or whose book does not say what there is to say of it. */
function untold(): string[] {
  const books = Object.fromEntries(ALL.map((book) => [book, linesOf(book)]));
  return (Object.keys(ROWS) as Array<keyof typeof ROWS>).flatMap((table) =>
    Object.entries(ROWS[table]()).flatMap(([row, facts]) => {
      const book = BOOK_OF[table](row);
      if (!book) return [`${table}: "${row}" is in no book. Say in BOOK_OF (bookOf.ts) which has it.`];
      // The headings are part of what is said: a place, for all that is made there.
      return facts.filter((all) => !books[book].some(({ under, line }) => all.every((fact) => has(`${under}: ${line}`, fact)))).map((all) => `${table}: "${row}" is not told in the book ${book}: ${all.join(', ')}`);
    }),
  );
}

test('no book tells of the visiting merchant\'s goods', () => {
  for (const book of ALL) for (const { line } of linesOf(book)) for (const kind of TREAT_KINDS) expect(line.toLowerCase()).not.toContain(kind);
});

test('every row of the game\'s tables is in one book, with its amounts, times, wear and sizes', () => {
  expect(untold()).toEqual([]);
  // What is left of a tool of metal.
  for (const { scrap } of Object.values(TOOLS)) {
    if (scrap) expect(wholeText('smithing')).toContain(told(scrap));
  }
});

test('a row that is added without a book fails it by its name, and a new one with a book is told by itself', () => {
  const added: Array<[Record<string, unknown>, string, unknown]> = [
    [STACK_KINDS, 'gold ore', { limit: 10, names: ['gold ore'] }],
    [FOODS, 'leek pie', { ...FOODS.bread }],
    [STACK_KINDS, 'leek pie', { ...STACK_KINDS.bread, keepsMs: 3 * DAY_MS }],
    [RECIPES, 'leek pie', { ...RECIPES.bread, takes: { leek: 2, flour: 1 } }],
    [STACK_KINDS, 'leek', { limit: 12, names: ['leek', 'leeks'] }],
    [CROPS, 'leek', { ...CROPS.wheat, ripensMs: 2 * DAY_MS, yields: () => 4 }],
    [BUILDS, 'tower', { names: ['tower'], size: [3, 9], takes: { plank: 70 }, tool: 'hammer', owned: true }],
  ];
  try {
    for (const [table, kind, row] of added) table[kind] = row;
    expect(untold()).toEqual(['goods: "gold ore" is in no book. Say in BOOK_OF (bookOf.ts) which has it.']);
    expect(wholeText('farming')).toMatch(/Leek is ripe after 2 town days .* A cell gives 4, whatever is beside it\./);
    expect(wholeText('baking')).toMatch(/Leek pie, at a bakery's lit oven: 2 leeks and 1 flour, 20 seconds\. .* keeps 3 town days in a room/);
    expect(wholeText('building')).toMatch(/A tower: 70 planks, with a hammer.* On 3 by 9 cells/);
  } finally {
    for (const [table, kind] of added) delete table[kind];
  }
});

test('nor is any row told in two, but for how long a tool lasts and how long a cooked fish keeps', () => {
  const books = Object.fromEntries(ALL.map((book) => [book, linesOf(book)]));
  const twice = (['recipes', 'builds', 'crops', 'foods', 'fires', 'containers', 'goods', 'stores'] as const).flatMap((table) =>
    Object.entries(ROWS[table]()).flatMap(([row, facts]) =>
      // That a tool is goods too is no amount.
      facts.filter((all) => all.length > 1 && all[0] !== BUYS).flatMap((all) => {
        const tellers = ALL.filter((book) => books[book].some(({ under, line }) => all.every((fact) => has(`${under}: ${line}`, fact))));
        return tellers.length > 1 ? [`${table}: ${row}: ${tellers.join(', ')}`] : [];
      }),
    ),
  );
  // The angler has to know whether to cook a fish or to gut it.
  expect(twice).toEqual(['goods: cooked fish: fishing, cooking']);
});

/** Of its own workplaces a trade's book tells what they are built of too, so that who needs one knows what to ask for (town-p59.23). */
const WORKPLACES: Record<string, BookId> = { smithy: 'smithing', sawmill: 'woodcutting', mill: 'baking', bakery: 'baking' };

test('what a thing is made of is in one book alone, but for the workplaces of a trade; how long a tool lasts, in the one of all tools and in that of its trade', () => {
  const costs = [...Object.entries(RECIPES), ...Object.entries(BUILDS), ...Object.entries(FITTINGS)].flatMap(([kind, { takes }]) => (takes ? [{ kind, takes }] : []));
  for (const { kind, takes } of costs) {
    // What a line is about stands before its colon, or before what it takes.
    const books = ALL.filter((book) => linesOf(book).some(({ under, line }) => under !== LAYOUT.wants && has(line.split(/:| takes? /)[0], nameOf(kind)) && goodsIn(takes).every((amount) => has(line, amount))));
    expect({ kind, books }).toEqual({ kind, books: ALL.filter((book) => [BOOK_OF[kind in RECIPES ? 'recipes' : kind in BUILDS ? 'builds' : 'fittings'](kind), WORKPLACES[kind]].includes(book)) });
  }
  for (const [kind, { job }] of Object.entries(TOOLS)) {
    const books = ALL.filter((book) => linesOf(book).some(({ under, line }) => under !== LAYOUT.charge && toolFacts(kind).every((fact) => has(line, fact))));
    expect({ kind, books: books.sort() }).toEqual({ kind, books: [...new Set(['tools', JOBS[job].book])].sort() });
  }
});

test('no book names a building or a thing that the town has none of and nobody can build (town-b4k.9)', () => {
  const gone = goneKinds();
  expect(gone).toEqual(expect.arrayContaining(['windmill', 'barrel', 'east house']));
  for (const book of ALL) expect({ book, names: gone.filter((name) => has(wholeText(book).replace(/(salting|pickling) barrel/g, ''), name)) }).toEqual({ book, names: [] });
  // What is somebody's to build is told with what it is part of.
  const madeAt = [['baking', 'oven'], ['baking', 'millstone'], ['smithing', 'furnace'], ['woodcutting', 'saw bench']];
  for (const [book, fitting] of madeAt) expect(wholeText(book)).toMatch(new RegExp(`a ${homeOf(fitting)}'s (lit )?${fitting}`));
  expect(has('Flour is ground at a windmill.', 'windmill')).toBe(true);
});

test('a prospector is told where the rocks are, from the map as it is', () => {
  const rocks = [[3, 4], [5, 6]].map(([x, y]) => ({ id: `r:${x}`, kind: COPPER_ROCK, cells: [[x, y]] }));
  const says = (things: object[]) => writeBook('mining', { map: { ...map, things } as typeof map }).flatMap(({ lines }) => lines).filter((line) => /^There (is|are) /.test(line));
  expect(says(rocks)).toEqual([expect.stringMatching(/^There are 2 copper rocks, by the .+\. Row by row, y before x: 4: 3; 6: 5\.$/)]);
  expect(says([])).toEqual([]);
  expect(writeBook('mining', {}).length).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// What later lanes bring
// ---------------------------------------------------------------------------

/** What the books say nothing of yet. The lane that brings its numbers (bookNumbers.ts) takes it out here, and the test after next checks what is said. */
const STILL_TO_COME: string[] = [];

test('the numbers that the books are still without are those that no lane has brought', () => {
  expect(['raising', 'rocks', 'upkeep'].filter((of) => !(of in NUMBERS))).toEqual(STILL_TO_COME);
});

test('and with them they tell of raising, mining and upkeep', () => {
  const before = { ...NUMBERS };
  const equipment = Object.fromEntries(Object.entries(NUMBERS.upkeep!().repairs).filter(([kind]) => !(kind in BUILDS)));
  try {
    Object.assign(NUMBERS, {
      raising: () => ({ pieceMs: 25_000, pieceEnergy: 0.5, piecesOf: (kind: string) => (BUILDS[kind].takes.wood ?? 0) + (BUILDS[kind].takes.plank ?? 0), lapsesAfterMs: DAY_MS }),
      rocks: () => ({ [COPPER_ROCK]: { ore: 'copper ore', gives: 4, ms: 300_000, backMs: 3 * DAY_MS, tier: 'wooden' } }),
      // As much as they may say: of every building half of all it takes.
      upkeep: () => ({
        repairs: { ...mapOf(BUILDS, ([, { takes }]) => mapOf(takes, ([, count]) => Math.ceil(count / 2))), ...equipment },
        wears: { make: 1, day: 1 },
        unusedMs: mapOf(BUILDS, ([kind]) => (kind === 'workbench' ? 3 : 7) * DAY_MS),
      }),
    });
    const building = wholeText('building');
    expect(building).toContain('A smithy: 60 wood, with a hammer, 25 minutes.');
    expect(building).toContain('Each log or plank takes 25 seconds with a mallet, or with bare hands where they will do, and 0.5% of your energy.');
    expect(building).toContain('nobody works on or brings anything to for 1 town day is gone');
    expect(building).toMatch(/To mend what is worn out takes 50% of what it was built of, rounded up, for a building or furniture, .*10 wood for a lean-to, a stove, .*and less for what is less worn\./);
    expect(building).toContain("Unused for 7 town days, it is anyone's to take down.");
    expect(building).toMatch(/once it is empty, its furniture too, with no coins set aside there and no bed paid for tonight\. .*\nWhat is in an abandoned one is anyone's, and lost as it is taken down\./);
    for (const book of ALL) expect({ book, over: Math.max(0, wholeText(book).length - LONGEST) }).toEqual({ book, over: 0 });
    expect(building).not.toMatch(/for a workbench/);
    expect(wholeText('tools')).toMatch(/takes 5 wood for a workbench, .*\nUnused for 3 town days, it is anyone's to take down\. Used is: worked at, .* or its owner or a guest who paid is there\./);
    expect(wholeText('mining')).toContain('A copper rock: 4 copper ore, 4 minutes with a wooden pickaxe. A better one takes less time. The rock is back after 3 town days.');
  } finally {
    for (const key of ['raising', 'rocks', 'upkeep'] as const) delete NUMBERS[key];
    Object.assign(NUMBERS, before);
  }
});

// ---------------------------------------------------------------------------
// The shelf
// ---------------------------------------------------------------------------

test('the books on building tell the whole rule of where one may build (ground.ts, gap.ts)', () => {
  const text = wholeText('building');
  expect(text).toContain('It may stand on grass, with flowers in it or none, and on ground where trees were cut down, with a gap one cell wide');
  expect(text).toContain('No tree grows back there.');
  expect(wholeText('tools')).toContain('It may stand on grass, with flowers in it or none, and on ground where trees were cut down, with a gap one cell wide');
  expect(wholeText('woodcutting')).toContain('It does not grow back while something is built on its ground or in the gap round it, and takes its full time once that is gone.');
  for (const book of ['building', 'tools']) expect(wholeText(book)).not.toContain('plain grass');
  for (const rule of ['With none asked, only the owner may.', 'of each material, rounded down, is left where it stood.', 'What was paid for the day is given back if the thing is taken down, and else not.']) expect(wholeText('building')).toContain(rule);
});

test('every book has one layout, and the work in things comes of the game\'s numbers (town-p59.23)', () => {
  for (const book of ALL) expect({ book, parts: writeBook(book, { evenPaced: true }).map(({ text }) => text) }).toEqual({ book, parts: Object.values(LAYOUT) });
  const said = (book: string) => writeBook(book, { evenPaced: true }).flatMap(({ lines }) => lines).join('\n');
  expect(said('building')).toContain('30 planks are about 25 minutes of your own work, and a sawmill to do it in. A woodcutter takes about 17 minutes, so they are quickest from one.');
  // Too little to be worth a partner, so it is not claimed.
  expect(said('cooking')).toMatch(/A potato is about 34 seconds of your own work\. A farmer takes about 22 seconds\.$/m);
  expect(harvest('wheat')).toBe(59);
  expect([90_000, 150_000, 200_000, 75 * 60_000, 119.5 * 60_000].map(aboutText)).toEqual(['1 minute 30 seconds', '2 and a half minutes', '3 minutes', '1 hour 15 minutes', '2 hours']);
  const { ms } = RECIPES.plank;
  try {
    RECIPES.plank.ms = 3 * ms;
    expect(said('building')).toMatch(/30 planks are about 45 minutes of your own work/);
  } finally {
    RECIPES.plank.ms = ms;
  }
  // With no trades in the chapter nobody is quicker, and none is said to be.
  for (const book of ALL) expect(wholeText(book)).not.toMatch(/quickest|two thirds/);
});

test('the farming book says how many cells feed a person, by what the crops give now', () => {
  const said = () => wholeText('farming');
  expect(said()).toContain('To feed one person all the time takes about 5 cells of wheat, 4 of potatoes, 4 of pumpkins or 5 of cabbages,');
  expect(said()).toContain('through a hard winter of 14 town days takes about 10 cells of wheat, 11 of potatoes, 5 of pumpkins or 11 of cabbages,');
  const { yields } = CROPS.pumpkin;
  try {
    CROPS.pumpkin.yields = () => 1;
    expect(said()).toMatch(/all the time takes about .* 16 of pumpkins or/);
    expect(said()).toMatch(/hard winter of .* 22 of pumpkins or/);
  } finally {
    CROPS.pumpkin.yields = yields;
  }
});

test('no book tells a price of the stand; and what a hard winter stops is in the books of the trades it touches (town-eno.39)', () => {
  for (const book of ALL) expect(wholeText(book)).not.toMatch(/\d+ coins?\b/);
  expect(ALL.filter((book) => /hard winter/.test(wholeText(book)))).toEqual(['fishing', 'farming', 'woodcutting', 'cooking']);
});

test('whoever bought a book before a part of it became another has that one too, and who buys it now has not', () => {
  const has = (books: string[]) => ALL.filter((book) => hasBought({ books }, book));
  expect([['farming'], ['cooking'], ['tools'], ['building'], ['fishing'], []].map(has)).toEqual([['farming', 'baking'], ['cooking', 'baking'], ['woodcutting', 'tools'], ['woodcutting', 'building'], ['fishing'], []]);
  const t = coinsTown([{ id: 'p:1', coins: 25 }], { things: [SHELF] });
  t.attempt('buy', { playerId: 'p:1', book: 'farming' });
  expect(has(t.p('p:1').books!)).toEqual(['farming']);
  expect(t.attempt('buy', { playerId: 'p:1', book: 'baking' })).toBe('done');
  expect(has(t.p('p:1').books!)).toEqual(['farming', 'baking']);
});

test('a book is no longer than an agent can afford to read, and reads as sentences', () => {
  for (const book of ALL) {
    expect({ book, over: Math.max(0, wholeText(book).length - LONGEST) }).toEqual({ book, over: 0 });
    for (const { line } of linesOf(book)) expect(line).toMatch(/^[A-Z\d].*\.$/);
    expect(wholeText(book)).not.toMatch(/undefined|NaN|Infinity|\[object|  /);
  }
});

test('Still Waters, as it is read', () => {
  const lines = linesOf('fishing').map(({ line }) => line);
  const { mean, deviation, least, most } = CATCH;
  expect(lines).toContain(`Raw fish: a bite usually takes ${timeText(mean)}. Two in three come between ${timeText(mean - deviation)} and ${timeText(mean + deviation)}, none before ${timeText(least)} and none after ${timeText(most)}.`);
  expect(lines).toContain('Cooked, a fish is a meal: "The Hearth Cookbook" tells how, at a lit campfire.');
  expect([1.5 * DAY_MS, 90_000, 5 * 60_000].map(timeText)).toEqual(['1.5 town days', '1 minute 30 seconds', '5 minutes']);
});

test('one book a trade, at the owner\'s prices, asked for by its word or its title', () => {
  expect(Object.entries(BOOKS).map(([book, { title, price }]) => [book, title, price])).toEqual([
    ['fishing', "Still Waters: An Angler's Notes", 5],
    ['farming', "The Tiller's Almanac", 10],
    ['woodcutting', 'From Stump to Plank', 10],
    ['cooking', 'The Hearth Cookbook', 10],
    ['baking', 'Daily Bread', 10],
    ['tools', "A Toolmaker's Primer", 10],
    ['building', 'From Logs to Lodgings', 10],
    ['mining', "Veins and Seams: A Prospector's Guide", 10],
    ['smithing', 'Hammer and Tongs', 25],
  ]);
  for (const book of ALL) for (const name of [book, `the ${book} book`, TITLES[book], TITLES[book].toUpperCase(), TITLES[book].replace("'", '’'), TITLES[book].split(': ')[0]]) expect(bookNamed(name)).toBe(book);
  expect(['poems', '', 'the'].map((name) => bookNamed(name))).toEqual([undefined, undefined, undefined]);
  // By the word it is bought by, which no title gives away.
  expect(shelfText(booksView({ books: ['farming'] }))).toContain("The Tiller's Almanac (farming), bought; From Stump to Plank (woodcutting), 10 coins; The Hearth Cookbook (cooking), 10 coins");
  expect(whichBook({ books: ['smithing', 'farming 2'] })).toBe('Say which book: town read farming, town read smithing.');
  expect(whichBook({})).toBe("You haven't bought a book yet: town buy <book> buys one.");
});

test('a CLI from before these trades has the books of what it had, and reads of a fire pit where a newer one reads of a campfire', () => {
  const known = knowsBook(RELEASED_CONTRACT);
  expect(ECONOMY_CONTRACT).toBe(RELEASED_CONTRACT);
  const shelf = shelfFor({ books: booksView({ books: ['mining'] }), text: '', actions: ['buy fishing', 'buy farming', 'read mining'] }, RELEASED_CONTRACT);
  expect(shelf).toMatchObject({ text: "The Tiller's Almanac (farming), 10 coins; The Hearth Cookbook (cooking), 10 coins; Daily Bread (baking), 10 coins", actions: ['buy farming'] });
  expect(shelf.books).toEqual([
    { book: 'farming', title: "The Tiller's Almanac", price: 10, bought: false },
    { book: 'cooking', title: 'The Hearth Cookbook', price: 10, bought: false },
    { book: 'baking', title: 'Daily Bread', price: 10, bought: false },
  ]);
  expect([bookNamed('mining', known), bookNamed('farming', known)]).toEqual([undefined, 'farming']);
  expect(wholeText('cooking', RELEASED_CONTRACT)).toMatch(/at a lit fire pit/);
  expect(wholeText('cooking', RELEASED_CONTRACT)).not.toMatch(/campfire|stove|house's/);
  expect(wholeText('cooking')).not.toMatch(/fire pit/);
});

test('a book is sold at no more than its reader was told, by the engine too, and at what it costs if that is less (town-0jt.2)', () => {
  const buyer = () => coinsTown([{ id: 'p:1', coins: 25 }], { things: [SHELF] });
  const t = buyer();
  expect(t.attempt('buy', { playerId: 'p:1', book: 'farming', price: 9, answered: { character: 'human p:1' } })).toBe("Can't buy: dearer");
  expect([t.p('p:1').coins, t.p('p:1').books]).toEqual([25, undefined]);
  expect(t.events('notDone').map((e) => e.data)).toMatchObject([{ command: 'buy', reason: 'dearer', why: 'The book "The Tiller\'s Almanac" costs 10 coins now.' }]);
  for (const price of [10, 30, undefined]) {
    const paid = buyer();
    expect([paid.attempt('buy', { playerId: 'p:1', book: 'farming', ...(price ? { price } : {}) }), paid.p('p:1').coins]).toEqual(['done', 15]);
  }
});

test('a book is paid for once, and stays with its character as they die, leave and come back (criteria 2, 5)', () => {
  const t = coinsTown([{ id: 'p:1', coins: 25, hunger: { value: 0, level: 2 }, body: { conditions: [] } }], { things: [SHELF] });
  expect(['farming', 'farming'].map((book) => t.attempt('buy', { playerId: 'p:1', book }))).toEqual(['done', "Can't buy: bought"]);
  expect([t.p('p:1').coins, t.p('p:1').books]).toEqual([15, ['farming 2']]);
  expect(t.events('bookBought').map((e) => e.data)).toMatchObject([{ book: 'farming', coins: 10, character: 'human p:1' }]);
  t.input('startChapter');
  t.input('endChapter');
  t.p('p:1').coins = 3;
  t.p('p:1').body = { conditions: [conditionAt('starvation', 99.99999)] };
  t.pass(1000);
  // Dead: the coins are gone, and the book is not.
  expect([t.p('p:1').coins, t.p('p:1').books]).toEqual([0, ['farming 2']]);
  expect(t.events('died')).toHaveLength(1);
  t.input('leave', { playerId: 'p:1' });
  const [kept] = t.game.takeDiff().keptCoins!;
  expect(kept.books).toEqual(['farming 2']);
  t.input('join', { name: 'Rosa', character: 'f1', description: '', tokenIdentifier: 'human p:1', books: kept.books });
  expect([...t.game.world.players.values()].map((p) => p.serialize().books)).toEqual([['farming 2']]);
});

test('every kind of thing on a map is told as itself, and one that this server does not know is not told', () => {
  const kinds = [...Object.keys(THING_KINDS).filter((k) => k !== 'tilled soil' && k !== 'water' && !Object.hasOwn(STACK_KINDS, k)), 'sundial'];
  const told = thingsInView({
    from: { x: 9, y: 5 }, things: kinds.map((kind) => ({ id: kind, kind, cells: [[9, 5], [8, 5]] })), states: new Map(), places: [],
    eaterOf: () => undefined, nameOf: (id) => id, canSeePlayer: () => true,
  });
  expect(told.map((t) => t.kind)).toContain('bookshelf');
  expect(told.map((t) => t.kind)).not.toContain('sundial');
  expect(told.filter((t) => t.state === 'berries' || t.actions.some((a) => a.startsWith('eat'))).map((t) => t.kind)).toEqual(['berry bush']);
});
