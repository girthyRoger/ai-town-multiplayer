// What the town keeps for a character (town-g8u.3): the goods that were paid to them through it, until they
// collect them at the board; and, until they next come in, the coins paid to them while they were away and what
// they are to be told of their debts. It goes by character, as the stores do, whoever is in the town.
//
// Goods kept have no limit, and are apart from the store in the chest. Bread among them ages as in a room. They
// are not of a chapter: they stay until they are collected.
//
// Coins paid to someone away can't be added to their saved ones: the engine doesn't reach those in a step, and
// they may be on their way in with the coins they left with. So they wait here, and are counted wherever the coins
// of someone away are (`withWaiting` in board.ts).
//
// The rules here work on plain data, as in stores.ts, so the engine and the player API decide in the same way.

import { Infer, v } from 'convex/values';
import type { Actor } from './actor';
import { BOARD } from './board';
import { answeredAtOnce, doer, handsOf } from './command';
import { thingsInReach } from './containers';
import { debtToldValidator } from './debt';
import { capital } from './names';
import { collectRefusal } from './refusals';
import { Carrying, aged, carryingValidator, freshness, spoiledIn, stackLimit, told, together } from './stacks';
import type { ThingDef } from './things';
import { isTool } from './tools';

/**
 * Something that players put up was taken down, by its name: something of theirs that was in it, or was left of it, is `kept` for
 * them; or it was theirs, and a new map has no ground for it (`newMap`).
 */
const takenDownFields = { name: v.string(), newMap: v.optional(v.literal(true)), kept: v.optional(v.literal(true)) };
export const takenDownToldValidator = v.object({ news: v.literal('takenDown'), ...takenDownFields });
export type TakenDownTold = Infer<typeof takenDownToldValidator>;
const newsValidator = v.union(debtToldValidator, takenDownToldValidator);
/** What waits to be told to someone away. */
export type News = Infer<typeof newsValidator>;

export const keptValidator = v.object({
  character: v.string(),
  items: v.array(carryingValidator),
  // What has gone since they were last told, at the board.
  spoiled: v.optional(v.array(v.object({ kind: v.string(), count: v.number() }))),
  // They have been told that something is kept for them.
  told: v.optional(v.boolean()),
  // Paid while they were away, in which chapter (its id).
  coins: v.optional(v.object({ chapter: v.number(), count: v.number() })),
  // What they are to be told as they come in, or once their CLI is told of debts.
  news: v.optional(v.array(newsValidator)),
});
export type Kept = Infer<typeof keptValidator>;
export type KeptFor = Map<string, Kept>;

export const loadKept = (saved: Kept[] | undefined): KeptFor => new Map((saved ?? []).map((k) => [k.character, k]));

/** Changes what is kept for a character; with nothing left of it there is no entry. */
export function changeKept(kept: KeptFor, character: string, change: Partial<Kept>) {
  const entry: Kept = { ...(kept.get(character) ?? { character, items: [] }), ...change };
  if (!entry.items.length) delete entry.told;
  for (const field of ['spoiled', 'news'] as const) if (!entry[field]?.length) delete entry[field];
  if (!entry.coins) delete entry.coins;
  if (entry.items.length || entry.spoiled || entry.coins || entry.news) kept.set(character, entry);
  else kept.delete(character);
}

export const keptItems = (kept: KeptFor, character: string | undefined): Carrying[] => (character === undefined ? undefined : kept.get(character)?.items) ?? [];

/** Goods are kept for a character, put together with those of the kind there; a tool by itself, as each has its own wear. */
export function keepGoods(kept: KeptFor, character: string, { kind, count, age, wear }: Carrying) {
  const items = keptItems(kept, character);
  const there = isTool(kind) ? undefined : items.find((i) => i.kind === kind);
  changeKept(kept, character, { items: [...items.filter((i) => i !== there), together(kind, there, { count, age, wear })] });
}

/** Coins are kept for a character who is away, of the chapter running. */
export function keepCoins(kept: KeptFor, character: string, chapter: number, count: number) {
  const before = kept.get(character)?.coins;
  changeKept(kept, character, { coins: { chapter, count: count + (before?.chapter === chapter ? before.count : 0) } });
}

/** The coins that wait for those away, by character. */
export const coinsWaiting = (kept: Iterable<Kept>) => [...kept].flatMap(({ character, coins }) => (coins ? [{ character, chapter: coins.chapter, coins: coins.count }] : []));

export type KeptHappened = { what: 'keptSpoiled'; character: string; kind: string; count: number };

/** Game time passes for what is kept, as in a room; what has spoiled is gone, and noted for its character. */
export function tickKept(kept: KeptFor, dt: number): KeptHappened[] {
  if (dt <= 0) return [];
  return [...kept.values()].flatMap(({ character, items, spoiled = [] }) => {
    if (!items.some((i) => aged(i, dt, true) !== i)) return [];
    const gone = items.filter((i) => !aged(i, dt, true));
    const noted = gone.map(({ kind, count }) => ({ kind, count: count + (spoiled.find((s) => s.kind === kind)?.count ?? 0) }));
    changeKept(kept, character, {
      items: items.flatMap((i) => aged(i, dt, true) ?? []),
      spoiled: [...spoiled.filter((s) => !noted.some((n) => n.kind === s.kind)), ...noted],
    });
    return gone.map(({ kind, count }) => ({ what: 'keptSpoiled' as const, character, kind, count }));
  });
}

/** What has spoiled of it since they were last told, which they are now. */
export function takeKeptSpoiled(kept: KeptFor, character: string) {
  const { spoiled = [] } = kept.get(character) ?? {};
  if (spoiled.length) changeKept(kept, character, { spoiled: [] });
  return spoiled;
}

/** Whether someone is next to the board, where the town takes payments and gives out what it keeps. */
export const atBoard = (things: ThingDef[], who: Actor) => thingsInReach(things, who, (kind) => kind === BOARD).length > 0;

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** "5 flour, 2 bread (fresh)" */
export const itemsText = (items: Carrying[]) =>
  items
    .map((i) => {
      const looks = freshness(i);
      return `${told(i)}${looks ? ` (${looks})` : ''}`;
    })
    .join(', ');
export const keptText = (items: Carrying[]) => `Kept for you: ${itemsText(items)}.`;
export const KEPT_SOMEWHERE = 'Something is kept for you at the board.';
export function takenDownText({ name, newMap, kept }: Omit<TakenDownTold, 'news'>): string {
  const what = newMap ? `The town has changed, and there is no ground any more for ${name}: it was taken down. All that it was made of lies where it stood.` : `${capital(name)} was taken down.`;
  return kept ? `${what} What there was no room for on the ground is kept for you at the board.` : what;
}
export const keptSpoiledText = (kind: string, count: number) => spoiledIn('kept for you', kind, count);

// ---------------------------------------------------------------------------
// Collecting
// ---------------------------------------------------------------------------

export type CollectPlan =
  // `there`: the one of what is kept that it is taken from.
  | { ok: true; kind: string; there: Carrying; taken: number; left: number; holding: Carrying }
  // Why not: no board in reach; nothing kept, or none of that kind; several kinds, and none named; the arms hold
  // another kind; they are full; more was asked for than is there.
  | { ok: false; reason: 'noBoard' | 'nothing' | 'none' }
  | { ok: false; reason: 'which'; items: Carrying[] }
  | { ok: false; reason: 'otherKind' | 'full'; holding: Carrying }
  | { ok: false; reason: 'tooMany'; there: Carrying };

/** What collecting `kind`, or the only kind kept, would do: all of it, or `count`, up to what the arms hold. */
export function planCollect(things: ThingDef[], kept: KeptFor, who: Actor, kind?: string, count?: number): CollectPlan {
  if (!atBoard(things, who)) return { ok: false, reason: 'noBoard' };
  const items = keptItems(kept, who.human);
  if (!items.length) return { ok: false, reason: 'nothing' };
  if (!kind && items.some((i) => i.kind !== items[0].kind)) return { ok: false, reason: 'which', items };
  const there = kind ? items.find((i) => i.kind === kind) : items[0];
  if (!there) return { ok: false, reason: 'none' };
  const holding = who.carrying;
  if (holding && holding.kind !== there.kind) return { ok: false, reason: 'otherKind', holding };
  const room = stackLimit(there.kind) - (holding?.count ?? 0);
  if (holding && room <= 0) return { ok: false, reason: 'full', holding };
  if (count !== undefined && count > there.count) return { ok: false, reason: 'tooMany', there };
  const taken = Math.min(count ?? there.count, room);
  return { ok: true, kind: there.kind, there, taken, left: there.count - taken, holding: together(there.kind, holding, { ...there, count: taken }) };
}

/** Does it: less is kept, and the arms hold more. */
export function applyCollect(kept: KeptFor, who: Actor, { there, left, holding }: CollectPlan & { ok: true }) {
  changeKept(kept, who.human!, { items: keptItems(kept, who.human).flatMap((i) => (i !== there ? [i] : left ? [{ ...i, count: left }] : [])) });
  who.carrying = holding;
}

export const keptCommands = {
  collect: answeredAtOnce({
    args: { playerId: v.string(), kind: v.optional(v.string()), count: v.optional(v.number()) },
    plan: (town, { playerId, kind, count }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planCollect(town.things, town.world.kept, hands.who, kind, count) : hands;
    },
    apply: ({ world, playerOf }, { playerId }, plan) => applyCollect(world.kept, playerOf(playerId)!, plan),
    applied: (game, { playerId }, { kind, taken, left }) => game.log({ kind: 'collected', ...doer(game, playerId), what: kind, count: taken, left }),
    refusal: ({ kind }, plan) => collectRefusal(plan, kind),
  }),
};
