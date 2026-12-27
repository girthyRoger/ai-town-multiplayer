// For tests only (not deployed, as its name has more than one dot): Rosa (p:1) and Bo (p:2) next to each other, with a chest
// in reach of both and a board further off, and tools of one kind that differ in their wear alone (town-p59.6).
import { coinsTown, feesPaid } from './coinsTown.forTests';
import { EventData, tellEvent } from './eventLog';
import type { SerializedPlayer } from './player';
import { Carrying } from './stacks';
import { isTool } from './tools';
import { wrongFields } from './validated.forTests';
import { World, SerializedWorld, serializedWorld } from './world';
import { addPlaced } from './placed';
import { loadRows, loadStored, saveRows } from './rows';
import { storedFields } from './stored';
import { loadStores } from './stores';
import { memoryDb } from '../util/memoryDb.forTests';
import { TOOLS_CONTRACT } from '../contract';

export const axe = (wear: number): Carrying => ({ kind: 'wooden axe', count: 1, wear });
export const AXES = [40, 10, 70];
type Goods = { kind: string; count: number; wear?: number };
/** How worn each tool among some goods is, the least first; none of them stands for two. */
export const worn = (goods: Goods[]) =>
  goods
    .filter(({ kind }) => isTool(kind))
    .map(({ count, wear }) => {
      if (count !== 1) throw new Error(`${count} tools in one`);
      return wear ?? 0;
    })
    .sort((a, b) => a - b);

const THINGS = [
  { id: 'chest:1', kind: 'chest', cells: [[9, 6]] as Array<[number, number]> },
  { id: 'chest:2', kind: 'chest', cells: [[10, 6]] as Array<[number, number]> },
  { id: 'board:1', kind: 'board', cells: [[18, 6]] as Array<[number, number]> },
];

type Start = { rosa?: Partial<SerializedPlayer>; bo?: Partial<SerializedPlayer>; kept?: Carrying[] } & Partial<Pick<SerializedWorld, 'stacks' | 'stores' | 'offers' | 'debts'>>;
/** `kept`: for Bo. */
export function wornTown({ rosa, bo, kept, ...world }: Start) {
  const t = coinsTown([{ id: 'p:1', ...rosa }, { id: 'p:2', ...bo }], {
    names: { 'p:1': 'Rosa', 'p:2': 'Bo' },
    things: THINGS,
    world: { ...world, ...(kept ? { kept: [{ character: 'human p:2', items: kept }] } : {}), chapter: { id: 5, firstDay: 1, days: 168 }, rents: feesPaid(['human p:1']) },
  });
  t.events();
  const all = ({ players, stacks, stores, kept }: World) =>
    worn([
      ...[...players.values()].flatMap((p) => [...(p.carrying ? [p.carrying] : []), ...(p.belt ?? [])]),
      ...stacks.values(),
      ...[...stores.values()].flatMap((s) => s.items),
      ...[...kept.values()].flatMap((k) => k.items),
    ]);
  const has = (id: string) => {
    const p = t.game.world.players.get(id as any);
    const own = { ...(p?.belt?.length ? { belt: p.belt.map((x) => x.wear) } : {}), ...(p?.carrying ? { arms: p.carrying.wear ?? p.carrying.kind } : {}) };
    return Object.keys(own).length ? own : undefined;
  };
  /** An event as a player is told it. */
  const tellOf = (data: EventData, contract = TOOLS_CONTRACT) => tellEvent(1, { at: 0, data } as any, 'p:1', (id) => ({ playerId: id, name: id }), 0, { bandsOnly: true, contract }) as { text?: string };
  return {
    ...t,
    tellOf,
    /** How worn every tool in the town is. */
    wears: () => all(t.game.world),
    /** The same, once it is saved as the database takes it, and loaded; `putUp`: as the chest is one that a player put up, so that what is in it is in the table `stored`. */
    saved: async ({ putUp = false } = {}) => {
      const world = new World(t.game.world.serialize(), t.game.world.rows());
      if (putUp) {
        const { id: store } = addPlaced(world, { kind: 'chest', x: 9, y: 6 });
        world.stores = loadStores([...world.stores.values()].map((s) => ({ ...s, store })));
      }
      const [doc, { placed, stored }] = [world.serialize(), world.rows()];
      expect(doc.stores?.length ?? 0).toBe(putUp ? 0 : world.stores.size);
      expect([...wrongFields(serializedWorld, doc, 'world'), ...stored.flatMap((row) => wrongFields(storedFields, row, 'stored'))]).toEqual([]);
      const { db } = memoryDb();
      const worldId = await db.insert('worlds', JSON.parse(JSON.stringify(doc)));
      await saveRows(db as any, worldId, { placed: { put: placed, gone: [] }, stored: { put: stored, gone: [] } });
      const saved = await db.get(worldId);
      return all(new World(saved, { ...(await loadRows(db as any, saved)), stored: await loadStored(db as any, saved) }));
    },
    /** Where they are, each by its wear; on the ground, in a store and with the town the least worn first. */
    where: () => {
      const { stacks, stores, kept } = t.game.world;
      const listed = (goods: Goods[]) => (worn(goods).length ? worn(goods) : undefined);
      const found = { rosa: has('p:1'), bo: has('p:2'), ground: listed([...stacks.values()]), stored: listed([...stores.values()].flatMap((s) => s.items)), kept: listed([...kept.values()].flatMap((k) => k.items)) };
      return Object.fromEntries(Object.entries(found).filter(([, v]) => v !== undefined));
    },
    /** An event in the words that a player is told it with. */
    toldOf: (data: EventData) => tellOf(data).text,
  };
}
