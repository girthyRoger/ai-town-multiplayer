// What the player API answers and shows of what characters let and sell to each other (epic town-r1r, town-beo.21). The rules
// are tested in aiTown/rents.test.ts, and that the engine does the same in commands.test.ts.
import { jest } from '@jest/globals';
import { BUSY_NOW, RELEASED_CONTRACT, busySpot, idOf } from '../aiTown/busySpot.forTests';
import { SAWMILL_CONTRACT } from '../contract';
import { look, price, rent } from '../town';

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
