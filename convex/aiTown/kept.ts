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
import { NoRoom, Taking, roomFor, take, taking } from './belt';
import { answeredAtOnce, doer, handsOf } from './command';
import { thingsInReach } from './containers';
import { debtToldValidator } from './debt';
import { capital } from './names';
import { jobToldValidator } from './job';
import { allowedToldValidator } from './permissions';
import { collectRefusal } from './refusals';
import { Carrying, aged, carryingValidator, freshness, spoiledIn, told } from './stacks';
import { addTo, countOf, leastWorn, takeFrom } from './tally';
import type { ThingDef } from './things';
import { takingsToldValidator } from './takings';
import { wearWord } from './wear';
import { witheredToldValidator } from './withered';

/** Something of theirs that they put up was taken down, by its name, as a new map has no ground for it. */
const takenDownFields = { name: v.string() };
export const takenDownToldValidator = v.object({ news: v.literal('takenDown'), ...takenDownFields });
export type TakenDownTold = Infer<typeof takenDownToldValidator>;
/** What they built stands, or was left for too long, and what is so of it now (builds.ts). `coins`: those that they had set aside at its counter, and have back. */
const builtToldValidator = v.object({ news: v.literal('built'), thingId: v.string(), what: v.string() });
const lapsedToldValidator = v.object({ news: v.literal('lapsed'), thingId: v.string(), what: v.string(), now: v.union(v.literal('gone'), v.literal('anyones'), v.literal('abandoned'), v.literal('pulledDown'), v.literal('wornOut'), v.literal('strawGone')), coins: v.optional(v.number()) });
/** A piece of furniture of theirs was taken out of a building of another's, and is kept for them (putAway.ts). */
const putAwayToldValidator = v.object({ news: v.literal('putAway'), piece: v.string(), by: v.optional(v.string()), full: v.optional(v.boolean()) });
export type PutAwayTold = Infer<typeof putAwayToldValidator>;
const newsValidator = v.union(putAwayToldValidator, debtToldValidator, takenDownToldValidator, builtToldValidator, lapsedToldValidator, takingsToldValidator, witheredToldValidator, allowedToldValidator, jobToldValidator);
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
  if (!entry.coins?.count) delete entry.coins;
  if (entry.items.length || entry.spoiled || entry.coins || entry.news) kept.set(character, entry);
  else kept.delete(character);
}

export const keptItems = (kept: KeptFor, character: string | undefined): Carrying[] => (character === undefined ? undefined : kept.get(character)?.items) ?? [];

/** Goods are kept for a character, put together with those of the kind there; a tool or a piece of furniture by itself, as each has its own wear (tally.ts). */
export const keepGoods = (kept: KeptFor, character: string, goods: Carrying) => changeKept(kept, character, { items: addTo(keptItems(kept, character), goods) });

/** Coins are kept for a character who is away, of the chapter running (its `chapterId`). */
export function keepCoins(kept: KeptFor, character: string, chapter: number, count: number) {
  const before = kept.get(character)?.coins;
  changeKept(kept, character, { coins: { chapter, count: count + (before?.chapter === chapter ? before.count : 0) } });
}

/** A chapter begins: nobody is told any more of coins that they were paid, or had back, before it. The coins themselves are of the chapter they were kept in. */
export function forgetPaid(kept: KeptFor) {
  for (const { character, news } of [...kept.values()]) {
    const stays = news?.flatMap((told): News[] => {
      if (told.news === 'takings') return [];
      if (told.news !== 'lapsed') return [told];
      const { coins: _, ...rest } = told;
      return [rest];
    });
    if (stays) changeKept(kept, character, { news: stays });
  }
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

/** "5 flour, 2 bread (fresh), 1 wooden axe (nearly worn out)" */
export const itemsText = (items: Carrying[]) =>
  items
    .map((i) => {
      const looks = freshness(i) ?? wearWord(i.wear);
      return `${told(i)}${looks ? ` (${looks})` : ''}`;
    })
    .join(', ');
export const keptText = (items: Carrying[]) => `Kept for you: ${itemsText(items)}.`;
export const KEPT_SOMEWHERE = 'Something is kept for you at the board.';
export const takenDownText = ({ name }: Omit<TakenDownTold, 'news'>) => `The town has changed, and there is no ground any more for ${name}: it was taken down. All that it was made of lies where it stood.`;
export const putAwayText = ({ piece, by, full }: Omit<PutAwayTold, 'news'>) =>
  `${by === undefined ? `The building that your ${piece} stood in was taken down.` : `${by} had your ${piece} taken out of their building.`} It is kept for you${full ? ', with all that was in it,' : ''} at the board: town collect.`;
export const keptSpoiledText = (kind: string, count: number) => spoiledIn('kept for you', kind, count);

// ---------------------------------------------------------------------------
// Collecting
// ---------------------------------------------------------------------------

/** Taking some of what lies ready for someone, here or at a counter (counters.ts). */
export type Collecting =
  | ({ ok: true; kind: string; taken: number; left: number } & Taking)
  // Why not: none of that kind; several kinds, and none named; the arms hold another kind; they are full, or of a tool the belt
  // too; more was asked for than is there.
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'which'; items: Carrying[] }
  | NoRoom
  | { ok: false; reason: 'tooMany'; there: { kind: string; count: number } };

// Why not, besides: no board in reach; nothing kept.
export type CollectPlan = Collecting | { ok: false; reason: 'noBoard' | 'nothing' };

/** What taking `kind`, or the only kind there is, out of `items` would do: all of it, or `count`, up to what the arms hold; of tools one, the least worn. */
export function planCollecting(items: Carrying[], who: Actor, kind?: string, count?: number): Collecting {
  if (!kind && items.some((i) => i.kind !== items[0].kind)) return { ok: false, reason: 'which', items };
  const [first] = leastWorn(items.filter((i) => i.kind === (kind ?? items[0].kind)));
  if (!first) return { ok: false, reason: 'none' };
  const there = { kind: first.kind, count: countOf(items, first.kind) };
  const room = roomFor(who, there.kind);
  if (!room.ok) return room;
  if (count !== undefined && count > there.count) return { ok: false, reason: 'tooMany', there };
  const taken = Math.min(count ?? there.count, room.room);
  return { ok: true, kind: there.kind, taken, left: there.count - taken, ...taking(who, { ...first, count: taken }, room.onto) };
}
export function planCollect(things: ThingDef[], kept: KeptFor, who: Actor, kind?: string, count?: number): CollectPlan {
  if (!atBoard(things, who)) return { ok: false, reason: 'noBoard' };
  const items = keptItems(kept, who.human);
  return items.length ? planCollecting(items, who, kind, count) : { ok: false, reason: 'nothing' };
}

/** Does it: less is kept, and the arms or the belt hold more. */
export function applyCollect(kept: KeptFor, who: Actor, plan: CollectPlan & { ok: true }) {
  changeKept(kept, who.human!, { items: takeFrom(keptItems(kept, who.human), plan.kind, plan.taken).left });
  take(who, plan);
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
