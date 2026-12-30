// Every recipe there is, as data (town-p59, town-beo, town-r1r): what the rows say of each other and of the goods and the
// things they name. How something is made by one is in recipes.test.ts.
import { BUILDS } from './builds';
import { FITTINGS } from './fittings';
import { FIRES } from './fires';
import { RECIPES } from './recipeTable';
import { STACK_KINDS, stackLimit } from './stacks';
import { TOOLS } from './tools';
import { WORKS } from './works';

const SECOND = 1000;
const at = (doing: string) => Object.entries(RECIPES).filter(([, r]) => r.doing === doing);

test('what is made is goods, of goods, at a thing there can be, and the arms hold what one takes', () => {
  const things = [...Object.keys(BUILDS), ...Object.keys(FITTINGS), ...Object.keys(FIRES)];
  for (const [made, { at: thing, takes, accepts = {}, from, gives = 1, doing }] of Object.entries(RECIPES)) {
    for (const kind of [made, ...Object.keys(takes), ...Object.values(accepts).flat()]) expect([made, kind, kind in STACK_KINDS]).toEqual([made, kind, true]);
    expect(thing === undefined || things.includes(thing)).toBe(true);
    expect(Object.keys(accepts).every((kind) => kind in takes)).toBe(true);
    expect(gives).toBeLessThanOrEqual(stackLimit(made));
    expect(WORKS[doing].makes).toBe(true);
    if (from !== 'arms') continue;
    const [[kind, count], ...more] = Object.entries(takes);
    expect([more, count <= stackLimit(kind)]).toEqual([[], true]);
  }
});

test('what the bench, the furnace, the anvil, the saw bench and the knife make, of what, and how long it takes', () => {
  const told = (doing: string) => at(doing).map(([made, { takes, ms, gives, needs, book }]) => [made, takes, ms / SECOND, gives, needs, book]);
  const wooden = ['wooden axe', 'wooden hoe', 'wooden rod', 'mallet', 'wooden pickaxe'];
  expect(told('toolmaking')).toEqual(wooden.map((made) => [made, { wood: 2 }, 60, undefined, undefined, 'tools']));
  expect(told('smelting')).toEqual(['copper', 'iron'].map((metal) => [metal, { [`${metal} ore`]: 1, wood: 1 }, 60, undefined, undefined, 'smithing']));
  expect(['copper', 'iron'].map((metal) => RECIPES[metal].accepts)).toEqual([{ 'copper ore': ['copper scrap'] }, { 'iron ore': ['iron scrap'] }]);
  const metal = (tier: string) => ['axe', 'hoe', 'rod', 'pickaxe', 'hammer', 'watering can', 'knife'].map((what) => [`${tier} ${what}`, { [tier]: 2, wood: 1 }, 120, undefined, 'hammering', 'smithing']);
  expect(told('forging')).toEqual([
    ['nails', { copper: 1 }, 30, 5, 'hammering', 'smithing'],
    ['copper blade', { copper: 3 }, 120, undefined, 'hammering', 'smithing'],
    ['candlestick', { copper: 2 }, 60, undefined, 'hammering', 'smithing'],
    ['iron bed', { plank: 4, iron: 3 }, 210, undefined, 'hammering', 'smithing'],
    ['iron chest', { plank: 4, iron: 2 }, 180, undefined, 'hammering', 'smithing'],
    ['iron lantern', { iron: 2, copper: 1 }, 90, undefined, 'hammering', 'smithing'],
    ['copper hen', { copper: 3 }, 90, undefined, 'hammering', 'smithing'],
    ...metal('copper'),
    ...metal('iron'),
  ]);
  expect(told('sawing')).toEqual([['plank', { wood: 1 }, 20, undefined, undefined, 'woodcutting']]);
  const wood = (what: string, takes: object, seconds: number) => [what, takes, seconds, undefined, 'hammering', 'building'];
  expect(told('woodworking')).toEqual([wood('bed', { plank: 6 }, 180), wood('chest', { plank: 4, nails: 2 }, 120), wood('table', { plank: 4 }, 120), wood('chair', { plank: 2 }, 60), wood('potted plant', { plank: 1, berries: 3 }, 30), wood('cushioned chair', { plank: 2, wheat: 5 }, 60)]);
  expect(told('gutting')).toEqual([['gutted fish', { 'raw fish': 1 }, 20, undefined, 'gutting', 'fishing']]);
});

test('every tool can be made, and a broken one of metal leaves half of its bars', () => {
  for (const [kind, { tier, scrap }] of Object.entries(TOOLS)) {
    expect(RECIPES[kind]).toBeDefined();
    if (scrap) expect(scrap.count).toBe(RECIPES[kind].takes[tier] / 2);
  }
});

test('whatever is built or fitted is built of goods', () => {
  const kinds = [...Object.values(BUILDS), ...Object.values(FITTINGS)].flatMap(({ takes = {} }) => Object.keys(takes));
  expect(kinds.filter((kind) => !(kind in STACK_KINDS))).toEqual([]);
});
