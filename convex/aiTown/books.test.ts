// The bookshelf (town-0jt.2): what the books say, from the game's own tables, and what stays with a character. What
// players are told by the commands is in convex/town.test.ts.
import { BOOKS, timeText } from './books';
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { CROPS } from './soil';
import { RECIPES } from './recipes';
import { STACK_KINDS } from './stacks';
import { THING_KINDS, thingsInView } from './things';

const SHELF = { id: 'bookshelf:1', kind: 'bookshelf', cells: [[9, 4]] };
const said = (book: string) => BOOKS[book].write().flatMap((s) => s.lines);

test('the books tell the real numbers (criteria 6, 7)', () => {
  expect(said('farming')).toEqual([
    'A town day is 60 minutes.',
    'A crop grows only while it is watered. One newly sown waits for its first watering, and one whose watering has run out waits as it is; a ripe one needs no water.',
    'Wheat is ripe after 7 town days of being watered. A watering lasts 2 town days, and after 7 town days without water it withers.',
    'What a cell of wheat gives goes by how many of the 4 cells beside it are of the same field: 1 with 0 or 1, 2 with 2 or 3, 3 with 4.',
    'Potato is ripe after 4 town days of being watered. A watering lasts 4 town days, and after 7 town days without water it withers.',
    'A cell of potato gives 2, whatever is beside it.',
    'Pumpkin is ripe after 10 town days of being watered. A watering lasts 1 town day, and after 7 town days without water it withers.',
    'A cell of pumpkin gives 1, whatever is beside it.',
    'Tilling a cell usually takes 20 seconds, sowing one 5 seconds, watering one 1 minute, and harvesting one 2 seconds. A bucket waters 5 cells.',
    'Soil that was never planted is grass again after 1 town day, and soil that has grown a crop 7 town days after it was harvested.',
  ]);
  expect(said('cooking')).toEqual([
    'Flour: 1 wheat, at a windmill. Each usually takes 1 second.',
    'Bread: 1 flour and 1 water, put into it, at a lit oven. Each usually takes 20 seconds.',
    'Fish tacos: 1 flour, 1 water and 1 cooked fish, put into it, at a lit oven. Each usually takes 1 minute.',
    'Blueberry muffin: 1 flour, 1 water and 1 berry, put into it, at a lit oven. Each usually takes 3 minutes.',
    'Pumpkin pie: 1 flour, 1 water and 1 pumpkin, put into it, at a lit oven. Each usually takes 5 minutes.',
    'Cooked fish: 1 raw fish, out of your arms, at a lit fire pit. Each usually takes 1 minute.',
    'Baked potato: 1 potato, put into it, at a lit fire pit. Each usually takes 30 seconds.',
    'Pumpkin soup: 1 pumpkin and 1 water, put into it, at a lit fire pit. Each usually takes 1 minute.',
    'Fish stew: 1 cooked fish, 1 potato and 1 water, put into it, at a lit fire pit. Each usually takes 3 minutes.',
    'A town day is 60 minutes.',
    'Bread keeps 7 town days in a room, and 2 town days out in the town.',
    'Raw fish keeps 2 town days in a room, and 1 town day out in the town.',
    'Cooked fish keeps 4 town days in a room, and 2 town days out in the town.',
    'Berries keep 3 town days in a room, and 2 town days out in the town.',
    'Baked potato keeps 4 town days in a room, and 2 town days out in the town.',
    'Pumpkin soup keeps 3 town days in a room, and 2 town days out in the town.',
    'Fish stew keeps 5 town days in a room, and 2 town days out in the town.',
    'Fish tacos keep 3 town days in a room, and 2 town days out in the town.',
    'Blueberry muffin keeps 7 town days in a room, and 2 town days out in the town.',
    'Pumpkin pie keeps 10 town days in a room, and 3 town days out in the town.',
    'The feelings that different foods leave add up. All your feelings together make you content from 15, and happy from 35.',
    'Bread fills you up and lifts your spirits by 10, for 1 town day.',
    'Cooked fish fills you up and lifts your spirits by 5, for 1 town day.',
    'Baked potato fills you up and lifts your spirits by 5, for 1 town day.',
    'Pumpkin soup fills you up and lifts your spirits by 10, for 1 town day.',
    'Fish tacos fill you up and lift your spirits by 10, for 1 town day.',
    'Fish stew fills you up and lifts your spirits by 15, for 1 town day.',
    'Blueberry muffin fills you up and lifts your spirits by 15, for 1 town day.',
    'Pumpkin pie fills you up and lifts your spirits by 20, for 1 town day.',
    'Berries fill 25% of you and leave no feeling.',
    'The same food again and again lifts your spirits less: the first gives all it can, and the next ones 67%, 33% and nothing. Eaten again while its feeling lasts, it adds nothing to it, and counts all the same.',
    'Each town day without that food takes it one step back. The town day that begins with eating it is not one without it.',
  ]);
  expect([1.5 * DAY_MS, 90_000].map(timeText)).toEqual(['1.5 town days', '1 minute 30 seconds']);
});

test('a new crop, food or recipe is in them by its row', () => {
  const [oven, bread] = [RECIPES.bread, STACK_KINDS.bread];
  try {
    CROPS.leek = { ...CROPS.wheat, ripensMs: 2 * DAY_MS, yields: () => 4 };
    STACK_KINDS['leek pie'] = { ...bread, keepsMs: DAY_MS, keepsOutdoorsMs: DAY_MS / 2 };
    RECIPES['leek pie'] = { ...oven, takes: ['leek', 'flour', 'water'] };
    expect(said('farming')).toEqual(expect.arrayContaining([expect.stringMatching(/^Leek is ripe after 2 town days of being watered\./), 'A cell of leek gives 4, whatever is beside it.']));
    expect(said('cooking')).toEqual(
      expect.arrayContaining(['Leek pie: 1 leek, 1 flour and 1 water, put into it, at a lit oven. Each usually takes 20 seconds.', 'Leek pie keeps 1 town day in a room, and 30 minutes out in the town.']),
    );
  } finally {
    delete CROPS.leek;
    delete STACK_KINDS['leek pie'];
    delete RECIPES['leek pie'];
  }
});

test('a book is paid for once, and stays with its character as they die, leave and come back (criteria 2, 5)', () => {
  const t = coinsTown([{ id: 'p:1', coins: 25, hunger: { value: 0, level: 2 }, health: { value: 100, level: 0 } }], { things: [SHELF] });
  expect(['farming', 'farming'].map((book) => t.attempt('buy', { playerId: 'p:1', book }))).toEqual(['done', "Can't buy: bought"]);
  expect([t.p('p:1').coins, t.p('p:1').books]).toEqual([15, ['farming']]);
  expect(t.events('bookBought').map((e) => e.data)).toMatchObject([{ book: 'farming', coins: 10, character: 'human p:1' }]);
  t.input('startChapter');
  t.input('endChapter');
  t.p('p:1').coins = 3;
  t.p('p:1').health!.value = 0;
  t.pass(1000);
  // Dead: the coins are gone, and the book is not.
  expect([t.p('p:1').coins, t.p('p:1').books]).toEqual([0, ['farming']]);
  expect(t.events('died')).toHaveLength(1);
  t.input('leave', { playerId: 'p:1' });
  const [kept] = t.game.takeDiff().keptCoins!;
  expect(kept.books).toEqual(['farming']);
  t.input('join', { name: 'Rosa', character: 'f1', description: '', tokenIdentifier: 'human p:1', books: kept.books });
  expect([...t.game.world.players.values()].map((p) => p.serialize().books)).toEqual([['farming']]);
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
