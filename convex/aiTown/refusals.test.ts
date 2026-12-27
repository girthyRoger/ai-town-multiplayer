// That no refusal tells what a thing is made or built of (town-p59.9): the books do.
import { SERVED_CONTRACTS } from '../contract';
import { bookRefusal } from './books';
import { RELEASED_CONTRACT } from './busySpot.forTests';
import { COMMANDS } from './commands';
import { goneKinds } from './goneKinds.forTests';
import { groundRefusal, noSpotText, takeDownRefusal, workRefusal } from './buildText';
import { BUILDS } from './builds';
import { FITTINGS } from './fittings';
import { misfitText } from './ground';
import { RECIPES } from './recipeTable';
import * as refusals from './refusals';
import { HELD, PLAN, recipeAmountsIn, refusalTexts, refusalsGivingAway } from './refusals.forTests';
import { rentRefusal } from './rents';
import { noUseText, siteText } from './sites';
import { repairs } from './upkeep';
import { repairRefusal } from './upkeepText';

const { cookRefusal, millRefusal, notDoneText } = refusals;
const NEWEST = SERVED_CONTRACTS[0];
const nameOf = () => 'Theo';
/** By function, what it is asked with beside the plan: once for each way of asking. */
const ASKED: Record<string, Array<Parameters<typeof refusalTexts>[1] & object>> = {
  withdrawRefusal: [{ more: { there: HELD }, rest: ['wood'] }, { more: { there: HELD }, rest: ['wood', 'the chest of an abandoned house'] }],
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

/** What each command is refused with, for every reason there is a sentence for, as it is saved to be told later (`notDone`). */
function savedRefusals() {
  const reasons = [...new Set(wording.flatMap(([, refusal]) => [...refusal.toString().matchAll(/case ['"](\w+)['"]/g)].map(([, reason]) => reason)))];
  const town = { nameOf, playerOf: () => undefined, world: { placed: new Map() } };
  return Object.entries(COMMANDS as Record<string, { refusal?: (args: object, plan: object, town: object) => string }>).flatMap(([command, { refusal }]) => {
    if (!refusal) return [];
    const said = reasons.flatMap((reason) =>
      Object.entries(RECIPES).flatMap(([food, { takes, at }]) => {
        // To work is refused as the ground is, of a plan that names a kind.
        const plan = { ...PLAN, ...(command === 'work' ? { kind: undefined } : { kind: 'millstone' }), what: Object.keys(takes), at, reason };
        if (command === 'work') delete plan.kind;
        try {
          const why = refusal({ playerId: 'p:1', kind: 'wood', count: 1, food, x: 1, y: 2 }, plan, town);
          return why && !why.includes('undefined') ? [{ command, reason, why }] : [];
        } catch {
          // It is refused for no such reason.
          return [];
        }
      }),
    );
    if (!said.length) throw new Error(`${command} is refused with nothing`);
    return [...new Map(said.map((s) => [`${s.reason} ${s.why}`, s])).values()];
  });
}
const SAVED = savedRefusals();
const names = (text: string, kinds: string[]) => kinds.filter((kind) => new RegExp(`\\b${kind}\\b`, 'i').test(text));

test('no refusal names what the town no longer has, told at once or later (town-b4k.9)', () => {
  const gone = [...goneKinds(), 'fire pit'];
  expect(gone).toEqual(expect.arrayContaining(['windmill', 'east house']));
  const later = SAVED.map((said) => ({ ...said, text: notDoneText(said, NEWEST) }));
  expect(later.flatMap(({ command, reason, text }) => names(text, gone).map((kind) => `${command}, ${reason}: ${kind}: ${text}`))).toEqual([]);
  // Of a fire, the one that it was at: a stove is not told of as a campfire.
  expect(later.filter(({ command, text }) => command === 'cook' && /\bstove\b/.test(text)).length).toBeGreaterThan(0);
  const now = [
    ...Object.values(refusalTexts(millRefusal as never, { more: { kind: 'millstone' }, rest: [NEWEST] })),
    ...Object.keys(RECIPES).flatMap((food) => Object.values(refusalTexts(cookRefusal as never, { more: { kind: 'oven' }, rest: [nameOf, { food, contract: NEWEST }] }))),
  ];
  expect(now.flatMap((text) => names(text, gone))).toEqual([]);
});

test('nor is an older CLI told of what it has no word for', () => {
  const later = SAVED.map((said) => ({ ...said, text: notDoneText(said, RELEASED_CONTRACT) }));
  expect(later.flatMap(({ command, reason, text }) => names(text, ['campfire', 'stove', 'fireplace', 'millstone']).map((kind) => `${command}, ${reason}: ${kind}: ${text}`))).toEqual([]);
  // What it was told of milling before there were millstones.
  const mill = Object.fromEntries(later.filter(({ command }) => command === 'mill').map(({ reason, text }) => [reason, text.replace(/^.*at the time: /, '')]));
  expect([mill.none, mill.noWheat]).toEqual(["There's no windmill within reach.", "You're carrying 7 wood, and a windmill grinds only wheat."]);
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
