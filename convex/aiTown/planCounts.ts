// What the town counts of plans (town-w80.8): what a step in some words counts, and what a character has that counts towards one.
//
// A step written as a number and goods, or as a building, is counted against the character's own number: the town never says
// whether that number is right.
import { buildingOf } from './areas';
import { BUILDS } from './builds';
import { isFurniture } from './furniture';
import type { Placed } from './placed';
import type { Counts, Holding, Step } from './planFields';
import { STACK_KINDS, tradeable, wordFor } from './stacks';
import type { Stores } from './stores';

// ---------------------------------------------------------------------------
// What a step counts
// ---------------------------------------------------------------------------

/** Of a building, what several are called: "houses", "bakeries". */
const several = (name: string) => [`${name}s`, `${name}es`, name.replace(/y$/, 'ies')];
const goodsCalled = (name: string) => Object.keys(STACK_KINDS).find((kind) => tradeable(kind) && (STACK_KINDS[kind].names.includes(name) || wordFor(kind, 2) === name));
const buildingCalled = (name: string) => Object.keys(BUILDS).find((kind) => BUILDS[kind].owned && BUILDS[kind].names.some((n) => n === name || several(n).includes(name)));

/** What the town counts of a step in these words: "30 planks", "sawmill", "3 houses"; undefined: nothing. */
export function countsIn(text: string): Counts | undefined {
  const words = text.trim().toLowerCase().replace(/\s+/g, ' ').replace(/\.$/, '');
  const [, digits, name] = /^(?:(\d{1,3}) |(?:an?|the) )?(.+)$/.exec(words) ?? [];
  const number = digits === undefined ? 1 : Number(digits);
  if (!name || number < 1) return undefined;
  const goods = digits === undefined ? undefined : goodsCalled(name);
  if (goods) return { of: 'goods', what: goods, number };
  const building = buildingCalled(name);
  return building ? { of: 'building', what: building, number } : undefined;
}

export const newStep = (text: string): Step => {
  const counts = countsIn(text);
  return { text, ...(counts ? { counts, have: 0 } : {}), takers: [] };
};

// ---------------------------------------------------------------------------
// What a character has
// ---------------------------------------------------------------------------

type HasGoods = {
  players: Iterable<{ human?: string; carrying?: { kind: string; count: number }; belt?: Array<{ kind: string; count: number }> }>;
  stores: Stores;
  placed: ReadonlyMap<string, Placed>;
};

/** What each character has, of those who have anything. */
export function holdings({ players, stores, placed }: HasGoods): Map<string, Holding> {
  const all = new Map<string, { goods: Map<string, number>; buildings: Map<string, number> }>();
  const add = (character: string | undefined, of: 'goods' | 'buildings', { kind, count }: { kind: string; count: number }) => {
    if (!character || count <= 0) return;
    if (!all.has(character)) all.set(character, { goods: new Map(), buildings: new Map() });
    const has = all.get(character)![of];
    has.set(kind, (has.get(kind) ?? 0) + count);
  };
  for (const { human, carrying, belt = [] } of players) for (const item of [...(carrying ? [carrying] : []), ...belt]) add(human, 'goods', item);
  for (const { character, items } of stores.values()) for (const item of items) add(character, 'goods', item);
  for (const { kind, owner, site, area } of placed.values()) {
    if (site) for (const item of site.brought) add(owner?.character, 'goods', item);
    else if (isFurniture(kind) && area) add(placed.get(buildingOf(area)!)?.owner?.character, 'goods', { kind, count: 1 });
    else if (BUILDS[kind]?.owned) add(owner?.character, 'buildings', { kind, count: 1 });
  }
  const list = (has: Map<string, number>) => [...has].map(([kind, count]) => ({ kind, count })).sort((a, b) => (a.kind < b.kind ? -1 : 1));
  return new Map([...all].map(([character, { goods, buildings }]) => [character, { character, goods: list(goods), buildings: list(buildings) }]));
}

/** Those that are not as they were saved, by what was saved of each; `saved` is then as they are now. Who has nothing any more is among them. */
export function changedHoldings(saved: Map<string, string>, now: Map<string, Holding>): Holding[] {
  const gone = [...saved.keys()].filter((character) => !now.has(character)).map((character) => ({ character, goods: [], buildings: [] }));
  const changed = [...now.values()].filter((h) => saved.get(h.character) !== JSON.stringify(h));
  for (const { character } of gone) saved.delete(character);
  for (const h of changed) saved.set(h.character, JSON.stringify(h));
  return [...changed, ...gone];
}
