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
import { distance, pointsEqual, pathPosition } from '../util/geometry';
import { Game } from './game';
import {
  BUSH_MEAL,
  EAT_BREAD_MS,
  EAT_FILL_MS,
  Eating,
  REGROW_MS,
  StopEatingReason,
  berriesOf,
  eatingValidator,
  withinReach,
  BED,
  DOOR,
  thingWithinReach,
} from './things';
import {
  stopPlayer,
  findRoute,
  blocked,
  movePlayer,
  giveUpWalk,
  reachableIgnoringPlayers,
  playersOn,
  atTakenSpot,
  blockedWithPositions,
} from './movement';
import { inputHandler } from './inputHandler';
import { characters } from '../../data/characters';
import { PlayerDescription } from './playerDescription';
import { groundOf, inMainArea } from './mapRefresh';
import {
  Carrying,
  WATER,
  aged,
  applyDrop,
  applyGrab,
  breadFor,
  carryingValidator,
  dropAll,
  eatBread,
  planDrop,
  planGrab,
  spills,
  stackId,
} from './stacks';
import { OVEN, applyFill, applyPut, heldIn, planFill, planPut, setHeld, waterSource } from './containers';
import { applyDeposit, applyWithdraw, isStore, planDeposit, planWithdraw, setStored, storeHolds, storesInReach, takeSpoiled } from './stores';
import { applySell, boughtToday, planSell, setBought, wants } from './buyers';
import { forgetPut, lying, noteLaid, notePut, noteTaken } from './putBy';
import { CraftEndReason, Crafting, LOAF_MS, craftingValidator, planBake, planMill, workCraft, workOf } from './crafting';
import { waterInReach } from './water';
import { areaAt } from './areas';
import {
  CROPS,
  FarmEndReason,
  Farming,
  REAP_MS,
  SOW_MS,
  TILL_ENERGY,
  TILL_MS,
  Tilling,
  barePlot,
  farmingValidator,
  groundProblem,
  planReap,
  planSow,
  plotId,
  plotIn,
  seesRipe,
  tileAt,
  tillProblem,
  tillingValidator,
  workSoil,
} from './farming';
import {
  HUNGER_WORDS,
  Hunger,
  WAKE_HUNGER,
  freshHunger,
  hungerValidator,
  isFainted,
  upFromFaint,
} from './hunger';
import { Level, NEEDS, drain, fill, nextLevel, spend, storedLevel } from './needs';
import { Energy, arrivalEnergy, drainEnergy, energyValidator, freshEnergy } from './energy';
import { askInGame, askToPlay, lose, makeMove, savedGameValidator } from './draughts';
import { SEATING_KINDS, Seat, SeatLeft, chairAt, freeChair, isSeating, seatValidator, sittersAt } from './seating';
import { SLEEP_SPOTS, Sleep, SleepSpotId, WokeUpReason, canGetUp, maySleep, outCold, sleepValidator, sleepsOn } from './rest';
import { dayGone, timeOfDay } from './clock';
import { tradesLeft } from './trades';
import { ChapterMark, chapterMarkValidator, chapterOnEntering, coinsAway, markOf } from './chapter';
import {
  Mood,
  SavedMood,
  TimedKind,
  ageFeelings,
  cantGive,
  FeelingKind,
  freshMood,
  holdFeelings,
  kindsHeld,
  loadMood,
  moodFell,
  moodValidator,
  moodValue,
  moodWord,
  settleWord,
  startFeeling,
  strengthOf,
  whatMoved,
} from './mood';
import {
  Commitment,
  WORK_COMMITMENTS,
  WAIT_A_WHILE_MS,
  WAIT_LONGEST_MS,
  WaitEndReason,
  commitmentValidator,
  waitConditionValidator,
} from './commitment';
import { canSeePlayer, compassDirection, sameArea } from './vision';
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
  // The last time the player moved on this walk (town-5gf); missing on walks from before it.
  lastProgress: v.optional(v.number()),
  // A walk the engine does for the player to meet a conversation partner (town-6wn): the
  // conversation's id. Not reported as the player's own walk, and stopped when it ends.
  meeting: v.optional(v.string()),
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
  // Sitting on a chair (town-7lw.1, seating.ts).
  seat: v.optional(seatValidator),
  // CLI players only (town-eno.2): their feelings, whose sum is their mood. It has no effect on anything.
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
  // CLI players only (town-3fb.2): a whole number, never below 0.
  coins: v.optional(v.number()),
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
  seat?: Seat;
  mood?: Mood;
  // Within a step only, so not saved (town-eno.5): the feelings held when the last one ended, those
  // that something happening started since, and those whose start an event already tells of.
  private feltBefore: FeelingKind[];
  private begun = new Set<FeelingKind>();
  private startTold = new Set<FeelingKind>();
  inside?: string;
  commitment?: Commitment;
  eating?: Eating;
  carrying?: Carrying;
  coins?: number;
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
    this.seat = serialized.seat;
    this.mood = serialized.mood && loadMood(serialized.mood);
    this.feltBefore = kindsHeld(this.mood);
    this.inside = serialized.inside;
    this.commitment = serialized.commitment;
    this.carrying = serialized.carrying;
    // One saved before coins existed has none yet.
    if (human) this.coins = serialized.coins ?? 0;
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
    if (this.human && this.lastInput < now - HUMAN_IDLE_TOO_LONG) {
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
    const worse = drain(hunger, NEEDS.hunger, dt, !!this.sleep);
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
  // each time, and at 0 the player falls asleep where they stand. Asleep it fills, at the rate of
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
      if (short > 0) fill(energy, Math.min(short, (dt * 100) / spot.fillMs));
      if (energy.value >= spot.fillTo - 1e-6) {
        if (short > 0) fill(energy, spot.fillTo - energy.value);
        if (!sleepsOn(this.sleep.on, game.world.clock)) this.wakeUp(game, 'rested');
      }
      return;
    }
    const worse = drainEnergy(energy, game.world.clock, dt);
    if (energy.value === 0) {
      this.fallAsleep(game, now, { on: 'ground', collapsed: true });
    } else {
      this.tellEnergy(game, worse);
    }
  }

  // Their energy got worse (tired, exhausted).
  private tellEnergy(game: Game, worse: Level | undefined) {
    if (!worse) return;
    game.recordEvent(
      { kind: 'energy', playerId: this.id, state: worse === 2 ? 'exhausted' : 'tired' },
      [this.id],
    );
  }

  // Something happened that leaves a feeling (town-eno.2): it starts, or starts afresh. Returns whether
  // it did: only a player whose CLI knows about mood has feelings (input `startMood`), as with energy.
  // The word for their mood follows at the end of the step (settleMood).
  feel(kind: TimedKind, left?: number): boolean {
    if (!this.mood) return false;
    startFeeling(this.mood, kind, left);
    this.begun.add(kind);
    return true;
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
    this.feltBefore = kindsHeld(this.mood);
  }

  // Game time passes for their feelings, whatever they are doing.
  tickFeelings(dt: number) {
    if (this.mood && dt > 0) ageFeelings(this.mood, dt);
  }

  // The end of a step: the feelings held under a condition start and end with it, and if all that
  // started and ended has changed the word for their mood, either way, it is told, once, with what
  // moved it. Before it, any feeling that started and that no other event told them of (town-eno.5).
  settleMood(game: Game) {
    if (!this.mood) return;
    holdFeelings(this.mood, this);
    for (const feeling of kindsHeld(this.mood)) {
      const started = this.begun.has(feeling) || !this.feltBefore.includes(feeling);
      if (started && !this.startTold.has(feeling)) {
        const noWorse = moodValue(this.mood) >= strengthOf(this.feltBefore);
        game.recordEvent({ kind: 'feeling', playerId: this.id, feeling, ...(noWorse ? { noWorse } : {}) }, [this.id]);
      }
    }
    const was = settleWord(this.mood);
    if (was) {
      const state = moodWord(this.mood);
      const moved = whatMoved(this.feltBefore, this.mood, moodFell(was, state));
      game.recordEvent({ kind: 'mood', playerId: this.id, state, was, ...(moved ? { moved } : {}) }, [this.id]);
    }
    this.feltBefore = kindsHeld(this.mood);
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
    };
    if (bed) this.position = { x: bed.cells[0][0], y: bed.cells[0][1] };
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
    const half = reason === 'rested' && SLEEP_SPOTS[this.sleep.on].fillTo < 100;
    // It leaves a feeling (town-eno.2) as `half` is told: only when they slept as much as one can
    // there. Woken by hunger, or up by choice, leaves none.
    const feeling = this.sleep.on === 'bed' ? 'sleptInBed' : 'sleptOnGround';
    const felt = reason === 'rested' && this.feel(feeling);
    this.leaveBed(game);
    delete this.sleep;
    if (this.commitment?.kind === 'sleep') delete this.commitment;
    if (reason) {
      game.recordEvent(
        { kind: 'wokeUp', playerId: this.id, reason, phase: timeOfDay(game.world.clock).phase, ...(half ? { half } : {}), ...(felt ? this.tellsOf(feeling) : {}) },
        [this.id],
      );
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
  // or when they walk or are in a conversation (inviting someone walks them over).
  tickEating(game: Game, dt: number) {
    const hunger = this.hunger!;
    const { thingId } = this.eating!;
    if (this.pathfinding) {
      this.stopEating(game, 'moved');
      return;
    }
    if (game.world.activeConversation(this.id) || game.world.walkingConversation(this)) {
      this.stopEating(game, 'talking');
      return;
    }
    if (thingId === undefined) {
      this.tickBread(game, dt, this.eating!);
      return;
    }
    const berries = berriesOf(game.world.things, thingId);
    const eaten = Math.min((dt * 100) / EAT_FILL_MS, 100 - hunger.value, berries);
    hunger.value = Math.min(100, hunger.value + eaten);
    hunger.level = nextLevel(storedLevel(hunger), hunger.value);
    const left = berries - eaten;
    if (left <= 1e-6) {
      game.world.things.set(thingId, { id: thingId, berries: 0, bareFor: REGROW_MS });
    } else if (left < BUSH_MEAL) {
      game.world.things.set(thingId, { id: thingId, berries: left });
    }
    if (hunger.value >= 100 - 1e-6) {
      hunger.value = 100;
      this.stopEating(game, 'full');
    } else if (left <= 1e-6) {
      this.stopEating(game, 'bare');
    }
  }

  // A bread (town-ryd.6) is eaten whole or not at all: it is taken, and fills the meter, only at the
  // end, so one cut short is untouched.
  private tickBread(game: Game, dt: number, eating: Eating) {
    if (!breadFor(game.world.stacks.values(), this)) {
      this.stopEating(game, 'gone');
      return;
    }
    eating.breadLeft = (eating.breadLeft ?? 0) - dt;
    if (eating.breadLeft > 0) return;
    const from = breadFor(game.world.stacks.values(), this);
    eatBread(game.world.stacks, this);
    if (from && from !== 'arms') this.logPickedUp(game, from, 1, true);
    this.hunger = freshHunger(100);
    this.stopEating(game, 'full');
  }

  stopEating(game: Game, reason: StopEatingReason) {
    if (!this.eating) return;
    const { thingId } = this.eating;
    delete this.eating;
    if (this.commitment?.kind === 'eat') delete this.commitment;
    if (thingId === undefined) {
      const state = HUNGER_WORDS[this.hunger ? storedLevel(this.hunger) : 0];
      // Eaten, it leaves a feeling (town-eno.2); cut short, it is untouched and so are they.
      const felt = reason === 'full' && this.feel('ateBread');
      game.recordEvent({ kind: 'ateBread', playerId: this.id, reason, state, ...(felt ? this.tellsOf('ateBread') : {}) }, [this.id]);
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

  // Working the soil: tilling a tile (town-ryd.2), or planting or harvesting those within reach
  // (town-ryd.3); or milling (town-ryd.5) or baking (town-ryd.6). As eating, it ends when they walk
  // or are in a conversation.
  tickWork(game: Game, dt: number) {
    if (!workOf(this)) return;
    if (this.pathfinding) {
      this.stopWork(game, 'moved');
    } else if (game.world.activeConversation(this.id) || game.world.walkingConversation(this)) {
      this.stopWork(game, 'talking');
    } else if (this.tilling) {
      this.tickTilling(game, dt, this.tilling);
    } else if (this.farming) {
      const over = workSoil(game.world.soil, this as this & { farming: Farming }, dt);
      if (over) this.stopWork(game, over);
    } else if (this.crafting) {
      const over = this.tickCrafting(game, dt, this.crafting);
      if (over) this.stopWork(game, over);
    }
  }

  private tickCrafting(game: Game, dt: number, crafting: Crafting) {
    const { things, putBy } = game.world;
    const at = crafting.doing === 'baking' ? { oven: crafting.thingId, done: crafting.done } : undefined;
    const had = (what: string) => (at ? heldIn(things, at.oven, what) : 0);
    const [flour, water] = [had('flour'), had(WATER)];
    const over = workCraft(game.worldMap.things, things, this as this & { crafting: Crafting }, dt);
    // Whose flour and water it was, for the town's own log (town-3fb.10).
    const count = at && crafting.doing === 'baking' ? crafting.done - at.done : 0;
    if (at && count > 0 && this.human) {
      const { human: character, id: playerId } = this;
      const from = (what: string, there: number) => noteTaken(putBy, at.oven, what, there, count, character);
      game.log({ kind: 'loafBaked', playerId, character, oven: at.oven, count, flour: from('flour', flour), water: from(WATER, water) });
    }
    return over;
  }

  // The soil is made, and the energy spent, only when the tile is done.
  private tickTilling(game: Game, dt: number, tilling: Tilling) {
    if (this.carrying) {
      this.stopWork(game, 'armsFull');
      return;
    }
    tilling.left -= dt;
    if (tilling.left > 0) return;
    const { x, y } = tilling;
    // Something may have come onto the tile since they started: a stack, or a new map.
    if (this.tillProblem(game, x, y)) {
      this.stopWork(game, 'spoiled');
      return;
    }
    game.world.soil.set(plotId(x, y), barePlot(x, y));
    this.stopWork(game, 'done');
    // At 0 they fall asleep on the next tick, as ever.
    if (this.energy) this.tellEnergy(game, spend(this.energy, TILL_ENERGY));
  }

  tillProblem(game: Game, x: number, y: number) {
    const others = [...game.world.players.values()].filter((p) => p.id !== this.id);
    return tillProblem(game.worldMap, game.world.soil, game.world.stacks, others, x, y);
  }

  stopWork(game: Game, ended: FarmEndReason | CraftEndReason) {
    const work = workOf(this);
    if (!work) return;
    const { tilling, farming, crafting } = this;
    delete this.tilling;
    delete this.farming;
    delete this.crafting;
    if (this.commitment?.kind === WORK_COMMITMENTS[work]) delete this.commitment;
    if (crafting) {
      const reason = ended as CraftEndReason;
      game.recordEvent(
        crafting.doing === 'milling'
          ? { kind: 'milled', playerId: this.id, count: this.carrying?.count ?? 0, reason }
          : { kind: 'baked', playerId: this.id, count: crafting.done, reason },
        [this.id],
      );
      return;
    }
    const reason = ended as FarmEndReason;
    if (tilling) {
      game.recordEvent({ kind: 'tilled', playerId: this.id, x: tilling.x, y: tilling.y, reason }, [this.id]);
    } else if (farming) {
      const { crop, done: tiles } = farming;
      game.recordEvent(
        farming.doing === 'planting'
          ? { kind: 'planted', playerId: this.id, crop: crop!, tiles, reason }
          : { kind: 'harvested', playerId: this.id, crop: crop!, tiles, gained: farming.gained ?? 0, reason },
        [this.id],
      );
    }
  }

  // What they carry goes on the ground where they are, without their choosing (town-ryd.1, stacks.ts).
  dropCarried(game: Game): Carrying | undefined {
    const { stacks } = game.world;
    const before = lying(stacks.values(), this.carrying?.kind ?? '');
    const dropped = dropAll(stacks, this, groundOf(game.worldMap, this.inside));
    if (dropped) this.logPutDown(game, before, dropped, true);
    return dropped;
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
    for (const store of storesInReach(game.worldMap.things, this)) {
      for (const { kind, count } of takeSpoiled(game.world.stores, store, this.human)) {
        game.recordEvent({ kind: 'storeSpoiled', playerId: this.id, store, what: kind, count }, [this.id]);
      }
    }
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
        pathfinding.meeting,
      );
      return;
    }

    // A walk lasts as long as it takes, but is given up after a while without moving at all,
    // e.g. other players in the way (town-5gf).
    if ((pathfinding.lastProgress ?? pathfinding.started) + PATHFINDING_NO_PROGRESS_TIMEOUT < now) {
      console.warn(`Giving up pathfinding for ${this.id}: no progress`);
      if (pathfinding.meeting) {
        // Walking over looks for a way again; nothing to keep for the player.
        stopPlayer(this);
      } else {
        this.endShort(game, now, pathfinding.destination);
      }
      return;
    }

    // At the end of a route that stops short (other players were in the way when it was
    // planned): look for a way again shortly.
    if (pathfinding.state.kind === 'moving') {
      const [x, y, , , t] = pathfinding.state.path[pathfinding.state.path.length - 1];
      if (t < now && pointsEqual(position, { x, y })) {
        pathfinding.state = { kind: 'waiting', until: now + Math.random() * PATHFINDING_BACKOFF };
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
      const route = findRoute(game, now, this, pathfinding.destination);
      // Somewhere the player could walk to but for other players in the way: keep the
      // destination, go as near as possible and look again (town-5gf). Otherwise (somewhere
      // that can't be reached, or someone on it) settle for the nearest point.
      const on = playersOn(game, pathfinding.destination, this);
      const waitForWay =
        (route === null || !!route.newDestination) &&
        on.length === 0 &&
        reachableIgnoringPlayers(game, this, pathfinding.destination);
      // As near as they can get to a spot that only the players on it keep them off (town-hda).
      const taken =
        route === null &&
        on.length > 0 &&
        !pathfinding.meeting &&
        reachableIgnoringPlayers(game, this, pathfinding.destination);
      const next = taken ? atTakenSpot(game, now, this, pathfinding.destination, on) : null;
      if ((route === null && waitForWay) || next === 'wait') {
        pathfinding.state = { kind: 'waiting', until: now + Math.random() * PATHFINDING_BACKOFF };
      } else if (next === 'end') {
        this.endShort(game, now, pathfinding.destination);
      } else if (next) {
        // The walk keeps its destination, and looks again from there.
        const back = findRoute(game, now, this, next);
        pathfinding.state = back
          ? { kind: 'moving', path: back.path }
          : { kind: 'waiting', until: now + Math.random() * PATHFINDING_BACKOFF };
      } else if (route === null) {
        console.log(`Failed to route to ${JSON.stringify(pathfinding.destination)}`);
        stopPlayer(this);
        this.walkEnded(
          game,
          { kind: 'stopped', position, destination: pathfinding.destination, reason: 'unreachable' },
          pathfinding.meeting,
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
        pathfinding.state = { kind: 'moving', path: route.path };
      }
    }
  }

  // Ends a walk the player asked for where they are, other players being in the way. Within half a
  // cell of the spot they are on it, as every position they are told says (town-hda).
  endShort(game: Game, now: number, destination: Point) {
    const { position } = this;
    if (pointsEqual({ x: Math.round(position.x), y: Math.round(position.y) }, destination)) {
      stopPlayer(this);
      this.walkEnded(game, { kind: 'arrived', position, destination });
    } else {
      giveUpWalk(this, now, 'blocked');
      this.walkEnded(game, { kind: 'stopped', position, destination, reason: 'blocked' });
    }
  }

  // The player is told when a walk they asked for arrives or stops short: not a walk the engine
  // does for them to meet a conversation partner (`meeting`, town-6wn), nor their own `stop`.
  walkEnded(
    game: Game,
    end:
      | { kind: 'arrived'; position: Point; destination: Point }
      | { kind: 'stopped'; position: Point; destination: Point; reason: 'blocked' | 'unreachable' },
    meeting?: string,
  ) {
    if (!meeting) {
      game.recordEvent({ ...end, playerId: this.id }, [this.id]);
      if (this.commitment?.kind === 'walk') delete this.commitment;
    }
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
    const collisionReason = blocked(game, now, position, this.id);
    if (collisionReason !== null) {
      const backoff = Math.random() * PATHFINDING_BACKOFF;
      console.warn(`Stopping path for ${this.id}, waiting for ${backoff}ms: ${collisionReason}`);
      this.pathfinding.state = {
        kind: 'waiting',
        until: now + backoff,
      };
      return;
    }
    // Update the player's location.
    if (!pointsEqual(position, this.position)) {
      this.pathfinding.lastProgress = now;
    }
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
    was: { chapter?: ChapterMark; isNew?: boolean; unaware?: boolean } = {},
  ) {
    const held = coinsAway(game.world.chapter, { coins, chapter: was.chapter });
    if (rests) energy ??= arrivalEnergy(game.world.clock);
    if (moods) mood ??= freshMood();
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
    let position;
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = {
        x: Math.floor(Math.random() * game.worldMap.width),
        y: Math.floor(Math.random() * game.worldMap.height),
      };
      // Never somewhere that can't be walked out of, like a bare forest cell walled in by trees (town-mim).
      if (blocked(game, now, candidate) || !inMainArea(game.worldMap, candidate)) {
        continue;
      }
      position = candidate;
      break;
    }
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
          ? { hunger: hunger ?? freshHunger(100), social: social ?? startingSocial(), ...(energy ? { energy } : {}), ...(mood ? { mood } : {}), coins: held }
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
      chapterOnEntering(game, playerId, { mark: was.chapter, coins: coins ?? 0, isNew: was.isNew, unaware: was.unaware });
    }
    return playerId;
  }

  leave(game: Game, now: number) {
    tradesLeft(game, this.id);
    this.dropCarried(game);
    this.standUp(game, 'gone');
    // End our conversation and every pending invite to or from us if we're leaving the game.
    for (const conversation of [...game.world.conversations.values()]) {
      if (conversation.participants.has(this.id)) {
        conversation.remove(game, now, this);
      }
      conversation.arrivalGone(game, now, this.id, 'removed');
    }
    const { chapter } = game.world;
    if (this.human) game.keptCoins.push({ character: this.human, coins: this.coins ?? 0, ...(chapter ? { chapter: markOf(chapter) } : {}) });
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
      ...(this.seat ? { seat: this.seat } : {}),
      ...(mood ? { mood } : {}),
      ...(this.inside ? { inside: this.inside } : {}),
      ...(commitment ? { commitment } : {}),
      ...(eating ? { eating } : {}),
      ...(this.carrying ? { carrying: this.carrying } : {}),
      ...(this.coins !== undefined ? { coins: this.coins } : {}),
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

// The player of a grab, a drop or a put: CLI players only, and not while out cold.
function carrier(game: Game, id: string): Player {
  const player = game.world.players.get(parseGameId('players', id));
  if (!player?.human) {
    throw new Error(`No CLI player ${id}`);
  }
  if (player.outCold) {
    throw new Error(`Can't carry while ${player.outCold}`);
  }
  return player;
}

// Where a player would fill their buckets (town-ryd.4).
const waterFor = (game: Game, player: Player) =>
  waterSource(game.worldMap.things, game.world.things, player, waterInReach(game.worldMap, player));

// Starts work (town-ryd.2, .3, .5 and .6): CLI players only, not while out cold or in a
// conversation. Whatever else they were doing ends.
function startWork(
  game: Game,
  now: number,
  args: { playerId: string; because?: string },
  plan: (player: Player) => { tilling: Tilling } | { farming: Farming } | { crafting: Crafting },
) {
  const player = game.world.players.get(parseGameId('players', args.playerId));
  if (!player?.human) {
    throw new Error(`No CLI player ${args.playerId}`);
  }
  if (player.outCold) {
    throw new Error(`Can't work while ${player.outCold}`);
  }
  if (game.world.activeConversation(player.id) || game.world.walkingConversation(player)) {
    throw new Error(`Can't work while in a conversation`);
  }
  const work = plan(player);
  const doing = workOf(work as Partial<Player>)!;
  if (workOf(player) === doing) {
    throw new Error(`Already ${doing}`);
  }
  stopPlayer(player);
  player.stopEating(game, 'stopped');
  player.stopWork(game, 'stopped');
  Object.assign(player, work);
  player.commitment = { kind: WORK_COMMITMENTS[doing], since: now, ...(args.because ? { because: args.because } : {}) };
}

/** Onto a chair at the table within reach: the one chosen, or the other when someone has just taken it. */
function sitDown(game: Game, player: Player, thingId: string, chosen: number) {
  if (player.outCold) {
    throw new Error(`Can't sit down while ${player.outCold}`);
  }
  if (player.seat) return;
  if (game.world.walkingConversation(player)?.state()?.state === 'accepted') {
    throw new Error(`Can't sit down while walking over to a conversation partner`);
  }
  const seating = game.worldMap.things.filter((t) => t.id === thingId && isSeating(t.kind));
  const table = thingWithinReach(seating, undefined, player);
  if (!table) {
    throw new Error(`No table within reach: ${thingId}`);
  }
  const sitters = sittersAt(game.world.players.values(), table);
  const chair = chosen in sitters && !sitters[chosen] ? chosen : freeChair(table, sitters, player.position);
  if (chair === undefined) {
    throw new Error(`All chairs are taken: ${table.id}`);
  }
  stopPlayer(player);
  player.stopWork(game, 'stopped');
  if (player.commitment?.kind === 'walk') delete player.commitment;
  const { position, facing } = chairAt(table, chair)!;
  const beside = cellsAround(position).find((cell) => blockedWithPositions(cell, [], game.worldMap) === null);
  player.seat = { thingId: table.id, kind: table.kind, chair, beside: beside ?? { ...player.position } };
  player.position = position;
  player.facing = facing;
}

/** The player an input names, on a chair unless it doesn't matter. */
function seated(game: Game, id: string, must = true): Player {
  const player = game.world.players.get(parseGameId('players', id));
  if (!player || player.outCold || (must && !player.seat)) throw new Error(`${id} can't play draughts now`);
  return player;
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
      // The chapter they left in; whether this is their first visit, and whether the CLI they come
      // in with is told nothing of chapters (town-3fb.1).
      chapter: v.optional(chapterMarkValidator),
      isNew: v.optional(v.boolean()),
      unaware: v.optional(v.boolean()),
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
  // A player in the town whose CLI turns out to know about chapters (contract 0.4.9) is told of the one
  // running (town-3fb.1).
  tellChapter: inputHandler({
    args: { playerId },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      const { chapter } = game.world;
      if (player?.human && chapter && !chapter.ended) {
        chapterOnEntering(game, player.id, { mark: markOf(chapter), coins: player.coins ?? 0 });
      }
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
      player.feel(args.kind as TimedKind, args.left);
      return null;
    },
  }),
  // Likewise (`testing:clearFeelings`). Those held under a condition come back while it holds.
  clearFeelings: inputHandler({
    args: { playerId },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player?.mood) {
        throw new Error(`No player with a mood: ${args.playerId}`);
      }
      player.mood.feelings = [];
      return null;
    },
  }),
  // Go to sleep (town-4rn.3): in the free bed within reach (town-4rn.4), else on the ground where
  // they stand. In a bed they stay on the cell beside it; the page draws them in it. The player API refuses first, with the reason; this covers
  // anything that changed in between.
  sleep: inputHandler({
    args: { playerId, because: v.optional(v.string()) },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player?.energy) {
        throw new Error(`No player with energy: ${args.playerId}`);
      }
      if (player.outCold) {
        throw new Error(`Can't go to sleep while ${player.outCold}`);
      }
      if (game.world.activeConversation(player.id) || game.world.walkingConversation(player)) {
        throw new Error(`Can't sleep while in a conversation`);
      }
      const bed = thingWithinReach(game.worldMap.things, BED, player, (t) => !!game.world.sleeperIn(t.id));
      if (!maySleep(player.energy, bed ? 'bed' : 'ground')) {
        throw new Error(`Not tired`);
      }
      player.fallAsleep(game, now, {
        ...(bed ? { on: 'bed' as const, thingId: bed.id } : { on: 'ground' as const }),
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
      if (!to || to.outCold) throw new Error(`Can't ask ${args.to} to play`);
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
  // Go through the door within reach (town-4rn.4): into a building's room, or back out to its
  // doorstep. They arrive on the door's far cell, or the free cell nearest it; a walk, a meal and
  // a wait end, and so does every conversation and invite they are in (the others are told they
  // left). Those who saw them go, and those who see them arrive, are told (`door`).
  useDoor: inputHandler({
    args: { playerId },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player) {
        throw new Error(`Invalid player ID ${args.playerId}`);
      }
      if (player.outCold) {
        throw new Error(`Can't use a door while ${player.outCold}`);
      }
      const door = thingWithinReach(game.worldMap.things, DOOR, player);
      if (!door?.to) {
        throw new Error(`No door within reach`);
      }
      const others = [...game.world.players.values()].filter((p) => p.id !== player.id);
      const [tx, ty] = door.to;
      const to = [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]
        .map(([dx, dy]) => ({ x: tx + dx, y: ty + dy }))
        .find((cell) => blockedWithPositions(cell, others.map((p) => p.position), game.worldMap) === null);
      if (!to) {
        throw new Error(`The doorway is crowded`);
      }
      player.standUp(game);
      const way = door.area ? ('out' as const) : ('in' as const);
      const areaId = door.area ?? door.leads;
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
              direction: compassDirection(viewer.position, player.position),
              cells: Math.round(distance(viewer.position, player.position)),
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
      player.facing = way === 'in' ? { dx: 0, dy: -1 } : { dx: 0, dy: 1 };
      if (door.leads) player.inside = door.leads;
      else delete player.inside;
      tell('arriving');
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
      if (player.outCold) {
        throw new Error(`Can't wait while ${player.outCold}`);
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
  // Start eating at a berry bush within reach (town-3xm.2), or, with no `thingId`, a bread
  // (town-ryd.6), carried or on the ground within reach. The player API refuses first with a
  // pointer to another; this covers anything that changed in between.
  eat: inputHandler({
    // `label`: the bush as the player is told it, or "bread"; `because`: their reason (town-a4x.4).
    args: { playerId, thingId: v.optional(v.string()), label: v.optional(v.string()), because: v.optional(v.string()) },
    handler: (game, now, args) => {
      const player = game.world.players.get(parseGameId('players', args.playerId));
      if (!player?.hunger) {
        throw new Error(`No player with hunger: ${args.playerId}`);
      }
      if (player.outCold) {
        throw new Error(`Can't eat while ${player.outCold}`);
      }
      if (game.world.activeConversation(player.id) || game.world.walkingConversation(player)) {
        throw new Error(`Can't eat while in a conversation`);
      }
      if (args.thingId === undefined) {
        if (!breadFor(game.world.stacks.values(), player)) {
          throw new Error(`No bread to eat`);
        }
      } else {
        const thing = game.worldMap.things.find((t) => t.id === args.thingId);
        if (!thing || !withinReach(player.position, thing)) {
          throw new Error(`Not next to ${args.thingId}`);
        }
        if (berriesOf(game.world.things, thing.id) <= 0) {
          throw new Error(`${args.thingId} is bare`);
        }
        const eater = game.world.eaterOf(thing.id);
        if (eater && eater.id !== player.id) {
          throw new Error(`Someone else is eating at ${args.thingId}`);
        }
      }
      if (player.hunger.value >= 100) {
        throw new Error(`Already full`);
      }
      stopPlayer(player);
      player.stopWork(game, 'stopped');
      player.eating = args.thingId === undefined ? { breadLeft: EAT_BREAD_MS } : { thingId: args.thingId };
      player.commitment = {
        kind: 'eat',
        since: now,
        ...(args.label ? { label: args.label } : {}),
        ...(args.because ? { because: args.because } : {}),
      };
      return null;
    },
  }),
  // Take from the stack within reach, or fill the buckets (`kind` water, town-ryd.4), and put what
  // is carried on the ground (town-ryd.1). They take no time, and end nothing the player is doing. The player API refuses first, with the
  // reason; this covers what changed in between.
  grab: inputHandler({
    args: { playerId, kind: v.optional(v.string()), count: v.optional(v.number()) },
    handler: (game, now, args) => {
      const player = carrier(game, args.playerId);
      if (args.kind === WATER) {
        const fill = planFill(game.world.things, player, waterFor(game, player), args.count);
        if (!fill.ok) {
          throw new Error(`Can't grab water: ${fill.reason}`);
        }
        applyFill(game.world.things, player, fill);
        return null;
      }
      const plan = planGrab(game.world.stacks.values(), player, args.kind, args.count);
      if (!plan.ok) {
        throw new Error(`Can't grab: ${plan.reason}`);
      }
      applyGrab(game.world.stacks, player, plan);
      player.logPickedUp(game, plan.stack, plan.taken);
      return null;
    },
  }),
  drop: inputHandler({
    args: { playerId, count: v.optional(v.number()) },
    handler: (game, now, args) => {
      const player = carrier(game, args.playerId);
      const plan = planDrop(game.world.stacks, player, args.count);
      if (!plan.ok) {
        throw new Error(`Can't drop: ${plan.reason}`);
      }
      const { kind } = plan.onTile;
      const before = lying(game.world.stacks.values(), kind);
      applyDrop(game.world.stacks, player, plan);
      player.logPutDown(game, before, { kind, count: plan.put });
      return null;
    },
  }),
  // Put what is carried into a barrel or an oven within reach (town-ryd.4, town-ryd.6). As grab.
  put: inputHandler({
    args: { playerId, into: v.string(), count: v.optional(v.number()) },
    handler: (game, now, args) => {
      const player = carrier(game, args.playerId);
      const plan = planPut(game.worldMap.things, game.world.things, player, args.into, args.count);
      if (!plan.ok) {
        throw new Error(`Can't put: ${plan.reason}`);
      }
      const { id, kind: into } = plan.thing;
      const what = player.carrying!.kind;
      const there = heldIn(game.world.things, id, what);
      applyPut(game.world.things, player, plan);
      if (into === OVEN) notePut(game.world.putBy, id, what, there, [{ character: player.human!, count: plan.put }]);
      return null;
    },
  }),
  // Into and out of their own store within reach (town-3fb.4). As grab. `store`: the kind of store they were
  // told of. It goes into the history, told to nobody.
  deposit: inputHandler({
    args: { playerId, store: v.string(), count: v.optional(v.number()) },
    handler: (game, now, args) => {
      const player = carrier(game, args.playerId);
      const near = storesInReach(game.worldMap.things, player).filter((s) => s === args.store);
      const plan = planDeposit(near, game.world.stores, player, args.count);
      if (!plan.ok) {
        throw new Error(`Can't deposit: ${plan.reason}`);
      }
      applyDeposit(game.world.stores, player, plan);
      game.log({ kind: 'storePut', playerId: player.id, character: player.human!, store: plan.store, what: plan.kind, count: plan.put });
      return null;
    },
  }),
  withdraw: inputHandler({
    args: { playerId, store: v.string(), kind: v.string(), count: v.optional(v.number()) },
    handler: (game, now, args) => {
      const player = carrier(game, args.playerId);
      const near = storesInReach(game.worldMap.things, player).filter((s) => s === args.store);
      const plan = planWithdraw(near, game.world.stores, player, args.kind, args.count);
      if (!plan.ok) {
        throw new Error(`Can't withdraw: ${plan.reason}`);
      }
      applyWithdraw(game.world.stores, player, plan);
      game.log({ kind: 'storeTaken', playerId: player.id, character: player.human!, store: plan.store, what: plan.kind, count: plan.taken });
      return null;
    },
  }),
  // Sell what is carried to what buys within reach (town-3fb.3). As grab. `kind` and `count`: what the
  // player was told is sold; `unsold`: how many more they offered. It goes into the history, told to nobody.
  sell: inputHandler({
    args: { playerId, kind: v.string(), count: v.number(), unsold: v.optional(v.number()) },
    handler: (game, now, args) => {
      const player = carrier(game, args.playerId);
      const who = { playerId: player.id, character: player.human! };
      const gone = dayGone(game.world.clock);
      const today = boughtToday(game.world.bought, game.world.clock);
      if (player.carrying && player.carrying.kind !== args.kind) {
        throw new Error(`Can't sell: otherKind`);
      }
      const plan = planSell(game.worldMap.things, today, player, args.count);
      if (!plan.ok) {
        // The last of it went to another after they were told it is sold.
        if (plan.reason === 'enough') game.log({ kind: 'saleRefused', ...who, buyer: plan.buyer, what: args.kind, count: args.count, gone });
        throw new Error(`Can't sell: ${plan.reason}`);
      }
      applySell(today, player, plan);
      game.world.bought = today;
      const { buyer, kind, sold, paid } = plan;
      const unsold = plan.unsold + (args.unsold ?? 0);
      game.log({ kind: 'sold', ...who, buyer, what: kind, count: sold, coins: paid, gone, left: wants(today, buyer, kind), ...(unsold ? { unsold } : {}) });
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
  // player's arms, or on a tile, in place of what is there (town-ryd.1); `age`: see stacks.ts.
  placeStack: inputHandler({
    args: {
      kind: v.string(),
      count: v.number(),
      age: v.optional(v.number()),
      to: v.union(v.object({ playerId }), point),
    },
    handler: (game, now, { kind, count, age, to }) => {
      const stack = { kind, count, ...(age ? { age } : {}) };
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
  // an oven flour, a thing holds (town-ryd.4, town-ryd.6).
  setContents: inputHandler({
    args: { thingId: v.string(), water: v.optional(v.number()), flour: v.optional(v.number()) },
    handler: (game, now, { thingId, ...held }) => {
      for (const [kind, count] of Object.entries(held)) {
        if (count === undefined) continue;
        setHeld(game.world.things, thingId, kind, count);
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
  // Mill all the wheat carried, at a windmill within reach (town-ryd.5), and bake bread at an oven
  // within reach (town-ryd.6), one after another, `count` of them or as many as can be. As farm
  // work: the player API refuses first, with the reason; this covers what changed in between.
  mill: inputHandler({
    args: { playerId, because: v.optional(v.string()) },
    handler: (game, now, args) => {
      startWork(game, now, args, (player) => {
        const plan = planMill(game.worldMap.things, player);
        if (!plan.ok) {
          throw new Error(`Can't mill: ${plan.reason}`);
        }
        return { crafting: { doing: 'milling', worked: 0 } };
      });
      return null;
    },
  }),
  bake: inputHandler({
    args: { playerId, count: v.optional(v.number()), because: v.optional(v.string()) },
    handler: (game, now, args) => {
      startWork(game, now, args, (player) => {
        const plan = planBake(game.worldMap.things, game.world.things, player, (id) => game.world.bakerAt(id)?.id);
        if (!plan.ok) {
          throw new Error(`Can't bake: ${plan.reason}`);
        }
        const count = args.count === undefined ? {} : { count: args.count };
        return { crafting: { doing: 'baking', thingId: plan.thing.id, left: LOAF_MS, done: 0, ...count } };
      });
      return null;
    },
  }),
  // Till a tile of grass, their own or one next to it (town-ryd.2). As with eating, the player API
  // refuses first, with the reason; this covers what changed in between, here and below.
  till: inputHandler({
    args: { playerId, x: v.number(), y: v.number(), because: v.optional(v.string()) },
    handler: (game, now, args) => {
      startWork(game, now, args, (player) => {
        const { x, y } = args;
        const here = tileAt(player.position);
        if (Math.abs(x - here.x) > 1 || Math.abs(y - here.y) > 1) {
          throw new Error(`(${x}, ${y}) is out of reach`);
        }
        const problem = player.carrying ? { reason: 'armsFull' } : player.tillProblem(game, x, y);
        if (problem) {
          throw new Error(`Can't till: ${problem.reason}`);
        }
        return { tilling: { x, y, left: TILL_MS } };
      });
      return null;
    },
  }),
  // Sow the bare soil within reach, and reap what is ripe there, tile after tile (town-ryd.3).
  plant: inputHandler({
    args: { playerId, crop: v.string(), because: v.optional(v.string()) },
    handler: (game, now, args) => {
      startWork(game, now, args, (player) => {
        const plan = planSow(game.world.soil, player);
        if (!CROPS[args.crop] || !plan.ok) {
          throw new Error(`Can't plant ${args.crop}${plan.ok ? '' : `: ${plan.reason}`}`);
        }
        return { farming: { doing: 'planting', crop: args.crop, left: SOW_MS, done: 0 } };
      });
      return null;
    },
  }),
  harvest: inputHandler({
    args: { playerId, because: v.optional(v.string()) },
    handler: (game, now, args) => {
      startWork(game, now, args, (player) => {
        const plan = planReap(game.world.soil, player);
        if (!plan.ok) {
          throw new Error(`Can't harvest: ${plan.reason}`);
        }
        return { farming: { doing: 'harvesting', crop: plan.holding.kind, left: REAP_MS, done: 0, gained: 0 } };
      });
      return null;
    },
  }),
  // Host and development only (`testing:setSoil`, which checks it first): the soil of every tile of
  // a rectangle that can be tilled, in place of what is there (town-ryd.2, town-ryd.3).
  setSoil: inputHandler({
    args: {
      x: v.number(),
      y: v.number(),
      x1: v.number(),
      y1: v.number(),
      state: v.union(v.literal('none'), v.literal('bare'), v.literal('sown'), v.literal('growing'), v.literal('ripe')),
      crop: v.string(),
    },
    handler: (game, now, { x, y, x1, y1, state, crop }) => {
      for (let cx = x; cx <= x1; cx++) {
        for (let cy = y; cy <= y1; cy++) {
          const plot = groundProblem(game.worldMap, cx, cy) ? undefined : plotIn(cx, cy, state, crop);
          if (plot) game.world.soil.set(plot.id, plot);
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
        movePlayer(game, now, player, args.destination);
        player.commitment = {
          kind: 'walk',
          since: now,
          ...(args.label ? { label: args.label } : {}),
          ...(args.because ? { because: args.because } : {}),
        };
      } else {
        stopPlayer(player);
        if (player.commitment?.kind === 'walk' || player.commitment?.kind === 'eat') delete player.commitment;
      }
      return null;
    },
  }),
};
