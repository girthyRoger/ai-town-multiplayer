// That no refusal tells what a thing is made or built of (town-p59.9): the books do.
import { bookRefusal } from './books';
import { groundRefusal, noSpotText, takeDownRefusal, workRefusal } from './buildText';
import { BUILDS } from './builds';
import { FITTINGS } from './fittings';
import { misfitText } from './ground';
import { RECIPES } from './recipeTable';
import * as refusals from './refusals';
import { HELD, recipeAmountsIn, refusalTexts, refusalsGivingAway } from './refusals.forTests';
import { rentRefusal } from './rents';
import { noUseText, siteText } from './sites';
import { repairs } from './upkeep';
import { repairRefusal } from './upkeepText';

const nameOf = () => 'Theo';
/** By function, what it is asked with beside the plan: once for each way of asking. */
const ASKED: Record<string, Array<Parameters<typeof refusalTexts>[1] & object>> = {
  withdrawRefusal: [{ more: { there: HELD }, rest: ['wood'] }],
  collectRefusal: [{ rest: ['wood'] }],
  grabRefusal: [{ more: { kind: 'wood', there: HELD }, rest: ['wood'] }],
  pickRefusal: [{ rest: [nameOf] }],
  putRefusal: [{}, { rest: ['oven'] }, { more: { into: 'furnace' } }, { more: { into: 'anvil' } }],
  mineRefusal: [{ more: { kind: 'iron rock' }, rest: [nameOf] }],
  smithyRefusal: Object.keys(RECIPES).map((makes) => ({ rest: [nameOf, makes] })),
  dropRefusal: [{ rest: [{}] }, { more: { there: { kind: 'mallet', count: 1 } }, rest: [{}] }],
  equipRefusal: [{ rest: ['mallet'] }, { more: { holding: undefined }, rest: ['mallet'] }],
  unequipRefusal: [{ rest: ['mallet'] }],
  toolmakingRefusal: Object.keys(RECIPES).flatMap((makes) => [{ rest: [makes] }, { more: (reason) => (reason === 'notCarried' ? { holding: undefined } : {}), rest: [makes] }]),
  tillRefusal: [{ rest: [nameOf] }],
  chopRefusal: [{ rest: [nameOf] }],
  fishRefusal: [{ rest: [nameOf] }],
  // What an oven lacks is told all together, and what the arms do one by one.
  bakeRefusal: Object.entries(RECIPES).map(([food, { takes }]) => ({ more: (reason) => ({ what: reason === 'lacks' ? Object.keys(takes) : Object.keys(takes)[0] }), rest: [nameOf, { food }] })),
  cookRefusal: Object.entries(RECIPES).map(([food, { takes }]) => ({ more: { what: Object.keys(takes)[0] }, rest: [nameOf, { food }] })),
  groundRefusal: Object.keys(BUILDS).map((kind) => ({ more: { kind, found: [{ why: 'taken', by: 'a tree', cells: [[1, 2]] }] }, rest: [{ kind, x: 1, y: 2 }] })),
  takeDownRefusal: Object.keys(BUILDS).map((kind) => ({ more: { kind, by: 'Rosa', left: [{ at: 'chest', what: ['nails', 'plank', 'wood'] }, { at: 'counter', what: ['wood'] }, { coins: 5 }, { guest: true }, { at: 'floor', what: ['wood'] }] } })),
  repairRefusal: Object.keys(repairs()).map((kind) => ({ more: { kind } })),
  bookRefusal: [{ more: { book: 'smithing', title: 'Hammer and Tongs', name: 'poems' } }],
};
const all = { ...refusals, rentRefusal, bookRefusal, groundRefusal, workRefusal, takeDownRefusal, repairRefusal } as Record<string, unknown>;
const wording = Object.entries(all).filter(([name]) => name.endsWith('Refusal')) as Array<[string, (plan: any, ...rest: any[]) => string]>;

test('no refusal gives away how much of anything a thing takes (town-p59.9)', () => {
  expect(wording.length).toBeGreaterThan(15);
  for (const [name, refusal] of wording) {
    for (const asked of ASKED[name] ?? [{}]) {
      for (const [reason, text] of Object.entries(refusalTexts(refusal, asked))) expect({ name, reason, text }).toEqual({ name, reason, text: expect.stringMatching(/^[A-Z"].*[.]$/) });
      expect(refusalsGivingAway(refusal, asked)).toEqual([]);
    }
  }
  for (const kind of Object.keys(BUILDS)) {
    // Nor does a site, of what it still wants (town-beo.4).
    const site = { kind, site: { brought: [{ kind: 'wood', count: 1 }], done: 1 } };
    const said = [misfitText(kind, [{ why: 'taken', by: 'a tree', cells: [[1, 2]] }]), noSpotText(kind), siteText(site, true), noUseText('wood')];
    expect(said.flatMap((text) => recipeAmountsIn(text, { held: 1 }))).toEqual([]);
  }
});

test('and one that did would be found, in digits or in words', () => {
  expect(recipeAmountsIn('A smithy takes 60 wood.')).toEqual(['60 wood, of smithy']);
  expect(recipeAmountsIn('You need four more planks and two nails.')).toEqual(['4 plank, of chest', '2 nails, of chest']);
  expect(recipeAmountsIn('You need 160 wood.')).toEqual([]);
  expect(recipeAmountsIn("You're carrying 60 wood.", { held: 60 })).toEqual([]);
  const wooden = ({ reason }: { reason: string }) => {
    switch (reason) {
      case 'lacks':
        return 'An axe takes 2 wood.';
      default:
        return 'No.';
    }
  };
  expect(refusalsGivingAway(wooden)[0]).toMatch(/^wooden, lacks: 2 wood, of .*: An axe takes 2 wood\.$/);
  // What someone holds in these tests is an amount of nothing.
  expect([RECIPES, BUILDS, FITTINGS].flatMap((table) => Object.values(table).flatMap(({ takes = {} }) => Object.values(takes)))).not.toContain(HELD);
});
