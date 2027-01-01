// Mood as feelings (town-eno.2): how a CLI player feels is the sum of what has happened to them
// lately. A feeling has a kind (its cause), a strength that lifts or lowers mood, and either a time
// it lasts or a condition it is held under. It has its full strength until it ends, all at once. A
// character holds at most one of each kind, or, of a kind that is about someone, one for each of
// them (`who`, town-7lw.5): the same thing again starts its time afresh.
//
// Mood follows the feelings slowly, and a character gets used to living well (town-eno.20). What they are used to is one
// number, their `standard`: it goes after what food, sleep and home give them now (the feelings whose row says `living`), up
// only while they are content or happy. Half of it is the zero point of their mood: every feeling keeps its strength, and all
// the words move up together. `height` is their mood, above that zero. All of it is told in words: the mood's, and one of
// USED_TO.
//
// FEELINGS is the one table of them: a new source is a row, and whatever calls `startFeeling` (a
// timed one) or a line in CONDITIONS (a held one).
//
// Mood is told as one of five words, never as the number. It changes how long timed work takes (workSpeed.ts), or, in a chapter won by good days, counts for
// those instead (chapter.ts); and nothing else.
// Nothing told of it says what would lift it: only what happened to them, and how they feel. Each
// feeling is told in words too (town-eno.5): its cause, its effect and how long it lasts, worked out
// from its row and never as a number. The word is stored with the feelings, as a need's band is (needs.ts), with a gap on the way back.
import { Infer, v } from 'convex/values';
import { DAY_MS } from './clock';
import { FoodWear, Worn, foodWearValidator, rest, shareLeft, wear, wearOf } from './foodWear';
import { SOMEONE, listNames } from './names';
import { storedLevel } from './needs';
import { Covered, wellFed } from './nutrients';
import { worstStage } from './body';

/** From the lowest up. */
export const MOOD_WORDS = ['miserable', 'low', 'neutral', 'content', 'happy'] as const;
export type MoodWord = (typeof MOOD_WORDS)[number];
const NEUTRAL_LEVEL = 2;

// Away from neutral (0) the word changes at once, at the first number; back towards it only at the
// second. Below neutral the same, negative: low at -15, miserable at -35.
export const FIRST_AT = 15;
export const FIRST_OVER_AT = 8;
export const SECOND_AT = 35;
export const SECOND_OVER_AT = 28;

// How fast mood and the standard go after what they follow: the share of the way in a town day. Trial numbers (town-eno.20).
const MOOD_EASES = 0.5;
const STANDARD_RISES = 0.15;
const STANDARD_EASES = 0.07;
/** While low or miserable. */
const STANDARD_EASES_LOW = 0.12;
/** The height from which the standard rises at its full speed; from FIRST_OVER_AT up to it, in proportion. */
const RISES_FULLY_AT = 20;
/** How much of the standard the zero point is. */
const ZERO_SHARE = 0.5;
/** The share of the way in `dt`: the same in one step or in many. */
const easing = (perDay: number, dt: number) => 1 - (1 - perDay) ** (dt / DAY_MS);

/** What a character is used to, from the least up: `from`, the zero point it is told from, going up; back down `USED_OVER_BY` lower. */
export const USED_TO = [
  { word: 'little', from: -Infinity, now: 'used to little: small comforts go a long way.', got: undefined },
  { word: 'simple', from: 5, now: 'used to a simple life.', got: 'a simple life' },
  { word: 'good', from: 15, now: 'used to a good life: it takes more to please {them}.', got: 'a good life' },
  { word: 'fine', from: 27, now: 'used to a fine life: it takes a lot to please {them}.', got: 'a fine life' },
] as const;
export const USED_OVER_BY = 2;
export type UsedTo = (typeof USED_TO)[number]['word'];

type NeedMeter = { value: number; level?: number };
export type Needs = { hunger?: NeedMeter; social?: NeedMeter; warmth?: NeedMeter; body?: { conditions: Array<{ stage: number }>; covered?: Covered } };
/** What a feeling can be held under, from the bands of the needs (needs.ts), level 1 or 2 of each, and from the worst that their body suffers from (body.ts). */
const CONDITIONS = {
  starving: (n: Needs) => !!n.hunger && storedLevel(n.hunger) === 2,
  lonely: (n: Needs) => !!n.social && storedLevel(n.social) === 1,
  'very lonely': (n: Needs) => !!n.social && storedLevel(n.social) === 2,
  cold: (n: Needs) => !!n.warmth && storedLevel(n.warmth) === 1,
  freezing: (n: Needs) => !!n.warmth && storedLevel(n.warmth) === 2,
  ill: (n: Needs) => worstStage(n.body) === 1,
  'very ill': (n: Needs) => worstStage(n.body) === 2,
  'well fed': (n: Needs) => wellFed(n.body?.covered),
  'gravely ill': (n: Needs) => worstStage(n.body) === 3,
};
export type Condition = keyof typeof CONDITIONS;

export type FeelingDef = {
  /** What it comes from, as the player reads it: what happened to them, or their state. {who}: whom it is about; {with}: whom it was shared with. */
  cause: string;
  /** The same, said to them as it starts; the effect follows. No full stop. */
  starts: string;
  /** What it adds to mood, up or down. */
  strength: number;
  /** It is of how they live, food, sleep or home, which they get used to; absent: it moves their mood alone, as company does. */
  living?: true;
  /** It is of a treat (treats.ts): of these only the strongest that is held counts. */
  treat?: true;
  /** Of those with the same word here one is held at a time: the last to start. */
  oneOf?: string;
  /** What a CLI on contract 0.4.6 is told of it starting, if anything (town-eno.1). */
  told?: string;
} & ({ /** Game time it lasts. */ lastsMs: number; while?: undefined } | { /** Held as long as this is so. */ while: Condition; lastsMs?: undefined });

/** Every kind of feeling. INTERIM strengths and times: the real table is town-eno.4. */
export const FEELINGS = {
  sleptOnGround: { cause: 'slept on the ground', starts: 'You slept on the ground', strength: -20, living: true, lastsMs: DAY_MS, told: 'Sleeping on the ground has lowered your spirits.' },
  // Its kind keeps the name it was first saved by; it is told as starving.
  malnourished: { cause: 'starving', starts: 'You are starving', strength: -55, living: true, while: 'starving' },
  // In a hard winter (cold.ts).
  freezing: { cause: 'freezing', starts: 'You are freezing', strength: -55, living: true, while: 'freezing' },
  cold: { cause: 'cold', starts: 'You are cold', strength: -15, living: true, while: 'cold' },
  // By the worst that their body suffers from, and nobody gets used to it. A trial number each.
  ill: { cause: 'ill', starts: 'You are ill', strength: -35, while: 'ill' },
  veryIll: { cause: 'very ill', starts: 'You are very ill', strength: -55, while: 'very ill' },
  gravelyIll: { cause: 'gravely ill', starts: 'You are gravely ill', strength: -80, while: 'gravely ill' },
  // From when they come round.
  collapsed: { cause: 'collapsed', starts: 'You had collapsed', strength: -30, lastsMs: DAY_MS },
  // Laid in a bed or brought indoors, or fed, while they could do nothing (lifting.ts, feeding.ts); and the one who did it, once a day.
  rescued: { cause: 'looked after by {with}', starts: '{with} looked after you', strength: 10, lastsMs: DAY_MS },
  helped: { cause: 'helped {with}', starts: 'You helped {with}', strength: 10, lastsMs: DAY_MS },
  veryLonely: { cause: 'very lonely', starts: 'You are very lonely', strength: -25, while: 'very lonely' },
  lonely: { cause: 'lonely', starts: 'You are lonely', strength: -15, while: 'lonely' },
  goodTalk: { cause: 'had a good talk', starts: 'You had a good talk', strength: 5, lastsMs: DAY_MS / 4 },
  sleptInBed: { cause: 'slept in a bed', starts: 'You slept in a bed', strength: 10, living: true, lastsMs: DAY_MS, told: 'Sleeping in a bed has lifted your spirits.' },
  // Beside one of those two: it makes up for some of the ground, and adds to a bed (town-b4k.12).
  sleptByFire: { cause: 'slept by a fire', starts: 'You slept by a fire', strength: 10, living: true, lastsMs: DAY_MS },
  // And one more, by how good the home is that the bed is in (comfort.ts, town-eno.27): that of the last night.
  plainHome: { cause: 'woke in a plain home', starts: 'You woke in a plain home', strength: 5, living: true, oneOf: 'home', lastsMs: DAY_MS },
  comfortableHome: { cause: 'woke in a comfortable home', starts: 'You woke in a comfortable home', strength: 10, living: true, oneOf: 'home', lastsMs: DAY_MS },
  fineHome: { cause: 'woke in a fine home', starts: 'You woke in a fine home', strength: 15, living: true, oneOf: 'home', lastsMs: DAY_MS },
  ateBread: { cause: 'ate a bread', starts: 'You ate a bread', strength: 10, living: true, lastsMs: DAY_MS, told: 'The bread lifted your spirits.' },
  ateCookedFish: { cause: 'ate a cooked fish', starts: 'You ate a cooked fish', strength: 5, living: true, lastsMs: DAY_MS },
  // The foods of more than one thing, or of what is grown (town-eno.9). Those of different foods add up. None lifts more than 10: what a
  // food is for, is what it carries, and nobody eats their way out of an illness (town-0jt.7).
  ateBakedPotato: { cause: 'ate a baked potato', starts: 'You ate a baked potato', strength: 5, living: true, lastsMs: DAY_MS },
  atePumpkinSoup: { cause: 'ate a pumpkin soup', starts: 'You ate a pumpkin soup', strength: 10, living: true, lastsMs: DAY_MS },
  ateFishTacos: { cause: 'ate some fish tacos', starts: 'You ate some fish tacos', strength: 10, living: true, lastsMs: DAY_MS },
  ateFishStew: { cause: 'ate a fish stew', starts: 'You ate a fish stew', strength: 10, living: true, lastsMs: DAY_MS },
  ateBlueberryMuffin: { cause: 'ate a blueberry muffin', starts: 'You ate a blueberry muffin', strength: 10, living: true, lastsMs: DAY_MS },
  atePumpkinPie: { cause: 'ate a pumpkin pie', starts: 'You ate a pumpkin pie', strength: 10, living: true, lastsMs: DAY_MS },
  ateBeanHotpot: { cause: 'ate a bean hotpot', starts: 'You ate a bean hotpot', strength: 10, living: true, lastsMs: DAY_MS },
  atePickledCabbage: { cause: 'ate some pickled cabbage', starts: 'You ate some pickled cabbage', strength: 5, living: true, lastsMs: DAY_MS },
  // For as long as they have had some of each nutrient lately (nutrients.ts).
  wellFed: { cause: 'well fed', starts: 'You are well fed', strength: 10, living: true, while: 'well fed' },
  wonAtDraughts: { cause: 'beat {who} at draughts', starts: 'You beat {who} at draughts', strength: 5, lastsMs: DAY_MS },
  lostAtDraughts: { cause: 'lost to {who} at draughts', starts: 'You lost to {who} at draughts', strength: -5, lastsMs: DAY_MS },
  // Two or more ate in one conversation (Conversation.mealEaten, town-eno.25), or at one table, which gives those who sit there
  // SEATED_MEAL times as much (tableMeals.ts, town-eno.23). One at a time, whoever it was with. No part of how one
  // lives: nobody gets used to it.
  sharedMeal: { cause: 'shared a meal with {with}', starts: 'You shared a meal with {with}', strength: 5, lastsMs: DAY_MS },
  // What the visiting merchant brings (town-3fb.20): no part of how one lives either. A gift given and one got are the same.
  ateRockCandy: { cause: 'ate a rock candy', starts: 'You ate a rock candy', strength: 5, treat: true, lastsMs: DAY_MS },
  ateLollipop: { cause: 'ate a lollipop', starts: 'You ate a lollipop', strength: 5, treat: true, lastsMs: DAY_MS },
  ateChocolate: { cause: 'ate a chocolate', starts: 'You ate a chocolate', strength: 5, treat: true, lastsMs: DAY_MS },
  ateCandyCane: { cause: 'ate a candy cane', starts: 'You ate a candy cane', strength: 5, treat: true, lastsMs: DAY_MS },
  sharedTea: { cause: 'shared a pot of tea with {with}', starts: 'You shared a pot of tea with {with}', strength: 10, treat: true, lastsMs: DAY_MS },
  gaveGift: { cause: 'gave {with} a gift', starts: 'You gave {with} a gift', strength: 10, treat: true, oneOf: 'gift', lastsMs: DAY_MS },
  gotGift: { cause: 'got a gift from {with}', starts: 'You got a gift from {with}', strength: 10, treat: true, oneOf: 'gift', lastsMs: DAY_MS },
} as const satisfies Record<string, FeelingDef>;
/** How much of the strength of `sharedMeal` a meal at a table gives whoever sits there. */
export const SEATED_MEAL = 2;
export type FeelingKind = keyof typeof FEELINGS;
/** The kinds that last a time: those that something happening starts. */
export type TimedKind = { [K in FeelingKind]: (typeof FEELINGS)[K] extends { lastsMs: number } ? K : never }[FeelingKind];

export const isFeelingKind = (kind: string): kind is FeelingKind => Object.hasOwn(FEELINGS, kind);
const feelingDef = (kind: FeelingKind): FeelingDef => FEELINGS[kind];

/** Another character a feeling is about: `key` outlasts leaving the town, the name is as it was then. */
const whoValidator = v.object({ key: v.string(), name: v.string() });
export type Who = Infer<typeof whoValidator>;
export type Feeling = {
  kind: FeelingKind;
  /** Game time left; none on a held one. */
  left?: number;
  /** The share of its row's strength it has (foodWear.ts); absent: all of it. */
  share?: number;
  who?: Who;
  /** The names of those it was shared with: not what tells it from another, as `who` is. */
  with?: string[];
};
/** What tells one feeling from another: its kind, and whom it is about. */
export const feelingKey = (f: Pick<Feeling, 'kind' | 'who'>) => (f.who ? `${f.kind}:${f.who.key}` : f.kind);
const about = (text: string, who: string | undefined, shared: string[] = []) => text.replace('{who}', () => who ?? SOMEONE).replace('{with}', () => (shared.length ? listNames(shared) : SOMEONE));
/** `level`: the word's place in MOOD_WORDS, stored so that it has a gap on the way back. `foodWear`: how worn each food is. */
export type Mood = {
  feelings: Feeling[];
  level: number;
  foodWear?: FoodWear[];
  /** Their mood as it is now, above their zero point: it goes after what the feelings add up to. */
  height: number;
  /** The living they are used to, never below 0. */
  standard: number;
  /** What that is told as: its place in USED_TO, stored as `level` is. */
  used: number;
};

// As saved: this shape, or the probe's (town-eno.1), one number, which worlds and characters saved
// before this still hold; `loadMood` reads either. A kind is any string here, so a row that is
// later renamed or removed can't stop a saved world from loading.
export const moodValidator = v.union(
  v.object({
    feelings: v.array(v.object({ kind: v.string(), left: v.optional(v.number()), share: v.optional(v.number()), who: v.optional(whoValidator), with: v.optional(v.array(v.string())) })),
    level: v.number(),
    foodWear: v.optional(v.array(foodWearValidator)),
    height: v.optional(v.number()),
    standard: v.optional(v.number()),
    used: v.optional(v.number()),
  }),
  v.object({ value: v.number(), level: v.optional(v.number()) }),
);
export type SavedMood = Infer<typeof moodValidator>;

/** Neutral, with no feelings, and used to nothing: a character new to mood. */
export const freshMood = (): Mood => ({ feelings: [], level: NEUTRAL_LEVEL, height: 0, standard: 0, used: 0 });

/** That of one who died: as new, but for what they are used to (town-eno.16). */
export const moodAfterDeath = ({ standard, used }: Mood): Mood => ({ ...freshMood(), standard, used });

/**
 * A saved mood. One from the probe is neutral with no feelings; a kind no longer in the table is gone. One from before mood
 * was gradual is where its feelings had it, and used to nothing.
 */
export function loadMood(saved: SavedMood): Mood {
  if (!('feelings' in saved)) return freshMood();
  const feelings = saved.feelings.flatMap(({ kind, left, ...rest }): Feeling[] => {
    if (!isFeelingKind(kind)) return [];
    const { lastsMs } = feelingDef(kind);
    return [lastsMs === undefined ? { kind } : { kind, left: left ?? lastsMs, ...rest }];
  });
  const { height = strengthOf(feelings), standard = 0, used = 0 } = saved;
  return { feelings, level: saved.level, ...(saved.foodWear?.length ? { foodWear: saved.foodWear } : {}), height, standard, used };
}

/** What the feelings held now add up to. */
export const moodValue = (mood: Mood): number => strengthOf(mood.feelings);
/** How they live now: what those of food, sleep and home add up to, and never less than nothing. */
export const livingOf = (mood: Mood): number => Math.max(0, strengthOf(mood.feelings.filter(({ kind }) => feelingDef(kind).living)));
/** The zero point of their mood: the more they are used to, the more it takes. */
export const zeroOf = ({ standard }: Pick<Mood, 'standard'>): number => standard * ZERO_SHARE;
/** Where their mood is going: its height once it has caught up with the feelings. */
export const heading = (mood: Mood): number => moodValue(mood) - zeroOf(mood);
/** What one adds to mood. */
const strengthOfOne = ({ kind, share = 1 }: Feeling): number => FEELINGS[kind].strength * share;
/** Those of them that count: all, but of treats the strongest alone, or of some as strong the one that lasts longest. */
function counting(feelings: Feeling[]): Feeling[] {
  const [best] = feelings.filter((f) => feelingDef(f.kind).treat).sort((a, b) => strengthOfOne(b) - strengthOfOne(a) || (b.left ?? 0) - (a.left ?? 0));
  return best ? feelings.filter((f) => f === best || !feelingDef(f.kind).treat) : feelings;
}
/** The strengths of these together. */
export const strengthOf = (feelings: Feeling[]): number => {
  const sum = counting(feelings).reduce((so, f) => so + strengthOfOne(f), 0);
  // Thirds that make up a whole are one, for the word.
  return Math.round(sum * 1e6) / 1e6;
};

/** The level a value gives with no history. */
function levelOf(value: number): number {
  const steps = Math.abs(value) >= SECOND_AT ? 2 : Math.abs(value) >= FIRST_AT ? 1 : 0;
  return NEUTRAL_LEVEL + Math.sign(value) * steps;
}

/** The level after the value changed, from the level it had. */
function nextLevel(level: number, value: number): number {
  const next = levelOf(value);
  if (level === 0 && next > 0 && value < -SECOND_OVER_AT) return 0;
  if (level <= 1 && next === NEUTRAL_LEVEL && value < -FIRST_OVER_AT) return 1;
  if (level === 4 && next < 4 && value > SECOND_OVER_AT) return 4;
  if (level >= 3 && next === NEUTRAL_LEVEL && value > FIRST_OVER_AT) return 3;
  return next;
}

export const moodWord = (mood: SavedMood): MoodWord => MOOD_WORDS[loadMood(mood).level] ?? 'neutral';

/** Whether a change of word went down: only that can wake a player who is waiting. */
export const moodFell = (was: MoodWord, state: MoodWord) => MOOD_WORDS.indexOf(state) < MOOD_WORDS.indexOf(was);

const usedOf = (used: number) => USED_TO[used] ?? USED_TO[0];
/** The word for what they are used to. */
export const usedTo = (mood: SavedMood): UsedTo => usedOf(loadMood(mood).used).word;
const usedNow = (word: UsedTo, them: string) => (USED_TO.find((row) => row.word === word) ?? USED_TO[0]).now.replace('{them}', them);
/** "You are used to a simple life.": the line that a player is shown with their mood. */
export const usedToText = (word: UsedTo) => `You are ${usedNow(word, 'you')}`;
/** "Used to a simple life.": the same, as a spectator reads it. */
export const usedToOfThem = (word: UsedTo) => `U${usedNow(word, 'them').slice(1)}`;
/** After a death: "You are still used to a simple life." */
export const stillUsedToText = (word: UsedTo) => `You are still ${usedNow(word, 'you')}`;
/** As it changes: "You have got used to a good life.", or, going down, "You have got used to a simpler life." */
export function gotUsedToText(word: UsedTo, was: UsedTo): string {
  const [now, before] = [word, was].map((w) => USED_TO.findIndex((row) => row.word === w));
  return `You have got used to ${now > before ? USED_TO[now].got : 'a simpler life'}.`;
}

/** "You feel low." */
export const moodText = (state: MoodWord) => `You feel ${state}.`;

// How the probe's events named what moved mood: events logged before this may still be read.
const PROBE_KINDS: Record<string, FeelingKind> = { bread: 'ateBread', bed: 'sleptInBed', ground: 'sleptOnGround' };
const knownKind = (kind: string): FeelingKind | undefined => {
  const now = PROBE_KINDS[kind] ?? kind;
  return isFeelingKind(now) ? now : undefined;
};
/** What a CLI on contract 0.4.6 is told of a feeling starting, if anything (town-eno.1). */
export function oldFeelingText(kind: string): string | undefined {
  const known = knownKind(kind);
  return known && feelingDef(known).told;
}

// ---------------------------------------------------------------------------
// A feeling in words (town-eno.5)
// ---------------------------------------------------------------------------

// How strong it is, up or down, from these strengths on; below the first, "a little".
export const SOMEWHAT_FROM = 10;
export const A_LOT_FROM = 25;
/** A time from this on is told as a day, a shorter one as a few hours. */
export const ABOUT_A_DAY_FROM = DAY_MS / 2;

/** "lowers your mood a lot" */
function effectText({ strength }: FeelingDef, share = 1): string {
  const size = Math.abs(strength * share);
  const much = size >= A_LOT_FROM ? 'a lot' : size >= SOMEWHAT_FROM ? 'somewhat' : 'a little';
  return `${strength < 0 ? 'lowers' : 'lifts'} your mood ${much}`;
}

/** "for about a day", "while you are starving": how long it lasts in all, never what is left of it. */
function lastsText(def: FeelingDef): string {
  if (def.while !== undefined) return `while you are ${def.while}`;
  return def.lastsMs >= ABOUT_A_DAY_FROM ? 'for about a day' : 'for a few hours';
}

export type FeelingView = { id: FeelingKind; cause: string; effect: string; lasts: string; text: string };

/** A feeling as the player reads it: "Slept on the ground: lowers your mood a lot, for about a day." */
export function feelingView({ kind, share, who, with: shared }: Feeling): FeelingView {
  const def = feelingDef(kind);
  const [effect, lasts] = [effectText(def, share), lastsText(def)];
  const cause = about(def.cause, who?.name, shared);
  return { id: kind, cause, effect, lasts, text: `${cause.charAt(0).toUpperCase()}${cause.slice(1)}: ${effect}, ${lasts}.` };
}

/** Strongest first; feelings as strong as each other in the table's order. */
const byStrength = (feelings: Feeling[]) => {
  const order = Object.keys(FEELINGS);
  return [...feelings].sort((a, b) => Math.abs(strengthOfOne(b)) - Math.abs(strengthOfOne(a)) || order.indexOf(a.kind) - order.indexOf(b.kind));
};

/** The feelings held now that count, as the player reads them: those that lower first, each side strongest first. */
export function feelingsView(saved: SavedMood): FeelingView[] {
  const held = byStrength(counting(loadMood(saved).feelings));
  return [...held.filter((f) => lowers(f.kind)), ...held.filter((f) => !lowers(f.kind))].map(feelingView);
}

/** Whether a feeling of this kind lowers mood; false for a kind no longer in the table. */
export const lowers = (kind: FeelingKind) => isFeelingKind(kind) && FEELINGS[kind].strength < 0;

/** "You ate a bread: it lifts your mood somewhat." */
export function feelingText(kind: string, who?: string, shared?: string[], share?: number): string | undefined {
  const known = knownKind(kind);
  return known && `${about(feelingDef(known).starts, who, shared)}: it ${effectText(feelingDef(known), share)}.`;
}

/** "It lifts your mood somewhat.": of one whose cause has been told. */
export const effectOfText = (kind: FeelingKind) => `It ${effectText(feelingDef(kind))}.`;

const ILL = ['ill', 'veryIll', 'gravelyIll'] as const;
/** The feeling of being as ill as this body is; undefined: of nothing worse than minor. */
export const illFeeling = (body: Needs['body']) => ILL[(worstStage(body) ?? 0) - 1];

/** The kinds held now. */
export const kindsHeld = (mood: Mood | undefined): FeelingKind[] => mood?.feelings.map((f) => f.kind) ?? [];

/** Something happened: the feeling starts, or its time starts afresh. `left`: a host's own time; `share`: of its strength; `who`: whom it is about. */
export function startFeeling(mood: Mood, kind: TimedKind, { left = FEELINGS[kind].lastsMs, share = 1, who, with: shared }: Omit<Feeling, 'kind'> = {}): Feeling {
  const feeling = { kind, left, ...(share === 1 ? {} : { share }), ...(who ? { who } : {}), ...(shared ? { with: shared } : {}) };
  const { oneOf } = feelingDef(kind);
  const ends = (f: Feeling) => feelingKey(f) === feelingKey(feeling) || (!!oneOf && feelingDef(f.kind).oneOf === oneOf);
  mood.feelings = [...mood.feelings.filter((f) => !ends(f)), feeling];
  return feeling;
}

/**
 * A food is eaten that leaves this feeling (town-eno.3): it starts, as strong as the food's wear leaves it, unless it still
 * lasts, when it goes on as it is; and the food wears either way. `started`: whether it did. `worn`: what is told of the wear.
 * A treat wears as a food does (town-3fb.20). `under`: another as strong is felt still, so that this one adds nothing. `shared`: whom it is shared with.
 */
export function feelMeal(mood: Mood, kind: TimedKind, food: string, shared?: string[]): { started: boolean; worn?: Worn; under?: boolean } {
  const share = shareLeft(wearOf(mood.foodWear, food));
  mood.foodWear = wear(mood.foodWear, food);
  const { oneOf, treat, strength } = feelingDef(kind);
  if (share === 0 || mood.feelings.some((f) => f.kind === kind || (!!oneOf && feelingDef(f.kind).oneOf === oneOf))) return { started: false, worn: 'nothing' };
  const under = !!treat && mood.feelings.some((f) => feelingDef(f.kind).treat && strengthOfOne(f) >= strength * share);
  startFeeling(mood, kind, { share, ...(shared ? { with: shared } : {}) });
  return { started: true, ...(share < 1 ? { worn: 'less' } : {}), ...(under ? { under } : {}) };
}

/** `dt` of game time passes under the feelings held: mood goes after them, and the standard after how they live. */
function ease(mood: Mood, dt: number): void {
  mood.height += (heading(mood) - mood.height) * easing(MOOD_EASES, dt);
  const gap = livingOf(mood) - mood.standard;
  // The more content they are, the sooner they get used to it; who is not content doesn't.
  const content = mood.level > NEUTRAL_LEVEL ? Math.min(1, Math.max(0, (mood.height - FIRST_OVER_AT) / (RISES_FULLY_AT - FIRST_OVER_AT))) : 0;
  if (gap > 0) mood.standard += gap * easing(STANDARD_RISES, dt) * content;
  else mood.standard += gap * easing(mood.level < NEUTRAL_LEVEL ? STANDARD_EASES_LOW : STANDARD_EASES, dt);
}

/** `dt` of game time passes: mood and what they are used to move, a feeling whose time is up ends, and foods not eaten come back. */
export function ageFeelings(mood: Mood, dt: number): void {
  ease(mood, dt);
  if (mood.foodWear) {
    mood.foodWear = rest(mood.foodWear, dt);
    if (!mood.foodWear.length) delete mood.foodWear;
  }
  mood.feelings = mood.feelings
    .map((f) => (f.left === undefined ? f : { ...f, left: f.left - dt }))
    .filter((f) => f.left === undefined || f.left > 0);
}

/** Starts and ends the feelings held under a condition, as the needs are now. */
export function holdFeelings(mood: Mood, needs: Needs): void {
  for (const kind of Object.keys(FEELINGS) as FeelingKind[]) {
    const condition = feelingDef(kind).while;
    if (!condition) continue;
    const held = mood.feelings.some((f) => f.kind === kind);
    const holds = CONDITIONS[condition](needs);
    if (holds && !held) mood.feelings.push({ kind });
    if (!holds && held) mood.feelings = mood.feelings.filter((f) => f.kind !== kind);
  }
}

/** Works out again what they are told they are used to. Returns what it was, if it changed. */
export function settleUsed(mood: Mood): UsedTo | undefined {
  const [was, zero] = [usedOf(mood.used), zeroOf(mood)];
  while (mood.used + 1 < USED_TO.length && zero >= USED_TO[mood.used + 1].from) mood.used += 1;
  while (mood.used > 0 && zero < usedOf(mood.used).from - USED_OVER_BY) mood.used -= 1;
  return usedOf(mood.used) === was ? undefined : was.word;
}

/** Works out the word again from their mood as it is now. Returns the word it was, if it changed. */
export function settleWord(mood: Mood): MoodWord | undefined {
  const was = moodWord(mood);
  mood.level = nextLevel(mood.level, mood.height);
  return moodWord(mood) !== was ? was : undefined;
}

/** Why a host can't give a feeling of this kind; undefined when they can. */
export function cantGive(kind: string): string | undefined {
  if (!isFeelingKind(kind)) return `No such feeling: ${kind}. Kinds: ${Object.keys(FEELINGS).join(', ')}`;
  const condition = feelingDef(kind).while;
  return condition && `${kind} is held while a player is ${condition}: set that need instead`;
}
