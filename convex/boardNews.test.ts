// What is on the board, told to who passes it, and to a writer whose notice is about to come down (town-7wv): with the engine
// taking its steps, and the player API's own commands.
import { onBoard } from './aiTown/boardNews';
import { HOUR, boardTown } from './boardNews.forTests';
import { hire } from './town';

const BOARD = "You see the board by Bram's house at (18, 1).";

test('who comes into view of the board is told what is new on it, by name, once so that it interrupts, until they read it', async () => {
  const t = await boardTown();
  await t.put('Bram', 'Reapers "wanted", 2 coins a day', 'Ask at my house.');
  const first = await t.pass('Rosa');
  expect(first.told).toMatchObject({ trust: 'untrusted', board: { new: ['a notice from Bram, "Reapers \'wanted\', 2 coins a day"'], more: 0, known: { notices: 0, goods: 0 } } });
  expect(first.told.text).toMatch(/^You see the board by Bram's house at \(18, 1\)\. New on it: a notice from Bram, "Reapers 'wanted', 2 coins a day"\.$/);
  expect(first.told.text).not.toContain('Ask at my house');
  expect(first.base).toBeGreaterThan(0);
  // Unread it is still told as new, and interrupts no more.
  const again = await t.pass('Rosa');
  expect([again.told.text, again.base]).toEqual([first.told.text, 0]);
  await t.readBoard('Rosa');
  const known = await t.pass('Rosa');
  expect([known.told.text, known.base]).toEqual([`${BOARD} There is still 1 notice.`, 0]);
  // Renewed, it is no news; with other words it is.
  await t.renew('Bram');
  expect((await t.pass('Rosa')).base).toBe(0);
  await t.put('Bram', 'Sowers wanted');
  const changed = await t.pass('Rosa');
  expect(changed.told.text).toContain('New on it: a notice from Bram, "Sowers wanted".');
  expect(changed.base).toBeGreaterThan(0);
});

test('one’s own is left out, and with nothing else on the board it is told as it always was', async () => {
  const t = await boardTown();
  const empty = await t.pass('Bram');
  await t.put('Bram', 'Mine');
  const own = await t.pass('Bram');
  expect([empty.told.text, own.told.text]).toEqual([BOARD, BOARD]);
  expect(empty.base).toBeGreaterThan(0);
  expect(own.told).not.toHaveProperty('trust');
});

test('goods are new by kind and counter, not by count or price; three things are named, and the rest first the next time', async () => {
  const t = await boardTown();
  await t.put('Bram', 'Come by');
  await t.shelve('Bram', { bread: 3, flour: 2, plank: 1 });
  const first = await t.pass('Rosa');
  expect(first.told.text).toMatch(/New on it: a notice from Bram, "Come by", bread for sale by Bram at the market counter, and flour for sale by Bram at the market counter\. 1 more thing is new\.$/);
  const second = await t.pass('Rosa');
  expect(second.told.board.new[0]).toBe("planks for sale by Bram at the market counter");
  expect(second.base).toBeGreaterThan(0);
  await t.readBoard('Rosa');
  await t.shelve('Bram', { bread: 30, flour: 2, plank: 1 }, 9);
  const known = await t.pass('Rosa');
  expect([known.told.text, known.base]).toEqual([`${BOARD} There is still 1 notice and 3 kinds of goods for sale or wanted.`, 0]);
});

test('a new job for anyone is told in passing, marked as a player\'s words, and not to its hirer (town-g8u.23)', async () => {
  const t = await boardTown();
  await t.db.patch(t.worldId, { chapter: { id: 5, firstDay: 1, days: 168 } });
  await t.change('Bram', { position: { x: 17, y: 2 } });
  await t.as('Bram', hire, { name: 'anyone', words: 'mend the "old" fence', by: 3, after: { what: 'coins', count: 2 } });
  await t.engine();
  const first = await t.pass('Rosa');
  expect(first.told).toMatchObject({ trust: 'untrusted', board: { new: [expect.stringMatching(/^a job from Bram.*"mend the 'old' fence"/)] } });
  expect(first.base).toBeGreaterThan(0);
  expect((await t.pass('Bram')).told.text).toBe(BOARD);
  await t.readBoard('Rosa');
  const known = await t.pass('Rosa');
  expect([known.told.text, known.base]).toEqual([`${BOARD} There is still 1 job to take.`, 0]);
});

test('goods at a counter of one’s own are told by whose it is', () => {
  const shelf = { counter: 'counter:1', who: { character: 'c:1', name: 'Bram' }, wares: [], orders: [{ kind: 'bread', price: 1, left: 2 }], waiting: [] };
  expect(onBoard([], [{ name: "Bram's bakery", at: { x: 1, y: 1 }, shelves: [shelf], shared: false }])).toMatchObject([{ says: "bread wanted at Bram's counter" }]);
});

test('a CLI from before notices is told of the board as ever', async () => {
  const t = await boardTown();
  await t.put('Bram', 'Hello');
  await t.onContract('Rosa', '0.4.17');
  const { data } = await t.passed('Rosa');
  expect(data).not.toHaveProperty('board');
  expect(data).not.toHaveProperty('isBoard');
});

test('its writer is told once, half a town day before it comes down, and can renew it at the board for seven days from then', async () => {
  const t = await boardTown();
  await t.put('Bram', 'Bread at my door');
  await t.later(6.5 * 24 * HOUR - 1);
  expect(await t.ending()).toEqual([]);
  await t.later(1);
  expect(await t.ending()).toEqual([{ player: 'Bram', text: 'Your notice "Bread at my door" comes down from the board within half a town day. Next to the board, town notice renew keeps it up for 7 days more.' }]);
  await t.later(1);
  expect(await t.ending()).toEqual([]);
  expect((await t.renew('Bram')).text).toBe('Your notice stays on the board for 7 days from now: "Bread at my door"');
  await t.later(6.4 * 24 * HOUR);
  expect([await t.ending(), await t.up()]).toEqual([[], ['Bread at my door']]);
  await t.later(0.1 * 24 * HOUR);
  expect(await t.ending()).toHaveLength(1);
});

test('a writer who is away is told as they come back, even once it has come down', async () => {
  const t = await boardTown();
  await t.put('Bram', 'Bread at my door');
  const back = await t.leave('Bram');
  await t.later(6.5 * 24 * HOUR);
  await t.later(24 * HOUR);
  // Another going up clears away what is over, but not this.
  await t.put('Rosa', 'Mine');
  expect([await t.ending(), await t.up()]).toEqual([[], ['Mine']]);
  await back();
  expect(await t.ending()).toEqual([{ player: 'Bram', text: 'Your notice "Bread at my door" has come down from the board: its 7 days were over.' }]);
  await t.later(1);
  expect(await t.ending()).toEqual([]);
});

test('one put up before writers were told is told of in time too', async () => {
  const t = await boardTown();
  await t.put('Bram', 'Old');
  await t.db.patch(t.rows('notices')[0]._id, { title: undefined, text: 'Old', tellAt: undefined });
  await t.later(1);
  expect(await t.ending()).toEqual([]);
  await t.later(6.5 * 24 * HOUR);
  expect(await t.ending()).toHaveLength(1);
});
