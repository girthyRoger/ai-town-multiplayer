// Letting someone work one's fields (town-g8u.20), through the player API and the engine: Bram owns the field, Rosa is let in.
import { NEWEST, homesTown } from '../aiTown/homesTown.forTests';
import { REAP_MS } from '../aiTown/fieldWork';
import { plotIn } from '../aiTown/soil.forTests';
import { allow, disallow, harvest, look, plant } from '../town';

async function fieldOfBram(states: Array<'ripe' | 'bare'> = ['ripe', 'ripe', 'ripe', 'ripe']) {
  const t = await homesTown({ bram: { outside: true }, rosa: { outside: true } });
  for (const name of ['Bram', 'Rosa']) await t.db.patch(t.characters[name], { contract: NEWEST });
  await t.engine(0, (game) => {
    for (const p of game.world.players.values()) Object.assign(p, { knowsDebts: true, knowsTakings: true });
    states.forEach((state, i) => {
      const plot = plotIn(7 + i, 13, state, 'wheat', t.characters.Bram, 'Bram');
      game.world.soil.set(plot.id, plot);
    });
  });
  const news = async (name: string) => (await t.heard(name)).filter((e) => e.kind === 'allowed').map((e) => e.text);
  const lists = async (name: string) => ((await t.as(name, look)).me.allowed ?? []).map((a: any) => a.text);
  const field = async (name: string) => (await t.as(name, look)).things.find((thing: any) => thing.kind === 'tilled soil');
  return { ...t, news, lists, field };
}
const FIELDS = { name: 'Rosa', what: 'fields' };

test('allowed, someone plants and harvests there as the owner does, with what is reaped in their arms and the field still the owner\'s', async () => {
  const t = await fieldOfBram(['ripe', 'ripe', 'bare']);
  expect(await t.refused('Rosa', harvest)).toBe("This is Bram's field. Only Bram can harvest here.");
  expect(await t.as('Bram', allow, FIELDS)).toMatchObject({ did: 'allowed', with: 'Rosa', text: 'Rosa may work your fields. It stays so until you take it back.' });
  // At once, before the engine has taken it in.
  expect(await t.as('Rosa', harvest)).toMatchObject({ crop: 'wheat', tiles: 2 });
  await t.engine(20_000);
  const events = await t.heard('Rosa');
  expect(events.find((e) => e.kind === 'allowed').text).toBe('Bram lets you work their fields. You can plant and harvest there, and what you harvest is in your arms.');
  expect(events.find((e) => e.kind === 'harvested').text).toMatch(/No ripe wheat is left in Bram's field\.$/);
  expect((await t.me('Rosa')).carrying.kind).toBe('wheat');
  expect([await t.lists('Bram'), await t.lists('Rosa')]).toEqual([['Rosa may work your fields.'], ["You may work Bram's fields."]]);
  expect(await t.field('Rosa')).toMatchObject({ owner: 'Bram', mine: false, allowed: true, text: expect.stringMatching(/You may work here\.$/) });
  expect((await t.field('Bram')).allowed).toBeUndefined();
  await t.change('Rosa', { carrying: undefined });
  expect((await t.as('Rosa', plant, { crop: 'wheat' })).tiles).toBe(3);
  expect(await t.refused('Bram', allow, FIELDS)).toBe('Rosa may work your fields already.');
  expect(await t.refused('Bram', allow, { name: 'Rosa', what: 'house' })).toBe('"house" can\'t be allowed. What can be: fields, furniture.');
});

test('taken back, the cell being worked is finished and the work ends', async () => {
  const t = await fieldOfBram();
  await t.as('Bram', allow, FIELDS);
  await t.as('Rosa', harvest);
  await t.engine(REAP_MS / 2);
  expect((await t.as('Bram', disallow, { name: 'rosa', what: 'field' })).text).toBe('Rosa may no longer work your fields.');
  await t.engine(20_000);
  const events = await t.heard('Rosa');
  expect(events.filter((e) => e.kind === 'allowed').pop().text).toBe('Bram no longer lets you work their fields.');
  expect(events.find((e) => e.kind === 'harvested')).toMatchObject({ tiles: 1, reason: 'disallowed', text: expect.stringMatching(/You may no longer work this field\.$/) });
  expect(await t.refused('Bram', disallow, FIELDS)).toBe('You have not allowed Rosa to work your fields.');
  expect(await t.lists('Rosa')).toEqual([]);
});

test('it can be taken back while they are away, who hear of it as they come back; and it ends with the chapter', async () => {
  const t = await fieldOfBram();
  await t.as('Bram', allow, FIELDS);
  await t.engine();
  expect(await t.news('Rosa')).toHaveLength(1);
  await t.engine(0, (game) => game.world.players.get('p:2' as any)!.leave(game, 0));
  await t.as('Bram', disallow, FIELDS);
  await t.engine();
  const waiting = async () => ((await t.db.get(t.worldId)).kept ?? []).flatMap((k: any) => k.news ?? []);
  expect(await waiting()).toEqual([{ news: 'disallowed', with: 'Bram', what: 'fields' }]);
  // Given again before they heard: nothing has changed for them.
  await t.engine(0, (game) => game.handleInput(0, 'allow', { playerId: 'p:1', who: { character: t.characters.Rosa, name: 'Rosa' }, permits: 'fields' }));
  expect(await waiting()).toEqual([]);
  expect(await t.lists('Bram')).toHaveLength(1);
  await t.engine(0, (game) => game.handleInput(0, 'startChapter', {}));
  expect(await t.lists('Bram')).toEqual([]);
});
