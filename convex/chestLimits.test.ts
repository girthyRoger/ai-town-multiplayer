// A chest without limit (town-mzt.7) and what Convex allows of one transaction: rows and bytes read and written, and the size
// of a document. A chest with every kind there is and thousands of tools, which never join, is looked into, put into, taken
// out of, and taken down with its house.
import { jest } from '@jest/globals';
import { Counted, LIMITS } from './aiTown/countDb.forTests';
import { BY, CHESTS, HOUSE, NEWEST, NOW, homesTown, inRoom } from './aiTown/homesTown.forTests';
import { STACK_KINDS } from './aiTown/stacks';
import { ENTRIES_A_ROW } from './aiTown/stored';
import { STORED_KINDS } from './aiTown/stores';
import { takeDown } from './aiTown/takeDown';
import { townOf } from './aiTown/command';
import { TOOLS, isTool } from './aiTown/tools';
import { deposit, look, store, trade, withdraw } from './town';
import { storedIn } from './world';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

const [CHEST, OTHER] = CHESTS;
const KINDS = Object.keys(TOOLS);
const tools = (count: number) => Array.from({ length: count }, (_, n) => ({ kind: KINDS[n % KINDS.length], count: 1, wear: 1 + (n % 98) }));
/** Bram's chests: in the first so many tools, and 100,000 of all else unless it is `toolsAlone`; in the second the tools of `other`. In rows as they are saved. */
async function fullChest(count: number, { other = 0, toolsAlone = false } = {}) {
  const joined = STORED_KINDS.filter((kind) => !isTool(kind)).map((kind) => ({ kind, count: 100_000, ...(STACK_KINDS[kind].keepsMs === undefined ? {} : { age: 1 }) }));
  const rows = [{ in: CHEST, count }, { in: OTHER, count: other }].flatMap((chest) => KINDS.flatMap((kind) => {
    const all = tools(chest.count).filter((t) => t.kind === kind);
    return Array.from({ length: Math.ceil(all.length / ENTRIES_A_ROW) }, (_, part) => ({ store: chest.in, items: all.slice(part * ENTRIES_A_ROW, (part + 1) * ENTRIES_A_ROW), part, kind }));
  }));
  const t = await homesTown({ fitted: CHESTS.map((id) => ({ id })), rosa: { at: inRoom(5, 5) }, bram: { at: BY.chests[0], carrying: { kind: 'copper axe', count: 1, wear: 50 } }, stored: toolsAlone ? [] : [{ store: CHEST, who: 'Bram', items: joined }] });
  for (const { store: id, kind, part, items } of rows) await t.db.insert('stored', { worldId: t.worldId, id: `${id}|${t.characters.Bram}|${kind}|${part}`, store: id, character: t.characters.Bram, items, part, asOf: 0 });
  return t;
}
const within = (counted: Counted) => Object.entries(LIMITS).filter(([what, most]) => counted[what as keyof Counted] > most).map(([what]) => what);

// So many documents are copied in and out of the in-memory database that a busy machine takes long over it.
const SLOW = 60_000;
const TOOLS_IN_IT = 5_130; // 270 of each kind
test('every kind and over 5,000 tools: each command, each step of the engine and the page stay far within what a transaction may', async () => {
  const t = await fullChest(TOOLS_IN_IT);
  const measured: Record<string, Counted> = {};
  const ask = async (what: string, fn: () => Promise<unknown>) => {
    t.counts();
    const said = await fn();
    measured[what] = t.counts();
    return said as any;
  };
  expect((await ask('look', () => t.as('Bram', look))).things.map((x: any) => x.id)).toContain(CHEST);
  expect((await ask('store', () => t.as('Bram', store))).items).toHaveLength(STORED_KINDS.length);
  const inIt = TOOLS_IN_IT / KINDS.length;
  expect(await ask('deposit', () => t.as('Bram', deposit))).toMatchObject({ store: { count: inIt + 1 } });
  // The engine takes in the deposit alone.
  let step = await t.engine();
  Object.assign(measured, { 'engine, load': step.loaded, 'engine, deposit': step.saved });
  expect(await ask('withdraw', () => t.as('Bram', withdraw, { kind: 'wheat' }))).toMatchObject({ holding: { count: 25 } });
  step = await t.engine();
  measured['engine, withdraw'] = step.saved;
  expect(await ask('storedIn', () => (storedIn as any)._handler({ db: t.counted }, { worldId: t.worldId, store: CHEST }))).toHaveLength(1);
  await t.db.patch(t.characters.Rosa as any, { contract: NEWEST });
  await ask('trade', () => t.as('Bram', trade, { what: 'offer', name: 'Rosa', give: [{ what: 'iron pickaxe', count: 1 }], want: [] }));
  await t.engine();
  step = await t.engine(0, (game) => void takeDown(townOf(game, NOW), HOUSE));
  measured['engine, take-down'] = step.saved;
  expect(t.rows('stored')).toEqual([]);
  // Nothing is lost: it lies there, or is kept for Bram.
  const { stacks, kept } = await t.db.get(t.worldId);
  expect([...stacks, ...kept[0].items].filter((s: any) => isTool(s.kind))).toHaveLength(TOOLS_IN_IT + 1);

  if (process.env.MEASURE) process.stdout.write(`${JSON.stringify(measured, null, 1)}\n`);
  for (const [what, counted] of Object.entries(measured)) expect([what, within(counted)]).toEqual([what, []]);
  // Looking about reads nothing of what is in it.
  expect(measured.look.bytesRead).toBeLessThan(measured.store.bytesRead - 100_000);
  // One more tool writes the rows that it changes, not the chest.
  expect(measured['engine, deposit'].bytesWritten).toBeLessThan(200_000);
}, SLOW);

test('the ceiling: a list in the document of the world has at most 8,192 entries, and what the chests of a house had is kept in one as it is taken down', async () => {
  const over = async (count: number) => {
    const t = await fullChest(count / 2, { other: count / 2, toolsAlone: true });
    t.counts();
    const { saved } = await t.engine(0, (game) => void takeDown(townOf(game, NOW), HOUSE));
    return within(saved);
  };
  expect(await over(8_100)).toEqual([]);
  // Far more than anybody makes: the step would not be saved. What is done with such a chest while it stands has room for it.
  expect(await over(9_000)).toEqual(['longest']);
}, SLOW);
