// The visiting merchant (town-3fb.18): in a chapter that is won by good days, every seventh day of it, Gideon walks into the town
// with a loaded horse, sells what nobody in the town can make (treats.ts) in front of the public house, and leaves the next morning. The coins
// leave the town with them. What is left of a visit once it is over is the prices of the next.
//
//   coming   from the morning on, by the road from the west, until they have stopped
//   selling  they stand, and the map has them (mapNow.ts), so that people walk round them
//   leaving  from the next morning on, by the roads north and east, until they are out of the town
//
// Here is what is kept of it, and what it says to whoever asks. How it moves on is in merchantVisit.ts, what people do with the
// merchant and the treats in merchantCommands.ts, the words in merchantWords.ts, and where all of it is on the map in merchantPlace.ts.
import { Infer, v } from 'convex/values';
import type { Point } from '../util/types';
import { townWidth } from './areas';
import { Chapter, Running, byGoodDays, dayOf } from './chapter';
import type { Town } from './command';
import { HORSE_BEHIND, HORSE_ID, MERCHANT, MERCHANT_HORSE, MERCHANT_ID, Step, alongWay } from './merchantPlace';
import type { ThingDef } from './things';
import { STAPLES, TREATS, isStaple } from './treats';
import type { SerializedWorldMap } from './worldMap';

/** They come on every one of these days of the chapter: the 7th, the 14th, and so on. */
export const EVERY_DAYS = 7;

// What a price does until the next visit: with none left, up; with more than half left, down, to no less than half the first one.
const SOLD_OUT = 1.25;
const MOST_LEFT = 0.8;
const LEAST = 0.5;

/** Of a time by the horse with the flute: getting it out and putting it away, at both ends, and the playing. */
export const FLUTE_OUT = 10_000;
export const PLAYS_FOR = 120_000;
/** How near one has to be to hear it. */
export const FLUTE_HEARD = 12;

const wareValidator = v.object({
  kind: v.string(),
  price: v.number(),
  // How many there were, and are left.
  brought: v.number(),
  left: v.number(),
  // The characters who have bought one on this visit.
  buyers: v.array(v.string()),
});
export type TreatWare = Infer<typeof wareValidator>;

const visitValidator = v.object({
  state: v.union(v.literal('coming'), v.literal('selling'), v.literal('leaving')),
  // The cells walked and the next one, and how many of them the merchant has walked.
  way: v.array(v.array(v.number())),
  walked: v.number(),
  // Game time of this walk.
  walkedFor: v.number(),
  // Where the merchant stands, or will.
  at: v.optional(v.object({ x: v.number(), y: v.number() })),
  wares: v.array(wareValidator),
  // Game time until the merchant sits down to play, or, `playing`, gets up again; and the seed for the next.
  flute: v.object({ playing: v.optional(v.boolean()), left: v.number(), seed: v.number() }),
  // Night has fallen on it, and they have been told.
  night: v.optional(v.boolean()),
});
/** One of a kind as it is offered to someone; `left`: how many there are; `bought`: they have had theirs. */
export type TreatOffer = { kind: string; price: number; left: number; /** What is no treat, and sold by the number. */ each?: true; bought?: true };
export type Visit = Infer<typeof visitValidator>;

export const merchantValidator = v.object({
  // The chapter that this is of, by its id.
  chapter: v.number(),
  // The characters who have been in the town since the last visit.
  been: v.array(v.string()),
  // What each costs next, where that is not the first price.
  prices: v.array(v.object({ kind: v.string(), price: v.number() })),
  visit: v.optional(visitValidator),
});
export type Merchant = Infer<typeof merchantValidator>;

export type MerchantHappened =
  | { what: 'merchantComing' }
  | { what: 'merchantSelling'; at: Point; /** What they have that is no treat. */ also?: string[] }
  | { what: 'merchantNight'; at: Point }
  | { what: 'merchantPlays'; at: Point }
  | { what: 'merchantLeaves'; wares: TreatWare[] };

type Has = { merchant?: Merchant };

/** Whether the merchant comes in this chapter. */
export const comesIn = (chapter: Chapter): chapter is Running => chapter.state === 'running' && byGoodDays(chapter);

/** Where the merchant stands and sells; undefined: they are not in the town, or on their way. */
export const standsAt = ({ merchant }: Has): Point | undefined => (merchant?.visit?.state === 'selling' ? merchant.visit.at : undefined);

/** The day of the chapter on which they come next, after today; undefined: they come no more, or never. */
export function nextVisit({ chapterNow: chapter, clock }: Pick<Town['world'], 'chapterNow' | 'clock'>): number | undefined {
  if (!comesIn(chapter)) return undefined;
  const { day, days } = dayOf(chapter, clock);
  const next = (Math.floor(day / EVERY_DAYS) + 1) * EVERY_DAYS;
  return next <= days ? next : undefined;
}

/** Where the merchant and the horse are as they walk; undefined: they do not. */
export function walkingAt({ merchant }: Has): { merchant: Step; horse: Step } | undefined {
  const visit = merchant?.visit;
  if (!visit || visit.state === 'selling') return undefined;
  return { merchant: alongWay(visit.way, visit.walked), horse: alongWay(visit.way, visit.walked - HORSE_BEHIND) };
}

/** The two as things, while they walk through the town: what stands is in the map. */
export function thingsWalking(world: Has, map: Pick<SerializedWorldMap, 'width' | 'townWidth'>): ThingDef[] {
  const at = walkingAt(world);
  if (!at) return [];
  const thing = (id: string, kind: string, { x, y }: Point): ThingDef[] => {
    const cell = [Math.round(x), Math.round(y)];
    return cell[0] < 0 || cell[0] >= townWidth(map) ? [] : [{ id, kind, cells: [cell] }];
  };
  return [...thing(MERCHANT_ID, MERCHANT, at.merchant), ...thing(HORSE_ID, MERCHANT_HORSE, at.horse)];
}

/** What the page is sent of it: nobody's character. */
export const merchantShown = (merchant: Merchant): Merchant => ({
  ...merchant,
  been: [],
  ...(merchant.visit ? { visit: { ...merchant.visit, wares: merchant.visit.wares.map((w) => ({ ...w, buyers: [] })) } } : {}),
});

// ---------------------------------------------------------------------------
// Stock and prices
// ---------------------------------------------------------------------------

/** What they bring for so many who have been in the town since they were last there. `nutrition`: whether what people eat counts (chapter.ts): then salt too. */
export function waresFor(characters: number, prices: Merchant['prices'], nutrition = false): TreatWare[] {
  const staples = nutrition ? Object.entries(STAPLES).map(([kind, { price, each }]): TreatWare => ({ kind, price, brought: each * Math.max(1, characters), left: each * Math.max(1, characters), buyers: [] })) : [];
  const treats = Object.entries(TREATS).map(([kind, { price, oneFor }]) => {
    const brought = Math.max(1, Math.ceil(characters / oneFor));
    return { kind, price: prices.find((p) => p.kind === kind)?.price ?? price, brought, left: brought, buyers: [] };
  });
  return [...treats, ...staples];
}

/** What a ware costs on the next visit. */
export function priceAfter({ kind, price, brought, left }: TreatWare): number {
  if (isStaple(kind)) return price;
  if (left === 0) return Math.round(price * SOLD_OUT);
  return left > brought / 2 ? Math.max(Math.round(TREATS[kind].price * LEAST), Math.round(price * MOST_LEFT)) : price;
}

/** Whether the flute is heard now, and not only got out or put away. */
export const isPlaying = ({ flute }: Pick<Visit, 'flute'>) => !!flute.playing && flute.left > FLUTE_OUT && flute.left <= FLUTE_OUT + PLAYS_FOR;
