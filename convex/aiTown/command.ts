// A player's command, declared once (town-gko.2): its arguments, and how it is planned and applied on plain
// data. Each domain module declares its own (`sellCommands`, `storeCommands`, `tradeCommands`), and
// commands.ts lists them all. The engine's input is made from the declaration (`engineInputs`), and the
// player API, which answers before the engine has applied the commands queued, replays those from it on copies
// (`replay`). So neither knows any of them by name, and the two can't come to differ.

import { ObjectType, PropertyValidators, v } from 'convex/values';
import type { Actor } from './actor';
import type { Bought } from './buyers';
import type { Chapter } from './chapter';
import type { Clock } from './clock';
import type { Shelves } from './shelves';
import type { Debt } from './debt';
import type { Soil } from './fields';
import type { Game } from './game';
import type { Happened } from './happenings';
import { parseGameId } from './ids';
import type { Job, JobPost } from './job';
import type { KeptFor } from './kept';
import type { Merchant } from './merchant';
import type { Winter } from './winter';
import { playerName } from './names';
import type { Placed } from './placed';
import type { Rejoined } from './player';
import type { Rents } from './rents';
import { HANDS, Helpless, helpless, isHands } from './rest';
import type { Stack } from './stacks';
import type { Stores } from './stores';
import type { PutBy } from './putBy';
import type { ThingDef, ThingState } from './things';
import type { Permission } from './permissions';
import type { Offer } from './trades';
import type { SerializedWorldMap } from './worldMap';

/** What commands are planned on, and change: in the engine the world itself, in the replay copies. */
export type Town = {
  // What outlives the command that made it is world state, a field here: offers, and debts.
  // `stacks`: what lies on the ground; `things`: what is in or on a thing, by its id (a barrel's water); `placed`: what
  // players put down, by its id.
  world: {
    clock?: Clock;
    bought?: Bought;
    rents?: Rents;
    stores: Stores;
    offers: Offer[];
    debts: Debt[];
    /** The jobs of the chapter running, or of the last one, in the order they were taken. */
    jobs: Job[];
    /** Those of the chapter put up on the board for anyone, taken since or not. */
    posts: JobPost[];
    /** What characters let others do with what is theirs. */
    allowed: Permission[];
    kept: KeptFor;
    chapterNow: Chapter;
    stacks: Map<string, Stack>;
    things: Map<string, ThingState>;
    soil: Soil;
    placed: Map<string, Placed>;
    /** Who put what is in a thing there (putBy.ts); of what lies on the ground, the engine alone keeps it. */
    putBy: PutBy;
    /** What characters have on counters (counters.ts). */
    counters: Shelves;
    /** The visiting merchant (merchant.ts), in a chapter that they come in. */
    merchant?: Merchant;
    /** The hard winter announced (winter.ts). */
    winter?: Winter;
    /** The day of one that is still to be announced (`World.moveClock`). */
    winterSet?: number;
  };
  /** When it is, on the wall clock: in the replay, when the command was queued. */
  now: number;
  /** Where things are now, those that players put up among them. */
  readonly things: ThingDef[];
  /** The ground itself, for where open water is (water.ts) and what can be tilled (farming.ts); undefined: no map is loaded. */
  readonly map?: SerializedWorldMap;
  /**
   * To be called once `world.placed` has changed: `things` and `map` are as it is now. Whoever stands where the ground is blocked
   * then is moved aside by the engine alone: in the player API's replay they are where they were until it has. Only placing
   * furniture blocks any at once (furnishing.ts), a cell or two in a room, where nobody is moved further than they reach; a building
   * is raised by work that takes time.
   */
  rejoin: (why: Rejoined) => void;
  /** Whether something can lie on a tile, for goods put down where someone is. */
  canLie: (who: Pick<Actor, 'inside'>) => (x: number, y: number) => boolean;
  /** undefined: not in the town. */
  playerOf: (id: string) => Actor | undefined;
  /** Everyone in the town. */
  players: () => Iterable<Actor & { id: string }>;
  /** What someone in the town is called. */
  nameOf: (id: string) => string;
  /** The conversation two players are in together. */
  talkOf: (a: string, b: string) => string | undefined;
  /** Whether a player is in a conversation, or walking over to one. */
  inTalk: (id: string) => boolean;
  /** Whether a yes has been said and one of the two is still walking over to the other. */
  meeting: (id: string) => boolean;
};

type AnyPlan = { ok: true } | { ok: false; reason: string };

export type Command<Args extends PropertyValidators, Plan extends AnyPlan> = {
  /** Of the input as it is queued: one queued by the release before must still pass. */
  args: Args;
  /** What it would do, or why not; it changes nothing. */
  plan: (town: Town, args: ObjectType<Args>) => Plan;
  /**
   * Does it. What it changes is in `town` alone, and nothing is told or logged here. If it started, ended or
   * moved on something that outlives it, it answers with what happened: what follows is in happenings.ts.
   */
  apply: (town: Town, args: ObjectType<Args>, plan: Plan & { ok: true }) => Happened[] | void;
  /**
   * The stores that players put up whose goods it works with, by their ids. A request reads none that it has nothing to do with,
   * so a command that takes from one, puts into one, or takes one down has to say so, for the player API's replay of it.
   */
  stores?: (town: Town, args: ObjectType<Args>) => string[];
  /** In the engine only, once it is applied: what is logged of a command that is over at once. */
  applied?: (game: Game, args: ObjectType<Args>, plan: Plan & { ok: true }) => void;
  /** In the engine only: what is logged of one refused. */
  refused?: (game: Game, args: ObjectType<Args>, plan: Plan & { ok: false }) => void;
  /** The error the engine keeps with a refused input; undefined: the usual one. */
  error?: (args: ObjectType<Args>, plan: Plan & { ok: false }) => string | undefined;
  /** Why it is refused, in words (refusals.ts), of the reasons that are its own and not of the hands (`HANDS`). */
  refusal?: (args: ObjectType<Args>, plan: Exclude<Plan & { ok: false }, { reason: keyof typeof HANDS }>, town: Town) => string;
};

/** Declares a command; it only helps the type checker. */
export const command = <Args extends PropertyValidators, Plan extends AnyPlan>(def: Command<Args, Plan>) => def;

// What the player was answered is done, sent with a command by the player API. If the engine then refuses it, they
// are told so, and why (the event `notDone`, town-gko.5). Absent: nobody was answered (a host's input, or one
// queued by the release before), and nobody is told. `character`: whose it is, should they have left by then.
// `what` and `count`: of the goods it is about, if it is about any.
const ANSWERED = { answered: v.optional(v.object({ character: v.string(), what: v.optional(v.string()), count: v.optional(v.number()), into: v.optional(v.string()) })) };
/** Declares a command that a player is answered at once is done: it says why it is refused, for when it then is not. */
export const answeredAtOnce = <Args extends PropertyValidators, Plan extends AnyPlan>(def: Command<Args, Plan> & Required<Pick<Command<Args, Plan>, 'refusal'>>) => ({
  ...def,
  args: { ...def.args, ...ANSWERED },
});

/**
 * Of a command that is about one thing within reach, `at`: its id, as its player was told of it. The engine does it to that one or
 * not at all, though another is nearer by then: they walk on, and what they were told of may be gone. Absent: one queued by the
 * release before, which is for the nearest.
 */
const AT = { at: v.optional(v.string()) };
/** The town with nothing in it but that one. */
const onlyAt = (town: Town, at: string | undefined): Town => (at === undefined ? town : Object.create(town, { things: { value: town.things.filter((t) => t.id === at) } }));
/** Declares a command that a player is answered at once is done, to one thing within reach (`AT`). The type checker asks the player API to say which (`sendInput`). */
export const aimedAtOnce = <Args extends PropertyValidators, Plan extends AnyPlan>({ plan, stores, ...def }: Command<Args, Plan> & Required<Pick<Command<Args, Plan>, 'refusal'>>) => {
  type Aim = ObjectType<Args> & { at?: string };
  return {
    ...answeredAtOnce({ ...def, plan }),
    args: { ...def.args, ...ANSWERED, ...AT },
    plan: (town: Town, args: Aim) => plan(onlyAt(town, args.at), args),
    ...(stores ? { stores: (town: Town, args: Aim) => stores(onlyAt(town, args.at), args) } : {}),
    aimed: true as const,
  };
};

/** Why someone can do nothing with their hands. */
export type NoHands = 'noPlayer' | 'lifting' | Helpless;
/** Whether it is that they are out cold, or down. */
export const isDown = (reason: string): reason is Helpless => reason === 'asleep' || reason === 'fainted' || reason === 'collapsed';

/** Who does something with their hands: a CLI player, awake and on their feet, with nobody in their arms. */
export function handsOf(town: Town, playerId: string): { ok: true; who: Actor } | { ok: false; reason: NoHands } {
  const who = town.playerOf(playerId);
  if (!who?.human) return { ok: false, reason: 'noPlayer' };
  const out = helpless(who) ?? (who.lifting === undefined ? undefined : 'lifting');
  return out ? { ok: false, reason: out } : { ok: true, who };
}

/** Whose it was, for the town's own log. */
export const doer = (game: Game, playerId: string) => ({ playerId, character: game.world.players.get(parseGameId('players', playerId))!.human! });

function usualError(name: string, playerId: string, reason: string) {
  if (reason === 'noPlayer') return `No CLI player ${playerId}`;
  if (isDown(reason)) return `Can't carry while ${reason}`;
  return `Can't ${name}: ${reason}`;
}

/** The town as the engine has it: the world itself. */
export const townOf = (game: Game, now: number): Town => ({
  world: game.world,
  now,
  get things() {
    return game.worldMap.things;
  },
  get map() {
    return game.worldMap;
  },
  rejoin: (why) => game.rejoin(why),
  canLie: game.canLie,
  playerOf: (id) => game.world.players.get(parseGameId('players', id)),
  players: () => game.world.players.values(),
  nameOf: (id) => playerName(game.playerDescriptions, id),
  talkOf: (a, b) =>
    [...game.world.conversations.values()].find((c) => [a, b].every((id) => c.participants.get(parseGameId('players', id))?.status.kind === 'participating'))?.id,
  inTalk: (id) => {
    const player = game.world.players.get(parseGameId('players', id));
    return !!player && !!(game.world.activeConversation(player.id) || game.world.walkingConversation(player));
  },
  meeting: (id) => {
    const player = game.world.players.get(parseGameId('players', id));
    const conversation = player && game.world.walkingConversation(player);
    return !!conversation?.meetingApart(game);
  },
});

type AnyCommand = {
  args: PropertyValidators;
  stores?: (town: Town, args: any) => string[];
  plan: (town: Town, args: any) => AnyPlan;
  apply: (town: Town, args: any, plan: any) => Happened[] | void;
  applied?: (game: Game, args: any, plan: any) => void;
  refused?: (game: Game, args: any, plan: any) => void;
  error?: (args: any, plan: any) => string | undefined;
  refusal?: (args: any, plan: any, town: Town) => string;
};

/** The engine's inputs for some commands: each planned as the world is now and applied, and then what follows from it. */
export function engineInputs<Commands extends Record<string, AnyCommand>>(commands: Commands) {
  const input = ([name, def]: [string, AnyCommand]) => {
    const handler = (game: Game, now: number, args: any): null => {
      const town = townOf(game, now);
      const plan = def.plan(town, args);
      if (!plan.ok) {
        def.refused?.(game, args, plan);
        const { reason } = plan;
        if (args.answered && def.refusal) {
          const { character, ...done } = args.answered;
          const why = isHands(reason) ? HANDS[reason] : def.refusal(args, plan, town);
          game.happened([{ what: 'notDone', playerId: args.playerId, character, notDone: { command: name, ...done, reason, why } }]);
        }
        throw new Error(def.error?.(args, plan) ?? usualError(name, args.playerId, plan.reason));
      }
      game.happened(def.apply(town, args, plan) ?? []);
      def.applied?.(game, args, plan);
      return null;
    };
    return [name, { args: def.args, handler }];
  };
  return Object.fromEntries(Object.entries(commands).map(input)) as {
    [Name in keyof Commands]: { args: Commands[Name]['args']; handler: (game: Game, now: number, args: ObjectType<Commands[Name]['args']>) => null };
  };
}

/** What a queued command will do, done on copies, with nothing following from it; nothing, if it will be refused. `readStores` has the goods in these stores with the town's. */
export async function replay(def: AnyCommand, town: Town, args: unknown, readStores: (ids: string[]) => Promise<void>) {
  if (def.stores) await readStores(def.stores(town, args));
  const plan = def.plan(town, args);
  if (plan.ok) def.apply(town, args, plan);
}
