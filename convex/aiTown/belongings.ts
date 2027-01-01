// What a character has to trade with (town-3fb.14): what is in their arms, on their belt and in their own stores together,
// wherever the two of them stand, so that a trade is not held to an armful. What they give leaves the arms first, then the
// belt; what they get goes into the arms, where those are free or hold that kind, and what the arms can't take goes into a
// store. A tool that they get goes on the belt first, if there is a place (`takeTool`, belt.ts), and neither it nor a piece of furniture is ever joined with
// another (tally.ts).
//
// The rules here work on plain data and change nothing: a plan holds what is left where, and `applySwap` sets it.
import type { Actor } from './actor';
import { roomFor, setBelt, takeTool } from './belt';
import { type Housed, Stores, allStored, countStored, setAllStored, storeRoom, storesOf } from './stores';
import { Carrying, isOneThing, together } from './stacks';
import { addTo, countOf, takeFrom } from './tally';
import { isTool } from './tools';

type Party = Pick<Actor, 'carrying' | 'belt' | 'human' | 'body'>;
/** Where everyone's goods are: what is in the stores, and which are whose. */
export type Keeping = Housed & { stores: Stores };
const inArms = ({ carrying }: Party) => (carrying ? [carrying] : []);

/** How many of a kind they have. */
export const countHeld = ({ stores, placed }: Keeping, who: Party, kind: string) =>
  countOf([...inArms(who), ...(who.belt ?? [])], kind) + storesOf(placed, who).reduce((sum, store) => sum + countStored(stores, store, who.human, kind), 0);

/** What someone has after a trade: their arms, their belt, all that is in those of their stores that changed, and what went into those of what they got. */
export type Swap = { carrying?: Carrying; belt?: Carrying[]; stored: Array<{ store: string; items: Carrying[] }>; intoStore?: { kind: string; count: number } };

/** What someone has once `count` of a kind has left them, and that (`parts`): goods as one stack, each tool or piece of furniture by itself. */
function without({ stores, placed }: Keeping, who: Party, { kind, count }: Carrying): Swap & { parts: Carrying[] } {
  let more = count;
  const parts: Carrying[] = [];
  const cut = (items: Carrying[]) => {
    const { taken, left } = takeFrom(items, kind, more);
    parts.push(...taken);
    more -= countOf(taken, kind);
    return left;
  };
  const [carrying] = cut(inArms(who));
  const belt = cut(who.belt ?? []);
  const stored = storesOf(placed, who).flatMap((store) => (more ? [{ store, items: cut(allStored(stores, store, who.human)) }] : []));
  return { ...(carrying ? { carrying } : {}), belt, stored, parts: isOneThing(kind) || !parts.length ? parts : [together(kind, ...parts)] };
}
/** So many of a kind as they would hand it over: goods as one stack, whose age is that of what leaves them, and each tool or piece of furniture by itself. */
export const partsOf = (keeping: Keeping, who: Party, goods: Carrying): Carrying[] => without(keeping, who, goods).parts;

/** What giving so many of a kind and getting these would leave them with; undefined: they have no room for what they get. */
export function planSwap(keeping: Keeping, who: Party, gives: Carrying | undefined, gets: Carrying[] = []): Swap | undefined {
  const { parts: _, ...after }: ReturnType<typeof without> = gives ? without(keeping, who, gives) : { parts: [], ...(who.carrying ? { carrying: who.carrying } : {}), belt: who.belt, stored: [] };
  const { stores, placed } = keeping;
  let stored = 0;
  for (const part of gets) {
    const { kind } = part;
    let left = part.count;
    if (isTool(kind)) left = takeTool(after, part) ? 0 : 1;
    else {
      const arms = roomFor({ ...after, body: who.body }, kind);
      const inArms = arms.ok ? Math.min(left, arms.room) : 0;
      if (inArms) after.carrying = together(kind, after.carrying, { ...part, count: inArms });
      left -= inArms;
    }
    stored += left;
    for (const store of storesOf(placed, who)) {
      const itemsOf = (one: string) => after.stored.find((s) => s.store === one)?.items ?? allStored(stores, one, who.human);
      const items = itemsOf(store);
      const put = Math.min(left, storeRoom(keeping, store, who.human, kind, itemsOf));
      if (!put) continue;
      left -= put;
      after.stored = [...after.stored.filter((s) => s.store !== store), { store, items: addTo(items, { ...part, count: put }) }];
    }
    if (left) return undefined;
  }
  return { ...after, ...(stored ? { intoStore: { kind: gets[0].kind, count: stored } } : {}) };
}

/** Does it. */
export function applySwap(stores: Stores, who: Party, { carrying, belt = [], stored }: Swap) {
  if (carrying) who.carrying = carrying;
  else delete who.carrying;
  setBelt(who, belt);
  for (const { store, items } of stored) setAllStored(stores, store, who.human!, items);
}
