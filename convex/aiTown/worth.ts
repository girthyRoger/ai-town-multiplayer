// What each character's own is worth, and the town's, once a town day: for the town's own log alone. Nobody in the town is told
// of it, nor whoever watches; a host reads it (`playtestReport:netWorth`).
//
// It is worked out from what is in memory as a day turns (`worthNow`), and the coins and tools of those away are added as the
// step is saved (`netWorth`), from the rows of the characters, which that reads anyway.

import { buildingOf } from './areas';
import { isOpen } from './debts';
import { goodsOn, setAside } from './shelves';
import type { Carrying } from './stacks';
import { COINS } from './trades';
import { givenUp } from './upkeep';
import { WORN_OUT } from './wear';
import type { World } from './world';

/**
 * What one of each is worth, in coins: one for each half minute of plain work, by hand or with the simplest tools, from what grows or
 * lies in the ground up. FIXED, as worked out in December 2026: they are not derived from the times of the work, so that a day can
 * be set against any other, whatever becomes of those. What is not here is worth nothing.
 */
export const WORTHS = {
  buildings: { workbench: 18.3, 'straw bed': 21.6, 'lean-to': 36.7, smithy: 110, sawmill: 91.5, mill: 248.2, bakery: 248.2, house: 80.8, 'salting barrel': 5.5, 'pickling barrel': 5.5 },
  furniture: { bed: 14.8, chest: 12.2, table: 9.9, chair: 4.9, candlestick: 11.6, 'potted plant': 2.5, 'iron bed': 27.9, 'iron chest': 21.9, 'iron lantern': 17.8, 'copper hen': 17.4, 'cushioned chair': 22.4 },
  tools: {
    ...{ 'wooden axe': 4, 'wooden hoe': 4, 'wooden rod': 4, mallet: 4, 'wooden pickaxe': 4 },
    ...{ 'copper axe': 14.2, 'copper hoe': 14.2, 'copper rod': 14.2, 'copper pickaxe': 14.2, 'copper hammer': 14.2, 'copper watering can': 14.2, 'copper knife': 14.2 },
    ...{ 'iron axe': 14.6, 'iron hoe': 14.6, 'iron rod': 14.6, 'iron pickaxe': 14.6, 'iron hammer': 14.6, 'iron watering can': 14.6, 'iron knife': 14.6 },
  },
} satisfies Record<string, Record<string, number>>;
const worthOf = (worths: Record<string, number>, kind: string) => (Object.hasOwn(worths, kind) ? worths[kind] : 0);
const toTenth = (n: number) => Math.round(n * 10) / 10;

/** What one character has. `coins`: with those set aside for orders; `owed`, `owes`: in coins, to them and by them. `stored`: the goods they have, by kind, which count for nothing. */
type Has = { coins: number; buildings: number; furniture: number; tools: number; owed: number; owes: number; stored: Record<string, number> };
/** `gone`: they died in the winter of this chapter, so theirs is not in the town's. */
export type NetWorth = Has & { character: string; total: number; gone?: true };

const nothing = (): Has => ({ coins: 0, buildings: 0, furniture: 0, tools: 0, owed: 0, owes: 0, stored: {} });
/** The part of something that is not worn away. */
const unworn = (wear = 0) => 1 - Math.min(wear, WORN_OUT) / WORN_OUT;
const toolsWorth = (belt: Carrying[] = []) => belt.reduce((sum, { kind, count, wear }) => sum + worthOf(WORTHS.tools, kind) * count * unworn(wear), 0);

/** All but the coins held, and the tools of those away. What is being built counts for nothing, nor what is nobody's or given up, or stands in such a building. */
export function worthNow({ players, placed, things, stores, kept, counters, debts }: Pick<World, 'players' | 'placed' | 'things' | 'stores' | 'kept' | 'counters' | 'debts'>): Array<Has & { character: string }> {
  const all = new Map<string, Has>();
  const of = (character: string) => all.get(character) ?? all.set(character, nothing()).get(character)!;
  const store = (character: string, goods: Iterable<Carrying>) => {
    for (const { kind, count } of goods) of(character).stored[kind] = (of(character).stored[kind] ?? 0) + count;
  };
  for (const { human, belt, carrying } of players.values()) {
    if (!human) continue;
    of(human).tools += toolsWorth(belt);
    if (carrying) store(human, [carrying]);
  }
  for (const thing of placed.values()) {
    const building = thing.area === undefined ? undefined : placed.get(buildingOf(thing.area)!);
    const owner = thing.owner ?? building?.owner;
    if (!owner || thing.site || givenUp(building ?? thing)) continue;
    const left = unworn(things.get(thing.id)?.wear);
    if (building) of(owner.character).furniture += worthOf(WORTHS.furniture, thing.kind) * left;
    else of(owner.character).buildings += worthOf(WORTHS.buildings, thing.kind) * left;
  }
  for (const { character, items } of [...stores.values(), ...kept.values()]) store(character, items);
  for (const shelf of counters.values()) {
    store(shelf.who.character, goodsOn(shelf));
    of(shelf.who.character).coins += setAside(shelf);
  }
  for (const debt of debts) {
    if (debt.what !== COINS || !isOpen(debt)) continue;
    of(debt.owes.character).owes += debt.left;
    of(debt.owed.character).owed += debt.left;
  }
  return [...all].map(([character, has]) => ({ character, ...has }));
}

type Away = { _id: string; belt?: Carrying[]; gone?: { chapter: number } };
/** Everyone's, the most first, and the town's. `held`: the coins of everyone who has been in the town, those away too; `inTown`: whose tools are in `now`. */
export function netWorth(now: ReturnType<typeof worthNow>, held: Array<{ character: string; coins: number }>, characters: Away[], inTown: ReadonlySet<string>, chapter: number): { town: number; people: NetWorth[] } {
  const people = held.map(({ character, coins }): NetWorth => {
    const { character: _, ...has } = now.find((n) => n.character === character) ?? { character, ...nothing() };
    const saved = characters.find((c) => c._id === character);
    const all = { ...has, coins: toTenth(has.coins + coins), buildings: toTenth(has.buildings), furniture: toTenth(has.furniture), tools: toTenth(inTown.has(character) ? has.tools : toolsWorth(saved?.belt)) };
    const total = toTenth(all.coins + all.buildings + all.furniture + all.tools + all.owed - all.owes);
    return { character, total, ...all, ...(saved?.gone?.chapter === chapter ? { gone: true as const } : {}) };
  });
  return { town: toTenth(people.reduce((sum, p) => sum + (p.gone ? 0 : p.total), 0)), people: people.sort((a, b) => b.total - a.total) };
}
