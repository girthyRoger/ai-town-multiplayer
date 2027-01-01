// The body (town-0jt.1 rebuilt): what going without has done to a CLI player, and what they can still do.
//
// There are three layers. The meters say what they have taken in: hunger, energy, warmth (needs.ts, energy.ts, cold.ts).
// Conditions (CONDITIONS) say what lacking it has done: each has a severity from 0 to 100, told as one of four stages, and gets
// worse while its cause lasts and better once that stops. Functions (FUNCTIONS) say what the body can still do: each is
// 100 less what the conditions take, added up, so two at once weigh more than one. What follows from a function
// that is low is here too: too weak for heavy work, slow on their feet, collapsed, dead.
//
// A player is told their conditions, by stage, where each comes from and what it does to them: never a number, a
// function, or what to do about it. The spectator page shows the functions. A condition may be somewhere on the body
// (`where`). A new one, as an illness or a wound, is a row of CONDITIONS and a line in `stepBody`.
//
// Someone collapsed can look, listen and speak, and do nothing else (`helpless`, rest.ts); others can carry them, lay
// them in a bed (lifting.ts) and feed them (feeding.ts). Frostbite heals sooner in a bed (`restOf`), asleep or collapsed.
//
// At the end of a deadly condition, or with no consciousness left, they die (`die`, the one place that does it). Outside a
// hard winter it is no leaving: they are in the town as the same player, at where an arrival is put, with the needs, body
// and mood of someone new to the town (newcomer.ts), nothing in their arms and no coins. What it ended, and who is told,
// follows in happenings.ts.
//
// What they eat counts too, in a chapter that has nutrition (nutrients.ts): `covered` is for how long they have had each nutrient, and each
// that is not covered has a condition of its own (`LACKS`), which falls by eating alone, however ill they are and wherever they lie.
//
// Only a player whose CLI knows of health has a body (contract 0.4.15), as with energy and mood.
import { Infer, v } from 'convex/values';
import { DAY_MS } from './clock';
import { Cause, Chill, warmthState } from './cold';
import type { Hunger } from './hunger';
import { listNames } from './names';
import { Meter, meterValidator, storedLevel } from './needs';
import { Nutrient, NUTRIENTS, allCovered, coveredValidator, isCovered } from './nutrients';
import { stackLimit } from './stacks';

const MINUTE = 60_000;

// ---------------------------------------------------------------------------
// Conditions
// ---------------------------------------------------------------------------

export const STAGES = ['minor', 'moderate', 'severe', 'extreme'] as const;
export type Stage = (typeof STAGES)[number];
/** The severity at which each begins; a condition that eases is at the lesser one only BETTER_BY below it. */
const STAGE_AT = [0, 30, 60, 85];
const BETTER_BY = 5;

export const FUNCTIONS = ['consciousness', 'strength', 'moving', 'circulation', 'digestion', 'healing'] as const;
export type BodyFunction = (typeof FUNCTIONS)[number];
type Takes = Partial<Record<BodyFunction, number>>;

export type ConditionKind = 'hypothermia' | 'frostbite' | 'starvation' | 'exhaustion' | 'wasting' | 'scurvy' | 'bad stomach';
/** Where on the body, for a condition that is not all over it. */
export type Region = 'head' | 'body' | 'hands' | 'legs' | 'feet';

type ConditionDef = {
  from: string;
  /** What they have, in words, where that is not the kind alone: "a bad stomach". */
  one?: string;
  /** Whether it kills at its end. */
  deadly: boolean;
  /** What each stage takes, minor first. */
  takes: (where: Region | undefined) => readonly [Takes, Takes, Takes, Takes];
  /** What each does to them, as they are told it. */
  does: (where: Region | undefined) => readonly [string, string, string, string];
};
// Trial numbers, as all here.
const CONDITIONS: Record<ConditionKind, ConditionDef> = {
  hypothermia: {
    from: 'the cold',
    deadly: true,
    takes: () => [{}, { consciousness: 10, strength: 20, moving: 10 }, { consciousness: 20, strength: 40, moving: 30 }, { consciousness: 75, strength: 60, moving: 60 }],
    does: () => ['You shiver.', 'You are clumsy.', 'You are confused and slow. Worse than this, people collapse.', 'Your body is giving up. People die of this.'],
  },
  // It is only ever in the hands or in the feet, and starts at moderate.
  frostbite: {
    from: 'the cold',
    deadly: false,
    takes: (where) =>
      where === 'feet' ? [{}, { moving: 20 }, { moving: 45 }, { moving: 75 }] : [{}, { strength: 15 }, { strength: 35 }, { strength: 55 }],
    does: (where) =>
      where === 'feet'
        ? ['Your toes are sore.', 'You walk more slowly.', 'You limp, at about half your speed.', 'You can hardly walk, and no farther than the nearest building.']
        : ['Your fingers are sore.', 'Your hands are weaker.', 'Your hands are much weaker.', 'Your hands are too weak to fell, mine or build.'],
  },
  // At its worst they collapse, and can't eat by themselves: from then on someone has to feed them.
  starvation: {
    from: 'hunger',
    deadly: true,
    takes: () => [{}, { consciousness: 10, strength: 25 }, { consciousness: 20, strength: 55 }, { consciousness: 75, strength: 75 }],
    does: () => ['Your stomach is empty.', 'You are weak.', 'You are too weak to fell, mine or build. Worse than this, people collapse.', 'Your body is giving up. People die of this.'],
  },
  // Of what they eat, one for each nutrient (`LACKS`).
  exhaustion: {
    from: 'eating no carbs',
    deadly: false,
    takes: () => [{}, { consciousness: 10, strength: 10 }, { consciousness: 20, strength: 25, moving: 10 }, { consciousness: 40, strength: 55, moving: 20 }],
    does: () => ['You feel drained.', 'You tire sooner, and need more sleep.', 'You tire much sooner, and need a lot more sleep.', 'You are worn out all day, and too weak to fell, mine or build.'],
  },
  wasting: {
    from: 'eating no protein',
    deadly: true,
    takes: () => [{}, { strength: 20, healing: 25 }, { strength: 40, moving: 10, healing: 50 }, { strength: 60, moving: 30, healing: 100 }],
    does: () => [
      'You are getting thinner.',
      'You can carry less, and frostbite heals more slowly.',
      'You can carry half as much as usual, and frostbite heals at half the speed.',
      'You can carry very little, you are too weak to fell, mine or build, and frostbite does not heal. People die of this.',
    ],
  },
  scurvy: {
    from: 'eating no vitamins',
    deadly: true,
    takes: () => [{}, { circulation: 25, healing: 25 }, { consciousness: 15, circulation: 50, healing: 50 }, { consciousness: 40, circulation: 75, healing: 100 }],
    does: () => [
      'Your gums are sore.',
      'You get cold sooner, and frostbite heals more slowly.',
      'You get cold twice as fast, and frostbite heals at half the speed.',
      'You get cold four times as fast, and frostbite does not heal. People die of this.',
    ],
  },
  'bad stomach': {
    from: 'eating no fibre',
    one: 'a bad stomach',
    deadly: false,
    takes: () => [{}, { digestion: 25 }, { digestion: 50 }, { digestion: 50 }],
    does: () => ['Your stomach is upset.', 'A meal fills you three quarters as much as usual.', 'A meal fills you half as much as usual.', 'A meal fills you half as much as usual.'],
  },
};
/** The condition that comes of each nutrient that is not covered. */
export const LACKS: Record<Nutrient, ConditionKind> = { carbs: 'exhaustion', protein: 'wasting', fibre: 'bad stomach', vitamins: 'scurvy' };
const OF_FOOD = new Set<ConditionKind>(Object.values(LACKS));
export const isOfFood = (kind: ConditionKind) => OF_FOOD.has(kind);
export const CONDITION_KINDS = Object.keys(CONDITIONS) as ConditionKind[];

// `stage`: its index in STAGES, stored so that it has a gap both ways, as the needs' bands have (needs.ts).
const conditionValidator = v.object({
  kind: v.union(v.literal('hypothermia'), v.literal('frostbite'), v.literal('starvation'), v.literal('exhaustion'), v.literal('wasting'), v.literal('scurvy'), v.literal('bad stomach')),
  severity: v.number(),
  stage: v.number(),
  where: v.optional(v.union(v.literal('head'), v.literal('body'), v.literal('hands'), v.literal('legs'), v.literal('feet'))),
});
export type Condition = Infer<typeof conditionValidator>;
// `covered`: absent in a chapter without nutrition.
export const bodyValidator = v.object({ conditions: v.array(conditionValidator), covered: v.optional(coveredValidator) });
export type Body = Infer<typeof bodyValidator>;

/** Someone with nothing the matter with them. */
export const freshBody = (): Body => ({ conditions: [] });
/** The same body with nothing wrong with it that comes of what it ate, as at the start of a chapter: what is covered is all there is, from its first step on. */
export const wellNourished = ({ conditions }: Body): Body => ({ conditions: conditions.filter((c) => !OF_FOOD.has(c.kind)) });
/** They have eaten something that carries these. */
export const nourished = (body: Body, carried: readonly Nutrient[]): Body => {
  const all = allCovered();
  return body.covered && carried.length ? { ...body, covered: { ...body.covered, ...Object.fromEntries(carried.map((n) => [n, all[n]])) } } : body;
};

const stageAt = (severity: number) => STAGE_AT.filter((at) => severity >= at).length - 1;
/** One at a severity, with no history. */
export const conditionAt = (kind: ConditionKind, severity: number, where?: Region): Condition => {
  const s = Math.min(100, Math.max(0, severity));
  return { kind, severity: s, stage: stageAt(s), ...(where ? { where } : {}) };
};

function setSeverity(c: Condition, severity: number) {
  c.severity = Math.min(100, Math.max(0, severity));
  const to = stageAt(c.severity);
  c.stage = to >= c.stage ? to : Math.min(c.stage, stageAt(c.severity + BETTER_BY));
}

const find = (body: Body, kind: ConditionKind, where?: Region) => body.conditions.find((c) => c.kind === kind && c.where === where);

/** Sets one, or takes it away at 0 (a host's, and development only). */
export function setCondition(body: Body, kind: ConditionKind, severity: number, where?: Region) {
  body.conditions = body.conditions.filter((c) => !(c.kind === kind && c.where === where));
  if (severity > 0) body.conditions.push(conditionAt(kind, severity, where));
}

// How fast each rises, a minute, by how bad it is: `[from, rate]`.
type Rates = ReadonlyArray<readonly [number, number]>;
/** With warmth as it falls in the open by day (cold.ts): moderate after 20 minutes out there, severe after 30, extreme after 40, the end after 60. */
const COLD_RISES: Rates = [[0, 4.5], [30, 3], [60, 2.5], [85, 0.75]];
/** By a fire. */
const COLD_FALLS: Rates = [[0, 2.5]];
/** From an empty stomach: with the half hour that it takes to empty, dead some 2.4 town days after a full meal. */
const HUNGER_CHANGES: Rates = [[0, 100 / 112]];
/** While they are severely cold: what is at its start as they come to be, is extreme by the time they would die of it. */
const FROSTBITE_RISES: Rates = [[0, 2.4]];
const DAY = DAY_MS / MINUTE;
/** It heals in a day from moderate, 4 from severe, and 8 at its worst. */
const FROSTBITE_HEALS: Rates = [[0, 30 / DAY], [30, 10 / DAY]];
const FROSTBITE_STARTS_AT = STAGE_AT[1];
/** What comes of a nutrient that is not covered, and how it goes once that is: a stage in two or three days, the end after some eight. */
const LACK_CHANGES: Rates = [[0, 12 / DAY]];

/** A severity after some minutes, `way` up or down, at rates that change with it. */
function after(severity: number, minutes: number, rates: Rates, way: 1 | -1): number {
  let [s, left] = [severity, minutes];
  while (left > 1e-9) {
    // Going down, a bound belongs to what is under it.
    const i = rates.findLastIndex(([from]) => (way > 0 ? s >= from : s > from));
    if (i < 0) return 0;
    const bound = way > 0 ? (rates[i + 1]?.[0] ?? 100) : rates[i][0];
    const takes = Math.abs(bound - s) / rates[i][1];
    if (takes >= left) return s + way * rates[i][1] * left;
    s = bound;
    left -= takes;
    if (s >= 100 || s <= 0) return s;
  }
  return s;
}

/** What someone's body goes by. `chill`: what the place where they are does to someone as warm as they are (cold.ts). */
type Causes = { hunger: Pick<Hunger, 'value'>; chill?: Chill; /** How many times as fast frostbite heals where they lie (`restOf`). */ rest?: number; /** Whether what they eat counts (`hasNutrition`, chapter.ts). */ nutrition?: boolean };

/** `dt` of game time passes for a body. `region`: where frostbite sets in, if it does now. */
export function stepBody(body: Body, { hunger, chill, rest = 1, nutrition = false }: Causes, dt: number, region: () => 'hands' | 'feet') {
  const minutes = dt / MINUTE;
  const wasCold = find(body, 'hypothermia')?.stage ?? 0;
  const healing = functionsOf({ body }).healing / 100;
  const move = (kind: ConditionKind, rates: Rates, way: 1 | -1) => {
    let c = find(body, kind);
    if (!c) {
      if (way < 0) return;
      body.conditions.push((c = conditionAt(kind, 0)));
    }
    setSeverity(c, after(c.severity, minutes, rates, way));
  };
  move('starvation', HUNGER_CHANGES, hunger.value <= 0 ? 1 : -1);
  if (chill === 'rises') move('hypothermia', COLD_RISES, 1);
  else if (chill === 'falls') move('hypothermia', COLD_FALLS, -1);
  stepNutrients(body, nutrition, dt, move);
  const cold = find(body, 'hypothermia')?.stage ?? 0;
  const bitten = body.conditions.filter((c) => c.kind === 'frostbite');
  if (cold >= 2 && chill === 'rises') {
    if (wasCold < 2 || !bitten.length) {
      // Last of them, so that it is the one that gets worse.
      const where = region();
      const had = find(body, 'frostbite', where);
      setCondition(body, 'frostbite', Math.max(had?.severity ?? 0, FROSTBITE_STARTS_AT), where);
    } else {
      const last = bitten[bitten.length - 1];
      setSeverity(last, after(last.severity, minutes, FROSTBITE_RISES, 1));
    }
  } else for (const c of bitten) setSeverity(c, after(c.severity, minutes * healing * rest, FROSTBITE_HEALS, -1));
  body.conditions = body.conditions.filter((c) => c.severity > 1e-6);
}

/** For a host who gives someone a condition (`testing:setCondition`): one that comes of what they don't eat goes on from there, as they have gone without from now. */
export function goWithout(body: Body, kind: ConditionKind) {
  const nutrient = NUTRIENTS.find((n) => LACKS[n] === kind);
  if (nutrient) body.covered = { ...(body.covered ?? allCovered()), [nutrient]: 0 };
}

/** The same for what they have eaten. Where that does not count any more, what came of it is gone. */
function stepNutrients(body: Body, nutrition: boolean, dt: number, move: (kind: ConditionKind, rates: Rates, way: 1 | -1) => void) {
  if (!nutrition) {
    if (body.covered || body.conditions.some((c) => isOfFood(c.kind))) {
      delete body.covered;
      body.conditions = body.conditions.filter((c) => !isOfFood(c.kind));
    }
    return;
  }
  const covered = { ...(body.covered ?? allCovered()) };
  for (const n of NUTRIENTS) {
    move(LACKS[n], LACK_CHANGES, isCovered(covered, n) ? -1 : 1);
    covered[n] -= dt;
  }
  body.covered = covered;
}

/** Of a character saved before there were bodies, with a meter of health: who was losing it, or still low, has the matching stage of what they lost it by, and nobody is as good as dead of it. */
export function bodyFromHealth(health: Meter, { hunger, warmth }: { hunger?: Meter; warmth?: Meter }): Body {
  const cold = warmthState(warmth) === 'freezing';
  const losing = cold || (!!hunger && storedLevel(hunger) === 2);
  if (health.value >= 100 || (!losing && storedLevel(health) === 0)) return freshBody();
  return { conditions: [conditionAt(cold ? 'hypothermia' : 'starvation', Math.min(100 - health.value, STAGE_AT[3] - BETTER_BY - 1))] };
}
type Saved = { body?: Body; health?: Meter; hunger?: Meter; warmth?: Meter };
/** Of someone as saved, whichever they have; undefined: their CLI knows of neither. */
export const bodyOf = (p: Saved): Body | undefined => p.body ?? (p.health && bodyFromHealth(p.health, p));

// ---------------------------------------------------------------------------
// Functions, and what follows
// ---------------------------------------------------------------------------

/** What tiredness takes of consciousness: exhausted, and with no energy left until they have lain for a while. It never kills. */
const TIRED_TAKES = { exhausted: 35, spent: 75 };
/** The energy at which someone who had none is no longer spent: after 7.5 minutes on the ground. */
export const SPENT_UNTIL = 11;

/** How many times as fast frostbite heals for who lies in a bed: of straw, with a lean-to over it or none, or a house's; and in a house's in a room with a fire lit. */
const REST_HEALS = { straw: 1.25, bed: 1.5, heated: 2 };
export const restOf = (bed: string | undefined, heated: boolean): number => (bed === undefined ? 1 : bed !== 'bed' ? REST_HEALS.straw : heated ? REST_HEALS.heated : REST_HEALS.bed);

/** The stage of the worst that someone has; undefined: nothing. */
export const worstStage = (body: { conditions: Array<{ stage: number }> } | undefined): number | undefined => (body?.conditions.length ? Math.max(...body.conditions.map((c) => c.stage)) : undefined);
/** Whether they have something at moderate or worse: then they may lie in a bed by day (rest.ts). */
export const isIll = (body: Body | undefined) => (worstStage(body) ?? 0) >= 1;

type Bodily = { body?: Body; energy?: Meter; collapsed?: unknown; sleep?: unknown };

function tiredTakes({ energy, collapsed, sleep }: Bodily): number {
  if (!energy || sleep) return 0;
  if (energy.value <= 0 || (collapsed && energy.value < SPENT_UNTIL)) return TIRED_TAKES.spent;
  return storedLevel(energy) === 2 ? TIRED_TAKES.exhausted : 0;
}

const taken = (body: Body, f: BodyFunction) => body.conditions.reduce((sum, { kind, stage, where }) => sum + (CONDITIONS[kind].takes(where)[stage][f] ?? 0), 0);

/** Each function, from 100 down to 0. */
export function functionsOf(who: Bodily): Record<BodyFunction, number> {
  const { body } = who;
  const left = (f: BodyFunction) => Math.max(0, 100 - (body ? taken(body, f) : 0) - (f === 'consciousness' ? tiredTakes(who) : 0));
  return Object.fromEntries(FUNCTIONS.map((f) => [f, left(f)])) as Record<BodyFunction, number>;
}

/** Below these: too weak for heavy work and for carrying anyone, hardly able to walk, and not able to stand. */
const [WEAK_BELOW, LAME_BELOW, FALLS_BELOW] = [50, 30, 30];
export const isTooWeak = (who: Bodily) => functionsOf(who).strength < WEAK_BELOW;
/** They can walk no farther than the nearest building. */
export const isLame = (who: Bodily) => functionsOf(who).moving < LAME_BELOW;
export const cantStand = (who: Bodily) => !!who.body && functionsOf(who).consciousness < FALLS_BELOW;
/** What share of the usual walking speed they have; `lifting`: with someone in their arms. */
export const paceOf = (who: Bodily & { lifting?: string }) => (Math.max(LAME_BELOW, functionsOf(who).moving) / 100) * (who.lifting === undefined ? 1 : 0.5);

/** How many times as fast as usual their energy runs down: the less conscious their conditions leave them, the faster. A trial number. */
export const tiresBy = ({ body }: Bodily) => 1 + (body ? taken(body, 'consciousness') / 50 : 0);
/** And how many times as fast they get cold: four times at the most. */
export const coolsBy = (who: Bodily) => 100 / Math.max(25, functionsOf(who).circulation);
/** What share of what a meal fills they get of it. */
export const digests = (who: Bodily) => functionsOf(who).digestion / 100;
/** What share of the usual their arms can carry, by how far they have wasted. */
const CARRIES = [1, 0.75, 0.5, 0.25];
/** How many of a kind their arms can hold: one at least. */
export const armsHold = ({ body }: Pick<Bodily, 'body'>, kind: string) => {
  const limit = stackLimit(kind);
  const wasted = body && find(body, 'wasting');
  return wasted ? Math.min(limit, Math.max(1, Math.floor(limit * CARRIES[wasted.stage]))) : limit;
};

export const isDead = (body: Body) => taken(body, 'consciousness') >= 100 || body.conditions.some((c) => CONDITIONS[c.kind].deadly && c.severity >= 100 - 1e-6);

export const HEALTH_WORDS = ['healthy', 'weak', 'dying'] as const;
export type HealthState = (typeof HEALTH_WORDS)[number];
/** Whether something they have is about to kill them. */
export const isDying = (body: Body) => body.conditions.some((c) => CONDITIONS[c.kind].deadly && c.stage === 3);
/** How they are in a word. */
export const healthState = ({ body, collapsed }: { body: Body; collapsed?: unknown }): HealthState =>
  collapsed || isDying(body) ? 'dying' : body.conditions.some((c) => c.stage >= 1) ? 'weak' : 'healthy';

/** What they are dying of, or did die of: cold and hunger both, if both are severe, and else the worst that kills. */
export function causeOf(body: Body): Cause {
  const [cold, hunger] = (['hypothermia', 'starvation'] as const).map((kind) => find(body, kind) ?? { severity: 0, stage: 0 });
  if (cold.stage >= 2 && hunger.stage >= 2) return 'both';
  const lack = (['wasting', 'scurvy'] as const).reduce<Condition | undefined>((most, kind) => [most, find(body, kind)].filter((c): c is Condition => !!c).sort((a, b) => b.severity - a.severity)[0], undefined);
  if (lack && lack.severity > Math.max(cold.severity, hunger.severity)) return lack.kind as 'wasting' | 'scurvy';
  return cold.severity > hunger.severity ? 'cold' : 'hunger';
}

/** What has someone collapse: what takes the most of their consciousness. */
export type CollapseCause = 'hunger' | 'cold' | 'tiredness' | 'lack';
export function collapseCause(who: Bodily): CollapseCause {
  const takes = (kind: ConditionKind) => (who.body?.conditions ?? []).filter((c) => c.kind === kind).reduce((sum, { stage, where }) => sum + (CONDITIONS[kind].takes(where)[stage].consciousness ?? 0), 0);
  const [hunger, cold, tired] = [takes('starvation'), takes('hypothermia'), tiredTakes(who)];
  if (takes('scurvy') + takes('exhaustion') > Math.max(hunger, cold, tired)) return 'lack';
  return tired > Math.max(hunger, cold) ? 'tiredness' : cold > hunger ? 'cold' : 'hunger';
}

/** What of them became better or worse; `stage` or `was` undefined: they have it no more, or had it not. */
export type Changed = { condition: ConditionKind; where?: Region; stage?: number; was?: number };
export function changedSince(before: Condition[], { conditions }: Body): Changed[] {
  const same = (a: Condition) => (b: Condition) => a.kind === b.kind && a.where === b.where;
  const now = conditions.map((c) => ({ c, stage: c.stage, was: before.find(same(c))?.stage }));
  const gone = before.filter((c) => !conditions.some(same(c))).map((c) => ({ c, stage: undefined, was: c.stage }));
  return [...now, ...gone].filter(({ stage, was }) => stage !== was).map(({ c, stage, was }) => ({ condition: c.kind, ...(c.where ? { where: c.where } : {}), ...(stage === undefined ? {} : { stage }), ...(was === undefined ? {} : { was }) }));
}
export const isWorse = ({ stage = -1, was = -1 }: Changed) => stage > was;

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const nameOf = (kind: ConditionKind, where?: Region) => `${kind}${where ? ` in the ${where}` : ''}`;
/** As one has it: "a bad stomach", "frostbite in the hands". */
const havingOf = (kind: ConditionKind, where?: Region) => CONDITIONS[kind].one ?? nameOf(kind, where);
const upper = (text: string) => text[0].toUpperCase() + text.slice(1);

/** What someone has, each in words, the worst first. */
export type ConditionTold = { name: string; stage: Stage; from: string; text: string };
/** `inBed`: they lie in one, which helps what the healing of a body takes time over. */
export function conditionsTold({ conditions }: Body, inBed = false): ConditionTold[] {
  return [...conditions]
    .sort((a, b) => b.stage - a.stage)
    .map(({ kind, stage, where }) => {
      const { from, does } = CONDITIONS[kind];
      const name = nameOf(kind, where);
      return { name, stage: STAGES[stage], from, text: `${upper(name)}, ${STAGES[stage]}, from ${from}. ${does(where)[stage]}${inBed && kind === 'frostbite' ? ' Resting in a bed is helping it heal.' : ''}` };
    });
}

/** That a condition began, changed its stage, or is gone. */
export function conditionText({ condition, where, stage, was }: Changed): string {
  const name = nameOf(condition, where);
  if (stage === undefined) return `Your ${name} is gone.`;
  const { from, does } = CONDITIONS[condition];
  const now = `${STAGES[stage]}, from ${from}. ${does(where)[stage]}`;
  return was === undefined ? `You have ${havingOf(condition, where)}: ${now}` : `Your ${name} is ${stage > was ? 'worse' : 'better'}: ${now}`;
}

/** Why heavy work is refused, or cut short: what makes them weak, in words. */
export function tooWeakText({ body }: { body?: Body }): string {
  const of = (body?.conditions ?? []).filter(({ kind, stage, where }) => CONDITIONS[kind].takes(where)[stage].strength).map(({ kind, stage, where }) => `${STAGES[stage]} ${nameOf(kind, where)}`);
  return `You are too weak for that: you have ${listNames(of)}.`;
}
/** Heavy work is refused to someone too weak for it, with why. */
export type TooWeak = { ok: false; reason: 'tooWeak'; why: string };
export const tooWeakFor = (who: Bodily): TooWeak | undefined => (isTooWeak(who) ? { ok: false, reason: 'tooWeak', why: tooWeakText(who) } : undefined);
export const LAME_TEXT = "You can hardly walk, and can't get farther than the nearest building.";
export const COLLAPSED_TEXT = 'You have collapsed: you are too weak to stand. You can look, listen and speak, and nothing else.';
const FROM: Record<CollapseCause, string> = { hunger: 'from hunger', cold: 'from the cold', tiredness: 'from exhaustion', lack: 'from what you have not been eating' };
/** The same as it happens, with what it comes from; absent: of one from before that was kept. */
export const collapsedText = (of?: CollapseCause) => (of ? COLLAPSED_TEXT.replace('collapsed', `collapsed ${FROM[of]}`) : COLLAPSED_TEXT);
export const CAME_ROUND_TEXT = 'You have come round, and can stand again.';

/** That their health is told in another word now, to a CLI that is told no conditions. */
export function healthText(state: HealthState, was: HealthState): string {
  if (state === 'healthy') return 'You are healthy again.';
  if (state === 'weak' && was === 'dying') return 'You are no longer dying. You are weak.';
  return `You are ${state}.`;
}
