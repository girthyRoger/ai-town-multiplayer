// That no refusal tells what a thing is made or built of (town-p59.9): the books do.
import { SERVED_CONTRACTS } from '../contract';
import { BOOKS, bookRefusal } from './books';
import { writeBook } from './bookText';
import { buildRow } from './building';
import { RELEASED_CONTRACT } from './busySpot.forTests';
import { COMMANDS } from './commands';
import { goneKinds } from './goneKinds.forTests';
import { buildOverText, groundRefusal, heldText, noSpotText, takeDownRefusal, workRefusal } from './buildText';
import { BUILDS } from './builds';
import { FITTINGS } from './fittings';
import { misfitText } from './ground';
import { recipeTold } from './bookOf';
import { RECIPES } from './recipeTable';
import * as refusals from './refusals';
import { HELD, PLAN, recipeAmountsIn, refusalTexts, refusalsGivingAway } from './refusals.forTests';
import { jobRefusal } from './jobs';
import { buyTreatRefusal, giveRefusal, pourRefusal } from './merchantWords';
import { rentRefusal } from './rents';
import { layDownRefusal } from './lifting';
import { feedRefusal } from './feeding';
import { isShelter } from './shelter';
import { noUseText, siteText } from './sites';
import { repairs } from './upkeep';
import { repairOverText, repairRefusal } from './upkeepText';

const buildKinds = () => [...Object.keys(BUILDS), 'bed', 'chest'];
const { cookRefusal, millRefusal, notDoneText } = refusals;
const NEWEST = SERVED_CONTRACTS[0];
const nameOf = () => 'Theo';
const PARTY = (name: string) => ({ character: `human ${name}`, name });
const JOB = { number: 1, hirer: PARTY('Edda'), worker: PARTY('Rosa'), work: { doing: 'harvesting' as const, crop: 'wheat', count: 6 }, by: 3, access: true, made: 1, offer: 'an offer', done: 0, state: 'taken' as const };
/** By function, what it is asked with beside the plan: once for each way of asking. */
const ASKED: Record<string, Array<Parameters<typeof refusalTexts>[1] & object>> = {
  withdrawRefusal: [{ more: { there: HELD }, rest: ['wood'] }, { more: { there: HELD }, rest: ['wood', 'the chest of an abandoned house'] }],
  collectRefusal: [{ rest: ['wood'] }],
  grabRefusal: [{ more: { kind: 'wood', there: HELD }, rest: ['wood'] }],
  pickRefusal: [{ rest: [nameOf] }],
  putRefusal: [{}, { rest: ['oven'] }, { more: { into: 'furnace' } }, { more: { into: 'anvil' } }, ...buildKinds().map((built) => ({ more: { into: 'building site', built } }))],
  workRefusal: buildKinds().map((kind) => ({ more: { at: { kind, site: { brought: [{ kind: 'wood', count: 1 }], done: 1 } } } })),
  mineRefusal: [{ more: { kind: 'iron rock' }, rest: [nameOf] }],
  smithyRefusal: Object.keys(RECIPES).flatMap((makes) => [['wood'], ['copper ore', 'wood'], ['copper ore']].map((what) => ({ more: { what }, rest: [nameOf, makes] }))),
  woodworkRefusal: Object.keys(RECIPES).map((makes) => ({ more: { what: ['plank'] }, rest: [nameOf, makes] })),
  dropRefusal: [{ rest: [{}] }, { more: { there: { kind: 'mallet', count: 1 } }, rest: [{}] }],
  equipRefusal: [{ rest: ['mallet'] }, { more: { holding: undefined }, rest: ['mallet'] }],
  unequipRefusal: [{ rest: ['mallet'] }],
  toolmakingRefusal: Object.keys(RECIPES).flatMap((makes) => [{ rest: [makes] }, { more: (reason) => (reason === 'notCarried' ? { holding: undefined } : {}), rest: [makes] }, { more: { what: 'wood' }, rest: [makes] }]),
  tillRefusal: [{ rest: [nameOf] }],
  chopRefusal: [{ rest: [nameOf] }],
  fishRefusal: [{ rest: [nameOf] }],
  meetingRefusal: [{ more: { mine: 'fishing', theirs: 'baking' }, rest: ['Theo'] }, { more: { mine: 'fishing' }, rest: ['Theo'] }, { more: { theirs: 'baking' }, rest: ['Theo'] }],
  // What an oven lacks is told all together, and what the arms do one by one.
  bakeRefusal: Object.entries(RECIPES).map(([food, { takes }]) => ({ more: (reason) => ({ what: reason === 'lacks' ? Object.keys(takes) : Object.keys(takes)[0] }), rest: [nameOf, { food }] })),
  cookRefusal: Object.entries(RECIPES).map(([food, { takes }]) => ({ more: { what: Object.keys(takes)[0] }, rest: [nameOf, { food }] })),
  groundRefusal: Object.keys(BUILDS).map((kind) => ({ more: { kind, found: [{ why: 'taken', by: 'a tree', cells: [[1, 2]] }] }, rest: [{ kind, x: 1, y: 2 }] })),
  takeDownRefusal: Object.keys(BUILDS).map((kind) => ({ more: { kind, by: 'Rosa', left: [{ at: 'chest', what: ['nails', 'plank', 'wood'] }, { at: 'counter', what: ['wood'] }, { coins: 5 }, { guest: true }, { at: 'floor', what: ['wood'] }] } })),
  repairRefusal: Object.keys(repairs()).map((kind) => ({ more: { kind } })),
  buyTreatRefusal: [{ more: { at: { x: 1, y: 2 } } }],
  giveRefusal: [{ rest: ['Theo'] }],
  feedRefusal: [{ rest: ['Theo'] }],
  jobRefusal: (['started', 'done', 'accept', 'callOff', 'keep'] as const).map((what) => ({ more: { job: JOB }, rest: [1, what, 'human Rosa'] })),
  bookRefusal: [{ more: { book: 'smithing', title: 'Hammer and Tongs', name: 'poems' } }],
};
const all = { ...refusals, buyTreatRefusal, pourRefusal, giveRefusal, jobRefusal, rentRefusal, bookRefusal, groundRefusal, workRefusal, takeDownRefusal, repairRefusal, layDownRefusal, feedRefusal } as Record<string, unknown>;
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
    const said = [misfitText(kind, [{ why: 'taken', by: 'a tree', cells: [[1, 2]] }]), noSpotText(kind), siteText(site, true), noUseText('wood', kind)];
    expect(said.flatMap((text) => recipeAmountsIn(text, { held: 1 }))).toEqual([]);
  }
});

/** The reasons that stop someone for want of materials; `wrongKind`, of what is put where only a book tells what goes in. */
const WANTS = ['lacks', 'notCarried', 'noMaterials', 'enough'];
/** The stand has bought all it wants: it is they who are not wanted, not materials. */
const NO_WANT = ['sellRefusal enough'];
const asksABook = (into: unknown) => ['building site', 'furnace', 'anvil'].includes(into as string);
/** The book that a text sends its reader to: the word and the title it gives, and whether it says that they have it. */
const sentTo = (text: string) => {
  const [, copy, title, book] = /(Your copy of|The book) "([^"]+)" \((\w+)\)/.exec(text) ?? [];
  return { book, title, owned: copy === 'Your copy of' };
};
const wholeBook = (book: string) => writeBook(book, {}).flatMap(({ text, lines }) => [text, ...lines]).join(' ').toLowerCase();

test('whoever is stopped for want of materials is told which book has the answer, and whether they have it (the end-to-end run, F-2 and C-4)', () => {
  // Every book, or none.
  for (const reader of [{ books: Object.keys(BOOKS) }, { books: [] }]) {
    const refused = wording.flatMap(([name, refusal]) =>
      (ASKED[name] ?? [{}]).flatMap(({ more = {}, rest = [] }) => {
        // Who is told comes last, or among the others by its name. One that is not here takes nobody: it words no such want.
        const withReader = { bakeRefusal: [nameOf, { ...(rest[1] as object), reader }], cookRefusal: [nameOf, { ...(rest[1] as object), reader }], putRefusal: [rest[0], undefined, undefined, reader], workRefusal: [reader], repairRefusal: [reader], sawRefusal: [reader], gutRefusal: [reader], toolmakingRefusal: [...rest, reader], smithyRefusal: [...rest, reader], woodworkRefusal: [...rest, reader] }[name] ?? rest;
        const isPut = name === 'putRefusal' && asksABook((more as { into?: string }).into);
        return Object.entries(refusalTexts(refusal, { more, rest: withReader }))
          .filter(([reason]) => (WANTS.includes(reason) && !NO_WANT.includes(`${name} ${reason}`)) || (isPut && reason === 'wrongKind'))
          .map(([reason, text]) => ({ name, reason, text }));
      }),
    );
    const sites = buildKinds().flatMap((kind) => {
      const { takes } = buildRow(kind)!;
      const brought = Object.entries(takes).map(([material, count]) => ({ kind: material, count }));
      const at = [{ brought: [], done: 0 }, { brought: [{ ...brought[0], count: 1 }], done: 1 }, ...(brought.length > 1 ? [{ brought: brought.slice(1).map((b) => ({ ...b, count: 1 })), done: 1 }] : [])].map((site) => ({ kind, site }));
      return at.flatMap((site) => [siteText(site, true, reader), noUseText('wood', kind, reader), workRefusal({ reason: 'noMaterials', at: site }, reader), buildOverText(kind, 1, 'noMaterials', site, reader), heldText({ kind, x: 1, y: 2 }, reader)]);
    });
    const others = [
      ...Object.keys(repairs()).map((kind) => repairOverText(kind, 1, 'noMaterials', true, reader)),
      ...[[['wood']], [['copper ore', 'wood']], [['copper ore']]].map((lacking) => refusals.nothingToSmelt(lacking, reader)),
      refusals.nothingToCook('stove', { reader }),
    ];
    const all = [...refused, ...[...sites, ...others].map((text) => ({ name: 'told', reason: '', text }))];
    // Each way of being refused so is among them.
    expect([...new Set(refused.map(({ name, reason }) => `${name} ${reason}`))].sort()).toEqual(
      ['bakeRefusal lacks', 'bakeRefusal notCarried', 'cookRefusal lacks', 'cookRefusal notCarried', 'gutRefusal notCarried', 'putRefusal wrongKind', 'repairRefusal enough', 'repairRefusal noMaterials', 'sawRefusal notCarried', 'smithyRefusal lacks', 'toolmakingRefusal notCarried', 'woodworkRefusal lacks', 'workRefusal noMaterials'],
    );
    // But of rough shelter it is told there and then what it takes (town-4rn.22).
    const isFree = ({ text }: { text: string }) => /A (straw bed is built of 5 wheat|lean-to is built of 20 wood), with bare hands\.$/.test(text);
    expect(all.filter(isFree).length).toBeGreaterThan(10);
    for (const said of all.filter((s) => !isFree(s))) {
      const { book, title, owned } = sentTo(said.text);
      expect({ ...said, title, owned }).toEqual({ ...said, title: BOOKS[book]?.title, owned: reader.books.length > 0 });
      expect(said.text).toContain('the bookshelf in the public house');
      expect(recipeAmountsIn(said.text, { held: 1 })).toEqual([]);
    }
  }
});

test('and that book has it: what is made, built and repaired is told in the one that is named', () => {
  const named = [
    ...Object.keys(RECIPES).map((makes) => [makes, recipeTold(makes)]),
    ...buildKinds().filter((kind) => !isShelter(kind)).map((kind) => [buildRow(kind)!.names[0], siteText({ kind, site: { brought: [], done: 0 } }, true)]),
    ...Object.keys(repairs()).map((kind) => [BUILDS[kind]?.names[0] ?? kind, repairRefusal({ reason: 'noMaterials', kind })]),
  ];
  for (const [name, text] of named) expect({ name, there: wholeBook(sentTo(text).book).includes(name) }).toEqual({ name, there: true });
  const mending = Object.keys(repairs()).filter((kind) => !/to mend what is worn out takes/.test(wholeBook(sentTo(repairRefusal({ reason: 'noMaterials', kind })).book)));
  expect(mending).toEqual([]);
});

test('what kind of thing is lacking is said, where it is no cost: wood to burn, and what a site has none of yet', () => {
  const smelt = (what: string[]) => refusals.smithyRefusal({ ok: false, reason: 'lacks', what }, nameOf, 'copper').split(' The book')[0];
  expect(smelt(['wood'])).toBe('This furnace has no wood in it to burn.');
  expect(smelt(['copper ore', 'wood'])).toBe('This furnace has no wood in it to burn, and what is in it does not make copper.');
  expect(smelt(['copper ore'])).toBe('What is in this furnace does not make copper.');
  // Two metals, one of which lacks nothing but the wood.
  expect(refusals.nothingToSmelt([['wood'], ['iron ore', 'wood']])).toMatch(/^This furnace has no wood in it to burn\. The book "Hammer and Tongs" \(smithing\)/);
  expect(refusals.nothingToSmelt([['copper ore', 'wood'], ['iron ore', 'wood']])).toMatch(/^There is nothing that can be smelted in this furnace as it is\. It has no wood in it to burn either\. The book/);
  // Wood at the forge is of the recipe, and not said.
  expect(refusals.smithyRefusal({ ok: false, reason: 'lacks', what: ['wood'] }, nameOf, 'nails')).toMatch(/^What is in this anvil does not make nails\./);
  const { takes } = BUILDS.mill;
  const all = Object.entries(takes).map(([kind, count]) => ({ kind, count }));
  const wants = (brought: typeof all) => /(?:It|and) (wants|waits)[^.]*\./.exec(siteText({ kind: 'mill', site: { brought, done: 0 } }, true))![0];
  expect(wants([])).toBe('It wants more.');
  expect(wants(all.map((b) => ({ ...b, count: 1 })))).toBe('It wants more.');
  expect(wants([{ ...all[0], count: 1 }])).toBe('It wants more, and something that it has none of yet.');
  expect(wants(all.slice(0, -1))).toBe('It waits for something that it has none of yet.');
  // The right goods, and too few of them.
  expect(refusals.toolmakingRefusal({ ok: false, reason: 'notCarried', what: 'wood', holding: { kind: 'wood', count: 1 } }, 'wooden axe')).toMatch(/^You're carrying 1 wood, and that is not enough for a wooden axe\. The book "A Toolmaker's Primer" \(tools\)/);
});

test('a CLI from before those books is not sent to them, at once or later', () => {
  const book = /at the bookshelf in the public house/;
  for (const said of SAVED) expect(notDoneText(said, RELEASED_CONTRACT)).not.toMatch(book);
  expect([...new Set(SAVED.filter((said) => book.test(notDoneText(said, NEWEST))).map(({ command }) => command))].sort()).toEqual(['bake', 'cook', 'forge', 'gut', 'make', 'repair', 'saw', 'smelt', 'woodwork']);
  const of = (contract: string) => ({ food: 'fish stew', contract });
  expect(cookRefusal({ ok: false, reason: 'lacks', what: ['water'], at: 'stove' }, nameOf, of(RELEASED_CONTRACT))).toBe('What is in this fire pit does not make fish stew.');
  expect(cookRefusal({ ok: false, reason: 'lacks', what: ['water'], at: 'stove' }, nameOf, of(NEWEST))).toBe('What is in this stove does not make fish stew. The book "The Hearth Cookbook" (cooking), at the bookshelf in the public house, tells what to make fish stews of.');
});

/** What each command is refused with, for every reason there is a sentence for, as it is saved to be told later (`notDone`). */
const TERMS_COMMANDS = ['changeTerms', 'answerTerms'];
const POST_COMMANDS = ['postJob', 'cancelPost', 'takePost'];
function savedRefusals() {
  const reasons = [...new Set(wording.flatMap(([, refusal]) => [...refusal.toString().matchAll(/case ['"](\w+)['"]/g)].map(([, reason]) => reason)))];
  const town = { nameOf, playerOf: () => undefined, world: { placed: new Map() } };
  return Object.entries(COMMANDS as Record<string, { refusal?: (args: object, plan: object, town: object) => string }>).flatMap(([command, { refusal }]) => {
    if (!refusal) return [];
    const said = reasons.flatMap((reason) =>
      Object.entries(RECIPES).flatMap(([food, { takes, at }]) => {
        // To work is refused as the ground is, of a plan that names a kind.
        const plan = { ...PLAN, ...(command === 'work' ? { kind: undefined } : { kind: 'millstone' }), what: Object.keys(takes), at, reason, ...(command === 'doJob' ? { job: JOB } : {}), ...(TERMS_COMMANDS.includes(command) ? { job: JOB, with: 'Rosa', day: 3, debt: { what: 'bread', left: 2 } } : {}), ...(POST_COMMANDS.includes(command) ? { post: { state: 'taken', now: { what: 'bread', count: 2 } }, pay: { what: 'bread', count: 2 } } : {}) };
        if (command === 'work') delete plan.kind;
        try {
          const why = refusal({ playerId: 'p:1', kind: 'wood', count: 1, food, x: 1, y: 2, who: { character: 'human p:2', name: 'Rosa' }, permits: 'fields', job: 1, number: 1, ...(command === 'doJob' ? { what: 'accept' } : {}) }, plan, town);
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
  expect(recipeAmountsIn('You need four more planks and two nails.')).toEqual(expect.arrayContaining(['4 plank, of chest', '2 nails, of chest']));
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
