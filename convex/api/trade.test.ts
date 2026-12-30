// What the player API answers and shows of what characters let and sell to each other (epic town-r1r, town-beo.21). The rules
// are tested in aiTown/rents.test.ts, and that the engine does the same in commands.test.ts.
import { jest } from '@jest/globals';
import { BUSY_NOW, RELEASED_CONTRACT, busySpot, idOf } from '../aiTown/busySpot.forTests';
import { SAWMILL_CONTRACT } from '../contract';
import { buy, collect, grab, look, price, put, rent, saw, sellOrRefuse as sell, stock, want } from '../town';
import { memoryDb } from '../util/memoryDb.forTests';
import { countersNow } from '../world';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(BUSY_NOW));
afterEach(() => void jest.restoreAllMocks());

/** Theo beside Tess, and by them an oven that is Tess's. */
async function atOven(asked?: number) {
  const spot = await busySpot();
  await spot.standAt('Theo', { x: 40, y: 21 });
  await spot.change('Theo', { coins: 5, farming: undefined, commitment: undefined });
  await spot.putUp({ id: 'oven:39,20', kind: 'oven', x: 39, y: 20, owner: { character: spot.characterOf('Tess'), name: 'Tess' }, ...(asked ? { price: asked } : {}) });
  const as = (name: string, fn: any, args: object = {}, contract = SAWMILL_CONTRACT) => spot.on(contract)(name, fn, args);
  const refused = (name: string, fn: any, args: object = {}, contract?: string) => as(name, fn, args, contract).then((done: unknown) => ({ done }), (e: any) => e.data);
  const oven = async (name: string) => (await as(name, look)).things.find((t: any) => t.kind === 'oven');
  return { ...spot, as, refused, oven };
}

describe('what an owner asks for the use of what is theirs (town-r1r.4)', () => {
  test('look tells whose it is, who may use it, and what can be done about it', async () => {
    const t = await atOven();
    expect(await t.oven('Tess')).toMatchObject({ text: expect.stringMatching(/It is yours\. Nobody else may use it\.$/), actions: expect.arrayContaining(['price']) });
    const shut = await t.oven('Theo');
    expect(shut.text).toMatch(/Tess's oven\. Tess lets nobody else use it\.$/);
    expect([shut.actions.includes('rent'), shut.actions.includes('price'), 'rent' in shut]).toEqual([false, false, false]);
  });

  test('a price is set, and others pay it to them; each reply goes by what was sent before the engine took it in', async () => {
    const t = await atOven();
    expect(await t.refused('Theo', rent)).toBe("That is Tess's oven, and Tess lets nobody else use it.");
    expect(await t.as('Tess', price, { coins: 3 })).toEqual({ did: 'priced', id: 'oven:39,20', kind: 'oven', price: 3, text: 'You ask 3 coins a day for the use of your oven. Next to it, town rent pays it.' });
    expect(await t.oven('Theo')).toMatchObject({ rent: { price: 3, paid: false, text: '3 coins a day, not paid for today' }, actions: expect.arrayContaining(['rent']) });
    expect(await t.as('Theo', rent)).toMatchObject({ did: 'rented', kind: 'oven', paid: 3, coins: 2, text: 'You paid 3 coins. You can bake here until morning.' });
    expect((await t.as('Tess', look)).me.coins).toBe(17);
    expect(await t.oven('Theo')).toMatchObject({ rent: { price: 3, paid: true } });
    expect(await t.as('Tess', price)).toMatchObject({ price: null, text: 'Nobody else may use your oven now. Whoever has paid for today may until morning.' });
    expect(await t.refused('Theo', rent)).toBe('You have paid for the oven today. You can bake here until morning.');
    expect(await t.sent()).toMatchObject([
      { name: 'price', args: { playerId: idOf('Tess'), thing: 'oven:39,20', price: 3 } },
      { name: 'rent', args: { playerId: idOf('Theo'), thing: 'oven:39,20' } },
      { name: 'price', args: { playerId: idOf('Tess'), thing: 'oven:39,20' } },
    ]);
  });

  test('they pay no more than they were told, by look or by the reply, and less if it is less by now', async () => {
    const t = await atOven(3);
    expect(await t.refused('Theo', rent, { price: 2 })).toBe('The oven costs 3 coins a day now.');
    await t.change('Theo', { coins: 9 });
    expect(await t.as('Theo', rent, { price: 4 })).toMatchObject({ paid: 3, coins: 6 });
    // Tess asks more before the engine takes it in: it holds to what they were told.
    expect(await t.sent()).toMatchObject([{ name: 'rent', args: { thing: 'oven:39,20', price: 3 } }]);
  });

  test('with two things to let in reach they say which, as they do for put', async () => {
    const t = await atOven(3);
    const owner = { character: t.characterOf('Tess'), name: 'Tess' };
    await t.putUp({ id: 'saw-bench:39,22', kind: 'saw bench', x: 39, y: 22, owner, price: 2 });
    expect(await t.refused('Theo', rent)).toBe('More than one thing to rent is within reach. Say which: town rent oven, town rent saw bench.');
    expect(await t.refused('Theo', rent, { kind: 'chest' })).toBe('"chest" is nothing that is rented.');
    expect(await t.refused('Theo', rent, { kind: 'bed' })).toMatch(/^There's no bed to rent within reach/);
    expect(await t.as('Theo', rent, { kind: 'Saw Bench' })).toMatchObject({ did: 'rented', kind: 'saw bench', paid: 2 });
    expect(await t.refused('Theo', rent, { kind: 'saw bench' })).toBe('You have paid for the saw bench today. You can saw here until morning.');
    // One is left that they owe for, so there is nothing to choose.
    expect(await t.as('Theo', rent)).toMatchObject({ kind: 'oven', paid: 3 });
    expect(await t.sent()).toMatchObject([{ args: { thing: 'saw-bench:39,22' } }, { args: { thing: 'oven:39,20' } }]);
    const released = await atOven(3);
    await released.putUp({ id: 'saw-bench:39,22', kind: 'saw bench', x: 39, y: 22, owner, price: 2 });
    // An older CLI, which can't say, pays for the nearest, as ever.
    expect(await released.as('Theo', rent, {}, RELEASED_CONTRACT)).toMatchObject({ did: 'rented' });
  });

  test('who is shut out takes out again what they put in, and only that', async () => {
    const t = await atOven();
    const shares = [{ character: t.characterOf('Theo'), count: 4 }, { character: t.characterOf('Tess'), count: 2 }];
    // Theo paid for yesterday, and since then Tess lets nobody in.
    await t.putUp({ id: 'oven:39,20', kind: 'oven', x: 39, y: 20, owner: { character: t.characterOf('Tess'), name: 'Tess' }, state: { flour: 6 } });
    await t.setWorld({ putBy: [{ id: 'oven:39,20', what: 'flour', shares }] } as object);
    await t.change('Theo', { carrying: { kind: 'flour', count: 1 } } as object);
    await t.change('Tess', { carrying: undefined } as object);
    expect(await t.refused('Theo', put)).toBe("That is Tess's oven, and Tess lets nobody else use it.");
    expect((await t.oven('Theo')).actions).toEqual(['grab flour']);
    expect(await t.refused('Theo', grab, { kind: 'flour', count: 5 })).toBe('Only 4 flour in this oven is yours.');
    expect(await t.as('Theo', grab, { kind: 'flour', count: 3 })).toMatchObject({ kind: 'flour', taken: 3, left: 1, from: 'oven', holding: { kind: 'flour', count: 4 } });
    // Each goes by what was sent before.
    expect(await t.as('Theo', grab, { kind: 'flour' })).toMatchObject({ taken: 1, left: 0, holding: { count: 5 } });
    expect(await t.refused('Theo', grab, { kind: 'flour' })).toBe('The flour in this oven is not yours to take: you put none in.');
    expect((await t.oven('Theo')).actions).toEqual([]);
    expect((await t.oven('Tess')).actions).toContain('grab flour');
    expect(await t.as('Tess', grab, { kind: 'flour' })).toMatchObject({ taken: 2, left: 0 });
    // An older CLI knows of no such thing.
    expect((await t.as('Tess', look, {}, RELEASED_CONTRACT)).things.flatMap((x: any) => x.actions)).not.toContain('grab flour');
    expect(await t.sent()).toMatchObject([{ name: 'grab', args: { kind: 'flour', count: 3, from: 'oven:39,20' } }, { name: 'grab' }, { name: 'grab' }]);
  });

  test('an owner is offered what a guest left in their oven, and told how much there is, not whose', async () => {
    const t = await atOven();
    await t.putUp({ id: 'oven:39,20', kind: 'oven', x: 39, y: 20, owner: { character: t.characterOf('Tess'), name: 'Tess' }, state: { flour: 6 } });
    await t.setWorld({ putBy: [{ id: 'oven:39,20', what: 'flour', shares: [{ character: t.characterOf('Theo'), count: 6 }] }] } as object);
    await t.change('Tess', { carrying: undefined } as object);
    expect((await t.oven('Tess')).actions).toContain('grab flour');
    expect(await t.refused('Tess', grab, { kind: 'flour', count: 7 })).toBe('There is only 6 flour in this oven.');
    expect(await t.as('Tess', grab, { kind: 'flour' })).toMatchObject({ taken: 6, left: 0, from: 'oven' });
  });

  test('what was put in a moment ago is offered back, before the engine has taken it in', async () => {
    const t = await atOven();
    await t.change('Tess', { carrying: { kind: 'flour', count: 4 } } as object);
    await t.as('Tess', put, { count: 3 });
    expect((await t.oven('Tess')).actions).toContain('grab flour');
    expect(await t.refused('Tess', grab, { kind: 'flour' }, RELEASED_CONTRACT)).toMatch(/^There's no flour within reach/);
    expect(await t.as('Tess', grab, { kind: 'flour' })).toMatchObject({ taken: 3, from: 'oven', holding: { count: 4 } });
  });

  test('refused: another\'s, no price, an older CLI, and nothing to let', async () => {
    const t = await atOven(9);
    expect(await t.refused('Theo', price, { coins: 3 })).toBe("That is Tess's oven. Only Tess sets a price for it.");
    expect(await t.refused('Tess', price, { coins: 0 })).toBe('A price is a whole number of coins, 1 or more. town price none lets nobody else use it.');
    expect(await t.refused('Theo', rent)).toBe('The oven costs 9 coins a day, and you have only 5 coins.');
    expect(await t.refused('Tess', price, { coins: 3 }, RELEASED_CONTRACT)).toBe('Setting a price needs a newer town CLI. Update the town CLI.');
    await t.standAt('Tess', { x: 35, y: 24 });
    expect(await t.refused('Tess', price, { coins: 3 })).toMatch(/^There's nothing within reach that can be let\./);
    expect(await t.sent()).toEqual([]);
  });
});

describe('sawing (town-r1r.2)', () => {
  const atBench = async (carrying: object | undefined) => {
    const t = await atOven();
    await t.putUp({ id: 'saw-bench:38,20', kind: 'saw bench', x: 38, y: 20, owner: { character: t.characterOf('Tess'), name: 'Tess' } });
    await t.change('Tess', { carrying } as object);
    return t;
  };
  test('saw says what it begins, and how many of the logs they carry it is for', async () => {
    const t = await atBench({ kind: 'wood', count: 5 });
    expect(await t.as('Tess', saw, { because: 'for a house' })).toMatchObject({ kind: 'plank', count: 5, already: false, raw: { kind: 'wood', count: 5 }, text: 'You begin to saw 5 planks.' });
    expect(await t.as('Tess', saw)).toMatchObject({ count: 5, already: true });
    const [{ name, args }] = await t.sent();
    expect([name, args]).toEqual(['saw', expect.objectContaining({ food: 'plank', because: 'for a house' })]);
    const more = await atBench({ kind: 'wood', count: 2 });
    expect(await more.as('Tess', saw, { count: 9 })).toMatchObject({ count: 2, asked: 9, text: 'You begin to saw 2 planks: you carry logs for only 2.' });
    const fewer = await atBench({ kind: 'wood', count: 5 });
    expect(await fewer.as('Tess', saw, { count: 2 })).toMatchObject({ count: 2, raw: { count: 5 }, text: 'You begin to saw 2 planks.' });
  });

  test('refused with the reason, which never says what a plank takes', async () => {
    const t = await atBench({ kind: 'wheat', count: 3 });
    expect(await t.refused('Tess', saw)).toBe("You're carrying 3 wheat, and a saw bench saws only logs. The book \"From Stump to Plank\" (woodcutting), at the bookshelf in the public house, tells what to make planks of.");
    await t.change('Tess', { carrying: undefined });
    expect(await t.refused('Tess', saw)).toBe(`You're not carrying any wood. The book "From Stump to Plank" (woodcutting), at the bookshelf in the public house, tells what to make planks of.`);
    await t.change('Theo', { position: { x: 38, y: 21 }, carrying: { kind: 'wood', count: 2 } });
    expect(await t.refused('Theo', saw)).toBe("That is Tess's saw bench, and Tess lets nobody else use it.");
    await t.standAt('Tess', { x: 42, y: 21 });
    expect(await t.refused('Tess', saw)).toMatch(/^There's no saw bench within reach\. Nearest: /);
    expect(await t.refused('Tess', saw, {}, RELEASED_CONTRACT)).toBe('Sawing needs a newer town CLI. Update the town CLI.');
  });
});

describe('counters (town-beo.21)', () => {
  /** Theo and Tess in reach of a counter that is Tess's. */
  const atCounter = async (tess: object = {}, theo: object = {}) => {
    const t = await atOven();
    await t.putUp({ id: 'counter:38,20', kind: 'counter', x: 38, y: 20, owner: { character: t.characterOf('Tess'), name: 'Tess' } });
    await t.standAt('Theo', { x: 39, y: 21 });
    await t.change('Tess', { carrying: undefined, coins: 14, ...tess } as object);
    await t.change('Theo', { carrying: undefined, ...theo } as object);
    const counter = async (name: string) => (await t.as(name, look)).things.find((x: any) => x.kind === 'counter');
    return { ...t, counter };
  };

  test('goods are put up for sale, look tells them, and another buys some; each reply goes by what was sent before', async () => {
    const t = await atCounter({ carrying: { kind: 'plank', count: 5 } });
    expect(await t.counter('Tess')).toMatchObject({ text: expect.stringContaining('Your counter. Nothing is for sale there or wanted.'), actions: ['stock', 'want'] });
    expect(await t.as('Tess', stock, { count: 4, price: 2 })).toMatchObject({ did: 'stocked', kind: 'plank', count: 4, price: 2, holding: { kind: 'plank', count: 1 }, text: 'You put 4 planks up for sale at 2 coins each.' });
    expect(await t.counter('Theo')).toMatchObject({ text: expect.stringContaining("Tess's counter. For sale: 4 planks at 2 coins each."), actions: ['buy plank'] });
    expect(await t.refused('Theo', buy, { what: 'planks', count: 2, price: 1 })).toMatch(/^The price of planks? is 2 coins each here now\.$/);
    expect(await t.as('Theo', buy, { what: 'planks', count: 2 })).toMatchObject({ did: 'bought', kind: 'plank', count: 2, from: 'Tess', price: 2, paid: 4, coins: 1, holding: { count: 2 }, text: 'You bought 2 planks from Tess for 4 coins.' });
    expect((await t.as('Tess', look)).me.coins).toBe(18);
    expect(await t.refused('Theo', buy, { what: 'plank' })).toBe('That costs 2 coins, and you have only 1 coin.');
    expect(await t.as('Tess', stock)).toMatchObject({ did: 'unstocked', text: 'You took 2 planks off sale. Next to the counter, town collect takes it into your arms.' });
    expect(await t.as('Tess', collect)).toMatchObject({ did: 'collected', kind: 'plank', count: 2, left: 0, holding: { count: 3 } });
    expect((await t.sent()).map((i: { name: string }) => i.name)).toEqual(['stock', 'buyWare', 'unstock', 'fetch']);
  });

  test('goods are asked for, and whoever brings them is paid out of what was set aside; the rest comes back', async () => {
    const t = await atCounter({}, { carrying: { kind: 'wood', count: 5 } });
    expect(await t.as('Tess', want, { count: 4, what: 'logs', price: 3 })).toMatchObject({ did: 'wanted', kind: 'wood', count: 4, setAside: 12, coins: 2 });
    expect(await t.counter('Theo')).toMatchObject({ text: expect.stringContaining('Wanted: 4 wood at 3 coins each.'), actions: ['sell'] });
    expect(await t.as('Theo', sell, { count: 3 })).toMatchObject({ kind: 'wood', sold: 3, to: 'counter', paid: 9, coins: 14, holding: { count: 2 }, text: 'You brought 3 wood that Tess asked for, and were paid 9 coins.' });
    expect(await t.counter('Tess')).toMatchObject({ text: expect.stringContaining('Waiting there for you: 3 wood.'), actions: expect.arrayContaining(['collect', 'want none']) });
    expect(await t.as('Tess', want)).toMatchObject({ did: 'calledOff', back: 3, coins: 5 });
    expect(await t.as('Tess', collect, { count: 2 })).toMatchObject({ kind: 'wood', count: 2, left: 1 });
  });

  test('what is for sale, wanted and waiting is told as data too, in look and in every reply, so that the next command can name it', async () => {
    const t = await atCounter({ carrying: { kind: 'plank', count: 5 } }, { carrying: { kind: 'wood', count: 5 } });
    const planks = (count: number, whose: object) => ({ kind: 'plank', count, told: `${count} plank${count === 1 ? '' : 's'}`, price: 2, ...whose });
    const wood = (count: number, whose: object) => ({ kind: 'wood', count, told: `${count} wood`, price: 3, ...whose });
    const tess = { who: 'Tess' };
    const mine = { who: 'Tess', mine: true };
    expect((await t.counter('Theo')).counter).toEqual({ forSale: [], wanted: [], waiting: [] });
    expect((await t.as('Tess', stock, { count: 4, price: 2 })).counter).toEqual({ forSale: [planks(4, mine)], wanted: [], waiting: [] });
    expect((await t.as('Tess', want, { count: 2, what: 'wood', price: 3 })).counter).toEqual({ forSale: [planks(4, mine)], wanted: [wood(2, mine)], waiting: [] });
    expect((await t.counter('Theo')).counter).toEqual({ forSale: [planks(4, tess)], wanted: [wood(2, tess)], waiting: [] });
    expect(await t.as('Theo', sell, { count: 1 })).toMatchObject({ price: 3, paid: 3, counter: { forSale: [planks(4, tess)], wanted: [wood(1, tess)], waiting: [] } });
    expect((await t.as('Tess', stock)).counter).toEqual({ forSale: [], wanted: [wood(1, mine)], waiting: [{ kind: 'wood', count: 1, told: '1 wood' }, { kind: 'plank', count: 4, told: '4 planks' }] });
    expect((await t.as('Tess', want)).counter).toMatchObject({ wanted: [], waiting: [{ kind: 'wood' }, { kind: 'plank' }] });
    expect((await t.as('Tess', collect, { kind: 'plank', count: 3 })).counter).toEqual({ forSale: [], wanted: [], waiting: [{ kind: 'wood', count: 1, told: '1 wood' }, { kind: 'plank', count: 1, told: '1 plank' }] });
    // From afar no more is told than in words.
    await t.standAt('Theo', { x: 43, y: 22 });
    expect(await t.counter('Theo')).not.toHaveProperty('counter');
  });

  test('a buyer is told what is left there', async () => {
    const t = await atCounter({ carrying: { kind: 'plank', count: 5 } });
    await t.as('Tess', stock, { count: 4, price: 2 });
    expect((await t.as('Theo', buy, { what: 'plank' })).counter.forSale).toMatchObject([{ kind: 'plank', count: 3, price: 2 }]);
  });

  test('what was left on the counter of an abandoned building is collected by whoever comes (town-beo.5)', async () => {
    const t = await atCounter();
    const [{ _id, worldId }] = (await t.db.query('placed').collect()).filter((p: any) => p.kind === 'counter');
    await t.db.patch(_id, { owner: undefined });
    await t.db.insert('counters', { worldId, id: `counter:38,20|${t.characterOf('Tess')}`, counter: 'counter:38,20', who: { character: t.characterOf('Tess'), name: 'Tess' }, wares: [], orders: [], waiting: [{ kind: 'plank', count: 4 }], asOf: 0 });
    expect(await t.counter('Theo')).toMatchObject({ text: "Nobody's counter: its building is abandoned. Left there, for anyone: 4 planks.", actions: ['collect'] });
    expect(await t.as('Theo', collect, { count: 3 })).toMatchObject({ did: 'collected', kind: 'plank', count: 3, left: 1 });
    expect(await t.counter('Tess')).toMatchObject({ text: expect.stringContaining('Left there, for anyone: 1 plank.') });
  });

  test('with nothing to collect at a counter, that is said, and not that there is no board (the end-to-end run, C-1)', async () => {
    const t = await atCounter();
    expect(await t.refused('Tess', collect)).toBe('Nothing waits for you at a counter within reach.');
    await t.setWorld({ kept: [{ character: t.characterOf('Tess'), items: [{ kind: 'bread', count: 1 }] }] } as object);
    expect(await t.refused('Tess', collect)).toBe('Nothing waits for you at a counter within reach. Something is kept for you at the board.');
    expect(await t.refused('Tess', collect, {}, RELEASED_CONTRACT)).toMatch(/^There's no board within reach/);
  });

  test('from further off, whoever carries what is asked for at a counter in view is pointed to it, and nobody else (the end-to-end run, C-2)', async () => {
    const t = await atCounter({}, { carrying: { kind: 'wood', count: 5 } });
    await t.as('Tess', want, { count: 4, what: 'wood', price: 3 });
    await t.standAt('Theo', { x: 41, y: 22 });
    expect(await t.refused('Theo', sell)).toBe("There's nothing that buys within reach. Nearest: a counter at (38, 20).");
    expect(await t.refused('Theo', sell, {}, RELEASED_CONTRACT)).not.toMatch(/counter/);
    await t.change('Theo', { carrying: { kind: 'copper ore', count: 1 } });
    expect(await t.refused('Theo', sell)).not.toMatch(/counter/);
  });

  test('refused with the reason, and by an older CLI as ever', async () => {
    const t = await atCounter({ carrying: { kind: 'wood', count: 1 } }, { carrying: { kind: 'wood', count: 1 } });
    expect(await t.refused('Theo', stock, { count: 1, price: 1 })).toBe("This is Tess's counter. Only Tess sells and asks for goods here. In the public house there is a counter for anyone.");
    expect(await t.refused('Tess', stock, { count: 1 })).toBe('Say how many and the price of each: town stock <count> <price>.');
    expect(await t.refused('Tess', stock, { count: 2, price: 1 })).toMatch(/only/);
    expect(await t.refused('Tess', want, { count: 9, what: 'wood', price: 9 })).toBe('That comes to 81 coins, which are set aside as you ask, and you have only 14 coins.');
    expect(await t.refused('Tess', want, { count: 1, what: 'gold', price: 9 })).toBe('"gold" is no goods.');
    expect(await t.refused('Theo', buy, { what: 'bread' })).toBe('Nobody else sells bread at this counter.');
    expect(await t.refused('Theo', buy, { what: 'farming' })).toMatch(/bookshelf/);
    expect(await t.refused('Theo', sell)).toBe('Nobody else wants wood at this counter.');
    for (const [fn, args] of [[stock, { count: 1, price: 1 }], [want, {}]] as const) expect(await t.refused('Tess', fn, args, RELEASED_CONTRACT)).toMatch(/needs a newer town CLI\. Update the town CLI\.$/);
    expect(await t.refused('Theo', buy, { book: 'wood' }, RELEASED_CONTRACT)).toMatch(/bookshelf/);
    await t.standAt('Theo', { x: 43, y: 22 });
    expect(await t.refused('Theo', stock, { count: 1, price: 1 })).toMatch(/^There's no counter within reach\. Nearest: /);
    expect(await t.sent()).toEqual([]);
  });

  test('the page is sent what is for sale and wanted, and by whom; not what waits for its owner', async () => {
    const { db } = memoryDb();
    const worldId = await db.insert('worlds', {});
    const row = (character: string, more: object) => ({ worldId, id: `counter:1|${character}`, counter: 'counter:1', who: { character, name: 'Tess' }, wares: [], orders: [], waiting: [{ kind: 'wood', count: 2 }], asOf: 5, ...more });
    const wares = [{ kind: 'plank', price: 2, items: [{ kind: 'plank', count: 4 }] }];
    await db.insert('counters', row('a', { wares }));
    await db.insert('counters', row('b', {}));
    expect(await (countersNow as any)._handler({ db }, { worldId })).toEqual([{ counter: 'counter:1', name: 'Tess', wares, orders: [], asOf: 5 }]);
  });
});
