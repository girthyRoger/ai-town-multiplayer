import { Infer, ObjectType, v } from 'convex/values';
import { Point, Vector, path, point, vector } from '../util/types';
import { GameId, parseGameId } from './ids';
import { playerId } from './ids';
import {
  PATHFINDING_NO_PROGRESS_TIMEOUT,
  PATHFINDING_BACKOFF,
  HUMAN_IDLE_TOO_LONG,
  MAX_HUMAN_PLAYERS,
  MAX_PATHFINDS_PER_STEP,
} from '../constants';
import { EPSILON, distance, pointsEqual, pathPosition } from '../util/geometry';
import { Game } from './game';
import { Lately, latelyValidator } from './lately';
import {
  EAT_FILL_MS,
  Eating,
  StopEatingReason,
  berriesOf,
  setBerries,
  eatingValidator,
  bedFor,
  DOOR,
  seatingWithinReach,
  STAIRS,
  ThingDef,
  thingWithinReach,
} from './things';
import { eatOne, foodNear } from './tableFood';
import { mealAtTable } from './tableMeals';
import {
  stopPlayer,
  routeRound,
  blockedOnWalk,
  movePlayer,
  giveUpWalk,
  stepsIgnoringPlayers,
  passWalkers,
  Route,
  standsOn,
  blockedWithPositions,
} from './movement';
import { nearestWalkable } from './mapRefresh';
import { inputHandler } from './inputHandler';
import { characters, movementSpeed } from '../../data/characterList';
import { newcomerStats } from './newcomer';
import { PlayerDescription } from './playerDescription';
import { arrivalSpot } from './entrance';
import {
  Carrying,
  BREAD,
  BERRIES,
  COOKED_FISH,
  RAW_FISH,
  aged,
  carryingValidator,
  dropAll,
  spills,
  stackId,
  GUTTED_FISH,
} from './stacks';
import type { Worn } from './foodWear';
import { FOODS } from './foods';
import { heldIn, setHeld } from './containers';
import { HOME_FEELS, homeAt, homeWordIn } from './comfort';
import { burnsLogs, litFireNear, setLogs } from './fires';
import { guestHasSlept } from './guests';
import { payerGone } from './paidFor';
import { isStore, setStored, storeHolds, storeKind, storesInReach, takeSpoiled } from './stores';
import { boughtToday, setBought } from './buyers';
import type { MOVED_ASIDE } from './builds';
import { isTreat } from './treats';
import { forgetPut, layDown, lying, noteLaid, noteTaken } from './putBy';
import { wearTool } from './belt';
import { Job, isTool } from './tools';
import { isFurniture } from './furniture';
import { CRAFTED, CraftEndReason, Crafting, MATERIALS_GONE, MILL_MS, Fishing, Making, craftingValidator, forgedText, furnitureMadeText, guttedText, minedText, sawnText, smeltedText, toolmadeText, workMill, workOf, workThroughTalk, Work } from './crafting';
import { Ground, OffTheFire, RECIPES, doFor, isMaking, madeBy, workMake } from './recipes';
import { ROCKS } from './rocks';
import { tickMining } from './quarry';
import { CHOP_MS, workChop } from './chopping';
import { Practice, handSpeed, newPractice, nextMorning, practiceValidator, practised } from './practice';
import { workFish } from './fishing';
import { fellTree } from './forest';
import { recipeTold } from './bookOf';
import { BuildEndReason, buildOverText } from './buildText';
import { tickRaising } from './raising';
import { RUN_DOWN_HOUSE } from './publicHouse';
import { usePlaced, wearFurniture, wearOf } from './upkeep';
import { houseOverText, repairOverText } from './upkeepText';
import { giveUpAll, tickRepairing } from './upkeepWork';
import { Worked, facingTo, putDownFood, putDownWork } from './work';
import { spiritsOf, workTime } from './workSpeed';
import { areaAt, buildingOf, isUpstairs } from './areas';
import { parseShape, whereText } from './cells';
import { bedRefusal, passedAtLast } from './refusals';
import { inFrontOf } from './telling';
import {
  FarmEndReason,
  Farming,
  Ground as GroundToTill,
  TILL_ENERGY,
  TILL_MS,
  Tilling,
  farmingValidator,
  groundProblem,
  cellsOfBox,
  nextOfRun,
  noteNoWay,
  noteTilled,
  tillProblem,
  tillingValidator,
} from './farming';
import { fieldsInView, isOwn, reaches, seesRipe, seesSoil } from './fields';
import { withersSoon } from './soil';
import { witheredAmong, witheredCells } from './withered';
import { playerName } from './names';
import { FIELD_WORK, barredAt, fieldOfWork, nextCell } from './fieldWork';
import { takeSpoiledOn } from './shelves';
import { cellIn, nobodys, plotId, plotOf, soilStateValidator, tilled, waits } from './soil';
import {
  HUNGER_WORDS,
  Hunger,
  WAKE_HUNGER,
  freshHunger,
  hungerValidator,
  isFainted,
  upFromFaint,
} from './hunger';
import { Level, Meter, NEEDS, drain, fill, meterAt, meterValidator, nextLevel, spend, storedLevel } from './needs';
import { Energy, arrivalEnergy, drainEnergy, energyValidator, freshEnergy } from './energy';
import { Chill, chillOf, shelterIn, shelterOf, stepWarmth, warmthState, isCold, Cause } from './cold';
import { goneInWinter, tellDying } from './winterWork';
import { Body, CollapseCause, HealthState, bodyOf, bodyValidator, cantStand, causeOf, changedSince, CONDITION_KINDS, collapseCause, freshBody, Changed, healthState, isIll, restOf, isDead, isDying, isTooWeak, isWorse, paceOf, setCondition, stepBody, coolsBy, tiresBy, digests, nourished, wellNourished, isOfFood, goWithout } from './body';
import { takeMeal } from './nutrition';
import { carriedBy } from './nutrients';
import { die } from './dying';
import { isTooFar } from './lame';
import { settleLifting } from './lifting';
import { askInGame, askToPlay, lose, makeMove, savedGameValidator } from './draughts';
import { SEATING_KINDS, Seat, SeatLeft, chairAt, freeChair, seatValidator, sittersAt } from './seating';
import { wearStraw } from './shelter';
import { Collapsed, SLEEP_SPOTS, SLEPT, Sleep, collapsedValidator, liesIn, SleepSpotId, WokeUpReason, canGetUp, helpless, maySleep, outCold, sleepValidator, sleepsOn, sleptOut, spotIn } from './rest';
import { timeOfDay } from './clock';
import { tradesLeft } from './trades';
import { NO_CHAPTER, StoredMark, chapterId, chapterMarkValidator, chapterNews, chapterNewsOnKnowing, coinsAway, goodTimeAway, goodTimeIn, loadMark, markOf, byGoodDays, hasNutrition, practiceAway, wasIn } from './chapter';
import { townOf } from './command';
import { partyGone } from './debts';
import { notePurse } from './jobPosts';
import { countWork } from './jobs';
import { mayWork, permissionsGone } from './permissions';
import { sayNews, takeNews, tellChapter } from './happenings';
import { logged } from './eventLog';
import { countersInReach, isForAnyone } from './counters';
import { atBoard, changeKept, takeKeptSpoiled } from './kept';
import {
  Mood,
  SavedMood,
  TimedKind,
  ageFeelings,
  cantGive,
  Feeling,
  FeelingKind,
  Who,
  feelMeal,
  feelingKey,
  freshMood,
  heading,
  illFeeling,
  holdFeelings,
  loadMood,
  moodValidator,
  moodValue,
  moodWord,
  usedTo,
  settleUsed,
  settleWord,
  SEATED_MEAL,
  startFeeling,
  strengthOf,
} from './mood';
import {
  Commitment,
  WAIT_A_WHILE_MS,
  WAIT_LONGEST_MS,
  WaitEndReason,
  commitmentValidator,
  waitConditionValidator,
} from './commitment';
import { approachCell, canSeePlayer, inSight, sameArea, seenFrom } from './vision';
import {
  SOCIAL_WORDS,
  Social,
  setSocialTo,
  socialValidator,
  startingSocial,
} from './social';

const pathfinding = v.object({
  destination: point,
  started: v.number(),
  // The last time the player got nearer to the destination than ever on this walk (town-5gf), the
  // cells that were left then, and how many more the longest way round since then takes (town-beo).
  // Missing on walks from before them.
  lastProgress: v.optional(v.number()),
  left: v.optional(v.number()),
  wayRound: v.optional(v.number()),
  // A walk the engine does for the player to meet a conversation partner (town-6wn): the
  // conversation's id. Not reported as the player's own walk, and stopped when it ends.
  meeting: v.optional(v.string()),
  // One the engine does for them to the next cell of the work they are at (town-8lk.12): not reported either.
  atWork: v.optional(v.boolean()),
  state: v.union(
    v.object({
      kind: v.literal('needsPath'),
    }),
    v.object({
      kind: v.literal('waiting'),
      until: v.number(),
    }),
    v.object({
      kind: v.literal('moving'),
      path,
      // The cells left from the end of a path that stops short of the destination.
      beyond: v.optional(v.number()),
    }),
  ),
});
export type Pathfinding = Infer<typeof pathfinding>;

export const activity = v.object({
  description: v.string(),
  emoji: v.optional(v.string()),
  until: v.number(),
});
export type Activity = Infer<typeof activity>;

// Why the player's last walk ended short of where it was going, while they stand still
// (town-5gf). Cleared by the next walk or stop.
const lastStop = v.object({
  reason: v.literal('blocked'),
  destination: point,
  at: v.number(),
});
export type LastStop = Infer<typeof lastStop>;

export const serializedPlayer = {
  id: playerId,
  human: v.optional(v.string()),
  pathfinding: v.optional(pathfinding),
  lastStop: v.optional(lastStop),
  activity: v.optional(activity),
  // CLI players only (town-3xm.1): built-in characters have no hunger.
  hunger: v.optional(hungerValidator),
  // CLI players only (town-a4x.1): the social need.
  social: v.optional(socialValidator),
  // CLI players only (town-4rn.2): energy, and while they sleep, where and since when (town-4rn.3).
  energy: v.optional(energyValidator),
  sleep: v.optional(sleepValidator),
  // CLI players only (body.ts): what their body suffers from; and for how long they have been weak, or dying, that the town's
  // own log has not been given yet. `health`: of one saved before there were bodies, read once and never written.
  body: v.optional(bodyValidator),
  health: v.optional(meterValidator),
  // They have collapsed, since when, by the wall clock.
  collapsed: v.optional(collapsedValidator),
  // Whom they carry, and who carries them (lifting.ts).
  lifting: v.optional(v.string()),
  liftedBy: v.optional(v.string()),
  unwellFor: v.optional(v.number()),
  // Likewise, how warm they are, while a hard winter is on (cold.ts); absent: warm.
  warmth: v.optional(meterValidator),
  // Sitting on a chair (town-7lw.1, seating.ts).
  seat: v.optional(seatValidator),
  // The last meal they ate at a table, by the town's clock, and whom they have been told they shared it with (tableMeals.ts).
  mealAt: v.optional(v.object({ thingId: v.string(), at: v.number(), told: v.array(v.string()) })),
  // CLI players only (town-eno.2): their feelings, whose sum is their mood. It changes how long timed work takes (workSpeed.ts).
  mood: v.optional(moodValidator),
  // The room they are in (town-4rn.4, an area's id); absent: out in the town. Set and cleared
  // only by going through a door.
  inside: v.optional(v.string()),
  // What the player set out to do (town-a4x.4): walk, eat, invite or wait, with their reason.
  commitment: v.optional(commitmentValidator),
  // Eating at a berry bush (town-3xm.2) or eating a bread (town-ryd.6): one activity at a time,
  // ended by moving, stopping or talking.
  eating: v.optional(eatingValidator),
  // CLI players only (town-ryd.1): the stack in their arms.
  carrying: v.optional(carryingValidator),
  // And the tools on their belt (town-p59), BELT of them at most; absent: none.
  belt: v.optional(v.array(carryingValidator)),
  // CLI players only (town-3fb.2): a whole number, never below 0.
  coins: v.optional(v.number()),
  // The game time in good spirits they have had in the chapter, where good days are what counts (town-3fb.17, chapter.ts).
  goodTime: v.optional(v.number()),
  // Their trade, and the work it comes of, where there are trades (town-3fb.21, practice.ts).
  practice: v.optional(practiceValidator),
  // The books they have bought (town-0jt.2), by their names in BOOKS; absent: none.
  books: v.optional(v.array(v.string())),
  // Their CLI is told of debts (epic town-g8u): what they are to be told waits until it is (kept.ts).
  knowsDebts: v.optional(v.boolean()),
  // And of what became of what is theirs: what they were paid, what stands, what was given up. That waits likewise.
  knowsTakings: v.optional(v.boolean()),
  // CLI players only (town-9uw): what went out of their view a moment ago, which they can still walk to by name (lately.ts).
  lately: v.optional(v.array(latelyValidator)),
  // CLI players only: tilling a tile (town-ryd.2), or planting or harvesting the soil within reach
  // (town-ryd.3). One activity at a time, ended as eating is.
  tilling: v.optional(tillingValidator),
  farming: v.optional(farmingValidator),
  // CLI players only: milling (town-ryd.5) or baking (town-ryd.6), likewise.
  crafting: v.optional(craftingValidator),

  // The last time they did something.
  lastInput: v.number(),

  position: point,
  facing: vector,
  speed: v.number(),
};
export type SerializedPlayer = ObjectType<typeof serializedPlayer>;

// A cell and those around it, nearest first.
const STEPS = [[0, 0], [0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [0, 2], [2, 0], [-2, 0]];
const cellsAround = ({ x, y }: Point) => STEPS.map(([dx, dy]) => ({ x: Math.round(x) + dx, y: Math.round(y) + dy }));

/** Why someone was moved, as they are told: a tree grew back, something was put up there, or the building they were in is gone. */
export type Moved = 'treeGrew' | keyof typeof MOVED_ASIDE;
/** Why the map is joined again: ground was blocked, and whoever is moved is told of it so; or it was only opened. */
export type Rejoined = Moved | 'opened';

export class Player {
  id: GameId<'players'>;
  human?: string;
  pathfinding?: Pathfinding;
  lastStop?: LastStop;
  activity?: Activity;
  hunger?: Hunger;
  social?: Social;
  energy?: Energy;
  sleep?: Sleep;
  body?: Body;
  collapsed?: Collapsed;
  lifting?: string;
  liftedBy?: string;
  /** What the place they are in does to their hypothermia, as last worked out (winterWork.ts). Not saved. */
  chill?: Chill;
  warmth?: Meter;
  unwellFor?: number;
  seat?: Seat;
  mealAt?: { thingId: string; at: number; told: string[] };
  mood?: Mood;
  // Within a step only, so not saved (town-eno.5): the feelings held when the last one ended, those
  // that something happening started since, and those whose start an event already tells of (feelingKey).
  private feltBefore: Feeling[];
  private begun = new Set<string>();
  private startTold = new Set<string>();
  inside?: string;
  commitment?: Commitment;
  lately?: Lately[];
  eating?: Eating;
  carrying?: Carrying;
  coins?: number;
  goodTime?: number;
  practice?: Practice;
  books?: string[];
  belt?: Carrying[];
  knowsDebts?: boolean;
  knowsTakings?: boolean;
  tilling?: Tilling;
  farming?: Farming;
  crafting?: Crafting;

  lastInput: number;

  position: Point;
  facing: Vector;
  speed: number;

  constructor(serialized: SerializedPlayer) {
    const { id, human, pathfinding, lastStop, activity, hunger, social, eating, lastInput, position, facing, speed } =
      serialized;
    this.social = social;
    this.energy = serialized.energy;
    this.sleep = serialized.sleep;
    this.body = bodyOf(serialized);
    this.collapsed = serialized.collapsed;
    this.lifting = serialized.lifting;
    this.liftedBy = serialized.liftedBy;
    this.unwellFor = serialized.unwellFor;
    this.warmth = serialized.warmth;
    this.seat = serialized.seat;
    this.mealAt = serialized.mealAt;
    this.mood = serialized.mood && loadMood(serialized.mood);
    this.feltBefore = [...(this.mood?.feelings ?? [])];
    this.inside = serialized.inside;
    this.commitment = serialized.commitment;
    this.carrying = serialized.carrying;
    // One saved before coins existed has none yet.
    if (human) this.coins = serialized.coins ?? 0;
    this.goodTime = serialized.goodTime;
    this.practice = serialized.practice;
    this.books = serialized.books;
    this.belt = serialized.belt;
    this.knowsDebts = serialized.knowsDebts;
    this.knowsTakings = serialized.knowsTakings;
    this.lately = serialized.lately;
    this.tilling = serialized.tilling;
    this.farming = serialized.farming;
    this.crafting = serialized.crafting;
    this.id = parseGameId('players', id);
    this.human = human;
    this.pathfinding = pathfinding;
    this.lastStop = lastStop;
    this.activity = activity;
    this.hunger = hunger;
    this.eating = eating;
    this.lastInput = lastInput;
    this.position = position;
    this.facing = facing;
    this.speed = speed;
  }

  tick(game: Game, now: number) {
    // Whoever has collapsed stays, whether anyone still plays them or not: they can be helped.
    if (this.human && !this.collapsed && this.lastInput < now - HUMAN_IDLE_TOO_LONG) {
      const dropped = this.dropCarried(game);
      game.recordEvent({ kind: 'removed', playerId: this.id, reason: 'idle', ...(dropped ? { dropped } : {}) }, [this.id]);
      this.leave(game, now);
    }
  }

  // The meter runs down by the game time since the last tick (`dt`). Getting worse (hungry,
  // starving: needs.ts) is told once each time. At 0 nothing more happens: they stay starving until
  // they eat (town-eno.2).
  tickHunger(game: Game, dt: number) {
    if (!this.hunger && this.human) {
      // A CLI player who joined before hunger existed.
      this.hunger = freshHunger(100);
    }
    if (this.fainted) {
      // Nobody faints from hunger any more (town-eno.2). Someone saved as fainted gets up at once, as
      // they would have in a while: told so, since they were told they fainted, and still starving.
      this.hunger = upFromFaint(this.hunger!);
      game.recordEvent(
        { kind: 'woke', playerId: this.id, hunger: WAKE_HUNGER, state: HUNGER_WORDS[2] },
        [this.id],
      );
    }
    const hunger = this.hunger;
    if (!hunger || dt <= 0) {
      return;
    }
    if (this.eating) {
      this.tickEating(game, dt);
      return;
    }
    // Asleep, it runs down more slowly (town-4rn.3).
    const worse = drain(hunger, NEEDS.hunger, dt, !!(this.sleep || this.collapsed));
    if (worse) {
      const state = worse === 2 ? 'starving' : 'hungry';
      game.recordEvent(
        { kind: 'hunger', playerId: this.id, state, hunger: hunger.value, ...(worse === 2 ? this.tellsOf('malnourished') : {}) },
        [this.id],
      );
      // Starving wakes a sleeper.
      if (worse === 2 && this.sleep) this.wakeUp(game, 'hungry');
    }
  }

  // Social (town-a4x.1): runs down like hunger; getting worse (lonely, very lonely)
  // is told once each time. Messages fill it (Conversation.messageSent).
  tickSocial(game: Game, dt: number) {
    if (!this.social && this.human) {
      // A CLI player who joined before the social need existed.
      this.social = startingSocial();
    }
    const social = this.social;
    if (!social || dt <= 0) {
      return;
    }
    const worse = drain(social, NEEDS.social, dt, !!this.sleep);
    if (worse) {
      game.recordEvent(
        {
          kind: 'social',
          playerId: this.id,
          state: worse === 2 ? 'very lonely' : 'lonely',
          ...this.tellsOf(worse === 2 ? 'veryLonely' : 'lonely'),
        },
        [this.id],
      );
    }
  }

  // Energy (town-4rn.2): runs down awake, with the day (energy.ts); getting worse (tired, exhausted) is told once
  // each time, and at 0 the player collapses (tickBody), or, with a CLI that knows of no body, falls asleep where they stand. Asleep it fills, at the rate of
  // where they sleep (rest.ts), and they wake by themselves when it is full. Only a
  // player whose CLI knows about rest has it (input `startEnergy`): a need nobody can be told of, or
  // act on, would only be a trap.
  tickEnergy(game: Game, now: number, dt: number) {
    const energy = this.energy;
    if (!energy || dt <= 0) {
      return;
    }
    if (this.sleep) {
      // Up to as rested as one gets there (a bed: fully; the ground: not, town-4rn.13). Energy
      // above that already (a host started a new day) is kept, and they wake.
      const spot = SLEEP_SPOTS[this.sleep.on];
      const short = spot.fillTo - energy.value;
      if (short > 0) fill(energy, Math.min(short, (dt * 100) / workTime(spot.fillMs, this.sleep)));
      if (sleptOut(this.sleep.on, energy)) {
        if (short > 0) fill(energy, spot.fillTo - energy.value);
        if (!sleepsOn(this.sleep.on, game.world.clock) && !(this.sleep.liesIn && isIll(this.body))) this.wakeUp(game, 'rested');
      }
      // From nightfall on it is a night as any, which ends in the morning.
      if (this.sleep?.liesIn && timeOfDay(game.world.clock).dark) delete this.sleep.liesIn;
      return;
    }
    // Lying where they fell, they rest as on the ground, and in a bed as in a bed.
    if (this.collapsed) {
      const { fillMs, fillTo } = SLEEP_SPOTS[this.collapsed.bed?.on ?? 'ground'];
      if (energy.value < fillTo) fill(energy, Math.min(fillTo - energy.value, (dt * 100) / fillMs));
      return;
    }
    const worse = drainEnergy(energy, game.world.clock, dt, tiresBy(this));
    if (energy.value === 0 && !this.body) {
      this.fallAsleep(game, now, { on: 'ground', collapsed: true });
    } else {
      this.tellEnergy(game, worse);
    }
  }

  // Warmth, while a hard winter is on (cold.ts): it goes with where they are, and the fires that are `lit`. Each change of band
  // is told, and getting worse wakes a sleeper. Only who has a body has it.
  tickWarmth(game: Game, lit: ThingDef[], dt: number) {
    const { warmth } = this;
    if (!warmth) return;
    const was = warmthState(warmth);
    const shelter = shelterOf(this, lit, game.world.things);
    stepWarmth(warmth, shelter, game.world.clock, dt, coolsBy(this));
    this.chill = chillOf(warmth, shelter, game.world.clock);
    const state = warmthState(warmth);
    if (state === was) return;
    // It tells of the feeling too, in its own words.
    if (state !== 'warm') this.tellsOf(state);
    const worse = was === 'warm' || state === 'freezing';
    game.recordEvent({ kind: 'warmth', playerId: this.id, state, was }, [this.id]);
    if (worse) this.wakeUp(game, 'cold');
  }

  // The body (body.ts), after the needs, so that who ate in time lives: conditions get worse or better by what the meters and the place say.
  // Each change of stage is told, and getting worse wakes a sleeper. Too weak to stand, they collapse, until they are not; at the end they die.
  tickBody(game: Game, now: number, dt: number) {
    const { body, hunger } = this;
    if (!body || !hunger || dt <= 0) return;
    const [lies, before, was, pace, wasDying] = [this.sleep, structuredClone(body.conditions), healthState({ body, collapsed: this.collapsed }), paceOf(this), isDying(body)];
    stepBody(body, { hunger, chill: this.chill, rest: this.restNow(game), nutrition: hasNutrition(game.world.chapterNow) }, dt, () => (Math.random() < 0.5 ? 'hands' : 'feet'));
    if (was !== 'healthy') this.unwellFor = (this.unwellFor ?? 0) + dt;
    if (isDead(body)) {
      this.logUnwell(game, was);
      // In a hard winter nobody comes back into the town: they die where they are, and are gone.
      const winter = isCold(game.world.winter);
      const death = die(townOf(game, now), this, winter ? undefined : (arrivalSpot(game, now) ?? undefined), newcomerStats(game.world.clock));
      game.happened([winter ? { ...death, gone: true } : death]);
      if (winter) goneInWinter(game, now, this, death);
      return;
    }
    const changes = changedSince(before, body);
    const worse = changes.filter(isWorse);
    // Being as ill as that is told with what made them so; being less ill, by the condition alone.
    const feels = illFeeling(body);
    const felt = feels && feels !== illFeeling({ conditions: before }) ? this.tellsOf(feels) : {};
    const worst = worse.reduce<Changed | undefined>((most, c) => (most && most.stage! >= c.stage! ? most : c), undefined);
    for (const change of changes) game.recordEvent({ kind: 'condition', playerId: this.id, ...change, ...(change === worst ? felt : {}) }, [this.id]);
    // What comes of what they have not been eating can wait until the morning.
    const waking = worse.filter((c) => !isOfFood(c.condition));
    if (waking.length) this.wakeUp(game, waking.some((c) => c.condition === 'starvation') ? 'hungry' : 'cold');
    if (!this.collapsed && cantStand(this)) this.collapse(game, now, lies);
    else if (this.collapsed && !cantStand(this)) this.comeRound(game, now);
    if (this.crafting && HEAVY_WORK.has(this.crafting.doing) && isTooWeak(this)) this.stopWork(game, 'tooWeak');
    // Slower on their feet now, or quicker: the way is timed again.
    if (this.pathfinding?.state.kind === 'moving' && paceOf(this) !== pace) this.pathfinding.state = { kind: 'needsPath' };
    if (!wasDying && isDying(body) && isCold(game.world.winter)) tellDying(game, this, causeOf(body));
    const state = healthState({ body, collapsed: this.collapsed });
    if (state === was) return;
    this.logUnwell(game, was);
    game.recordEvent({ kind: 'health', playerId: this.id, state, was }, [this.id]);
  }

  /** How much faster frostbite heals where they lie (body.ts). */
  private restNow(game: Game): number {
    const on = this.collapsed ? this.collapsed.bed?.on : this.sleep?.on;
    if (!on || on === 'ground' || this.inside === undefined) return restOf(on === 'ground' ? undefined : on, false);
    const shelter = shelterIn(this.inside, game.worldMap.things, game.world.things);
    return restOf(on, shelter === 'heated' || shelter === 'publicHouse');
  }

  // Too weak to stand: what they were at is over, and they lie where they were, with all they have. A talk goes on, as they can still speak.
  // `lay`: the sleep they were in until now; in a bed, they stay in it.
  private collapse(game: Game, now: number, lay?: Sleep) {
    const of: CollapseCause = collapseCause(this);
    if (this.sleep) this.wakeUp(game);
    stopPlayer(this);
    this.standUp(game);
    this.stopEating(game, 'collapsed');
    this.stopWork(game, 'collapsed');
    delete this.activity;
    delete this.commitment;
    // Nor can they walk into a group that they were on their way to.
    for (const conversation of [...game.world.conversations.values()]) conversation.arrivalGone(game, now, this.id, 'withdrawn');
    this.collapsed = { since: now };
    const bed = lay?.thingId === undefined ? undefined : game.worldMap.things.find((t) => t.id === lay.thingId);
    if (bed && lay!.on !== 'ground') {
      this.collapsed.bed = { thingId: bed.id, on: lay!.on, from: lay!.from ?? { ...this.position } };
      this.position = { x: bed.cells[0][0], y: bed.cells[0][1] };
    }
    game.recordEvent({ kind: 'collapsed', playerId: this.id, of }, [this.id]);
    this.tellOnlookers(game, 'collapsed');
  }

  private comeRound(game: Game, now: number) {
    const bed = this.collapsed?.bed;
    delete this.collapsed;
    if (bed) this.stepOffTo(game, bed.from);
    settleLifting(game);
    // As if they had just done something: they have the usual time to be played again.
    this.lastInput = Math.max(this.lastInput, now);
    const felt = this.feel('collapsed') ? this.tellsOf('collapsed') : {};
    game.recordEvent({ kind: 'cameRound', playerId: this.id, ...felt }, [this.id]);
    this.tellOnlookers(game, 'cameRound');
  }

  /** Everyone who can see them is told that they collapsed, or came round, and where. */
  private tellOnlookers(game: Game, what: 'collapsed' | 'cameRound') {
    for (const viewer of game.world.players.values()) {
      if (viewer === this || !viewer.human || viewer.outCold || !inSight(viewer, this)) continue;
      game.recordEvent({ kind: 'collapseSeen', viewer: viewer.id, other: this.id, what, ...seenFrom(viewer.position, this.position) }, [viewer.id]);
    }
  }

  /** Every talk and invite they are in is over, as if they had left it; but for one with `but`. */
  endTalks(game: Game, now: number, but?: string) {
    for (const conversation of [...game.world.conversations.values()]) {
      if (conversation.participants.has(this.id) && !(but && conversation.participants.has(parseGameId('players', but)))) conversation.memberGone(game, now, this, 'left');
      conversation.arrivalGone(game, now, this.id, 'withdrawn');
    }
  }

  // For the town's own log: how long they have been weak, or dying, since it was last given. `day`: the town's day it
  // was in, when that is over.
  logUnwell(game: Game, state: HealthState | undefined = this.body && healthState({ body: this.body, collapsed: this.collapsed }), day = timeOfDay(game.world.clock).day) {
    const ms = this.unwellFor;
    delete this.unwellFor;
    if (!ms || !this.human || !state || state === 'healthy') return;
    game.events.push(logged({ kind: 'unwell', playerId: this.id, character: this.human, state, ms }, day));
  }

  // Their energy got worse (tired, exhausted).
  tellEnergy(game: Game, worse: Level | undefined) {
    if (!worse) return;
    game.recordEvent(
      { kind: 'energy', playerId: this.id, state: worse === 2 ? 'exhausted' : 'tired' },
      [this.id],
    );
  }

  // Something happened that leaves a feeling (town-eno.2): it starts, or starts afresh. Returns whether
  // it did: only a player whose CLI knows about mood has feelings (input `startMood`), as with energy.
  // The word for their mood follows at the end of the step (settleMood).
  // `who`: the character it is about, for a kind that is held once for each (town-7lw.5).
  feel(kind: TimedKind, { left, who, with: shared }: Omit<Feeling, 'kind' | 'share'> = {}): boolean {
    if (!this.mood) return false;
    this.begun.add(feelingKey(startFeeling(this.mood, kind, { left, who, ...(shared ? { with: shared } : {}) })));
    return true;
  }

  /** Someone looked after them while they could do nothing: it lifts them for a day, and names all who did in that time. */
  lookedAfterBy(name: string) {
    const held = this.mood?.feelings.find((f) => f.kind === 'rescued')?.with ?? [];
    this.feel('rescued', { with: [...held.filter((n) => n !== name), name] });
  }

  /** They looked after someone who could do nothing: that lifts them once a day. */
  lookedAfter(name: string) {
    if (!this.mood?.feelings.some((f) => f.kind === 'helped')) this.feel('helped', { with: [name] });
  }

  // They shared a meal, in a conversation (Conversation.mealEaten) or at a table (tableMeals.ts): the lift starts, or starts afresh, one whoever
  // it is with. `news`: they are told. `seated`: at a table together, which lifts them more; the lesser takes nothing away from that.
  sharedMeal(names: string[], news: boolean, seated = false) {
    if (!this.mood) return;
    const share = seated ? SEATED_MEAL : 1;
    const held = this.mood.feelings.find((f) => f.kind === 'sharedMeal');
    if (held && (held.share ?? 1) > share) return;
    const feeling = startFeeling(this.mood, 'sharedMeal', { with: names, share });
    if (news || (held && (held.share ?? 1) < share)) this.begun.add(feelingKey(feeling));
  }

  // A food that leaves a feeling was eaten (town-eno.3): it starts as strong as they are used to the food, or not at all.
  // Returns what the event of the meal tells of it.
  // `shared`: of a treat, whom it is shared with; `under`: one that adds nothing to another that is felt (town-3fb.20).
  feelFood(food: string, kind: TimedKind, shared?: string[]): { mood?: FeelingKind; worn?: Worn; under?: true } {
    if (!this.mood) return {};
    const { started, worn, under } = feelMeal(this.mood, kind, food, shared);
    if (started) this.begun.add(kind);
    const told = started ? this.tellsOf(kind) : {};
    return { ...(under ? { under } : told), ...(worn ? { worn } : {}) };
  }

  // For the event that tells this player of what started a feeling: it carries the feeling too
  // (town-eno.5), so no event of its own follows. Nothing for a player without a mood.
  tellsOf<K extends FeelingKind>(kind: K): { mood?: K } {
    if (!this.mood) return {};
    this.startTold.add(kind);
    return { mood: kind };
  }

  // Their CLI turns out to know about mood: as saved, or neutral. What they come with is not news.
  startMood(saved?: SavedMood) {
    this.mood = saved ? loadMood(saved) : freshMood();
    this.feltBefore = [...this.mood.feelings];
  }

  // Game time passes for their feelings, whatever they are doing; and it was good time, by the mood they were in (town-3fb.17).
  tickFeelings(game: Game, dt: number) {
    if (!this.mood || dt <= 0) return;
    const good = goodTimeIn(game.world.chapterNow, moodWord(this.mood), dt);
    if (good) this.goodTime = (this.goodTime ?? 0) + good;
    ageFeelings(this.mood, dt);
  }

  // The end of a step: the feelings held under a condition start and end with it, and any that started and that
  // no other event told them of is told (town-eno.5). Then the word for their mood, if that has changed, either way,
  // and what they are used to (town-eno.20). Mood moves slowly, so no one feeling is named for it.
  settleMood(game: Game) {
    if (!this.mood) return;
    holdFeelings(this.mood, this);
    const before = this.feltBefore.map(feelingKey);
    for (const feeling of this.mood.feelings) {
      const key = feelingKey(feeling);
      const started = this.begun.has(key) || !before.includes(key);
      if (started && !this.startTold.has(key)) {
        const noWorse = moodValue(this.mood) >= strengthOf(this.feltBefore);
        game.recordEvent({ kind: 'feeling', playerId: this.id, feeling: feeling.kind, ...(feeling.who ? { who: feeling.who.name } : {}), ...(feeling.with ? { with: feeling.with } : {}), ...(feeling.kind === 'sharedMeal' && feeling.share ? { share: feeling.share } : {}), ...(noWorse ? { noWorse } : {}) }, [this.id]);
      }
    }
    const was = settleWord(this.mood);
    if (was) {
      game.recordEvent({ kind: 'mood', playerId: this.id, state: moodWord(this.mood), was }, [this.id]);
    }
    const usedBefore = settleUsed(this.mood);
    if (usedBefore) game.recordEvent({ kind: 'usedTo', playerId: this.id, state: usedTo(this.mood), was: usedBefore }, [this.id]);
    this.feltBefore = [...this.mood.feelings];
    this.begun.clear();
    this.startTold.clear();
  }

  // Asleep (town-4rn.3): no walk, no meal, no wait, and every conversation and pending invite they
  // are in ends, the others told (reason `asleep`). Going to sleep by choice is the player's own
  // act, so not news to them; falling asleep from exhaustion (`collapsed`) is told.
  fallAsleep(
    game: Game,
    now: number,
    opts: { on: SleepSpotId; thingId?: string; collapsed?: boolean; because?: string },
  ) {
    stopPlayer(this);
    this.standUp(game);
    this.stopEating(game, 'stopped');
    this.stopWork(game, 'asleep');
    delete this.activity;
    // Where they stood, so before they lie down in a bed.
    const dropped = this.dropCarried(game);
    // In a bed they lie on the bed's own cell, head end (town-4rn.4): the floor beside it stays
    // free. A bed is furniture, so the cell is blocked for walking; only its sleeper is on it.
    const bed = opts.thingId ? game.worldMap.things.find((t) => t.id === opts.thingId) : undefined;
    this.sleep = {
      on: opts.on,
      since: now,
      ...(bed ? { thingId: bed.id, from: { ...this.position } } : {}),
      ...(opts.collapsed ? { collapsed: true } : {}),
      ...(!opts.collapsed && this.energy && liesIn(this.energy, opts.on) ? { liesIn: true as const } : {}),
      ...spiritsOf(this, game.world.chapterNow),
    };
    if (bed) this.position = { x: bed.cells[0][0], y: bed.cells[0][1] };
    if (bed) {
      usePlaced(game.world, bed.id);
      wearStraw(game.world, bed.id);
    }
    if (litFireNear(game.worldMap.things, game.world.things, this)) this.sleep.byFire = true;
    const home = opts.on === 'bed' ? homeWordIn(game.world.placed, game.world.things, bed?.area) : undefined;
    if (home) this.sleep.home = home;
    // After the home is judged: a piece does its part on its last night too.
    wearFurniture(game.world, homeAt(game.world.placed, this.inside));
    if (opts.collapsed) delete this.commitment;
    else this.commitment = { kind: 'sleep', since: now, label: SLEEP_SPOTS[opts.on].told, ...(opts.because ? { because: opts.because } : {}) };
    for (const conversation of [...game.world.conversations.values()]) {
      if (conversation.participants.has(this.id)) {
        conversation.memberGone(game, now, this, 'asleep');
      }
      conversation.arrivalGone(game, now, this.id, 'asleep');
    }
    if (opts.collapsed) {
      game.recordEvent({ kind: 'fellAsleep', playerId: this.id, on: opts.on, ...(dropped ? { dropped } : {}) }, [this.id]);
    }
  }

  // Awake again. By themselves (`reason`: rested, or hungry) it is told, with the time of day they
  // wake to; getting up by choice (`town stop`) is their own act.
  wakeUp(game: Game, reason?: WokeUpReason) {
    if (!this.sleep) return;
    // A poor rest: woken by having slept as much as one can where the rest is not a full one.
    const { on } = this.sleep;
    const half = reason === 'rested' && on === 'ground';
    // Rough shelter rests one more, and all the same not fully (town-4rn.20).
    const poor = reason === 'rested' && (on === 'straw bed' || on === 'lean-to') ? { on } : {};
    // It leaves a feeling (town-eno.2) as `half` is told: only when they slept as much as one can
    // there. Woken by hunger, or up by choice, leaves none.
    const feeling = on === 'ground' || on === 'bed' ? SLEPT[on] : undefined;
    const felt = reason === 'rested' && feeling && this.feel(feeling);
    // That of a fire is one more, and so is that of the home; each is told by an event of its own (settleMood).
    if (reason === 'rested' && this.sleep.byFire) this.feel('sleptByFire');
    const homely = this.sleep.home && HOME_FEELS[this.sleep.home];
    if (reason === 'rested' && homely) this.feel(homely);
    // How they slept is told of a sleep that rested them, not of one hunger cut short (town-eno.8).
    const spirits = sleptOut(this.sleep.on, this.energy) ? this.sleep.spirits : undefined;
    const look = this.sleep.toldToLook && { look: this.sleep.toldToLook, ...game.winterTold() };
    if (reason === 'rested') guestHasSlept(game.world.placed, this.sleep.thingId, this.human);
    this.leaveBed(game);
    delete this.sleep;
    if (this.commitment?.kind === 'sleep') delete this.commitment;
    if (reason) {
      game.recordEvent(
        { kind: 'wokeUp', playerId: this.id, reason, phase: timeOfDay(game.world.clock).phase, ...(half ? { half } : {}), ...poor, ...(spirits ? { spirits } : {}), ...(felt ? this.tellsOf(feeling) : {}), ...look },
        [this.id],
      );
    } else if (look) {
      game.recordEvent({ kind: 'timeOfDay', phase: timeOfDay(game.world.clock).phase, ...look }, [this.id]);
    }
  }

  // Out of bed: back on the cell they got in from, or the free cell nearest it if someone stands
  // there now.
  leaveBed(game: Game) {
    if (this.sleep?.from) this.stepOffTo(game, this.sleep.from);
  }

  // Off a chair (town-7lw.1), if on one: onto the floor beside it. It loses them a game they are in
  // (town-7lw.2).
  standUp(game: Game, how: SeatLeft = 'left') {
    if (!this.seat) return;
    const { beside, kind } = this.seat;
    delete this.seat;
    SEATING_KINDS[kind]?.onLeave?.(game, this, how);
    this.stepOffTo(game, beside);
  }

  // Off furniture, whose cells are blocked: onto `from`, or the free cell nearest it.
  private stepOffTo(game: Game, from: Point) {
    const others = [...game.world.players.values()].filter((p) => p.id !== this.id).map((p) => p.position);
    const free = cellsAround(from)
      .find((cell) => blockedWithPositions(cell, others, game.worldMap) === null);
    this.position = free ?? from;
  }

  /** Out cold, or collapsed: can do nothing with their hands or feet (rest.ts). */
  get helpless() {
    return helpless(this);
  }

  /** Fainted or asleep (rest.ts): can't act, and can't be invited. */
  get outCold() {
    return outCold(this);
  }

  // A wait (town-a4x.4) ends when its condition is perceived, or when it runs its course; either
  // is told. (Doing anything else ends it too, untold: Game.handleInput.)
  tickWait(game: Game, now: number) {
    const c = this.commitment;
    if (c?.kind !== 'wait' || !c.condition) return;
    const met = this.waitConditionMet(game, c);
    if (met || (c.until !== undefined && now >= c.until)) {
      this.endWait(game, met ? 'condition' : 'timedOut');
    }
  }

  endWait(game: Game, reason: WaitEndReason) {
    const c = this.commitment;
    if (c?.kind !== 'wait' || !c.condition) return;
    delete this.commitment;
    game.recordEvent({ kind: 'waitEnded', playerId: this.id, reason, condition: c.condition }, [this.id]);
  }

  private waitConditionMet(game: Game, c: Commitment): boolean {
    const condition = c.condition!;
    const sees = (p: Player) => p.id !== this.id && canSeePlayer(this.position, p.position);
    switch (condition.kind) {
      case 'someone':
        return [...game.world.players.values()].some((p) => sees(p) && !condition.seen.includes(p.id));
      case 'free': {
        // Perceived only while in view: out of view, the wait holds until they are in view and free.
        const p = game.world.players.get(condition.playerId as GameId<'players'>);
        return !!p && sees(p) && !p.outCold && !game.world.activeConversation(p.id);
      }
      case 'berries':
        return berriesOf(game.world.things, condition.thingId) > 0;
      case 'wheat':
        return seesRipe(game.world.soil, this, 'wheat');
      case 'hungry':
        return !!this.hunger && storedLevel(this.hunger) >= 1;
      case 'lonely':
        return !!this.social && storedLevel(this.social) >= 1;
      case 'tired':
        return !!this.energy && storedLevel(this.energy) >= 1;
      case 'while':
        return false;
    }
  }

  // Eating (town-3xm.2): the meter rises by 100 over EAT_FILL_MS, the berries eaten coming off the
  // bush. It ends when the player is full or the bush is bare (which then regrows after REGROW_MS),
  // or when they walk. A conversation doesn't end it, nor it a conversation (town-eno.25).
  tickEating(game: Game, dt: number) {
    const hunger = this.hunger!;
    const { thingId } = this.eating!;
    if (this.pathfinding) {
      this.stopEating(game, 'moved');
      return;
    }
    if (thingId === undefined) {
      this.tickFood(game, dt, this.eating!);
      return;
    }
    const berries = berriesOf(game.world.things, thingId);
    const share = digests(this);
    const eaten = Math.min((dt * 100) / EAT_FILL_MS, (100 - hunger.value) / share, berries);
    hunger.value = Math.min(100, hunger.value + eaten * share);
    if (this.body) this.body = nourished(this.body, carriedBy(BERRIES)!);
    hunger.level = nextLevel(storedLevel(hunger), hunger.value);
    const left = berries - eaten;
    setBerries(game.world.things, thingId, left);
    if (hunger.value >= 100 - 1e-6) {
      hunger.value = 100;
      this.stopEating(game, 'full');
    } else if (left <= 1e-6) {
      this.stopEating(game, 'bare');
    }
  }

  // One of FOODS (foods.ts) is eaten whole or not at all: it is taken, and fills the meter, only at the end, so one cut
  // short is untouched.
  private tickFood(game: Game, dt: number, eating: Eating) {
    const { things } = game.worldMap;
    if (!foodNear(game.world, things, this, eating.food)) {
      this.stopEating(game, 'gone');
      return;
    }
    eating.breadLeft = (eating.breadLeft ?? 0) - dt;
    if (eating.breadLeft > 0) return;
    const from = eatOne(game.world, things, this, eating.food);
    if (from && from !== 'arms') this.logPickedUp(game, from, 1, true);
    takeMeal(this, eating.food ?? BREAD);
    this.stopEating(game, 'full');
  }

  stopEating(game: Game, reason: StopEatingReason) {
    const eating = putDownFood(this);
    if (eating) this.tellAte(game, eating, reason);
  }

  /** They are somewhere else now, not of their own doing: what they ate, worked at or talked with was where they were. */
  movedAside(game: Game, now: number, why: Moved) {
    this.stopEating(game, 'moved');
    this.stopWork(game, 'moved');
    if (this.human) game.recordEvent(why === 'treeGrew' ? { kind: why, playerId: this.id } : { kind: 'movedAside', playerId: this.id, why }, [this.id]);
    for (const conversation of [...game.world.conversations.values()]) {
      if (conversation.participants.has(this.id)) conversation.memberMoved(game, now, this);
    }
  }

  /** They are told how their eating ended. */
  tellAte(game: Game, { thingId, food = BREAD }: Eating, reason: StopEatingReason) {
    // Eaten, and not cut short: those they talk with may have shared it.
    if ((reason === 'full' && !isTreat(food)) || reason === 'bare') {
      mealAtTable(game, this);
      game.world.activeConversation(this.id)?.mealEaten(game, this.id);
    }
    if (thingId === undefined) {
      const { toldBy } = FOODS[food] ?? { toldBy: 'ateFood' };
      // Eaten, it leaves a feeling (town-eno.2); cut short, it is untouched and so are they.
      const told = { playerId: this.id, reason, ...(reason === 'full' ? this.mealDone(game, food) : { state: this.hungerWord }) };
      game.recordEvent(toldBy === 'ateFood' ? { kind: toldBy, food, ...told } : { kind: toldBy, ...told }, [this.id]);
      return;
    }
    game.recordEvent(
      {
        kind: 'stoppedEating',
        playerId: this.id,
        thingId,
        reason,
        hunger: this.hunger?.value ?? 0,
        // The band as it is now (needs.ts): a meal cut short at 55 leaves the player hungry.
        ...(this.hunger ? { state: HUNGER_WORDS[storedLevel(this.hunger)] } : {}),
      },
      [this.id],
    );
  }

  private get hungerWord() {
    return HUNGER_WORDS[this.hunger ? storedLevel(this.hunger) : 0];
  }

  /** They have had a food, by themselves or fed by someone (feeding.ts): what the event that tells of it says, and the town's own log. */
  mealDone(game: Game, food: string): { state: string } & ReturnType<Player['feelFood']> {
    const { feeling, toldBy } = FOODS[food] ?? { toldBy: 'ateFood' };
    if (this.human) {
      const who = { playerId: this.id, character: this.human, count: 1 };
      if (toldBy === 'ateCookedFish') game.log({ kind: 'fishEaten', ...who });
      else if (toldBy === 'ateFood') game.log({ kind: 'foodEaten', what: food, ...who });
    }
    return { state: this.hungerWord, ...(feeling ? this.feelFood(food, feeling) : {}) };
  }

  // Working the soil: tilling a tile (town-ryd.2), or planting or harvesting those within reach
  // (town-ryd.3); or milling (town-ryd.5) or baking (town-ryd.6). As eating, it ends when they walk,
  // and work from cell to cell when they are in a conversation too (works.ts, `walks`). And fishing (town-8lk.1) and cutting a tree (town-8lk.2).
  tickWork(game: Game, now: number, dt: number) {
    if (!workOf(this)) return;
    if (this.pathfinding && !this.pathfinding.atWork) {
      this.stopWork(game, 'moved');
    } else if (!workThroughTalk(this) && (game.world.activeConversation(this.id) || game.world.walkingConversation(this))) {
      this.stopWork(game, 'talking');
    } else if (this.tilling) {
      this.tickTilling(game, now, dt, this.tilling);
    } else if (this.farming) {
      this.tickField(game, now, dt, this.farming);
    } else if (this.crafting) {
      const over = this.tickCrafting(game, dt, this.crafting);
      if (over) this.stopWork(game, over);
    }
  }

  private tickCrafting(game: Game, dt: number, crafting: Crafting) {
    if (crafting.doing === 'fishing') return this.tickFishing(game, dt, crafting);
    if (crafting.doing === 'chopping') {
      const over = workChop(game.worldMap.things, game.world.things, this, crafting, dt);
      if (over === 'done') this.practise(game, 'chopping', CHOP_MS);
      if (over === 'done') this.useTool(game, 'felling');
      if (over === 'done') fellTree(game, game.worldMap.things.find((t) => t.id === crafting.thingId)!, crafting.done, this);
      return over;
    }
    if (crafting.doing === 'mining') return tickMining(game, this, dt, crafting);
    if (crafting.doing === 'building') return tickRaising(game, this, dt, crafting);
    if (crafting.doing === 'repairing') return tickRepairing(game, this, dt, crafting);
    if (crafting.doing === 'milling') {
      return workMill(game.worldMap.things, game.world.things, this, crafting, dt, ({ id }) => {
        this.practise(game, 'milling', this.carrying!.count * MILL_MS);
        usePlaced(game.world, id);
      });
    }
    return this.tickMaking(game, dt, crafting);
  }

  private tickMaking(game: Game, dt: number, making: Making) {
    const { things, putBy } = game.world;
    const { thingId: thing, done: before } = making;
    const what = madeBy(making);
    const recipe = RECIPES[what];
    // Out of a thing, whichever of what does for its goods was in there (recipes.ts).
    const goods = recipe && thing !== undefined && recipe.from === 'thing' ? Object.keys(recipe.takes).flatMap((kind) => doFor(recipe, kind)) : [];
    const were = goods.map((kind) => ({ kind, there: heldIn(things, thing!, kind) }));
    const over = workMake(game.worldMap.things, things, this, making, dt, (tool) => this.layBeside(game, tool), () => {
      this.practise(game, making.doing, recipe.ms);
      if (recipe.needs) this.useTool(game, recipe.needs);
    });
    const count = making.done - before;
    if (count > 0 && thing !== undefined) usePlaced(game.world, thing);
    if (count <= 0 || !this.human) return over;
    const who = { playerId: this.id, character: this.human };
    // Whose goods they were, for the town's own log (town-3fb.10).
    const of = were.flatMap(({ kind, there }) => {
      const used = there - heldIn(things, thing!, kind);
      return used ? [{ what: kind, from: noteTaken(putBy, thing!, kind, there, used, who.character) }] : [];
    });
    // Bread and cooked fish have kinds of their own in the log, from before the others.
    if (what === BREAD) game.log({ kind: 'loafBaked', ...who, oven: thing!, count, flour: of[0].from, water: of[1].from });
    else if (what === COOKED_FISH) game.log({ kind: 'fishCooked', ...who, pit: thing!, count });
    // `thing`: none, where it is made at none.
    else game.log({ kind: 'foodMade', ...who, what, thing: thing ?? '', count, of });
    return over;
  }

  /** Something that came of their work lies on the ground where they are, and is theirs. */
  layBeside(game: Game, goods: Carrying) {
    layDown(game.world, goods, this.position, this.inside, game.canLie(this), (count) => [{ ...(this.human ? { character: this.human } : {}), count }]);
  }

  /** A piece of work of theirs is finished, whoever it is for: it counts towards their trade, where there are trades, for the time it usually takes. */
  practise(game: Game, work: Work, ms: number) {
    if (this.human && byGoodDays(game.world.chapterNow)) practised((this.practice ??= newPractice(timeOfDay(game.world.clock).day)), work, ms);
  }

  /** Their trade as this day of the town begins for them, which they are told if it is another than before (practice.ts). */
  settleTrade(game: Game) {
    if (!this.practice || !byGoodDays(game.world.chapterNow)) return;
    const { trade: was } = this.practice;
    this.practice = nextMorning(this.practice, timeOfDay(game.world.clock).day);
    const { trade } = this.practice;
    if (trade !== was) game.recordEvent({ kind: 'practice', playerId: this.id, ...(trade ? { trade } : {}), ...(was ? { was } : {}) }, [this.id]);
  }

  /** They have used their tool for a job so many times more (belt.ts): it may be nearly worn out now, or break, which they are told. */
  useTool(game: Game, job: Job, times = 1) {
    const worn = wearTool(this, job, times);
    if (!worn) return;
    const { what, tool, scrap } = worn;
    if (scrap) this.layBeside(game, scrap);
    game.recordEvent(what === 'broke' ? { kind: 'toolBroke', playerId: this.id, tool, ...(scrap ? { scrap } : {}) } : { kind: 'toolWorn', playerId: this.id, tool }, [this.id]);
  }

  // Each fish is told as it is caught, and noted for the town's own log (town-8lk.1). There are no pieces to it that a rod
  // could make shorter, so with one, or as a fisher, more time passes for the fishing.
  private tickFishing(game: Game, dt: number, fishing: Fishing) {
    const before = fishing.done;
    const over = workFish(game.worldMap.things, this, fishing, dt * handSpeed(this, 'fishing', 'fishing'), (ms) => this.practise(game, 'fishing', ms));
    const caught = fishing.done - before;
    for (let left = caught - 1; left >= 0; left--) {
      game.recordEvent({ kind: 'caught', playerId: this.id, what: RAW_FISH, count: this.carrying!.count - left }, [this.id]);
    }
    if (caught) this.useTool(game, 'fishing', caught);
    if (caught && this.human) game.log({ kind: 'fishCaught', playerId: this.id, character: this.human, spot: fishing.thingId, count: caught });
    return over;
  }

  /**
   * Whether they are where they can work a cell from. If not they are walked there, and none of that is told; `noWay`:
   * they can't get there.
   */
  private standsAt(game: Game, now: number, cell: { x: number; y: number }): 'there' | 'walking' | 'noWay' {
    if (this.pathfinding) return 'walking';
    if (reaches(this.position, cell)) return 'there';
    const others = [...game.world.players.values()].filter((p) => p.id !== this.id).map((p) => p.position);
    // Beside it, or, where that would be a long way round, on it.
    const spot = [false, true].map((on) => approachCell(game.worldMap, this.position, [cell], others, false, on)).find((s) => s && reaches(s, cell));
    if (!spot) return 'noWay';
    movePlayer(game, now, this, { x: spot.x, y: spot.y }, false, undefined, true);
    return 'walking';
  }

  // A cell is soil, and its energy spent, only when it is done; then comes the next, if they set out to till several.
  private tickTilling(game: Game, now: number, dt: number, tilling: Tilling) {
    const { run } = tilling;
    for (let time = dt; ; ) {
      if (this.carrying) return this.stopWork(game, 'armsFull');
      const id = plotId(tilling.x, tilling.y);
      const at = run?.passed?.includes(id) ? 'noWay' : this.standsAt(game, now, tilling);
      if (at === 'walking') return;
      if (at === 'noWay') {
        this.passOver();
      } else {
        if (time < tilling.left) {
          tilling.left -= time;
          return;
        }
        time -= tilling.left;
        const made = this.tillCell(game, tilling);
        if (!run) return this.stopWork(game, made ? 'done' : 'spoiled');
        if (made) noteTilled(run, tilling);
      }
      const next = run && nextOfRun(this.groundToTill(game), this, run, tilling);
      if (!next) return this.stopWork(game, 'done');
      Object.assign(tilling, next, { left: workTime(TILL_MS, { ...tilling, speed: handSpeed(this, 'tilling', 'tilling') }) });
      this.turnTo(next);
      // To find no way takes a look over the whole map, and a box can have many such cells: one a tick.
      if (at === 'noWay') return;
      // At 0 they fall asleep on the next tick, as ever.
      if (this.energy && this.energy.value <= 0) return;
    }
  }

  // A field, cell after cell, walking to those out of reach (fieldWork.ts).
  private tickField(game: Game, now: number, dt: number, work: Farming) {
    const { soil, players } = game.world;
    const { ms, stops, done, tool } = FIELD_WORK[work.doing];
    const may = mayWork(game.world, this);
    for (let time = dt; ; ) {
      // On the way to a cell, unless there is nothing to do there any more.
      // No longer allowed to work it, they finish the cell they are at, and no other (town-g8u.20).
      const barred = barredAt(soil, work, may);
      if (barred && (!barred.cell || this.pathfinding || !reaches(this.position, barred.cell))) return this.stopWork(game, 'disallowed');
      const field = fieldOfWork(soil, this, work, may);
      const plot = barred?.cell ?? (field && nextCell(field, this, work, [...players.values()].filter((p) => p !== this)));
      const over = plot ? stops(this, work, soil, plot) : 'done';
      if (!plot || over) return this.stopWork(game, over ?? 'done');
      if (work.at?.x !== plot.x || work.at.y !== plot.y) {
        if (this.pathfinding) stopPlayer(this);
        work.at = { x: plot.x, y: plot.y };
        this.turnTo(plot);
      }
      const at = this.standsAt(game, now, plot);
      if (at === 'walking') return;
      if (at === 'noWay') {
        this.passOver();
        continue;
      }
      if (time < work.left) {
        work.left -= time;
        return;
      }
      time -= work.left;
      const { owner } = plot;
      const before = work.gained ?? 0;
      done(this, work, soil, plot, this.asOwner(game));
      game.happened(countWork(game.world, { worker: this.human, owner: owner?.character, doing: work.doing, crop: work.crop, count: work.doing === 'harvesting' ? work.gained! - before : 1 }));
      work.done += 1;
      this.practise(game, work.doing, ms);
      if (tool) this.useTool(game, tool);
      work.left = workTime(ms, { ...work, speed: handSpeed(this, work.doing, tool) });
    }
  }

  /** The cell they are at, or on the way to, is not to be done after all: they can't get there. */
  private passOver() {
    const { tilling, farming } = this;
    if (tilling?.run) noteNoWay(tilling.run, tilling);
    if (farming?.at) farming.passed = [...new Set([...(farming.passed ?? []), plotId(farming.at.x, farming.at.y)])];
  }

  /** Who they are, as it is kept with the soil. */
  private asOwner(game: Game) {
    return { character: this.human!, name: playerName(game.playerDescriptions, this.id) };
  }

  /** The cell is theirs, unless something came onto it since they began: a stack, or a new map. */
  private tillCell(game: Game, { x, y }: Tilling): boolean {
    if (tillProblem(this.groundToTill(game), this, { x, y })) return false;
    game.world.soil.set(plotId(x, y), plotOf(x, y, tilled(), this.asOwner(game)));
    if (this.energy) this.tellEnergy(game, spend(this.energy, TILL_ENERGY));
    this.practise(game, 'tilling', TILL_MS);
    this.useTool(game, 'tilling');
    return true;
  }

  private groundToTill(game: Game): GroundToTill {
    const { soil, stacks, players } = game.world;
    return { map: game.worldMap, soil, stacks, others: [...players.values()].filter((p) => p.id !== this.id) };
  }

  /** They face a cell; one they stand on, as before. */
  private turnTo({ x, y }: { x: number; y: number }) {
    this.facing = facingTo(this, { x, y }) ?? this.facing;
  }

  stopWork(game: Game, ended: FarmEndReason | CraftEndReason | BuildEndReason) {
    const worked = putDownWork(this, groundIn(game));
    if (worked) this.tellWorked(game, worked, ended);
  }

  /** They are told how their work ended, and what came of it. */
  tellWorked(game: Game, { tilling, farming, crafting, off }: Worked, ended: FarmEndReason | CraftEndReason | BuildEndReason) {
    if (off) this.logOffTheFire(game, off);
    if (crafting) {
      const reason = ended as CraftEndReason;
      if (crafting.doing === 'cooking' || crafting.doing === 'baking') {
        const { held = 0, lies = 0, kind: raw } = off ?? {};
        const { doing, makes: food, done: count } = crafting;
        const told = { playerId: this.id, count, reason, ...(food ? { food } : {}), ...(MATERIALS_GONE.has(reason) ? { book: recipeTold(madeBy(crafting), this) } : {}) };
        game.recordEvent(doing === 'baking' ? { kind: 'baked', ...told } : { kind: 'cooked', ...told, ...(held ? { held } : {}), ...(lies ? { lies } : {}), ...(raw === GUTTED_FISH ? { raw } : {}) }, [this.id]);
        return;
      }
      if (crafting.doing === 'building') {
        const { doing, what: thing, done: count } = crafting;
        const why = ended as BuildEndReason;
        game.recordEvent({ kind: 'worked', playerId: this.id, doing, thing, count, reason: why, text: buildOverText(thing, count, why, game.world.placed.get(crafting.thingId), this) }, [this.id]);
        return;
      }
      if (crafting.doing === 'repairing') {
        const { doing, what: thing, done: count, thingId } = crafting;
        const why = ended as BuildEndReason;
        game.recordEvent({ kind: 'worked', playerId: this.id, doing, thing, count, reason: why, text: thing === RUN_DOWN_HOUSE ? houseOverText(count, why, game.world.things) : repairOverText(thing, count, why, wearOf(game.world.things, thingId) > 0, this) }, [this.id]);
        return;
      }
      const thingId = 'thingId' in crafting ? crafting.thingId : undefined;
      const kind = game.worldMap.things.find((t) => t.id === thingId)?.kind;
      const book = isMaking(crafting) && MATERIALS_GONE.has(reason) ? ` ${recipeTold(madeBy(crafting), this)}` : '';
      const tellMade = (count: number, text: string) =>
        void game.recordEvent({ kind: 'worked', playerId: this.id, doing: crafting.doing, ...(kind ? { thing: kind } : {}), count, reason, text: `${text}${book}` }, [this.id]);
      if (crafting.doing === 'woodworking' || (crafting.doing === 'forging' && isFurniture(madeBy(crafting)))) return tellMade(crafting.done, furnitureMadeText(crafting.done, reason, madeBy(crafting)));
      if (crafting.doing === 'toolmaking' || crafting.doing === 'forging') {
        const [what, count] = [madeBy(crafting), crafting.done];
        return tellMade(count, isTool(what) ? toolmadeText(what, count, reason, { went: crafting.went, ...off }) : forgedText(count, reason, what));
      }
      if (crafting.doing === 'smelting') return tellMade(crafting.done, smeltedText(crafting.done, reason, madeBy(crafting)));
      if (crafting.doing === 'sawing') return tellMade(crafting.done, sawnText(crafting.done, reason, { ...off }));
      if (crafting.doing === 'gutting') return tellMade(crafting.done, guttedText(crafting.done, reason, off));
      if (crafting.doing === 'mining') {
        const { ore = '', gives = 0 } = ROCKS[kind ?? ''] ?? {};
        const count = crafting.done * gives;
        return tellMade(count, minedText(kind ?? 'rock', crafting.done, { kind: ore, count }, reason));
      }
      // A stint with nothing caught is a cast of the rod all the same.
      if (crafting.doing === 'fishing' && !crafting.done) this.useTool(game, 'fishing');
      const count = crafting.doing === 'milling' ? (this.carrying?.count ?? 0) : crafting.done;
      game.recordEvent({ kind: CRAFTED[crafting.doing], playerId: this.id, count, reason }, [this.id]);
      return;
    }
    const reason = ended as FarmEndReason;
    if (tilling) {
      const { x, y, run } = tilling;
      // Of a run begun before its cells were noted, not all are known: then none is told.
      const noted = run ? parseShape(run.tilled ?? '')! : reason === 'done' ? [[x, y]] : [];
      const cells = !run || noted.length === run.done ? noted : [];
      // What of a box they came to the end of was not to be tilled after all.
      const passed = run?.box && reason === 'done' ? passedAtLast(this.groundToTill(game), this, (id) => playerName(game.playerDescriptions, id), cellsOfBox(run.box)) : [];
      const told = { ...(run ? { tiles: run.done, asked: run.count } : {}), ...(cells.length ? { where: whereText(cells) } : {}), ...(passed.length ? { passed } : {}) };
      game.recordEvent({ kind: 'tilled', playerId: this.id, x, y, reason, ...told }, [this.id]);
    } else if (farming) {
      const { crop, done: tiles, bucket } = farming;
      if (farming.doing === 'watering') {
        const waiting = fieldOfWork(game.world.soil, this, farming)?.plots.filter((p) => waits(p.cell)).length ?? 0;
        game.recordEvent({ kind: 'watered', playerId: this.id, tiles, waiting, reason, ...(bucket ? { spilt: true } : {}) }, [this.id]);
        return;
      }
      const { owner } = (farming.at && game.world.soil.get(plotId(farming.at.x, farming.at.y))) ?? {};
      const whose = owner && owner.character !== this.human ? { owner: owner.name } : {};
      game.recordEvent(
        farming.doing === 'planting'
          ? { kind: 'planted', playerId: this.id, crop: crop!, tiles, reason, ...whose }
          : { kind: 'harvested', playerId: this.id, crop: crop!, tiles, gained: farming.gained ?? 0, reason, ...whose },
        [this.id],
      );
    }
  }

  // What they carry goes on the ground where they are, without their choosing (town-ryd.1, stacks.ts).
  dropCarried(game: Game): Carrying | undefined {
    // Leaving as they cook, gut fish, saw or make a tool: what is on the fire, or the bench, is taken off it first (recipes.ts).
    if (isMaking(this.crafting) && this.crafting.raw) {
      const { off } = putDownWork(this, groundIn(game)) ?? {};
      if (off) this.logOffTheFire(game, off);
    }
    const { stacks } = game.world;
    const before = lying(stacks.values(), this.carrying?.kind ?? '');
    const dropped = dropAll(stacks, this, game.canLie(this));
    if (dropped) this.logPutDown(game, before, dropped, true);
    return dropped;
  }

  // Raw fish that lies on the ground now is theirs, as what they drop is.
  logOffTheFire(game: Game, { kind, lies, before }: OffTheFire) {
    if (lies) this.logPutDown(game, before, { kind, count: lies }, true);
  }

  // For the town's own log (town-3fb.10), told to nobody: what they laid on the ground, which is theirs
  // from now on when another takes it; and what they took from there, and whose it was.
  logPutDown(game: Game, before: Map<string, number>, { kind: what, count }: Carrying, unasked = false) {
    if (!this.human || spills(what)) return;
    noteLaid(game.world.putBy, before, game.world.stacks.values(), what, [{ character: this.human, count }]);
    game.log({ kind: 'putDown', playerId: this.id, character: this.human, what, count, ...(unasked ? { unasked } : {}) });
  }

  logPickedUp(game: Game, stack: { id: string; kind: string; count: number }, count: number, eaten = false) {
    if (!this.human) return;
    const from = noteTaken(game.world.putBy, stack.id, stack.kind, stack.count, count, this.human);
    game.log({ kind: 'pickedUp', playerId: this.id, character: this.human, what: stack.kind, count, from, ...(eaten ? { eaten } : {}) });
  }

  // What they carry ages where they are (town-ryd.6); when it has spoiled it is gone, and they are told.
  tickCarried(game: Game, dt: number) {
    if (!this.carrying) return;
    const { kind } = this.carrying;
    const older = aged(this.carrying, dt, !!this.inside);
    if (older) {
      this.carrying = older;
      return;
    }
    delete this.carrying;
    game.recordEvent({ kind: 'spoiled', playerId: this.id, what: kind }, [this.id]);
  }

  // Next to a store of theirs, they see what has spoiled in it since they were last there (town-3fb.4).
  noticeStores(game: Game) {
    if (!this.human || this.outCold || ![...game.world.stores.values()].some((s) => s.spoiled && s.character === this.human)) return;
    for (const store of storesInReach(game.worldMap.things, game.world.placed, this)) {
      for (const { kind, count } of takeSpoiled(game.world.stores, store, this.human)) {
        game.recordEvent({ kind: 'storeSpoiled', playerId: this.id, store: storeKind(store), what: kind, count }, [this.id]);
      }
    }
  }

  // So too of what they have on a counter (town-beo.21).
  noticeCounters(game: Game) {
    const { counters } = game.world;
    if (!this.human || this.outCold || ![...counters.values()].some((s) => s.spoiled && s.who.character === this.human)) return;
    for (const { id, kind: store } of countersInReach(game.worldMap.things, this)) {
      for (const { kind, count } of takeSpoiledOn(counters, id, this.human)) game.recordEvent({ kind: 'storeSpoiled', playerId: this.id, store, what: kind, count }, [this.id]);
    }
  }

  // Next to the board, they see what has spoiled of what the town kept for them (town-g8u.3).
  noticeKept(game: Game) {
    const { kept } = game.world;
    if (!this.human || !this.knowsDebts || this.outCold || !kept.get(this.human)?.spoiled || !atBoard(game.worldMap.things, this)) return;
    for (const { kind, count } of takeKeptSpoiled(kept, this.human)) {
      game.recordEvent({ kind: 'keptSpoiled', playerId: this.id, what: kind, count }, [this.id]);
    }
  }

  // With ground in view on which crops of theirs withered, they are told so (withered.ts): once no more of what they see is
  // about to, for a field was watered cell by cell and withers so, and it is one line.
  noticeWithered(game: Game) {
    const { kept } = game.world;
    if (!this.human || !this.knowsTakings || this.outCold) return;
    const news = kept.get(this.human)?.news ?? [];
    const withered = witheredAmong(news);
    if (!withered || !seesSoil(this, witheredCells(withered))) return;
    if (fieldsInView(game.world.soil, this).some((f) => isOwn(f, this) && f.plots.some(({ cell }) => withersSoon(cell)))) return;
    changeKept(kept, this.human, { news: news.filter((n) => n !== withered) });
    sayNews(game, this, withered);
  }

  // Their CLI is told of debts from now on, and, with `takings`, of what became of what is theirs; and they are told what waited
  // for that (town-g8u.3); what was unpaid at a chapter's end as `tellUnpaid` is called, once.
  learnDebts(game: Game, takings = false, withCoins = true) {
    this.knowsDebts = true;
    if (takings) this.knowsTakings = true;
    const news = takeNews(game, this);
    for (const told of news) if (told.news !== 'unpaid') sayNews(game, this, told, withCoins);
    let unpaid = news.filter((n) => n.news === 'unpaid');
    return {
      tellUnpaid: () => {
        for (const told of unpaid) sayNews(game, this, told);
        unpaid = [];
      },
    };
  }

  get fainted() {
    return isFainted(this.hunger);
  }

  tickPathfinding(game: Game, now: number) {
    // There's nothing to do if we're not moving.
    const { pathfinding, position } = this;
    if (!pathfinding) {
      return;
    }

    // Stop pathfinding if we've reached our destination. Getting up from a chair can put a player on it
    // before a route is planned; a route from there would have no length, which stops the engine.
    if (pointsEqual(pathfinding.destination, position)) {
      stopPlayer(this);
      this.walkEnded(
        game,
        { kind: 'arrived', position, destination: pathfinding.destination },
        pathfinding,
      );
      return;
    }

    // A walk lasts as long as it takes, but is given up after a while without getting nearer,
    // e.g. other players in the way (town-5gf).
    const patience = PATHFINDING_NO_PROGRESS_TIMEOUT + ((pathfinding.wayRound ?? 0) / (movementSpeed * paceOf(this))) * 1000;
    if ((pathfinding.lastProgress ?? pathfinding.started) + patience < now) {
      console.warn(`Giving up pathfinding for ${this.id}: no progress`);
      if (pathfinding.meeting) {
        // Walking over looks for a way again; nothing to keep for the player.
        stopPlayer(this);
      } else {
        this.endShort(game, now, pathfinding);
      }
      return;
    }

    // At the end of a route that stops short (other players were in the way when it was
    // planned): look for a way again shortly.
    if (pathfinding.state.kind === 'moving') {
      const [x, y, , , t] = pathfinding.state.path[pathfinding.state.path.length - 1];
      if (t < now && pointsEqual(position, { x, y })) {
        this.lookAgain(now);
      }
    }

    // Transition from "waiting" to "needsPath" if we're past the deadline.
    if (pathfinding.state.kind === 'waiting' && pathfinding.state.until < now) {
      pathfinding.state = { kind: 'needsPath' };
    }

    // Perform pathfinding if needed.
    if (pathfinding.state.kind === 'needsPath' && game.numPathfinds < MAX_PATHFINDS_PER_STEP) {
      game.numPathfinds++;
      if (game.numPathfinds === MAX_PATHFINDS_PER_STEP) {
        console.warn(`Reached max pathfinds for this step`);
      }
      const route = routeRound(game, now, this);
      const { next, ahead } = passWalkers(game, now, this, route);
      // Being held up by others is no lack of progress as long as they get on.
      const theirs = ahead.map((other) => other.pathfinding?.lastProgress ?? 0);
      pathfinding.lastProgress = Math.max(pathfinding.lastProgress ?? pathfinding.started, ...theirs);
      if (next) {
        if (next === 'wait') this.lookAgain(now);
        else this.follow(game, now, next);
        return;
      }
      // Somewhere the player could walk to but for other players in the way: keep the destination,
      // go as near as possible and look again (town-5gf); so too when whoever is on it is walking, as
      // they move on, or get there first (town-beo). Otherwise (somewhere that can't be reached, or
      // that someone stands on) settle for the nearest point.
      const cutOff =
        (route === null || !!route.newDestination) &&
        stepsIgnoringPlayers(game, position, pathfinding.destination) !== null;
      const taken = standsOn(game, pathfinding.destination, this);
      const waitForWay = cutOff && !taken;
      if (route === null && waitForWay) {
        this.lookAgain(now);
      } else if (route === null && cutOff && !pathfinding.meeting) {
        // As near as they can get to a spot that only whoever stands on it keeps them off (town-hda).
        this.endShort(game, now, pathfinding);
      } else if (route === null) {
        console.log(`Failed to route to ${JSON.stringify(pathfinding.destination)}`);
        stopPlayer(this);
        this.walkEnded(
          game,
          { kind: 'stopped', position, destination: pathfinding.destination, reason: 'unreachable' },
          pathfinding,
        );
      } else {
        if (route.newDestination && !waitForWay) {
          console.warn(
            `Updating destination from ${JSON.stringify(
              pathfinding.destination,
            )} to ${JSON.stringify(route.newDestination)}`,
          );
          pathfinding.destination = route.newDestination;
        }
        this.follow(game, now, route);
      }
    }
  }

  // Stands still on a walk, and looks for a way again shortly.
  private lookAgain(now: number) {
    this.pathfinding!.state = { kind: 'waiting', until: now + Math.random() * PATHFINDING_BACKOFF };
  }

  // Sets out on a route, to the destination or short of it. One that is longer than what was left at best is
  // a way round, or out of someone's way: it takes its time, and the walk is not given up for that.
  private follow(game: Game, now: number, { path, length }: Route) {
    const pathfinding = this.pathfinding!;
    const [x, y] = path[path.length - 1];
    const beyond = pointsEqual({ x, y }, pathfinding.destination) ? 0 : stepsIgnoringPlayers(game, { x, y }, pathfinding.destination) ?? 0;
    pathfinding.state = { kind: 'moving', path, ...(beyond ? { beyond } : {}) };
    const more = length + beyond - (pathfinding.left ?? Infinity);
    if (more > (pathfinding.wayRound ?? 0)) pathfinding.wayRound = more;
  }

  // Notes how far a walk has come: nearer to its destination than ever, or not (town-beo).
  private noteProgress(now: number) {
    const { pathfinding } = this;
    if (pathfinding?.state.kind !== 'moving') return;
    const { path, beyond = 0 } = pathfinding.state;
    const left = beyond + (Math.max(0, path[path.length - 1][4] - now) / 1000) * movementSpeed * paceOf(this);
    // A route planned again from the same spot is not nearer by a rounding error.
    if (left > (pathfinding.left ?? Infinity) - EPSILON) return;
    pathfinding.left = left;
    pathfinding.lastProgress = now;
    delete pathfinding.wayRound;
  }

  // Ends a walk the player asked for where they are, other players being in the way. Within half a
  // cell of the spot they are on it, as every position they are told says (town-hda).
  endShort(game: Game, now: number, walk: { destination: Point; atWork?: boolean }) {
    const { position } = this;
    const { destination } = walk;
    if (pointsEqual({ x: Math.round(position.x), y: Math.round(position.y) }, destination)) {
      stopPlayer(this);
      this.walkEnded(game, { kind: 'arrived', position, destination }, walk);
    } else {
      giveUpWalk(this, now, 'blocked');
      this.walkEnded(game, { kind: 'stopped', position, destination, reason: 'blocked' }, walk);
    }
  }

  // The player is told when a walk they asked for arrives or stops short: not a walk the engine
  // does for them to meet a conversation partner (`meeting`, town-6wn) or to work a cell (`atWork`), nor their own `stop`.
  walkEnded(
    game: Game,
    end:
      | { kind: 'arrived'; position: Point; destination: Point }
      | { kind: 'stopped'; position: Point; destination: Point; reason: 'blocked' | 'unreachable' },
    { meeting, atWork }: { meeting?: string; atWork?: boolean } = {},
  ) {
    if (atWork) {
      this.walkedAtWork();
    } else if (!meeting) {
      const front = end.kind === 'arrived' ? inFrontOf(game.worldMap, end.destination) : undefined;
      game.recordEvent({ ...end, playerId: this.id, ...(front ? { front } : {}) }, [this.id]);
      // Someone who was walked to where they were last seen (town-9uw), and is not in view from there.
      const sought = this.commitment?.kind === 'walk' && end.kind === 'arrived' ? this.commitment.seeking : undefined;
      const them = sought && game.world.players.get(parseGameId('players', sought));
      if (sought && !(them && inSight(this, them))) game.recordEvent({ kind: 'notThere', playerId: this.id, other: sought }, [this.id]);
      if (this.commitment?.kind === 'walk') delete this.commitment;
    }
  }

  // A walk to the next cell of their work is over; if they can't work it from here, it is passed over.
  private walkedAtWork() {
    delete this.lastStop;
    const at = this.tilling ?? this.farming?.at;
    if (at && !reaches(this.position, at)) this.passOver();
  }

  tickPosition(game: Game, now: number) {
    // There's nothing to do if we're not moving.
    if (!this.pathfinding || this.pathfinding.state.kind !== 'moving') {
      this.speed = 0;
      return;
    }

    // Compute a candidate new position and check if it collides
    // with anything.
    const candidate = pathPosition(this.pathfinding.state.path as any, now);
    if (!candidate) {
      console.warn(`Path out of range of ${now} for ${this.id}`);
      return;
    }
    const { position, facing, velocity } = candidate;
    const collisionReason = blockedOnWalk(game, position, this);
    if (collisionReason !== null) {
      console.warn(`Stopping path for ${this.id}, looking again shortly: ${collisionReason}`);
      this.lookAgain(now);
      return;
    }
    // Update the player's location.
    this.noteProgress(now);
    this.position = position;
    this.facing = facing;
    this.speed = velocity;
  }

  static join(
    game: Game,
    now: number,
    name: string,
    character: string,
    description: string,
    tokenIdentifier?: string,
    hunger?: Hunger,
    social?: Social,
    energy?: Energy,
    // Their CLI knows about rest (town-4rn.2): they have energy, as saved or, new to it, that of
    // the time of day.
    rests?: boolean,
    mood?: SavedMood,
    // Their CLI knows about mood (town-eno.1): they have one, as saved or, new to it, neutral.
    moods?: boolean,
    coins?: number,
    // The chapter they left in, and whether they are new, or their CLI is told of none (town-3fb.1).
    was: { chapter?: StoredMark; isNew?: boolean; unaware?: boolean } = {},
    // Their CLI is told of debts (epic town-g8u).
    deals?: boolean,
    // Their CLI knows of health (town-0jt.1): they have a body, as saved or, new to it, with nothing the matter.
    body?: Body,
    // The books they have bought (town-0jt.2).
    books?: string[],
    // The tools on their belt as they left (town-p59.6).
    belt?: Carrying[],
    // Their CLI is told of what became of what is theirs.
    takings?: boolean,
    // The good time they left with, of a chapter that is won by good days.
    goodTime?: number,
    // Their trade as they left, and the work it comes of, likewise.
    practice?: Practice,
    // How warm they were as they left, if a hard winter was on.
    warmth?: Meter,
  ) {
    // With what was paid to them while they were away (town-g8u.3), in the chapter they left in or since (town-r1r.4).
    const waiting = tokenIdentifier === undefined ? undefined : game.world.kept.get(tokenIdentifier)?.coins;
    const alike = !!waiting && waiting.chapter === (was.chapter?.id ?? chapterId(NO_CHAPTER));
    if (alike) coins = (coins ?? 0) + waiting.count;
    const since = waiting && !alike && waiting.chapter === chapterId(game.world.chapterNow) ? waiting.count : 0;
    const held = coinsAway(game.world.chapterNow, { coins, chapter: was.chapter }) + since;
    const goodNow = goodTimeAway(game.world.chapterNow, { goodTime, chapter: was.chapter });
    const practiceNow = practiceAway(game.world.chapterNow, { practice, chapter: was.chapter }) ?? (byGoodDays(game.world.chapterNow) ? newPractice(timeOfDay(game.world.clock).day) : undefined);
    const fresh = newcomerStats(game.world.clock);
    // Everyone comes into a chapter well nourished, whatever they went without in the one before.
    if (body && !wasIn(game.world.chapterNow, was)) body = wellNourished(body);
    if (rests) energy ??= fresh.energy;
    if (moods) mood ??= fresh.mood;
    if (tokenIdentifier) {
      let numHumans = 0;
      for (const player of game.world.players.values()) {
        if (player.human) {
          numHumans++;
        }
        if (player.human === tokenIdentifier) {
          throw new Error(`You are already in this game!`);
        }
      }
      if (numHumans >= MAX_HUMAN_PLAYERS) {
        throw new Error(`Only ${MAX_HUMAN_PLAYERS} human players allowed at once.`);
      }
    }
    const position = arrivalSpot(game, now);
    if (!position) {
      throw new Error(`Failed to find a free position!`);
    }
    const facingOptions = [
      { dx: 1, dy: 0 },
      { dx: -1, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: 0, dy: -1 },
    ];
    const facing = facingOptions[Math.floor(Math.random() * facingOptions.length)];
    if (!characters.find((c) => c.name === character)) {
      throw new Error(`Invalid character: ${character}`);
    }
    const playerId = game.allocId('players');
    game.world.players.set(
      playerId,
      new Player({
        id: playerId,
        human: tokenIdentifier,
        // A CLI player comes back with the meter as they left it; a new one starts full.
        ...(tokenIdentifier
          ? { hunger: hunger ?? fresh.hunger, social: social ?? fresh.social, ...(energy ? { energy } : {}), ...(mood ? { mood } : {}), ...(body ? { body } : {}), ...(warmth && isCold(game.world.winter) && was.chapter?.id === chapterId(game.world.chapterNow) ? { warmth } : {}), coins: held, ...(goodNow === undefined ? {} : { goodTime: goodNow }), ...(practiceNow ? { practice: practiceNow } : {}), ...(books ? { books } : {}), ...(belt?.length ? { belt } : {}) }
          : {}),
        lastInput: now,
        position,
        facing,
        speed: 0,
      }),
    );
    game.playerDescriptions.set(
      playerId,
      new PlayerDescription({
        playerId,
        character,
        description,
        name,
      }),
    );
    game.descriptionsModified = true;
    if (tokenIdentifier) {
      const { chapterNow, clock, kept } = game.world;
      changeKept(kept, tokenIdentifier, { coins: undefined });
      notePurse(game.world, tokenIdentifier);
      // Of their debts what happened first, then the chapter's end, what was unpaid then, and the chapter running.
      const player = game.world.players.get(playerId)!;
      // Coins of a chapter that is over are not among those they hold now.
      const ofNow = !waiting || (chapterNow.state !== 'none' && chapterNow.id === waiting.chapter);
      const learned = deals ? player.learnDebts(game, takings, ofNow) : undefined;
      for (const told of chapterNews(chapterNow, clock, { mark: loadMark(was.chapter), coins: coins ?? 0, goodTime, isNew: was.isNew, unaware: was.unaware })) {
        if (told.what === 'running') learned?.tellUnpaid();
        tellChapter(game, playerId, told);
      }
      learned?.tellUnpaid();
      // The mornings since they left were none of theirs, however many: this is the one after.
      player.settleTrade(game);
    }
    return playerId;
  }

  /** `gone`: they died in a hard winter, and can't come back in this chapter. */
  leave(game: Game, now: number, gone?: { day: number; of: Cause }) {
    game.happened(tradesLeft(townOf(game, now), this.id));
    this.dropCarried(game);
    this.standUp(game, 'gone');
    // End our conversation and every pending invite to or from us if we're leaving the game.
    for (const conversation of [...game.world.conversations.values()]) {
      if (conversation.participants.has(this.id)) {
        conversation.remove(game, now, this);
      }
      conversation.arrivalGone(game, now, this.id, 'removed');
    }
    this.logUnwell(game);
    const chapter = markOf(game.world.chapterNow);
    // Who died in the step they leave in: their needs and mood as they were before it are not theirs any more.
    const { hunger, social, energy, body, mood } = this;
    const renewed = game.died.has(this.id) ? { needs: { ...(hunger ? { hunger } : {}), ...(social ? { social } : {}), ...(energy ? { energy } : {}), ...(body ? { body } : {}), ...(mood ? { mood } : {}) } } : {};
    if (this.human) game.keptCoins.push({ character: this.human, coins: this.coins ?? 0, ...(this.goodTime === undefined ? {} : { goodTime: this.goodTime }), ...(this.practice ? { practice: this.practice } : {}), ...(this.books ? { books: this.books } : {}), ...(this.belt?.length ? { belt: this.belt } : {}), ...(chapter ? { chapter } : {}), ...renewed, ...(gone ? { gone: { ...gone, chapter: chapterId(game.world.chapterNow) } } : {}) });
    if (this.human) notePurse(game.world, this.human, this.coins ?? 0);
    game.world.players.delete(this.id);
  }

  serialize(): SerializedPlayer {
    const { id, human, pathfinding, lastStop, activity, hunger, social, eating, lastInput, position, facing, speed } =
      this;
    const { commitment, energy, sleep, mood } = this;
    return {
      id,
      human,
      pathfinding,
      ...(lastStop ? { lastStop } : {}),
      activity,
      ...(hunger ? { hunger } : {}),
      ...(social ? { social } : {}),
      ...(energy ? { energy } : {}),
      ...(sleep ? { sleep } : {}),
      ...(this.body ? { body: this.body } : {}),
      ...(this.collapsed ? { collapsed: this.collapsed } : {}),
      ...(this.lifting ? { lifting: this.lifting } : {}),
      ...(this.liftedBy ? { liftedBy: this.liftedBy } : {}),
      ...(this.unwellFor ? { unwellFor: this.unwellFor } : {}),
      ...(this.warmth ? { warmth: this.warmth } : {}),
      ...(this.seat ? { seat: this.seat } : {}),
      ...(this.mealAt ? { mealAt: this.mealAt } : {}),
      ...(mood ? { mood } : {}),
      ...(this.inside ? { inside: this.inside } : {}),
      ...(commitment ? { commitment } : {}),
      ...(eating ? { eating } : {}),
      ...(this.carrying ? { carrying: this.carrying } : {}),
      ...(this.belt?.length ? { belt: this.belt } : {}),
      ...(this.coins !== undefined ? { coins: this.coins } : {}),
      ...(this.goodTime !== undefined ? { goodTime: this.goodTime } : {}),
      ...(this.practice ? { practice: this.practice } : {}),
      ...(this.books ? { books: this.books } : {}),
      ...(this.knowsDebts ? { knowsDebts: true } : {}),
      ...(this.knowsTakings ? { knowsTakings: true } : {}),
      ...(this.lately?.length ? { lately: this.lately } : {}),
      ...(this.tilling ? { tilling: this.tilling } : {}),
      ...(this.farming ? { farming: this.farming } : {}),
      ...(this.crafting ? { crafting: this.crafting } : {}),
      lastInput,
      position,
      facing,
      speed,
    };
  }
}

/** The work that someone too weak can't do (body.ts). */
const HEAVY_WORK: ReadonlySet<string> = new Set(['chopping', 'mining', 'building']);

const groundIn = ({ world, canLie }: Game): Ground => ({ stacks: world.stacks, canLie });

// Whose arms a host fills (`placeStack`): CLI players only, and not while out cold.
function carrier(game: Game, id: string): Player {
  const player = game.world.players.get(parseGameId('players', id));
  if (!player?.human) {
    throw new Error(`No CLI player ${id}`);
  }
  if (player.helpless) {
    throw new Error(`Can't carry while ${player.helpless}`);
  }
  return player;
}

/** Onto a chair at the table within reach: the one chosen, or the nearest free one when someone has just taken it. */
function sitDown(game: Game, player: Player, thingId: string, chosen: number) {
  if (player.helpless) {
    throw new Error(`Can't sit down while ${player.helpless}`);
  }
  if (player.seat?.thingId === thingId) return;
  if (game.world.walkingConversation(player)?.state()?.state === 'accepted') {
    throw new Error(`Can't sit down while walking over to a conversation partner`);
  }
  const table = seatingWithinReach(game.worldMap.things.filter((t) => t.id === thingId), player);
  if (!table) {
    throw new Error(`No table within reach: ${thingId}`);
  }
  const sitters = sittersAt(game.world.players.values(), table);
  const chair = chairAt(table, chosen) && !sitters[chosen] ? chosen : freeChair(table, sitters, player.position);
  if (chair === undefined) {
    throw new Error(`All chairs are taken: ${table.id}`);
  }
  stopPlayer(player);
  player.stopWork(game, 'stopped');
  if (player.commitment?.kind === 'walk') delete player.commitment;
  // From one seat to another: off the first, as whenever they get up.
  player.standUp(game);
  const { position, facing } = chairAt(table, chair)!;
  const beside = cellsAround(position).find((cell) => blockedWithPositions(cell, [], game.worldMap) === null);
  player.seat = { thingId: table.id, kind: table.kind, chair, beside: beside ?? { ...player.position }, ...(SEATING_KINDS[table.kind].gathers ? { table: table.cells } : {}) };
  player.position = position;
  player.facing = facing;
}

/** The player an input names, on a chair unless it doesn't matter. */
function seated(game: Game, id: string, must = true): Player {
  const player = game.world.players.get(parseGameId('players', id));
  if (!player || player.helpless || (must && !player.seat)) throw new Error(`${id} can't play draughts now`);
  return player;
}

/**
 * Someone goes from one area to another: through a door, or by the stairs. They arrive where it leads, or on the free cell nearest
 * that; a walk, a meal, work and a wait end, and so does every conversation and invite they are in (the others are told they
 * left). Those who saw them go, and those who see them arrive, are told (`door`).
 */
function goThrough(game: Game, now: number, id: string, kind: typeof DOOR | typeof STAIRS) {
  const player = game.world.players.get(parseGameId('players', id));
  if (!player) {
    throw new Error(`Invalid player ID ${id}`);
  }
  const [called, any] = kind === DOOR ? ['a door', 'door'] : ['the stairs', 'stairs'];
  if (player.helpless) {
    throw new Error(`Can't use ${called} while ${player.helpless}`);
  }
  const through = thingWithinReach(game.worldMap.things, kind, player);
  if (!through?.to) {
    throw new Error(`No ${any} within reach`);
  }
  const others = [...game.world.players.values()].filter((p) => p.id !== player.id);
  const [tx, ty] = through.to;
  const isFree = (cell: Point) => blockedWithPositions(cell, others.map((p) => p.position), game.worldMap) === null;
  // By the stairs one comes out wherever there is room on that floor.
  const near = kind === STAIRS && nearestWalkable(game.worldMap, { x: tx, y: ty }, others.map((p) => p.position), through.leads);
  const to = near
    ? (isFree(near) ? near : undefined)
    : [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]].map(([dx, dy]) => ({ x: tx + dx, y: ty + dy })).find(isFree) ??
      // Into a room there is always a way: those in its doorway are walked through.
      (through.leads !== undefined ? { x: tx, y: ty } : undefined);
  if (!to) {
    throw new Error(kind === DOOR ? `The doorway is crowded` : `The other floor is crowded`);
  }
  player.standUp(game);
  const way = kind === STAIRS ? (isUpstairs(through.leads) ? 'up' : 'down') : through.area ? 'out' : 'in';
  const areaId = buildingOf(through.area ?? through.leads);
  const place = game.worldMap.areas.find((a) => a.id === areaId)?.name ?? 'the building';
  const tell = (seen: 'leaving' | 'arriving') => {
    for (const viewer of others) {
      if (!viewer.human || viewer.outCold || !sameArea(viewer, player) || !canSeePlayer(viewer.position, player.position)) continue;
      game.recordEvent(
        {
          kind: 'door',
          viewer: viewer.id,
          other: player.id,
          way,
          seen,
          place,
          ...seenFrom(viewer.position, player.position),
        },
        [viewer.id],
      );
    }
  };
  stopPlayer(player);
  player.stopEating(game, 'moved');
  player.stopWork(game, 'moved');
  delete player.commitment;
  for (const conversation of [...game.world.conversations.values()]) {
    if (conversation.participants.has(player.id)) {
      conversation.memberGone(game, now, player, 'left');
    }
    conversation.arrivalGone(game, now, player.id, 'withdrawn');
  }
  tell('leaving');
  player.position = to;
  player.facing = way === 'in' || way === 'up' ? { dx: 0, dy: -1 } : { dx: 0, dy: 1 };
  if (through.leads) player.inside = through.leads;
  else delete player.inside;
  if (player.lifting) {
    game.world.players.get(parseGameId('players', player.lifting))?.endTalks(game, now);
    settleLifting(game);
  }
  tell('arriving');
}

export const playerInputs = {
  join: inputHandler({
    args: {
      name: v.string(),
      character: v.string(),
      description: v.string(),
      tokenIdentifier: v.optional(v.string()),
      // A CLI player's meter as saved when they last left (town-3xm.1).
      hunger: v.optional(hungerValidator),
      // And their social need (town-a4x.1).
      social: v.optional(socialValidator),
      // And their energy (town-4rn.2), when saved; `rests`: their CLI knows about rest, so without
      // a saved meter they get the energy of the time of day.
      energy: v.optional(energyValidator),
      rests: v.optional(v.boolean()),
      // And their mood (town-eno.1), likewise; `moods`: their CLI knows about it.
      mood: v.optional(moodValidator),
      moods: v.optional(v.boolean()),
      // And their coins (town-3fb.2), whatever their CLI knows.
      coins: v.optional(v.number()),
      goodTime: v.optional(v.number()),
      practice: v.optional(practiceValidator),
      // The chapter they left in; whether this is their first visit, and whether the CLI they come
      // in with is told nothing of chapters (town-3fb.1).
      chapter: v.optional(chapterMarkValidator),
      isNew: v.optional(v.boolean()),
      unaware: v.optional(v.boolean()),
      // Whether it is told of debts (epic town-g8u).
      deals: v.optional(v.boolean()),
      // And of what became of what is theirs.
      takings: v.optional(v.boolean()),
      // And their body, when their CLI knows of health: as saved, or with nothing the matter. `health`: from the release before.
      body: v.optional(bodyValidator),
      health: v.optional(meterValidator),
      // And how warm they are (cold.ts).
      warmth: v.optional(meterValidator),
      // And the books they have bought (town-0jt.2), whatever their CLI knows.
      books: v.optional(v.array(v.string())),
      // And the tools on their belt (town-p59.6), likewise.
      belt: v.optional(v.array(carryingValidator)),
    },
    handler: (game, now, args) => {
      Player.join(
        game,
        now,
        args.name,
        args.character,
        args.description,
        args.tokenIdentifier,
        args.hunger,
        args.social,
        args.energy,
        args.rests,
        args.mood,
        args.moods,
        args.coins,
        { chapter: args.chapter, isNew: args.isNew, unaware: args.unaware },
        args.deals,
        bodyOf(args),
        args.books,
        args.belt,
        args.takings,
        args.goodTime,
        args.practice,
        args.warmth,
      );
      return null;
    },
  }),
  leave: inputHandler({
    args: { playerId },
    handler: (game, now, args) => {
      const playerId = parseGameId('players', args.playerId);
      const player = game.world.players.get(playerId);
      if (!player) {
        throw new Error(`Invalid player ID ${playerId}`);
      }
      player.leave(game, now);
      return null;
    },
  }),
  // A player in the town whose CLI turns out to know about chapters (contract 0.4.10) is told of the one
  // running (town-3fb.1).
  tellChapter: inputHandler({
    args: { playerId, beganAway: v.optional(v.boolean()) },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (player?.human) for (const told of chapterNewsOnKnowing(game.world.chapterNow, game.world.clock, args.beganAway)) tellChapter(game, player.id, told);
      return null;
    },
  }),
  // A character has been deleted (town-gko.5), and has left: what they built is given up, their stores go, and what the town
  // keeps for them. Their debts stay on the record, with their name as it was.
  forgetCharacter: inputHandler({
    args: { character: v.string() },
    handler: (game, now, { character }) => {
      const { world } = game;
      payerGone(world, character);
      // Before the rest, so that what is in their chests and on their counters is anyone's, and whatever this tells or pays them goes with the rest.
      giveUpAll(game, character);
      for (const [key, store] of world.stores) if (store.character === character) world.stores.delete(key);
      world.kept.delete(character);
      for (const [key, { who, counter }] of world.counters) if (who.character === character && !isForAnyone(world.placed, { id: counter })) world.counters.delete(key);
      partyGone(world, character);
      permissionsGone(world, character);
      // Their soil is nobody's: what grew in it is gone, and it is grass in time (town-8lk.9).
      for (const p of [...world.soil.values()]) if (p.owner?.character === character) world.soil.set(p.id, nobodys(p.x, p.y));
      return null;
    },
  }),
  // Likewise of debts (epic town-g8u), and of what became of what is theirs: from now on, and of what happened until then.
  tellDebts: inputHandler({
    args: { playerId, takings: v.optional(v.boolean()) },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (player?.human && (!player.knowsDebts || (args.takings && !player.knowsTakings))) player.learnDebts(game, args.takings).tellUnpaid();
      return null;
    },
  }),
  // No-op keepalive: the game marks the named player as active (see
  // `Game.handleInput`), so humans sending heartbeats aren't kicked for idling.
  touch: inputHandler({
    args: { playerId },
    handler: (game, now, args) => {
      const playerId = parseGameId('players', args.playerId);
      const player = game.world.players.get(playerId);
      if (!player) {
        throw new Error(`Invalid player ID ${playerId}`);
      }
      player.lastInput = now;
      return null;
    },
  }),
  // Host and development only (`npx convex run testing:setHunger`): no player function sends it.
  setHunger: inputHandler({
    args: { playerId, value: v.number() },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player?.hunger) {
        throw new Error(`No player with hunger: ${args.playerId}`);
      }
      // A reset: the band its value gives, without history (town-a4x.1).
      player.hunger = freshHunger(Math.min(100, Math.max(0, args.value)));
      return null;
    },
  }),
  // Host and development only (`testing:setCoins`, which checks it first) (town-3fb.2).
  setCoins: inputHandler({
    args: { playerId, coins: v.number() },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player?.human) {
        throw new Error(`No CLI player ${args.playerId}`);
      }
      player.coins = args.coins;
      return null;
    },
  }),
  // Likewise (`testing:addWork`) (town-3fb.21).
  addWork: inputHandler({
    args: { playerId, work: v.string(), minutes: v.number() },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player?.human) throw new Error(`No CLI player ${args.playerId}`);
      player.practise(game, args.work as Work, args.minutes * 60_000);
      return null;
    },
  }),
  // Host and development only (`testing:setSocial`), as setHunger (town-a4x.1).
  setSocial: inputHandler({
    args: { playerId, value: v.number() },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player?.social) {
        throw new Error(`No player with a social need: ${args.playerId}`);
      }
      player.social = setSocialTo(args.value);
      return null;
    },
  }),
  // A player in the town whose CLI turns out to know about rest (contract 0.4.4) gets energy: as
  // saved when they last left, or that of the time of day (town-4rn.12). Nothing if they already have it.
  startEnergy: inputHandler({
    args: { playerId, energy: v.optional(energyValidator) },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (player?.human && !player.energy) {
        player.energy = args.energy ?? arrivalEnergy(game.world.clock);
      }
      return null;
    },
  }),
  // Host and development only (`testing:setEnergy`), as setHunger (town-4rn.2). 0: they fall
  // asleep at the next tick.
  setEnergy: inputHandler({
    args: { playerId, value: v.number() },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player?.energy) {
        throw new Error(`No player with energy: ${args.playerId}`);
      }
      player.energy = freshEnergy(args.value);
      return null;
    },
  }),
  // As startEnergy, for the body (contract 0.4.15, town-0jt.1): as saved, or with nothing the matter. `health`: from the release before.
  startHealth: inputHandler({
    args: { playerId, body: v.optional(bodyValidator), health: v.optional(meterValidator) },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (player?.human && !player.body) player.body = bodyOf({ ...args, hunger: player.hunger }) ?? freshBody();
      return null;
    },
  }),
  // They are played with an older CLI from now on, which can't tell them of their body: nothing is the matter with it,
  // and they can't collapse or die. What it was is saved on the character.
  stopHealth: inputHandler({
    args: { playerId },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      player?.logUnwell(game);
      delete player?.body;
      delete player?.collapsed;
      return null;
    },
  }),
  // Host and development only (`testing:setWarmth`), as setHunger, while a hard winter is on (cold.ts).
  setWarmth: inputHandler({
    args: { playerId, value: v.number() },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player?.body || !isCold(game.world.winter)) throw new Error(`No player with warmth: ${args.playerId}`);
      player.warmth = meterAt(args.value);
      return null;
    },
  }),
  // Host and development only (`testing:setCondition`), as setHunger: a condition at a severity from 0 (gone) to 100. At 100 a
  // deadly one kills them at the next tick.
  setCondition: inputHandler({
    args: { playerId, condition: v.string(), severity: v.number(), where: v.optional(v.union(v.literal('hands'), v.literal('feet'))) },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player?.body) {
        throw new Error(`No player with a body: ${args.playerId}`);
      }
      const kind = CONDITION_KINDS.find((k) => k === args.condition);
      if (!kind) throw new Error(`No such condition: ${args.condition}. There are: ${CONDITION_KINDS.join(', ')}`);
      player.logUnwell(game);
      setCondition(player.body, kind, args.severity, kind === 'frostbite' ? (args.where ?? 'hands') : undefined);
      if (args.severity > 0) goWithout(player.body, kind);
      return null;
    },
  }),
  // As startEnergy, for mood (contract 0.4.6, town-eno.1): as saved when they last left, or neutral.
  startMood: inputHandler({
    args: { playerId, mood: v.optional(moodValidator) },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (player?.human && !player.mood) {
        player.startMood(args.mood);
      }
      return null;
    },
  }),
  // Host and development only (`testing:setFeeling`) (town-eno.2): the feeling starts, or starts
  // afresh, with `left` of game time or its own.
  setFeeling: inputHandler({
    args: { playerId, kind: v.string(), left: v.optional(v.number()) },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player?.mood) {
        throw new Error(`No player with a mood: ${args.playerId}`);
      }
      const problem = cantGive(args.kind);
      if (problem) {
        throw new Error(problem);
      }
      player.feel(args.kind as TimedKind, { left: args.left });
      return null;
    },
  }),
  // Likewise (`testing:clearFeelings`), and no food is worn any more (town-eno.3). Those held under a condition come back while it holds.
  clearFeelings: inputHandler({
    args: { playerId },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player?.mood) {
        throw new Error(`No player with a mood: ${args.playerId}`);
      }
      player.mood.feelings = [];
      delete player.mood.foodWear;
      return null;
    },
  }),
  // Likewise (`testing:setStandard`) (town-eno.20): what they are used to; `settled`: with their mood where it is going, not on its way there.
  setStandard: inputHandler({
    args: { playerId, standard: v.optional(v.number()), settled: v.optional(v.boolean()) },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player?.mood) {
        throw new Error(`No player with a mood: ${args.playerId}`);
      }
      if (args.standard !== undefined) player.mood.standard = args.standard;
      if (args.settled) player.mood.height = heading(player.mood);
      return null;
    },
  }),
  // Go to sleep (town-4rn.3): in the free bed within reach (town-4rn.4), else on the ground where
  // they stand. In a bed they stay on the cell beside it; the page draws them in it. The player API refuses first, with the reason; this covers
  // anything that changed in between. `at`: the bed that they were told they sleep in (town-mzt.3): in that one or not at all, and if
  // not, they are told so. Absent: they were told that it is the ground, or it was queued by the release before.
  sleep: inputHandler({
    args: { playerId, because: v.optional(v.string()), at: v.optional(v.string()) },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player?.energy) {
        throw new Error(`No player with energy: ${args.playerId}`);
      }
      if (player.helpless) {
        throw new Error(`Can't go to sleep while ${player.helpless}`);
      }
      if (game.world.activeConversation(player.id) || game.world.walkingConversation(player)) {
        throw new Error(`Can't sleep while in a conversation`);
      }
      const { bed, why } = bedFor(townOf(game, now), player, args.at);
      if (args.at !== undefined && why) {
        if (player.human) game.happened([{ what: 'notDone', playerId: player.id, character: player.human, notDone: { command: 'sleep', reason: why, why: bedRefusal({ reason: why }) } }]);
        throw new Error(`Can't sleep: ${why}`);
      }
      const on = spotIn(bed);
      if (!maySleep(player.energy, on, player.body)) {
        throw new Error(`Not tired`);
      }
      player.fallAsleep(game, now, {
        on,
        ...(bed ? { thingId: bed.id } : {}),
        ...(args.because ? { because: args.because } : {}),
      });
      return null;
    },
  }),
  // Sit down at the draughts table within reach (town-7lw.1), on the chair asked for, or the other one
  // when someone has just taken it. A walk and work end; a conversation goes on.
  sit: inputHandler({
    args: { playerId, thingId: v.string(), chair: v.number() },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      sitDown(game, player, args.thingId, args.chair);
      return null;
    },
  }),
  // Draughts (town-7lw.2, draughts.ts). Ask someone to play, or agree when they have asked; `sit`: the
  // chair to take first, when the player isn't on one.
  askToPlay: inputHandler({
    args: { playerId, to: playerId, sit: v.optional(v.object({ thingId: v.string(), chair: v.number() })), saved: v.optional(savedGameValidator) },
    handler: (game, now, args) => {
      const player = seated(game, args.playerId, false);
      const to = game.world.players.get(parseGameId('players', args.to));
      if (!to || to.helpless) throw new Error(`Can't ask ${args.to} to play`);
      if (args.sit) sitDown(game, player, args.sit.thingId, args.sit.chair);
      askToPlay(game, player, to, args.saved);
      return null;
    },
  }),
  draughtsMove: inputHandler({
    args: { playerId, move: v.string(), at: v.number() },
    handler: (game, now, args) => {
      makeMove(game, seated(game, args.playerId), args.move, args.at);
      return null;
    },
  }),
  draughtsAsk: inputHandler({
    args: { playerId, what: v.union(v.literal('draw'), v.literal('pause')) },
    handler: (game, now, args) => {
      askInGame(game, seated(game, args.playerId), args.what);
      return null;
    },
  }),
  draughtsResign: inputHandler({
    args: { playerId },
    handler: (game, now, args) => {
      lose(game, seated(game, args.playerId), 'resigned');
      return null;
    },
  }),
  // Go through the door within reach (town-4rn.4): into a building's room, or back out to its doorstep.
  useDoor: inputHandler({
    args: { playerId },
    handler: (game, now, args) => {
      goThrough(game, now, args.playerId, DOOR);
      return null;
    },
  }),
  // Take the stairs within reach (town-1cf.1) to the other floor of the building.
  useStairs: inputHandler({
    args: { playerId },
    handler: (game, now, args) => {
      goThrough(game, now, args.playerId, STAIRS);
      return null;
    },
  }),
  // Wait (town-a4x.4): until a condition is perceived, or for a while. Standing still: a walk
  // stops. The player API refuses a wait that can't apply, with the reason.
  wait: inputHandler({
    args: { playerId, condition: waitConditionValidator, because: v.optional(v.string()) },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      if (player.helpless) {
        throw new Error(`Can't wait while ${player.helpless}`);
      }
      stopPlayer(player);
      player.stopEating(game, 'stopped');
      player.stopWork(game, 'stopped');
      player.commitment = {
        kind: 'wait',
        since: now,
        until: now + (args.condition.kind === 'while' ? WAIT_A_WHILE_MS : WAIT_LONGEST_MS),
        condition: args.condition,
        ...(args.because ? { because: args.because } : {}),
      };
      return null;
    },
  }),
  // Host and development only (`testing:setBought`, which checks it first): how many of a kind have
  // been bought today (town-3fb.3).
  setBought: inputHandler({
    args: { buyer: v.string(), kind: v.string(), count: v.number() },
    handler: (game, now, { buyer, kind, count }) => {
      const today = boughtToday(game.world.bought, game.world.clock);
      setBought(today, buyer, kind, count);
      game.world.bought = today;
      return null;
    },
  }),
  // Host and development only (`testing:placeStack`, which checks it first): a stack in a CLI
  // player's arms, or on a tile, in place of what is there (town-ryd.1); `age`, and `wear` of a tool or furniture: see stacks.ts.
  placeStack: inputHandler({
    args: {
      kind: v.string(),
      count: v.number(),
      age: v.optional(v.number()),
      wear: v.optional(v.number()),
      to: v.union(v.object({ playerId }), point),
    },
    handler: (game, now, { kind, count, age, wear, to }) => {
      const stack = { kind, count, ...(age ? { age } : {}), ...(wear ? { wear } : {}) };
      if ('playerId' in to) {
        carrier(game, to.playerId).carrying = stack;
      } else {
        const id = stackId(to.x, to.y);
        forgetPut(game.world.putBy, id);
        const area = areaAt(game.worldMap.areas, to)?.id;
        game.world.stacks.set(id, { id, ...stack, x: to.x, y: to.y, ...(area ? { area } : {}) });
      }
      return null;
    },
  }),
  // Host and development only (`testing:setContents`, which checks it first): how much water, and in
  // an oven flour, a thing holds (town-ryd.4, town-ryd.6), how many logs a fire (town-8lk.3), and how many of other `goods` (town-eno.9).
  setContents: inputHandler({
    args: { thingId: v.string(), water: v.optional(v.number()), flour: v.optional(v.number()), wood: v.optional(v.number()), goods: v.optional(v.array(v.object({ kind: v.string(), count: v.number() }))) },
    handler: (game, now, { thingId, wood, goods = [], ...held }) => {
      const fire = game.worldMap.things.find((t) => t.id === thingId && burnsLogs(t.kind));
      if (fire && wood !== undefined) setLogs(game.world.things, fire, wood);
      for (const [kind, count] of [...Object.entries(held), ...goods.map((g) => [g.kind, g.count] as const)]) {
        if (count === undefined) continue;
        setHeld(game.world.things, thingId, kind, count, 0);
        forgetPut(game.world.putBy, thingId, kind);
      }
      return null;
    },
  }),
  // Host and development only (`testing:setStore`, which checks it first): how many of a kind a character
  // has in a store, whether they are in the town or not (town-3fb.4); `age`: see stacks.ts.
  setStore: inputHandler({
    args: { store: v.string(), character: v.string(), kind: v.string(), count: v.number(), age: v.optional(v.number()) },
    handler: (game, now, { store, character, kind, count, age }) => {
      if (!isStore(store) || count > storeHolds(store, kind)) {
        throw new Error(`No ${store} holds ${count} ${kind}`);
      }
      setStored(game.world.stores, store, character, kind, count > 0 ? { kind, count, ...(age ? { age } : {}) } : undefined);
      return null;
    },
  }),
  // Host and development only (`testing:setSoil`, which checks it first): the soil of every tile of
  // a rectangle that can be tilled, in place of what is there (town-ryd.2, town-ryd.3); `owner`: whose it is (town-8lk.9).
  setSoil: inputHandler({
    args: {
      x: v.number(),
      y: v.number(),
      x1: v.number(),
      y1: v.number(),
      state: soilStateValidator,
      crop: v.string(),
      owner: v.optional(v.object({ character: v.string(), name: v.string() })),
      watered: v.optional(v.boolean()),
    },
    handler: (game, now, { x, y, x1, y1, state, crop, owner, watered }) => {
      for (let cx = x; cx <= x1; cx++) {
        for (let cy = y; cy <= y1; cy++) {
          const cell = groundProblem(game.worldMap, cx, cy) ? undefined : cellIn(state, crop, watered);
          if (cell) game.world.soil.set(plotId(cx, cy), plotOf(cx, cy, cell, owner));
          else game.world.soil.delete(plotId(cx, cy));
        }
      }
      return null;
    },
  }),
  moveTo: inputHandler({
    args: {
      playerId,
      destination: v.union(point, v.null()),
      // Where the walk goes as the player is told it, and their reason (town-a4x.4).
      label: v.optional(v.string()),
      because: v.optional(v.string()),
      // Who is walked to where they were last seen (town-9uw).
      seeking: v.optional(playerId),
    },
    handler: (game, now, args) => {
      const playerId = parseGameId('players', args.playerId);
      const player = game.world.players.get(playerId);
      if (!player) {
        throw new Error(`Invalid player ID ${playerId}`);
      }
      // A sleeper can only get up (`town stop`), and not yet if they collapsed and are still spent
      // (town-4rn.3). The player API refuses first.
      if (player.sleep) {
        if (args.destination) {
          throw new Error(`Can't move while asleep`);
        }
        if (!canGetUp(player.sleep, player.energy)) {
          throw new Error(`Can't get up yet: still exhausted`);
        }
        player.wakeUp(game);
        return null;
      }
      if (player.collapsed) throw new Error(`Can't move while collapsed`);
      // Stopping gets a seated player up (town-7lw.1); a walk does when it starts (movePlayer).
      if (!args.destination) player.standUp(game);
      // Walking or stopping ends eating (town-3xm.2) and work (town-ryd.2).
      player.stopEating(game, args.destination ? 'moved' : 'stopped');
      player.stopWork(game, args.destination ? 'moved' : 'stopped');
      if (args.destination) {
        // The player API refuses first; this covers a faint arriving in between.
        if (player.fainted) {
          throw new Error(`Can't move while fainted`);
        }
        // Walking over to a partner (accepted) is a conversation too: the engine steers the walk
        // (town-f08). The player API refuses first; this covers an accept arriving in between.
        if (game.world.walkingConversation(player)?.state()?.state === 'accepted') {
          throw new Error(`Can't move while walking over to a conversation partner. Leave first!`);
        }
        if (isTooFar(game.worldMap, player, args.destination)) throw new Error(`Can't walk farther than the nearest building`);
        movePlayer(game, now, player, args.destination);
        if (player.lifting) game.world.players.get(parseGameId('players', player.lifting))?.endTalks(game, now);
        player.commitment = {
          kind: 'walk',
          since: now,
          ...(args.label ? { label: args.label } : {}),
          ...(args.because ? { because: args.because } : {}),
          ...(args.seeking ? { seeking: args.seeking } : {}),
        };
      } else {
        stopPlayer(player);
        if (player.commitment?.kind === 'walk' || player.commitment?.kind === 'eat') delete player.commitment;
      }
      return null;
    },
  }),
};
