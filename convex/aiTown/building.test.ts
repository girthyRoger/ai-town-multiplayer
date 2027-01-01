// Raising what players build (town-beo.4): the rules on plain data. What the engine does with them is in raising.test.ts.
import { PIECE_MS, bring, buildCalled, isConfirmed, isLapsed, isWorkable, LAPSES_AFTER, piecesOf, stageOf, wantsOf, whyNoWork, workPiece } from './building';
import { pieceTime } from './buildCommands';
import { BUILDS } from './builds';
import { DAY_MS } from './clock';
import { addPlaced } from './placed';

const site = (kind: string, brought: Record<string, number> = {}, done = 0) => ({ kind, site: { brought: Object.entries(brought).map(([k, count]) => ({ kind: k, count })), done } });
const MALLET = { belt: [{ kind: 'mallet', count: 1 }] };

test('a piece of work is a log or a plank, and takes 10 town minutes with a mallet: a smithy 10 town hours, a mill 15', () => {
  expect(PIECE_MS * 6).toBe(DAY_MS / 24);
  const hours = (kind: string) => (piecesOf(kind) * pieceTime(kind, MALLET, {})) / (DAY_MS / 24);
  expect(['smithy', 'mill', 'bakery', 'house'].map(hours)).toEqual([10, 15, 15, 5]);
  expect(piecesOf('sawmill')).toBe(40);
  expect([piecesOf('fire pit'), piecesOf('workbench')]).toEqual([3, 10]);
});

test('a better hammer is faster, and mood counts; bare hands do for a campfire whatever is on the belt', () => {
  expect(pieceTime('smithy', { belt: [{ kind: 'iron hammer', count: 1 }] }, {})).toBeCloseTo(PIECE_MS * (1.25 / 2));
  expect(pieceTime('smithy', MALLET, { spirits: 'happy' })).toBeCloseTo(PIECE_MS * 0.75);
  expect(pieceTime('fire pit', MALLET, {})).toBe(PIECE_MS);
});

test('a site takes what it is built of, up to what it needs, and nothing else', () => {
  expect([wantsOf(site('smithy'), 'wood'), wantsOf(site('smithy', { wood: 58 }), 'wood'), wantsOf(site('smithy', { wood: 60 }), 'wood'), wantsOf(site('smithy'), 'plank')]).toEqual([60, 2, 0, 0]);
  expect(wantsOf({ kind: 'smithy' }, 'wood')).toBe(0);
  const placed = new Map();
  const { id } = addPlaced({ placed }, { ...site('mill'), x: 3, y: 3 });
  placed.get(id).idleFor = 500;
  bring(placed, id, 'plank', 10);
  bring(placed, id, 'nails', 4);
  bring(placed, id, 'plank', 5);
  expect(placed.get(id)).toMatchObject({ site: { brought: [{ kind: 'nails', count: 4 }, { kind: 'plank', count: 15 }], done: 0 }, idleFor: 0 });
});

test('a piece can be worked in only if it was brought, and the last only once the nails are there too', () => {
  expect([isWorkable(site('mill')), isWorkable(site('mill', { nails: 20 })), isWorkable(site('mill', { plank: 1 })), isWorkable(site('mill', { plank: 1 }, 1))]).toEqual([false, false, true, false]);
  expect([isWorkable(site('mill', { plank: 90 }, 88)), isWorkable(site('mill', { plank: 90, nails: 19 }, 89)), isWorkable(site('mill', { plank: 90, nails: 20 }, 89))]).toEqual([true, false, true]);
  expect(whyNoWork(site('sawmill', { wood: 40 }, 39), MALLET)).toBe('noMaterials');
  expect([whyNoWork(site('smithy', { wood: 1 }), {}), whyNoWork(site('smithy', { wood: 1 }), MALLET), whyNoWork(site('workbench', { wood: 1 }), {})]).toEqual(['noHammer', undefined, undefined]);
  const placed = new Map();
  const { id } = addPlaced({ placed }, { ...site('fire pit', { wood: 3 }), x: 3, y: 3 });
  expect([workPiece(placed, id), workPiece(placed, id), workPiece(placed, id)]).toEqual([false, false, true]);
});

test('it goes up in stages, by quarters', () => {
  const at = (done: number) => stageOf(site('smithy', { wood: 60 }, done));
  expect([0, 14, 15, 29, 30, 59].map(at)).toEqual(['marked', 'marked', 'frame', 'frame', 'walls', 'walls']);
  expect(stageOf({ kind: 'smithy' })).toBe('standing');
});

test('every kind is known by each of its names; only buildings are confirmed', () => {
  for (const [kind, { names }] of Object.entries(BUILDS)) for (const name of names) expect(buildCalled(` The ${name.toUpperCase()}`)).toBe(kind);
  expect(buildCalled('castle')).toBeUndefined();
  expect(Object.keys(BUILDS).filter((kind) => !isConfirmed(kind))).toEqual(['fire pit', 'workbench', 'straw bed', 'lean-to', 'salting barrel', 'pickling barrel']);
});

test('what lapses here: any site, and a campfire; not a building or a workbench that stands', () => {
  const left = { idleFor: LAPSES_AFTER };
  expect([{ ...site('smithy'), ...left }, { kind: 'fire pit', ...left }, { kind: 'smithy', ...left }, { kind: 'workbench', ...left }, { ...site('smithy'), idleFor: LAPSES_AFTER - 1 }].map(isLapsed)).toEqual([true, true, false, false, false]);
});
