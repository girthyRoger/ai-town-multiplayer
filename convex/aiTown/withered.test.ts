// Crops that withered, and when their owner is told (the end-to-end run, F-4).
import { look } from '../town';
import { GROUND_CONTRACT, HEALTH_CONTRACT } from '../contract';
import { busySpot } from './busySpot.forTests';
import { coinsTown } from './coinsTown.forTests';
import { DAY_MS } from './clock';
import { knowsKind, tellEvent } from './eventLog';
import { takeNews } from './happenings';
import { Cell, plotOf, sow } from './soil';

const MINE = { character: 'human p:1', name: 'Tess' };
const dry = (crop: string, left: number): Cell => ({ is: 'dry', crop, age: DAY_MS, left });
const FAR = { x: 1, y: 5 };
const NEAR = { x: 36, y: 5 };
/** A field of theirs, out of their view: two of wheat with little time left, a potato with more, and one that is ripe. */
function town(player: object = {}, soil = [plotOf(40, 5, dry('wheat', 1000), MINE), plotOf(41, 5, { ...sow('wheat'), left: 1000 } as Cell, MINE), plotOf(42, 5, dry('potato', 5000), MINE), plotOf(43, 5, { is: 'ripe', crop: 'wheat' }, MINE)]) {
  const t = coinsTown([{ id: 'p:1', position: FAR, knowsTakings: true, ...player }], { soil });
  t.events();
  const skip = (ms: number) => t.game.happened(t.game.world.tickThings(ms));
  /** One step in which they come to be somewhere else: what they are told withered. */
  const to = (position: object, inside?: string) => {
    t.game.beginStep(0);
    Object.assign(t.p('p:1'), { position, inside });
    t.game.perceive();
    return t.events('withered').map((e) => tellEvent(1, { at: 0, data: e.data } as any, 'p:1', (id) => ({ playerId: id, name: id }), 0, { bandsOnly: true, contract: GROUND_CONTRACT }).text);
  };
  return { ...t, skip, to, waits: () => t.game.world.kept.get(MINE.character)?.news };
}
const TOLD = 'Crops of yours have withered for want of water: 2 wheat, 1 potato, at 5: 40-42 (rows y: columns x).';

test('told in one line as they next see the ground, all that withered in the meantime, once', () => {
  const t = town();
  t.skip(2000);
  t.skip(4000);
  expect(t.to(FAR)).toEqual([]);
  expect(t.waits()).toEqual([{ news: 'withered', crops: [{ kind: 'wheat', count: 2 }, { kind: 'potato', count: 1 }], shape: '5: 40-42' }]);
  expect(t.to(NEAR)).toEqual([TOLD]);
  expect(t.waits()).toBeUndefined();
  expect([t.to(FAR), t.to(NEAR)]).toEqual([[], []]);
});

test('whoever stands by is told too, in one line though it withers cell by cell; and one who sleeps there, as they wake', () => {
  const t = town();
  expect(t.to(NEAR)).toEqual([]);
  t.skip(2000);
  // The potato has little time left.
  expect(t.to(NEAR)).toEqual([]);
  t.skip(4000);
  t.p('p:1').sleep = { on: 'ground', since: 0 };
  expect(t.to(NEAR)).toEqual([]);
  t.p('p:1').sleep = undefined;
  expect([t.to(NEAR), t.to(NEAR)]).toEqual([[TOLD], []]);
});

test('also if the soil is grass by then, all in one go; and not of what was reaped, is bare, or is nobody\'s', () => {
  const t = town({}, [plotOf(40, 5, dry('wheat', 1000), MINE), plotOf(41, 5, { is: 'bare', left: 1000 }, MINE), plotOf(44, 5, dry('wheat', 1000))]);
  t.skip(100 * DAY_MS);
  expect(t.game.world.soil.size).toBe(0);
  expect(t.to(NEAR)).toEqual(['Crops of yours have withered for want of water: 1 wheat, at (40, 5).']);
});

test('whoever is away is told as they come in; one asleep, in a room, or with an older CLI is not told yet', () => {
  const t = town();
  t.skip(2000);
  expect(t.to(NEAR, 'house')).toEqual([]);
  expect(town({ knowsTakings: undefined }).waits()).toBeUndefined();
  const old = town({ knowsTakings: undefined });
  old.skip(2000);
  expect([old.to(NEAR), old.waits()?.length]).toEqual([[], 1]);
  expect([knowsKind(GROUND_CONTRACT, 'withered'), knowsKind(HEALTH_CONTRACT, 'withered')]).toEqual([true, false]);
  expect(takeNews(old.game, { human: MINE.character, knowsTakings: true })).toMatchObject([{ news: 'withered' }]);
  expect(old.waits()).toBeUndefined();
});

test('whoever asks about their field is told so too, whether any of it is left or not', async () => {
  const spot = await busySpot();
  const kept = [{ character: spot.characterOf('Tess'), items: [], news: [{ news: 'withered', crops: [{ kind: 'wheat', count: 2 }], shape: '30: 5-6' }] }];
  await spot.setWorld({ kept } as object);
  const ask = (name: string) => spot.on(GROUND_CONTRACT)(name, look, { about: 'my field' });
  expect((await ask('Tess')).about.text).toMatch(/ Crops of yours have withered for want of water: 2 wheat, at 30: 5-6 \(rows y: columns x\)\.$/);
  expect((await ask('Theo')).about.text).not.toMatch(/withered/);
  await spot.standAt('Tess', { x: 5, y: 40 });
  expect((await ask('Tess')).about.text).toMatch(/^This is from memory, as it is out of your view\. .* have withered/);
  for (const row of await spot.db.query('soilBlocks').collect()) await spot.db.delete(row._id);
  await expect(ask('Tess')).rejects.toMatchObject({ data: expect.stringMatching(/^There's no "my field" .* Crops of yours have withered for want of water: 2 wheat, at 30: 5-6/) });
});
