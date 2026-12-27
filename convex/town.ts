// Token-authenticated player API for external (CLI) players.
//
// A CLI signs in for one character (convex/auth.ts, `town login`) and gets an access token. Every
// public function here takes that token, resolves it through its session to a `characters`
// document and only ever acts on that character's own player in the default world. A player's
// engine `tokenIdentifier` (the public `human` field of a world player) is the character's _id,
// which is not secret: knowing it grants nothing, since authentication is always by token.

import { ConvexError, v } from 'convex/values';
import {
  DatabaseReader,
  DatabaseWriter,
  MutationCtx,
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from './_generated/server';
import { Doc, Id } from './_generated/dataModel';
import { internal } from './_generated/api';
import { characters, Descriptions } from '../data/characters';
// The town's own size: the grid is wider, for the rooms inside buildings (areas.ts).
import { mapheight, townwidth as mapwidth } from '../data/town-map';
import { areaAt, areaName } from './aiTown/areas';
import { engineInsertInput } from './engine/abstractGame';
import { InputArgs, InputNames } from './aiTown/inputs';
import { keepWorldAlive } from './world';
import {
  approachCell,
  DIRECTIONS,
  canSeePlayer,
  compassDirection,
  findTarget,
  matchName,
  viewFrom,
  inSight,
  visiblePlayerIds,
  visionRules,
  walkTarget,
} from './aiTown/vision';
import { groundOf } from './aiTown/mapRefresh';
import { isRoad } from './aiTown/routes';
import { shortestWalk } from './aiTown/meeting';
import {
  checkInvite,
  deriveConversationState,
  partnerIn,
  sortConversations,
  viewerSide,
} from './aiTown/conversationState';
import { eventLogStatus, listen as listenForEvents, logNow, readDelivered, streamRunning } from './aiTown/eventLog';
import { recordMessage } from './aiTown/perception';
import {
  BREAD,
  Carrying,
  STACK_KINDS,
  Stack,
  WATER,
  WOOD,
  RAW_FISH,
  foodFor,
  BAKED_POTATO,
  BERRIES,
  BLUEBERRY_MUFFIN,
  COOKED_FISH,
  FISH_STEW,
  FISH_TACOS,
  PUMPKIN_PIE,
  PUMPKIN_SOUP,
  checkCount,
  dropAll,
  droppedText,
  isStackKind,
  knowsStack,
  planDrop,
  planGrab,
  Shown,
  shown,
  some,
  spills,
  stackKindOf,
  told,
  toldTo,
  wordFor,
} from './aiTown/stacks';
import {
  BARREL,
  CONTAINERS,
  OVEN,
  applyFill,
  applyPut,
  barrelWord,
  goodsIn,
  knowsTaken,
  meansWater,
  ovenWord,
  planFill,
  planPut,
  thingsInReach,
  waterSource,
} from './aiTown/containers';
import { positionAt } from './aiTown/movement';
import { WINDMILL, doingSince, planMill, seenAt, workOf, workerAt } from './aiTown/crafting';
import { FOODS, isFood } from './aiTown/foods';
import { MakePlan, Recipe, RECIPES, askedAs, foodNamed, foodsMade, madeBy, makerAt, planMake, whatToMake } from './aiTown/recipes';
import { applyPick, planPick } from './aiTown/picking';
import { RENTS, applyRent, feesDue, isRented, planRent, rentRefusal, rentedText } from './aiTown/rents';
import { FishPlan, planFish } from './aiTown/fishing';
import { seedOf } from './aiTown/chance';
import { FIRE_PIT, fireShown } from './aiTown/fires';
import { ChopPlan, planChop } from './aiTown/chopping';
import { isFelled } from './aiTown/trees';
import { mapNow } from './aiTown/mapNow';
import { loadMap, loadMaps, statesIn } from './aiTown/loadMap';
import type { SerializedWorldMap } from './aiTown/worldMap';
import { waterInReach, waterInView } from './aiTown/water';
import { Run, cropToPlant, directionOf, otherFieldsText, tileAt } from './aiTown/farming';
import { cellsOfRun, farmingCommands } from './aiTown/farmingCommands';
import { fieldOfWork } from './aiTown/fieldWork';
import { Field, Soil, fieldName } from './aiTown/fields';
import { rowsNow } from './aiTown/asOf';
import { loadRows, loadStored } from './aiTown/rows';
import { CROPS, isBare, thirst } from './aiTown/soil';
import { aThing, listNames, playerName, SOMEONE } from './aiTown/names';
import {
  BED,
  BERRY_BUSH,
  DOOR,
  SOIL,
  ThingInView,
  ThingState,
  berriesOf,
  describeThing,
  fieldFor,
  isCoinsThing,
  isFarmThing,
  isThingKind,
  kindOf,
  nearestSpot,
  spotOf,
  theThing,
  thingWithinReach,
  thingsInView,
  whereIs,
  seatingWithinReach,
  ThingDef,
} from './aiTown/things';
import {
  DEFAULT_RECALL,
  MAX_RECALL,
  RECALL_OVERFETCH,
  RecallMode,
  checkMemory,
  closeCommitment,
  foldMemories,
  keepMemory,
  listFading,
  memoryPlace,
  mentioned,
  minRelevance,
  openCommitment,
} from './playerMemory/store';
import { fadingCount, hasMemoriesOf, memoryKey, openCommitments, readTownClock, townClock } from './playerMemory/core';
import { fetchEmbedding } from './util/llm';
import { freshHunger, hungerState, hungerView, isFainted, secondsUntilAwake, upFromFaint } from './aiTown/hunger';
import { socialState } from './aiTown/social';
import { CRITICAL_WORDS, storedLevel } from './aiTown/needs';
import { BUYERS, Bought, STAND, applySell, boughtToday, goodsBought, isBuyer, planSell } from './aiTown/buyers';
import { FISHING_SPOT, STUMP, TREE, hasFront, isAtWrongSide, isStoodOn, withinReach } from './aiTown/reach';
import { energyState } from './aiTown/energy';
import { freshHealth, healthState } from './aiTown/health';
import { SavedMood, feelingsView, moodWord } from './aiTown/mood';
import { DRAUGHTS_TABLE, SEATING_KINDS, freeChair, isSeating, sittersAt } from './aiTown/seating';
import { draughtsView, gameOf, legalView, mustStaySeated, pairOf, playingText } from './aiTown/draughts';
import { closeEnough } from './aiTown/conversation';
import { moveNamed } from './aiTown/draughtsRules';
import { HANDS, SLEEP_SPOTS, canGetUp, isHands, maySleep, outCold, outColdText, sleptOut } from './aiTown/rest';
import { dayGone, timeView } from './aiTown/clock';
import {
  CHEST,
  STORED_KINDS,
  STORES,
  Stores,
  applyDeposit,
  applyWithdraw,
  isStore,
  loadStores,
  planDeposit,
  planWithdraw,
  storeView,
  storedView,
  storesInReach,
} from './aiTown/stores';
import { distance } from './util/geometry';
import { applyPay, cantPay, chapterToday, debtsView, isOpen, owing, planPay, writeDown } from './aiTown/debts';
import type { Debt } from './aiTown/debt';
import { cantPayText, owedText, paidText } from './aiTown/debtWords';
import {
  COINS,
  GivenItem,
  OFFER_MS,
  Offer,
  Side,
  applyTrade,
  asOffered,
  endOf,
  handsReach,
  lacking,
  offerView,
  overText,
  knowsTerms,
  unknownGoods,
  planTrade,
  readSide,
  replacedBy,
  sideText,
  termsText,
  tradedText,
  traded,
} from './aiTown/trades';
import { countHeld } from './aiTown/belongings';
import { Town, replay } from './aiTown/command';
import { COMMANDS, isCommand } from './aiTown/commands';
import { BOOKS, WHICH_BOOK, applyBuy, bookRefusal, boughtBookText, planBuy, planRead, shelfEffect } from './aiTown/books';
import { BOARD, BOOKSHELF, READABLES, Section, boardSections, debtsSection, isReadable, loadBoard, withWaiting } from './aiTown/board';
import { putDownWork } from './aiTown/work';
import { InSpirits, spiritsOf, spiritsText } from './aiTown/workSpeed';
import { NO_STORE, pickRefusal, bakeRefusal, chopRefusal, collectRefusal, cookRefusal, depositRefusal, dropRefusal, fillRefusal, fishRefusal, grabRefusal, harvestRefusal, millRefusal, plantRefusal, putRefusal, sellRefusal, tillRefusal, waterRefusal, withdrawRefusal } from './aiTown/refusals';
import { KEPT_SOMEWHERE, applyCollect, atBoard, coinsWaiting, keptItems, keptText, loadKept, planCollect } from './aiTown/kept';
import { Chapter, beganWhileAway, coinsAway, coinsText, hasVisited, loadChapter, standingView } from './aiTown/chapter';
import { Remembered, findRemembered } from './aiTown/lately';
import { Commitment, SHIELDS, WORK_COMMITMENTS, WaitCondition, activityIn, checkBecause, waitText } from './aiTown/commitment';
import { effectsDue } from './aiTown/salience';
import { GROUP_MAX } from './aiTown/group';
import { HUMAN_IDLE_TOO_LONG, MAX_HUMAN_PLAYERS } from './constants';
import {
  COINS_CONTRACT,
  DEALS_CONTRACT,
  FISHING_CONTRACT,
  FOODS_CONTRACT,
  WOOD_CONTRACT,
  FIRE_CONTRACT,
  HEALTH_CONTRACT,
  ECONOMY_CONTRACT,
  WORK_SPEED_CONTRACT,
  FIELDS_CONTRACT,
  DRAUGHTS_CONTRACT,
  FARMING_CONTRACT,
  FEELINGS_CONTRACT,
  MOOD_CONTRACT,
  EPIC_CONTRACT,
  SERVED_CONTRACTS,
  SERVER_VERSION,
  assertContract,
  DREAM_CONTRACT,
  COMMITMENTS_CONTRACT,
  REST_CONTRACT,
  contractLine,
  knows,
  speaksAtLeast,
  serverBuild,
  verdictFor,
} from './contract';
import { Importance, importanceNumber, readImportance } from './playerMemory/importance';
import {
  MAX_MESSAGE_LENGTH,
  MAX_PERSONA_LENGTH,
  MAX_TOKEN_LENGTH,
  hashToken,
  round2,
  sameName,
  validatePlayerName,
} from './util/playerToken';

// Heartbeats only send a `touch` input to the engine when the player hasn't done
// anything for this long, so frequent heartbeats stay cheap.
const TOUCH_INTERVAL = Math.min(60_000, HUMAN_IDLE_TOO_LONG / 4);

type WorldDoc = Doc<'worlds'>;
type WorldPlayer = WorldDoc['players'][number];
type WorldConversation = WorldDoc['conversations'][number];

// ---------------------------------------------------------------------------
// Used by sign-in (convex/auth.ts)
// ---------------------------------------------------------------------------

// Whether a character is in the town now.
export async function inTown(db: DatabaseReader, character: Doc<'characters'>) {
  const worldStatus = await defaultWorldStatus(db);
  const world = worldStatus && (await db.get(worldStatus.worldId));
  return !!(world && findMe(world, character));
}

// Take a character out of the town (signed out, removed or deleted by the host, or logged out),
// with its listener's hold (a running stream stops on its next read: town-bdq).
export async function takeOutOfTown(ctx: MutationCtx, character: Doc<'characters'>) {
  const worldStatus = await defaultWorldStatus(ctx.db);
  const world = worldStatus && (await ctx.db.get(worldStatus.worldId));
  const me = world && findMe(world, character);
  if (worldStatus && me) {
    await sendInput(ctx, worldStatus, 'leave', { playerId: me.id });
  }
  for (const lease of await ctx.db
    .query('listeners')
    .filter((q) => q.eq(q.field('player'), character._id))
    .collect()) {
    await ctx.db.delete(lease._id);
  }
}

/** The host deletes a character (town-gko.5): what the world has of them goes, once they have left it. */
export async function forgetCharacter(ctx: MutationCtx, character: Id<'characters'>) {
  const worldStatus = await defaultWorldStatus(ctx.db);
  if (worldStatus) await sendInput(ctx, worldStatus, 'forgetCharacter', { character });
}

// ---------------------------------------------------------------------------
// Player API (public, token-authenticated)
//
// Every player function takes `contract`, the player contract the calling CLI needs
// (convex/contract.ts), and refuses a contract this server does not serve before doing anything.
// It is optional so CLIs from before versions, which were built for 0.1.0, keep working.
// ---------------------------------------------------------------------------

// This server's version and build and the contracts it serves, with a verdict for the contract a
// CLI needs. Public and without a token, for `town --version`. `signIn` is where `town login` finds
// the sign-in endpoints (/auth/*) and page (/login): on a deployment, the same address.
export const version = query({
  args: { contract: v.optional(v.string()) },
  handler: async (_ctx, args) => ({
    server: { version: SERVER_VERSION, build: serverBuild() },
    contracts: SERVED_CONTRACTS,
    signIn: (process.env.TOWN_SITE_URL || process.env.CONVEX_SITE_URL || '').replace(/\/+$/, '') || null,
    ...verdictFor(args.contract),
  }),
});

export const join = mutation({
  args: {
    token: v.string(),
    contract: v.optional(v.string()),
    persona: v.optional(v.string()),
    character: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
    const { worldStatus, world } = await loadDefaultWorld(ctx.db);
    assertNotPaused(worldStatus);
    if (findMe(world, tokenDoc)) {
      throw new ConvexError('You are already in the town');
    }
    if (args.persona !== undefined && args.persona.length > MAX_PERSONA_LENGTH) {
      throw new ConvexError(`Persona must be at most ${MAX_PERSONA_LENGTH} characters`);
    }
    if (args.character !== undefined && !characters.some((c) => c.name === args.character)) {
      throw new ConvexError(
        `Unknown character "${args.character}". Choose one of: ${characters
          .map((c) => c.name)
          .join(', ')}`,
      );
    }
    const humans = world.players.filter((p) => p.human).length;
    if (humans >= MAX_HUMAN_PLAYERS) {
      throw new ConvexError(`The town is full (${MAX_HUMAN_PLAYERS} players at most)`);
    }
    const names = await loadPlayerInfo(
      ctx.db,
      world._id,
      world.players.map((p) => p.id),
    );
    for (const info of names.values()) {
      if (sameName(info.name, tokenDoc.name)) {
        throw new ConvexError(`Someone named "${info.name}" is already in the town`);
      }
    }

    const persona =
      args.persona !== undefined ? args.persona.trim() || undefined : tokenDoc.persona;
    let character = args.character ?? tokenDoc.character;
    if (!character || !characters.some((c) => c.name === character)) {
      character = await leastUsedLook(ctx.db, worldStatus, world);
    }
    // A visit starts (wall time, for `character`: town-3xm.1), and on the first one, the player's
    // start in the town.
    const now = Date.now();
    await ctx.db.patch(tokenDoc._id, {
      persona,
      character,
      ...(args.contract !== undefined ? { contract: args.contract } : {}),
      lastPlayed: now,
      visitStartedAt: now,
      ...(tokenDoc.startedAt === undefined && (!tokenDoc.character || !hasVisited(tokenDoc)) ? { startedAt: now } : {}),
    });

    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'join', {
      name: tokenDoc.name,
      character,
      description: playerDescription(tokenDoc.name, persona),
      tokenIdentifier: tokenDoc._id,
      // Hunger as they left it (town-3xm.1); a new player starts full.
      ...(tokenDoc.hunger ? { hunger: tokenDoc.hunger } : {}),
      // And social (town-a4x.1); a new character starts somewhere between 60 and 100.
      ...(tokenDoc.social ? { social: tokenDoc.social } : {}),
      // And energy (town-4rn.2), for a CLI that knows about rest only; a character new to it
      // starts with the energy of the time of day (town-4rn.12).
      ...(knows(args.contract, REST_CONTRACT) ? { rests: true, ...(tokenDoc.energy ? { energy: tokenDoc.energy } : {}) } : {}),
      // And mood (town-eno.1), for a CLI that knows about it; a character new to it starts neutral.
      ...(knows(args.contract, MOOD_CONTRACT) ? { moods: true, ...(tokenDoc.mood ? { mood: tokenDoc.mood } : {}) } : {}),
      // And health (town-0jt.1), for a CLI that knows about it; a character new to it is in full health.
      ...(knows(args.contract, HEALTH_CONTRACT) ? { health: tokenDoc.health ?? freshHealth() } : {}),
      // And their coins (town-3fb.2), kept whatever their CLI knows; a new character has none.
      ...(tokenDoc.coins ? { coins: tokenDoc.coins } : {}),
      // And the books they have bought (town-0jt.2).
      ...(tokenDoc.books ? { books: tokenDoc.books } : {}),
      // And the chapter they left in (town-3fb.1), so that they are told what they missed; of the one
      // running they are told each time (town-3fb.7), by a CLI that knows about chapters.
      ...(tokenDoc.chapter ? { chapter: tokenDoc.chapter } : {}),
      ...(hasVisited(tokenDoc) ? {} : { isNew: true }),
      ...(knows(args.contract, COINS_CONTRACT) ? {} : { unaware: true }),
      // And of their debts (epic town-g8u), by a CLI that is told of them.
      ...(knows(args.contract, DEALS_CONTRACT) ? { deals: true } : {}),
    });
    return null;
  },
});

export const look = query({
  args: { token: v.string(), contract: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
    const { world, worldStatus } = await loadDefaultWorld(ctx.db);
    const engine = await ctx.db.get(worldStatus.engineId);
    const me = findMe(world, tokenDoc);
    // Contract 0.4 and later (epic town-a4x): people are smart objects too, with what can be done.
    const epic = speaksAtLeast(args.contract, EPIC_CONTRACT);
    const info = await loadPlayerInfo(
      ctx.db,
      world._id,
      world.players.map((p) => p.id),
    );
    const nameOf = (playerId: string) => playerName(info, playerId);
    const agentPlayerIds = new Set(world.agents.map((a) => a.playerId));

    // Only what this player can see (town-lx6.2): nothing out of view is reported.
    // Stacks, what people carry and the soil (epic town-ryd), for a CLI that knows about them.
    const carry = knows(args.contract, FARMING_CONTRACT) ? await carryState(ctx.db, worldStatus.engineId, world) : undefined;
    const lookMap = me ? await mapAfter(ctx.db, world, carry) : null;
    const places = lookMap?.places ?? [];
    const carried = (playerId: string) => {
      const carrying = carry?.carrierOf(playerId)?.carrying;
      return carrying && knowsStack(args.contract, carrying.kind) ? { carrying: shown(carrying, args.contract) } : {};
    };
    // Someone working is seen at it (town-ryd.2, .3, .5 and .6), and someone eating a bread; who
    // eats at a bush is told with the bush. Of what their CLI has no word for, nothing.
    const working = (playerId: string) => {
      const activity = seenAt(carry?.carrierOf(playerId) ?? {});
      const since = activity && doingSince(activity);
      return activity && (!since || knows(args.contract, since)) ? { activity } : {};
    };
    // Who a player in sight plays draughts with (town-7lw.2): in view too, across the table. Someone
    // told of only for their invite isn't seen playing.
    const playing = (playerId: string) => {
      const them = world.players.find((p) => p.id === playerId);
      const game = knows(args.contract, DRAUGHTS_CONTRACT) && me && them && inSight(me, them) && gameOf(world.draughts, playerId);
      return game ? { playing: game.other === me?.id ? 'you' : nameOf(game.other) } : {};
    };
    const things = (me && lookMap ? thingsFrom(world, me, lookMap, (id) => playerName(info, id), undefined, carry, debtActionsOf(me, carry, args.contract), args.contract) : [])
      // Trees stand all about: one is told of within reach alone (town-8lk.2).
      .filter((t) => knowsThing(args.contract, t.kind) && (t.kind !== TREE || withinReach(me!.position, t)))
      .map((t) => fieldFor(t, args.contract))
      // An older CLI knows nothing of fires; an oven says what is in it all the same (town-8lk.6).
      .map(({ fire, burns, ...t }) => (knows(args.contract, FIRE_CONTRACT) ? { ...t, ...(fire ? { fire } : {}), ...(burns ? { burns } : {}) } : t))
      // Nor of fees (town-0jt.3): what they are for is not among its actions until it is paid, which it can't be.
      .map(({ rent, ...t }) => (!rent ? t : knows(args.contract, ECONOMY_CONTRACT) ? { ...t, rent } : { ...t, actions: t.actions.filter((a) => a !== 'rent') }));
    const view = me
      ? viewFrom({
          me,
          players: world.players,
          conversations: world.conversations,
          places,
          info: (playerId) => info.get(playerId),
          agentPlayerIds,
          map: { width: mapwidth, height: mapheight },
        })
      : { players: [], places: [] };
    if (!knows(args.contract, DRAUGHTS_CONTRACT)) for (const p of view.players) delete (p as { seated?: boolean }).seated;

    const lookFading =
      me && outCold(me) === 'asleep' && knows(args.contract, DREAM_CONTRACT)
        ? await fadingCount(ctx.db, tokenDoc._id, await readTownClock(ctx.db, tokenDoc._id, Date.now()))
        : 0;

    // The conversation's state comes from the server (conversationState.ts), the same for both
    // players, each with their own role; clients do not work it out from memberships.
    let conversation = null;
    // Pending invites are kept apart from conversations (town-vfd): every invite waiting for my
    // answer (oldest first) and my own invite waiting for an answer. `conversation` is the one I
    // am in, else my own invite, else the oldest invite to me.
    let invites: Array<{ id: string; with: { playerId: string; name: string }; at: number }> = [];
    let myInvite: { id: string; with: { playerId: string; name: string }; at: number } | null = null;
    let endings: Ending[] = [];
    const left: Array<{
      id: string;
      with: { playerId: string; name: string };
      at: number;
      until: number;
      secondsLeft: number;
      messages: Array<{ author: string; authorName: string; text: string; time: number }>;
    }> = [];
    if (me) {
      const sorted = sortConversations(world.conversations, me.id);
      const inviteView = (c: WorldConversation) => {
        const partner = partnerIn(c, me.id) ?? c.creator;
        return { id: c.id, with: { playerId: partner, name: nameOf(partner) }, at: c.created };
      };
      invites = sorted.incoming.map(inviteView);
      // Invites into a group (town-a4x.8), with who is in it.
      if (epic) {
        for (const c of world.conversations) {
          const a = (c.arrivals ?? []).find((x) => x.playerId === me.id && x.status === 'invited');
          if (!a) continue;
          const by = a.by ?? c.creator;
          invites.push({
            id: c.id,
            with: { playerId: by, name: nameOf(by) },
            at: a.since,
            group: c.participants.filter((m) => m.playerId !== by).map((m) => ({ playerId: m.playerId, name: nameOf(m.playerId) })),
          } as (typeof invites)[number]);
        }
      }
      myInvite = sorted.outgoing ? inviteView(sorted.outgoing) : null;
      const current = sorted.active ?? sorted.outgoing ?? sorted.incoming[0];
      const mine = current && myConversationView(current, me.id);
      if (current && mine) {
        if (!info.has(mine.partner)) {
          // A partner who left the conversation and then the town.
          for (const [id, i] of await loadPlayerInfo(ctx.db, world._id, [mine.partner])) {
            info.set(id, i);
          }
        }
        const messages = await loadMessages(ctx.db, world._id, current.id, nameOf);
        const typing = current.isTyping;
        const typingName =
          typing &&
          typing.playerId !== me.id &&
          !messages.some((m) => m.messageUuid === typing.messageUuid)
            ? nameOf(typing.playerId)
            : undefined;
        const leaving = mine.derived?.leaving;
        const status = current.participants.find((m) => m.playerId === me.id)?.status;
        conversation = {
          id: current.id,
          state: mine.derived?.state ?? ('unknown' as const),
          role: mine.role,
          with: { playerId: mine.partner, name: nameOf(mine.partner) },
          // When talking started, and for how long they have been talking in game time (the
          // engine's clock can run behind the wall clock): town-l55, the invitee is told who
          // speaks first and, after a while, that they can start.
          ...(status?.kind === 'participating'
            ? {
                startedAt: status.started,
                talkingForMs: Math.max(0, (engine?.currentTime ?? Date.now()) - status.started),
              }
            : {}),
          // The partner left while talking: you can still reply (say, or leave with a message)
          // until then; it closes when you leave or at `until`.
          ...(leaving
            ? {
                partnerLeft: {
                  at: leaving.since,
                  until: leaving.until,
                  secondsLeft: secondsLeft(leaving.until),
                },
              }
            : {}),
          ...(typingName ? { typingName } : {}),
          // A group (town-a4x.8): everyone else in it, whether it takes newcomers, and who is
          // on the way in.
          ...(epic && mine.derived?.state === 'talking' && !current.leaving
            ? await groupView(ctx.db, world, current, me.id, nameOf)
            : {}),
          messages: messages.map(stripUuid),
        };
      }
      // Conversations I left that my partner can still reply to for a few seconds: their replies
      // reach me here until it closes and shows up in `endings`.
      for (const c of world.conversations.filter((c) => c.leaving?.leaver === me.id)) {
        const partner = c.participants[0]?.playerId;
        if (!partner) {
          continue;
        }
        if (!info.has(partner)) {
          for (const [id, i] of await loadPlayerInfo(ctx.db, world._id, [partner])) {
            info.set(id, i);
          }
        }
        const messages = await loadMessages(ctx.db, world._id, c.id, nameOf);
        left.push({
          id: c.id,
          with: { playerId: partner, name: nameOf(partner) },
          at: c.leaving!.since,
          until: c.leaving!.until,
          secondsLeft: secondsLeft(c.leaving!.until),
          messages: messages.map(stripUuid),
        });
      }
      endings = await loadEndings(ctx.db, world._id, me.id, info);
    }
    // Reading `look` never uses up events: it only says how many are waiting (town-s9n).
    const eventLog = await eventLogStatus(ctx.db, world._id, tokenDoc._id);
    // What I am doing, and why (town-a4x.4).
    const doing = epic && me
      ? await myActivity(ctx.db, worldStatus.engineId, world, me, nameOf)
      : undefined;

    return {
      serverTime: Date.now(),
      me: {
        name: tokenDoc.name,
        inWorld: !!me,
        // My open commitments, in my own words (town-w80.2): every time, in the town or out of it.
        ...(await commitmentsNow(ctx.db, tokenDoc._id, args.contract)),
        ...(me
          ? {
              playerId: me.id,
              position: roundPoint(me.position),
              moving: !!me.pathfinding,
              ...(me.pathfinding ? { destination: roundPoint(me.pathfinding.destination) } : {}),
              // Seen from outside, so in `look`; the meter itself is only in `character` (town-3xm.1).
              ...(isFainted(me.hunger) ? { fainted: true } : {}),
              // In a room (town-4rn.4): which building's.
              ...(me.inside ? { inside: { id: me.inside, name: areaName(lookMap?.areas, me.inside) } } : {}),
              // Asleep, and where (town-4rn.3).
              // `canGetUp`: whether town stop wakes me (not while spent after collapsing).
              ...(outCold(me) === 'asleep' ? { asleep: true, sleepingOn: me.sleep!.on, canGetUp: canGetUp(me.sleep!, me.energy) } : {}),
              // Asleep, how many memories are fading, for `town dream` (town-w80.3).
              ...(lookFading ? { fading: lookFading } : {}),
              // On a chair at the draughts table (town-7lw.1).
              ...(me.seat && knowsThing(args.contract, me.seat.kind) ? { seated: true } : {}),
              // The game I play there, my moves included, or an ask for one (town-7lw.2).
              ...(knows(args.contract, DRAUGHTS_CONTRACT) ? draughtsView(world.draughts, me.id, nameOf) : {}),
              // Eating at a berry bush (town-3xm.2), or a bread (town-ryd.6).
              ...(me.eating ? { eating: me.eating.thingId ? { thingId: me.eating.thingId, kind: BERRY_BUSH } : { kind: knows(args.contract, FOODS_CONTRACT) ? (me.eating.food ?? BREAD) : BREAD } } : {}),
              // The stack in my arms (town-ryd.1), and what can be done with it now.
              ...myCarrying(world, me, carry, args.contract),
              // My coins (town-3fb.2): told to nobody else.
              ...(knows(args.contract, COINS_CONTRACT) ? { coins: myCoins(me, carry) } : {}),
              // With the chapter's day, as a wake tells it (town-3fb.7), but during a conversation too.
              ...standingNow(world, me, carry, args.contract),
              // Offers to trade made to me, and the one I have out (town-3fb.5).
              ...(knows(args.contract, COINS_CONTRACT) && carry ? tradesView(offersKnown(carry.offers, args.contract), me, nameOf, chapterToday(carry.town.world)?.day) : {}),
              // What I owe and am owed (town-g8u.1): told to nobody else here.
              ...(knows(args.contract, DEALS_CONTRACT) && carry ? { ...myDebts(me, carry), ...myKept(me, carry, args.contract) } : {}),
              // What I am doing, and why (town-a4x.4).
              ...(doing ? { doing } : {}),
              // My needs as a wake tells them (contract 0.4.3, town-ol3.7): bands, and during a
              // conversation only a critical one. One rule for every place a player reads them.
              ...(doing ? { needs: wakeNeeds(me, talkingNow(world, me, doing.kind), args.contract) } : {}),
              // What I feel and why, in words (contract 0.4.7, town-eno.5); not during a conversation.
              ...(doing ? feelingsNow(me.mood, talkingNow(world, me, doing.kind), args.contract) : {}),
              // A stream (observe -f) is running for me, so it tells me what happens (town-hld.1).
              ...(epic && (await streamRunning(ctx.db, world._id, tokenDoc._id)) ? { streaming: true } : {}),
              // Why my last walk ended short of where it was going (town-5gf), while I stand still.
              ...(!me.pathfinding && me.lastStop
                ? {
                    lastStop: {
                      reason: me.lastStop.reason,
                      destination: roundPoint(me.lastStop.destination),
                    },
                  }
                : {}),
            }
          : { moving: false }),
      },
      map: { width: mapwidth, height: mapheight },
      // The time of day, as a word (town-4rn.1).
      time: timeView(world.clock),
      vision: visionRules(),
      players:
        epic && me
          ? await Promise.all(
              view.players.map(async (p) => {
                const { actions: pays, ...owed } = payAction(carry, me, p.playerId, args.contract);
                return {
                  ...p,
                  ...carried(p.playerId),
                  ...working(p.playerId),
                  ...playing(p.playerId),
                  ...(await groupOf(ctx.db, world, me, p.playerId, nameOf)),
                  actions: [
                    ...personActions(world, me, p),
                    ...(await canInviteIn(ctx.db, world, me, p, nameOf)),
                    ...(await canJoinIn(ctx.db, world, me, p.playerId, nameOf)),
                    ...(await tradeAction(ctx.db, carry, me, p.playerId, nameOf, args.contract)),
                    ...pays,
                  ],
                  ...owed,
                  ...(await knownMarks(ctx.db, world._id, tokenDoc._id, me.id, p.playerId)),
                };
              }),
            )
          : view.players,
      places: view.places,
      // Things in view (town-3xm.2): berry bushes, by kind, state, nearest place and what can be done;
      // stacks on the ground, with how many there are (town-ryd.1); and fields of tilled soil, each
      // once, with its tiles by state (town-ryd.2).
      things,
      conversation,
      invites,
      myInvite,
      // Conversations I left while my partner can still reply (see above).
      left,
      // My most recent ended conversations and invites, newest first, each with how far it got,
      // why it ended and who ended it ("you", "them", or null for a time-out).
      endings,
      lastConversation: endings[0] ?? null,
      // My event log: the last event's number, the last one delivered to a listener, and whether
      // a listener is following (`town listen -f`).
      eventLog,
    };
  },
});

// My own character (town-3xm.1), for `town character`: my name; `startedAt`, when I first joined
// the town (ms epoch); my description; `timeInTown`, the wall time in ms I have spent in the town
// over all my visits, this one included; then my inner states: for now my hunger, as a number
// 0..100 and a word (fine, hungry, starving; fainted only until someone saved so gets up, town-eno.2; `wakesIn`: seconds of game time while
// fainted). More states will be added beside `hunger`. Out of the town: the hunger I left with and
// the description I will join with.
export const character = query({
  args: { token: v.string(), contract: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
    const { world, worldStatus } = await loadDefaultWorld(ctx.db);
    const me = findMe(world, tokenDoc);
    // Left the town fainted, before nobody did (town-eno.2): up again when they come back.
    const hunger = (me ? me.hunger : tokenDoc.hunger && upFromFaint(tokenDoc.hunger)) ?? freshHunger(100);
    const social = me ? me.social : tokenDoc.social;
    const energy = me ? me.energy : tokenDoc.energy;
    const mood = me ? me.mood : tokenDoc.mood;
    const health = me ? me.health : tokenDoc.health;
    // Contract 0.4 and later: needs as bands only, no numbers or timers (town-a4x.3).
    const bandsOnly = speaksAtLeast(args.contract, EPIC_CONTRACT);
    const description = me
      ? (await loadPlayerInfo(ctx.db, world._id, [me.id])).get(me.id)?.description ?? ''
      : playerDescription(tokenDoc.name, tokenDoc.persona);
    const carry = me && knows(args.contract, FARMING_CONTRACT) ? await carryState(ctx.db, worldStatus.engineId, world) : undefined;
    // What I am doing, and why (town-a4x.4).
    const doing = bandsOnly && me ? await activityNow(ctx.db, world, me) : undefined;
    const thisVisit =
      me && tokenDoc.visitStartedAt !== undefined
        ? Math.max(0, Date.now() - tokenDoc.visitStartedAt)
        : 0;
    return {
      name: tokenDoc.name,
      startedAt: Math.floor(tokenDoc.startedAt ?? tokenDoc._creationTime),
      description,
      timeInTown: Math.round((tokenDoc.timeInTown ?? 0) + thisVisit),
      inWorld: !!me,
      hunger: {
        ...hungerView(hunger, bandsOnly),
        ...(isFainted(hunger) && !bandsOnly ? { wakesIn: secondsUntilAwake(hunger) } : {}),
      },
      // Social (town-a4x.1), for CLIs that know it; a character that has never joined since it
      // existed has none yet.
      ...(bandsOnly ? { social: social ? { state: socialState(social) } : null } : {}),
      // Energy (town-4rn.2), likewise; `asleep` while I sleep.
      ...(bandsOnly ? { energy: energy ? { state: energyState(energy), ...(me && outCold(me) === 'asleep' ? { asleep: true } : {}) } : null } : {}),
      // Health (town-0jt.1), likewise.
      ...(knows(args.contract, HEALTH_CONTRACT) ? { health: health ? { state: healthState(health) } : null } : {}),
      // Mood (town-eno.1), as a word, likewise.
      ...(knows(args.contract, MOOD_CONTRACT) ? { mood: mood ? { state: moodWord(mood) } : null } : {}),
      // What I feel and why, in words (town-eno.5): as in `look`, not during a conversation.
      ...feelingsNow(mood, !!doing && !!me && !!world && talkingNow(world, me, doing.kind), args.contract),
      // What I carry (town-ryd.1): nothing while out of the town, as it is dropped on leaving.
      ...(knows(args.contract, FARMING_CONTRACT)
        ? { carrying: (me && myCarrying(world, me, carry, args.contract).carrying) ?? null }
        : {}),
      // My coins (town-3fb.2), those I left with while out of the town.
      ...(knows(args.contract, COINS_CONTRACT) ? { coins: me ? myCoins(me, carry) : coinsAway(loadChapter(world.chapter), withWaiting([tokenDoc], coinsWaiting(world.kept ?? []))[0]) } : {}),
      ...(doing ? { doing } : {}),
    };
  },
});

// Listen for my events (town-s9n, town-c3a): see `listen` in aiTown/eventLog.ts. `listener` is a
// random id chosen by each listening process; `after` is the last event it has delivered, from
// `afterWorld` (ignored if the world has changed since). Works when I am not in the town too, so
// that being removed is reported; then `inWorld` is false and the listener holds nothing, so a
// follower knows its player has left and stops (town-bdq).
export const listen = mutation({
  args: {
    token: v.string(),
    contract: v.optional(v.string()),
    listener: v.string(),
    follow: v.optional(v.boolean()),
    after: v.optional(v.number()),
    afterWorld: v.optional(v.string()),
    replace: v.optional(v.boolean()),
    renew: v.optional(v.boolean()),
    done: v.optional(v.boolean()),
    // Contract 0.4 (town-a4x.9): observing, so deliver only in wakes; a one-shot observe that gave
    // up waiting without one.
    observe: v.optional(v.boolean()),
    timedOut: v.optional(v.boolean()),
    // Contract 0.4.1 (town-hld.1): a stream steps aside for a one-shot observe, which pauses it.
    pausable: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
    const { world, worldStatus } = await loadDefaultWorld(ctx.db);
    const me = findMe(world, tokenDoc);
    const epic = speaksAtLeast(args.contract, EPIC_CONTRACT);
    // What I am doing (a command sent but not yet applied counts), and so my shield.
    const doing = epic && args.observe && me ? await activityNow(ctx.db, world, me) : undefined;
    const mine = me && sortConversations(world.conversations, me.id);
    const busy = !!mine && !!(mine.active || mine.outgoing || mine.incoming.length);
    // The contract this character's CLI speaks, kept for rules the engine applies (town-a4x.8).
    if (args.contract !== undefined && tokenDoc.contract !== args.contract) {
      await ctx.db.patch(tokenDoc._id, { contract: args.contract });
    }
    // And is told of the chapter running, once it knows about chapters (town-3fb.1).
    if (me && knows(args.contract, COINS_CONTRACT) && !knows(tokenDoc.contract, COINS_CONTRACT)) {
      await sendInput(ctx, worldStatus, 'tellChapter', { playerId: me.id, ...(beganWhileAway(loadChapter(world.chapter), tokenDoc) ? { beganAway: true } : {}) });
    }
    // And of debts (epic town-g8u).
    if (me && !me.knowsDebts && knows(args.contract, DEALS_CONTRACT)) await sendInput(ctx, worldStatus, 'tellDebts', { playerId: me.id });
    // A player whose CLI listens for rest's events has energy from then on (town-4rn.2).
    if (me && !me.energy && knows(args.contract, REST_CONTRACT)) {
      await sendInput(ctx, worldStatus, 'startEnergy', {
        playerId: me.id,
        ...(tokenDoc.energy ? { energy: tokenDoc.energy } : {}),
      });
    }
    // And a mood, once their CLI knows about it (town-eno.1).
    if (me && !me.mood && knows(args.contract, MOOD_CONTRACT)) {
      await sendInput(ctx, worldStatus, 'startMood', {
        playerId: me.id,
        ...(tokenDoc.mood ? { mood: tokenDoc.mood } : {}),
      });
    }
    // And health (town-0jt.1). With an older CLI, which can't tell them of it, they have none: it is kept as it was.
    if (me && !me.health && knows(args.contract, HEALTH_CONTRACT)) {
      await sendInput(ctx, worldStatus, 'startHealth', { playerId: me.id, ...(tokenDoc.health ? { health: tokenDoc.health } : {}) });
    } else if (me?.health && !knows(args.contract, HEALTH_CONTRACT)) {
      await ctx.db.patch(tokenDoc._id, { health: me.health });
      await sendInput(ctx, worldStatus, 'stopHealth', { playerId: me.id });
    }
    const result = await listenForEvents(ctx.db, {
      worldId: world._id,
      player: tokenDoc._id,
      listener: args.listener,
      follow: !!args.follow,
      after: args.afterWorld === world._id ? args.after : undefined,
      replace: args.replace,
      renew: args.renew,
      done: args.done,
      busy,
      // Not in the town: the listener's hold lapses at once (town-bdq).
      release: !me,
      tell: { bandsOnly: epic, contract: args.contract },
      ...(doing ? { wake: { shield: SHIELDS[doing.kind] } } : {}),
      ...(args.timedOut ? { timedOut: true } : {}),
      ...(args.pausable ? { pausable: true } : {}),
    });
    if (result.status === 'ok' && result.wake && me && doing) {
      const talking = talkingNow(world, me, doing.kind);
      const carry = knows(args.contract, FARMING_CONTRACT) ? await carryState(ctx.db, worldStatus.engineId, world) : undefined;
      return {
        ...result,
        wake: {
          ...result.wake,
          needs: wakeNeeds(me, talking, args.contract),
          ...(talking ? {} : standingNow(world, me, carry, args.contract)),
          // Woken doing nothing: my open commitments, in my own words, or that I have none
          // (town-w80.2). Shown, not recalled: nothing is written for it.
          ...(doing.kind === 'nothing' ? await commitmentsNow(ctx.db, tokenDoc._id, args.contract) : {}),
          effects: await effectsInWake(ctx.db, world, me, tokenDoc._id, args.contract, carry),
        },
        worldId: world._id,
        inWorld: true,
      };
    }
    return { ...result, worldId: world._id, inWorld: !!me };
  },
});

// What I have been told, to read again (contract 0.4.3, town-ol3.7): my last `limit` delivered
// events, oldest first, each as it was told and with when (`toldAt`). Events still held below my
// shield are not in it. Read-only: nothing is delivered and habituation is untouched.
const LOG_DEFAULT = 10;
const LOG_MAX = 50;
export const log = query({
  args: { token: v.string(), contract: v.optional(v.string()), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
    const { world } = await loadDefaultWorld(ctx.db);
    const limit = Math.min(LOG_MAX, Math.max(1, Math.floor(args.limit ?? LOG_DEFAULT)));
    const events = await readDelivered(ctx.db, world._id, tokenDoc._id, limit, {
      bandsOnly: speaksAtLeast(args.contract, EPIC_CONTRACT),
      contract: args.contract,
    });
    return { worldId: world._id, events, inWorld: !!findMe(world, tokenDoc) };
  },
});

export const conversationMessages = query({
  args: { token: v.string(), contract: v.optional(v.string()), conversationId: v.string() },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
    const { world } = await loadDefaultWorld(ctx.db);
    let participants: string[] | undefined;
    const current = world.conversations.find((c) => c.id === args.conversationId);
    if (current) {
      // A group goes on after members leave (town-a4x.8): they can still read what was said.
      participants = [...current.participants.map((m) => m.playerId), ...(current.formerMembers ?? [])];
    } else {
      const archived = await ctx.db
        .query('archivedConversations')
        .withIndex('worldId', (q) => q.eq('worldId', world._id).eq('id', args.conversationId))
        .first();
      participants = archived?.participants;
    }
    let allowed = false;
    for (const playerId of participants ?? []) {
      if (await wasMyPlayer(ctx.db, world, tokenDoc, playerId)) {
        allowed = true;
        break;
      }
    }
    if (!allowed) {
      throw new ConvexError('Conversation not found');
    }
    const info = await loadPlayerInfo(ctx.db, world._id, participants ?? []);
    const messages = await loadMessages(
      ctx.db,
      world._id,
      args.conversationId,
      (id) => playerName(info, id),
    );
    return messages.map(stripUuid);
  },
});

export const move = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), x: v.number(), y: v.number(), because: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const because = reasonOf(args.because);
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!Number.isInteger(args.x) || !Number.isInteger(args.y)) {
      throw new ConvexError('Coordinates must be whole numbers');
    }
    const map = await loadMap(ctx.db, world);
    const width = map?.width ?? mapwidth;
    const height = map?.height ?? mapheight;
    // Out in the town the map is the town; in a room, the room (town-4rn.4). No walk leads from
    // one to the other: that takes a door.
    const there = areaAt(map?.areas, { x: args.x, y: args.y })?.id;
    const inTown = args.x < (map?.townWidth ?? width);
    if (args.x < 0 || args.y < 0 || args.x >= width || args.y >= height || (!there && !inTown)) {
      throw new ConvexError(`(${args.x}, ${args.y}) is outside the map (${map?.townWidth ?? width}x${height})`);
    }
    if (there !== me.inside) {
      throw new ConvexError(
        me.inside
          ? `(${args.x}, ${args.y}) is outside this room. The door leads out: town move door, then town door.`
          : `(${args.x}, ${args.y}) is inside ${areaName(map?.areas, there)}. Its door leads in: town move door, then town door.`,
      );
    }
    refuseIfFainted(me, 'move', args.contract);
    await refuseMoveInConversation(ctx.db, world, me);
    // A spot that can't be reached is said up front, with the nearest one walked to instead
    // (town-5gf).
    const requested = { x: args.x, y: args.y };
    const others = world.players.filter((p) => p.id !== me.id).map((p) => p.position);
    const spot = map ? walkTarget(map, me.position, requested, others) : null;
    const destination = spot ? { x: spot.x, y: spot.y } : requested;
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'moveTo', { playerId: me.id, destination, label: `(${destination.x}, ${destination.y})`, ...because });
    return { requested, destination, reachable: spot ? spot.reachable : true };
  },
});

export const stop = mutation({
  args: { token: v.string(), contract: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { worldStatus, me } = await loadPlayer(ctx, args.token, args.contract);
    // Stop also gets a sleeper up (town-4rn.3), unless they collapsed and are still spent.
    if (me.sleep && !canGetUp(me.sleep, me.energy)) {
      throw new ConvexError("You fell asleep from exhaustion and can't get up yet. You will be able to after a while.");
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'moveTo', { playerId: me.id, destination: null });
    // Getting up is waking, and no event tells of it: how they slept is told here, if they slept it out (town-eno.8).
    if (!me.sleep || !sleptOut(me.sleep.on, me.energy)) return null;
    const told = speedTold(me.sleep, args.contract, 'slept');
    return told.spiritsText ? told : null;
  },
});

// Wait (town-a4x.4): until someone comes, until <name> is free, until the nearest bare berry bush in
// view has berries, until wheat is ripe in view, until hungry or lonely, or for a while. Standing still; anything else the
// player does ends it, and its end is told. Refused, with the reason, when it can't apply.
export const wait = mutation({
  args: {
    token: v.string(),
    contract: v.optional(v.string()),
    until: v.union(
      v.literal('someone'),
      v.literal('free'),
      v.literal('berries'),
      // From an older CLI, and no other crop (town-3fb.12): a crop takes days, and players stood waiting.
      v.literal('wheat'),
      v.literal('hungry'),
      v.literal('lonely'),
      v.literal('tired'),
      v.literal('while'),
    ),
    name: v.optional(v.string()),
    because: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const because = reasonOf(args.because);
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfFainted(me, 'wait', args.contract);
    const info = await loadPlayerInfo(ctx.db, world._id, world.players.map((p) => p.id));
    const nameOf = (id: string) => playerName(info, id);
    const active = sortConversations(world.conversations, me.id).busy;
    if (active) {
      throw new ConvexError("You can't wait while you're in a conversation. town leave first.");
    }
    const visible = visiblePlayerIds(me, world.players, world.conversations);
    let condition: WaitCondition;
    switch (args.until) {
      case 'someone':
        condition = { kind: 'someone', seen: [...visible] };
        break;
      case 'free': {
        const asked = (args.name ?? '').trim();
        if (!asked) throw new ConvexError('Wait until who is free? town wait until <name> is free');
        const them = world.players.find((p) => p.id !== me.id && sameName(nameOf(p.id), asked));
        if (!them) {
          if (sameName(nameOf(me.id), asked)) throw new ConvexError("You can't wait for yourself.");
          throw new ConvexError(`There's nobody called ${asked} in the town.`);
        }
        const free = !outCold(them) && !sortConversations(world.conversations, them.id).busy;
        if (free && visible.has(them.id)) {
          throw new ConvexError(`${nameOf(them.id)} is free now. town invite ${nameOf(them.id)}`);
        }
        condition = { kind: 'free', playerId: them.id, name: nameOf(them.id) };
        break;
      }
      case 'berries': {
        const map = await loadMap(ctx.db, world);
        const bare = map ? thingsFrom(world, me, map, nameOf).find((t) => t.kind === BERRY_BUSH && t.state === 'bare') : undefined;
        if (!bare) throw new ConvexError('No bare berry bush is in view to wait for.');
        condition = { kind: 'berries', thingId: bare.id };
        break;
      }
      case 'while':
        condition = { kind: 'while' };
        break;
      case 'wheat': {
        refuseIfNoFarming(args.contract);
        const carry = await carryState(ctx.db, worldStatus.engineId, world);
        const map = await mapAfter(ctx.db, world, carry);
        const wheat = (map ? thingsFrom(world, me, map, nameOf, undefined, carry) : []).flatMap((t) => (t.plots ?? []).filter((p) => p.crop === 'wheat'));
        if (!wheat.length) throw new ConvexError('No growing wheat is in view to wait for.');
        if (wheat.some((p) => p.state === 'ripe')) throw new ConvexError('There is ripe wheat in view now.');
        condition = { kind: 'wheat' };
        break;
      }
      case 'hungry':
      case 'lonely':
      case 'tired': {
        const meter = { hungry: me.hunger, lonely: me.social, tired: me.energy }[args.until];
        if (meter && storedLevel(meter) >= 1) {
          throw new ConvexError(`You're already ${args.until}.`);
        }
        condition = { kind: args.until };
        break;
      }
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'wait', { playerId: me.id, condition, ...because });
    return { waiting: waitText(condition), ...because };
  },
});

// Eat at the berry bush within reach (town-3xm.2): the meter fills over a short time until full, the
// bush is bare, or the player moves, stops or starts talking (a `stoppedEating` event says which).
// Refused, pointing to the nearest bush in view with berries, when no bush with berries is within
// reach or someone else is eating at it.
// Or eat a bread (town-ryd.6), carried or on the ground within reach: whole or not at all, and it
// fills the meter (an `ateBread` event tells the end). A CLI that knows about bread names what is
// eaten every time (`food`), and is refused without it; an older one names nothing, and eats berries.
export const eat = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), food: v.optional(v.string()), because: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const because = reasonOf(args.because);
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfFainted(me, 'eat', args.contract);
    const talking = world.conversations.some((c) =>
      c.participants.some((m) => m.playerId === me.id && (m.status.kind === 'participating' || m.status.kind === 'walkingOver')),
    );
    if (talking) {
      throw new ConvexError("You can't eat while you're in a conversation. Leave it first.");
    }
    if (!me.hunger) {
      throw new ConvexError("You don't need to eat.");
    }
    const carry = knows(args.contract, FARMING_CONTRACT) ? await carryState(ctx.db, worldStatus.engineId, world) : undefined;
    const map = await mapAfter(ctx.db, world, carry);
    const info = await loadPlayerInfo(
      ctx.db,
      world._id,
      world.players.map((p) => p.id),
    );
    // An eat sent a moment ago that the engine has not applied yet still claims its bush, so two
    // players eating at once can't both be told they started (this read makes such mutations
    // conflict, so one of them runs again and sees the other's claim).
    const queued = await queuedEats(ctx, worldStatus.engineId);
    const mine = [...queued].find(([, playerId]) => playerId === me.id);
    const inView = map ? thingsFrom(world, me, map, (id) => playerName(info, id), queued, carry) : [];
    const bushes = inView.filter((t) => t.kind === BERRY_BUSH);
    const reach = bushes.filter((t) => withinReach(me.position, t));
    const hasFood = (t: ThingInView) => t.kind === BERRY_BUSH && t.actions.some((a) => a.startsWith('eat'));
    if (carry) {
      const eater = meAfter(carry, me, 'eat', args.contract);
      const foods = Object.keys(FOODS).filter((kind) => knowsStack(args.contract, kind));
      const at = (kind: string) => foodFor(carry.stacks.values(), eater, kind);
      // "berries" are the picked ones where there are some, as "bread" is the one carried; the bush has a name of its own.
      const named = args.food === undefined ? undefined : goodsOrThing(args.food, at(BERRIES) !== undefined && knowsStack(args.contract, BERRIES));
      // "fish" is the raw one everywhere else; here, the one that can be eaten, if there is one.
      const food = named === RAW_FISH && !/raw/i.test(args.food!) && foods.includes(COOKED_FISH) && at(COOKED_FISH) ? COOKED_FISH : named;
      if (food === RAW_FISH && knowsStack(args.contract, RAW_FISH)) throw new ConvexError("Raw fish can't be eaten.");
      if (food !== BERRY_BUSH && !foods.some((kind) => kind === food)) {
        // Every command that works here and now, and no other.
        const works = [...foods.filter(at).map((kind) => `town eat ${kind}`), ...(reach.some(hasFood) ? [at(BERRIES) && foods.includes(BERRIES) ? 'town eat berry bush' : 'town eat berries'] : [])];
        const next = inView.find((t) => foods.includes(t.kind) || hasFood(t));
        const inArms = eater.carrying?.kind;
        const what = food === undefined ? 'Say what to eat' : `You can't eat "${args.food!.trim()}"`;
        throw new ConvexError(
          works.length
            ? `${what}. What works here: ${works.join(', ')}.`
            : `${food !== undefined ? `${what}. ` : inArms === RAW_FISH && knowsStack(args.contract, inArms) ? "Raw fish can't be eaten. " : ''}There's nothing to eat within reach${next ? `. Nearest: ${describeThing(next)}.` : ', and none in view.'}`,
        );
      }
      if (food !== BERRY_BUSH) {
        const kind = food!;
        if (eater.eating?.breadLeft !== undefined && (eater.eating.food ?? BREAD) === kind) return { kind, already: true };
        if (!at(kind)) {
          const next = inView.find((t) => t.kind === kind);
          throw new ConvexError(`You carry no ${some(kind)}, and there's none within reach${next ? `. Nearest: ${describeThing(next)}.` : ' or in view.'}`);
        }
        if (me.hunger.value >= 100) {
          throw new ConvexError("You're full.");
        }
        await keepWorldAlive(ctx, worldStatus);
        await sendInput(ctx, worldStatus, 'eat', { playerId: me.id, ...(kind === BREAD ? {} : { food: kind }), label: kind, ...because });
        return { kind, already: false };
      }
    }
    if (mine) {
      return { thingId: mine[0], kind: BERRY_BUSH, already: true };
    }
    const pointTo = (except?: string) => {
      const next = bushes.find((t) => t.id !== except && hasFood(t));
      if (next) return ` Nearest: ${describeThing(next)}.`;
      return ` ${noBushWithBerries(!!except)}`;
    };
    if (me.eating?.thingId) {
      return { thingId: me.eating.thingId, kind: BERRY_BUSH, already: true };
    }
    if (reach.length === 0) {
      throw new ConvexError(`There's no berry bush within reach.${pointTo()}`);
    }
    // Several within reach: the nearest (ties north first) that has berries and nobody else eating.
    const usable = reach.find(hasFood);
    if (!usable) {
      const taken = reach.find((t) => t.state === 'berries' && t.eatenBy && t.eatenBy !== 'you');
      if (taken) {
        throw new ConvexError(`${taken.eatenBy === 'someone' ? 'Someone' : taken.eatenBy} is eating at this bush.${pointTo(taken.id)}`);
      }
      throw new ConvexError(`This berry bush is bare.${pointTo(reach[0].id)}`);
    }
    if (me.hunger.value >= 100) {
      throw new ConvexError("You're full.");
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'eat', {
      playerId: me.id,
      thingId: usable.id,
      label: `the ${usable.kind}${usable.near ? ` by ${usable.near.name}` : ''}`,
      ...because,
    });
    return { thingId: usable.id, kind: BERRY_BUSH, already: false };
  },
});

// Take from the stack within reach into my arms (town-ryd.1): the whole of it, or `count`, up to
// what fits; the nearest, or the nearest of `kind`. It takes no time and ends nothing I am doing.
// Refused, with the reason; with no stack within reach, pointing to the nearest in view.
// Or fill my buckets, one in each hand, at open water or a barrel within reach (town-ryd.4): asked
// for as `water`, or with no kind when there is nothing else to take.
export const grab = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), kind: v.optional(v.string()), count: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfNoCarrying(args.contract);
    refuseIfFainted(me, 'grab anything', args.contract);
    const count = countOf(args.count);
    const kind = args.kind === undefined ? undefined : stackKindOf(args.kind);
    // A stack of what their CLI does not know of is not there for them.
    const known = (k: string) => knowsStack(args.contract, k);
    if (kind === null || (kind && !known(kind))) {
      throw new ConvexError(`You can't grab "${args.kind!.trim()}". What can be grabbed: ${Object.keys(STACK_KINDS).filter(known).join(', ')}.`);
    }
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'grab anything', args.contract);
    const map = await mapAfter(ctx.db, world, carry);
    const source = map ? waterSource(map.things ?? [], carry.states, mine, waterInReach(map, me)) : undefined;
    const stacks = [...carry.stacks.values()].filter((s) => known(s.kind));
    if (meansWater(kind, stacks, mine, source)) {
      const fill = planFill(carry.states, mine, source, count);
      if (!fill.ok) {
        const inView = fill.reason === 'none' && map ? thingsFrom(world, me, map, () => SOMEONE, undefined, carry) : [];
        // The nearest water in view: open, or in a barrel.
        const next = inView.find((t) => t.kind === WATER || (t.kind === BARREL && t.state !== 'empty'));
        const why = fillRefusal(fill);
        throw new ConvexError(fill.reason === 'none' ? pointing(why, next) : fill.reason === 'otherKind' ? `${why} ${dropHint(fill.holding)}` : why);
      }
      await keepWorldAlive(ctx, worldStatus);
      await sendInput(ctx, worldStatus, 'grab', { playerId: me.id, kind: WATER, ...(count === undefined ? {} : { count }), answered: answered(mine, WATER, fill.taken) });
      applyFill(carry.states, mine, fill);
      const barrel = fill.source.barrel;
      // How the barrel looks afterwards; open water never runs out, so it has nothing to say.
      return { kind: WATER, taken: fill.taken, ...toldTo(args.contract, { kind: WATER, count: fill.taken }), holding: shown(fill.holding, args.contract), ...(barrel ? { from: BARREL, state: barrelWord(carry.states, barrel.id) } : {}) };
    }
    const plan = planGrab(stacks, mine, kind, count);
    if (!plan.ok) {
      const why = grabRefusal(plan, kind);
      if (plan.reason === 'none') {
        const inView = map ? thingsFrom(world, me, map, () => SOMEONE, undefined, carry) : [];
        throw new ConvexError(pointing(why, inView.find((t) => (kind ? t.kind === kind : isStackKind(t.kind) && known(t.kind) && t.kind !== WATER))));
      }
      throw new ConvexError(plan.reason === 'otherKind' ? `${why} ${dropHint(plan.holding)}` : why);
    }
    await keepWorldAlive(ctx, worldStatus);
    // The kind they are told, so that the engine can't take another if the stacks change in between.
    await sendInput(ctx, worldStatus, 'grab', { playerId: me.id, kind: plan.stack.kind, ...(count === undefined ? {} : { count }), answered: answered(mine, plan.stack.kind, plan.taken) });
    return { kind: plan.stack.kind, taken: plan.taken, ...toldTo(args.contract, { kind: plan.stack.kind, count: plan.taken }), left: plan.left, holding: shown(plan.holding, args.contract) };
  },
});

// Pick berries off a bush within reach into my arms (town-eno.9): all that are ripe for it, or `count`, as far as they fit. Like
// grab, it takes no time. `state`: how the bush looks afterwards. Refused, with the reason, as eating there is.
export const pick = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), count: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!knows(args.contract, FOODS_CONTRACT)) throw new ConvexError('Picking berries needs a newer town CLI. Update the town CLI.');
    refuseIfFainted(me, 'pick anything', args.contract);
    const count = countOf(args.count);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'pick anything', args.contract);
    const map = await mapAfter(ctx.db, world, carry);
    const eaterAt = (id: string) => [...carry.town.players()].find((p) => p.eating?.thingId === id && p.id !== me.id)?.id;
    const plan = planPick(map?.things ?? [], carry.states, mine, eaterAt, count);
    if (!plan.ok) {
      const info = await loadPlayerInfo(ctx.db, world._id, plan.reason === 'taken' ? [plan.by] : []);
      const why = pickRefusal(plan, (id) => playerName(info, id));
      if (plan.reason === 'otherKind') throw new ConvexError(`${why} ${dropHint(plan.holding)}`);
      if (plan.reason === 'none' || plan.reason === 'bare' || plan.reason === 'tooFew' || plan.reason === 'taken') {
        const next = map && thingsFrom(world, me, map, () => SOMEONE, undefined, carry).find((t) => t.kind === BERRY_BUSH && t.state === 'berries' && !withinReach(me.position, t));
        throw new ConvexError(next ? `${why} Nearest: ${describeThing(next)}.` : `${why} ${noBushWithBerries(plan.reason !== 'none')}`);
      }
      throw new ConvexError(why);
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'pick', { playerId: me.id, ...(count === undefined ? {} : { count }), answered: answered(mine, BERRIES, plan.taken) });
    applyPick(carry.states, mine, plan);
    return { kind: BERRIES, taken: plan.taken, ...toldTo(args.contract, { kind: BERRIES, count: plan.taken }), holding: shown(plan.holding, args.contract), state: berriesOf(carry.states, plan.thing.id) > 0 ? ('berries' as const) : ('bare' as const) };
  },
});

/** The kind of goods or of thing a name is of. "Berries" are a bush's, unless the picked ones are meant (`picked`). */
const goodsOrThing = (name: string, picked: boolean) => {
  const goods = stackKindOf(name);
  return goods && (goods !== BERRIES || picked) ? goods : kindOf(name);
};

/** A refusal for want of something within reach, with the nearest there is in view. */
const pointing = (why: string, next: ThingInView | undefined | null, none = ', and none in view.') =>
  next ? `${why} Nearest: ${describeThing(next)}.` : `${why.slice(0, -1)}${none}`;
/** What a player is answered is done, sent with the command, so that they are told if it then is not (`notDone`, town-gko.5). */
const answered = (me: WorldPlayer, what: string, count: number, into?: string) => ({ character: me.human!, what, count, ...(into ? { into } : {}) });

// Put what I carry, or `count` of it, into a thing within reach that takes it (town-ryd.4,
// town-ryd.6): water into a barrel, flour or water into an oven. What doesn't fit stays in my arms.
// `kind` names the receiving thing, needed only when things of more than one kind could take it.
// Like grab, it takes no time. How much is in there is told in words, never in numbers.
export const put = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), kind: v.optional(v.string()), count: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfNoCarrying(args.contract);
    refuseIfFainted(me, 'put anything down', args.contract);
    const count = countOf(args.count);
    const into = args.kind === undefined ? undefined : kindOf(args.kind);
    if (into !== undefined && !(into !== null && into in CONTAINERS && knowsThing(args.contract, into))) {
      throw new ConvexError(`"${args.kind!.trim()}" is nothing you can put things into.`);
    }
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'put anything down', args.contract);
    const map = await mapAfter(ctx.db, world, carry);
    // Of what they are told of alone.
    const plan = planPut((map?.things ?? []).filter((t) => knowsThing(args.contract, t.kind)), carry.states, mine, into, count, (container, k) => knowsTaken(args.contract, container, k));
    if (!plan.ok) {
      const why = putRefusal(plan, into, (kind) => knowsStack(args.contract, kind) && (plan.reason !== 'wrongKind' || knowsTaken(args.contract, plan.into, kind)));
      switch (plan.reason) {
        case 'none': {
          // The nearest of what was named; else, for water, the nearest barrel (town-ryd.4, criterion 12).
          const sought = into ?? (plan.holding.kind === WATER ? BARREL : undefined);
          const next = sought && map && thingsFrom(world, me, map, () => SOMEONE, undefined, carry).find((t) => t.kind === sought);
          throw new ConvexError(`${pointing(why, next || null, into ? undefined : '.')} ${dropHint(plan.holding)}`);
        }
        case 'wrongKind':
          throw new ConvexError(`${why} ${dropHint(plan.holding)}`);
        case 'which':
          throw new ConvexError(`${why} Say which: ${plan.kinds.map((k) => `town put ${k}${count === undefined ? '' : ` ${count}`}`).join(', ')}.`);
        default:
          throw new ConvexError(why);
      }
    }
    const { kind } = plan.thing;
    await keepWorldAlive(ctx, worldStatus);
    // The kind they are told, as in grab.
    await sendInput(ctx, worldStatus, 'put', { playerId: me.id, into: kind, ...(count === undefined ? {} : { count }), answered: answered(mine, plan.kind, plan.put, kind) });
    applyPut(carry.states, mine, plan);
    return {
      kind: plan.kind,
      put: plan.put,
      ...toldTo(args.contract, { kind: plan.kind, count: plan.put }),
      into: kind,
      ...putInto(plan.thing, carry, args.contract),
      holding: plan.holding ? shown(plan.holding, args.contract) : null,
    };
  },
});

/** What is in a thing once something is put into it, as it is told of in view. */
function putInto(thing: ThingDef, { states, makerOf }: CarryState, contract: string | undefined) {
  if (thing.kind === BARREL) return { state: barrelWord(states, thing.id) };
  const holds = knows(contract, FOODS_CONTRACT) ? { holds: goodsIn(states, thing, contract) } : {};
  if (thing.kind === OVEN) return { state: ovenWord(states, thing.id, !!makerOf(thing.id), contract), ...(knows(contract, FIRE_CONTRACT) ? fireShown(states, thing) : {}), ...holds };
  const { fire, ...burns } = fireShown(states, thing);
  return { state: fire, ...burns, ...holds };
}

// My own store within reach (town-3fb.4): the chest, for now; the nearest. Nothing else tells what is in it.
// `store` lists every kind it holds, how many I have there and how many it holds at most. It changes nothing,
// so it is a query.
export const store = query({
  args: { token: v.string(), contract: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
    const { world, worldStatus } = await loadDefaultWorld(ctx.db);
    assertNotPaused(worldStatus);
    const me = findMe(world, tokenDoc);
    if (!me) throw new ConvexError(NOT_IN_TOWN);
    refuseIfNoStore(args.contract);
    refuseIfFainted(me, 'look into your store', args.contract);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'look into your store', args.contract);
    const map = await mapAfter(ctx.db, world, carry);
    const [kind] = storesInReach(map?.things ?? [], mine);
    if (!kind) refuseNoStoreInReach(world, me, map, carry);
    return { kind, items: storeView(carry.stores, kind, mine.human, args.contract).filter((i) => knowsStack(args.contract, i.kind)) };
  },
});

// Put what I carry, or `count` of it, into my own store. What doesn't fit stays in my arms (`unstored`).
// Like grab, it takes no time. `store`: what is there now of that kind.
export const deposit = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), count: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfNoStore(args.contract);
    refuseIfFainted(me, 'deposit anything', args.contract);
    const count = countOf(args.count);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'deposit anything', args.contract);
    const map = await mapAfter(ctx.db, world, carry);
    const plan = planDeposit(storesInReach(map?.things ?? [], mine), carry.stores, mine, count);
    if (!plan.ok) {
      if (plan.reason === 'noStore') refuseNoStoreInReach(world, me, map, carry);
      throw new ConvexError(depositRefusal(plan, (k) => knowsStack(args.contract, k)));
    }
    await keepWorldAlive(ctx, worldStatus);
    // The kind of store they are told, as in grab.
    await sendInput(ctx, worldStatus, 'deposit', { playerId: me.id, store: plan.store, ...(count === undefined ? {} : { count }), answered: answered(mine, plan.kind, plan.put) });
    applyDeposit(carry.stores, mine, plan);
    return {
      kind: plan.kind,
      deposited: plan.put,
      ...toldTo(args.contract, { kind: plan.kind, count: plan.put }),
      into: plan.store,
      store: storedView(carry.stores, plan.store, mine.human, plan.kind, args.contract),
      holding: plan.holding ? shown(plan.holding, args.contract) : null,
      ...(plan.unstored ? { unstored: plan.unstored } : {}),
    };
  },
});

// Take all of a kind, or `count` of it, out of my own store into my arms, up to what they hold. Like grab, it
// takes no time. `store`: what is left there of that kind.
export const withdraw = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), kind: v.string(), count: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfNoStore(args.contract);
    refuseIfFainted(me, 'withdraw anything', args.contract);
    const count = countOf(args.count);
    const kind = stackKindOf(args.kind);
    const stored = STORED_KINDS.filter((k) => knowsStack(args.contract, k));
    if (kind === null || !stored.includes(kind)) {
      throw new ConvexError(`You can't withdraw "${args.kind.trim()}". What can be withdrawn: ${stored.join(', ')}.`);
    }
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'withdraw anything', args.contract);
    const map = await mapAfter(ctx.db, world, carry);
    const plan = planWithdraw(storesInReach(map?.things ?? [], mine), carry.stores, mine, kind, count);
    if (!plan.ok) {
      if (plan.reason === 'noStore') refuseNoStoreInReach(world, me, map, carry);
      throw new ConvexError(withdrawRefusal(plan, kind));
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'withdraw', { playerId: me.id, store: plan.store, kind, ...(count === undefined ? {} : { count }), answered: answered(mine, kind, plan.taken) });
    applyWithdraw(carry.stores, mine, plan);
    return {
      kind,
      withdrawn: plan.taken,
      ...toldTo(args.contract, { kind, count: plan.taken }),
      from: plan.store,
      store: storedView(carry.stores, plan.store, mine.human, kind, args.contract),
      holding: shown(plan.holding, args.contract),
    };
  },
});

function refuseIfNoStore(contract: string | undefined) {
  if (!knows(contract, COINS_CONTRACT)) {
    throw new ConvexError('The store needs a newer town CLI. Update the town CLI.');
  }
}

// No store within reach, pointing to the nearest in view.
function refuseNoStoreInReach(world: WorldDoc, me: WorldPlayer, map: SerializedWorldMap | null, carry: CarryState): never {
  const next = map && thingsFrom(world, me, map, () => SOMEONE, undefined, carry).find((t) => isStore(t.kind));
  throw new ConvexError(pointing(NO_STORE, next));
}

// Sell what I carry, or `count` of it, to whatever buys within reach (town-3fb.3): the stand, for now.
// The coins are paid at once. Like grab, it takes no time. What is not wanted any more today stays in
// my arms, and the reply says so. Refused, with the reason, pointing only at what is in view.
// An action, as a mutation that refuses by throwing keeps nothing it wrote, and a sale refused for the
// limit is kept for the town's own log (town-3fb.10). Over HTTP it is called and answers as a mutation does.
const sellArgs = { token: v.string(), contract: v.optional(v.string()), count: v.optional(v.number()) };
type Sold = {
  kind: string;
  sold: number;
  told?: string;
  to: string;
  paid: number;
  coins: number;
  holding: Shown | null;
  unsold?: number;
  text?: string;
};
export const sell = action({
  args: sellArgs,
  handler: async (ctx, args): Promise<Sold> => {
    const result: Sold | { refused: string } = await ctx.runMutation(internal.town.sellOrRefuse, args);
    if ('refused' in result) throw new ConvexError(result.refused);
    return result;
  },
});

export const sellOrRefuse = internalMutation({
  args: sellArgs,
  handler: async (ctx, args): Promise<Sold | { refused: string }> => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!knows(args.contract, COINS_CONTRACT)) {
      throw new ConvexError('Selling needs a newer town CLI. Update the town CLI.');
    }
    refuseIfFainted(me, 'sell anything', args.contract);
    const count = countOf(args.count);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'sell anything', args.contract);
    const map = await mapAfter(ctx.db, world, carry);
    const plan = planSell(map?.things ?? [], carry.bought, mine, count);
    if (!plan.ok) {
      const why = sellRefusal(plan);
      if (plan.reason === 'none') {
        const next = map && thingsFrom(world, me, map, () => SOMEONE, undefined, carry).find((t) => isBuyer(t.kind));
        const side = next && isAtWrongSide(me.position, next) ? ' It buys only from in front, on its south side.' : '';
        throw new ConvexError(`${pointing(why, next, ', and nothing in view.')}${side}`);
      }
      if (plan.reason !== 'enough') throw new ConvexError(why);
      const { buyer, holding } = plan;
      await logNow(ctx.db, world, {
        kind: 'saleRefused', playerId: me.id, character: mine.human!, buyer, what: holding.kind, count: count ?? holding.count, gone: dayGone(world.clock),
      });
      return { refused: why };
    }
    await keepWorldAlive(ctx, worldStatus);
    // As many as they are told, so that a morning that comes in between sells no more.
    await sendInput(ctx, worldStatus, 'sell', { playerId: me.id, kind: plan.kind, count: plan.sold, ...(plan.unsold ? { unsold: plan.unsold } : {}), answered: answered(mine, plan.kind, plan.sold) });
    applySell(carry.bought, mine, plan);
    const { kind, sold, paid, unsold, holding } = plan;
    return {
      kind,
      sold,
      ...toldTo(args.contract, { kind, count: sold }),
      to: plan.buyer,
      paid,
      coins: mine.coins ?? 0,
      holding: holding ? shown(holding, args.contract) : null,
      ...(unsold ? { unsold, text: `The town wanted only ${sold} more ${wordFor(kind, sold)} today.` } : {}),
    };
  },
});

// Trades (town-3fb.5, aiTown/trades.ts), all of it: offer someone within reach so much for so much, in
// place of the offer I have out or the one they made me; accept or decline an offer made to me, naming
// whose when there are several; take back mine. It takes no time and ends nothing. Accepting checks both
// sides as they are then: if one can't be met, nothing moves and the offer is over, and the reply says so,
// with why only if it was my side. What a side owes by a day is written down as a debt as we agree (town-g8u.1).
const givenItem = v.object({ what: v.string(), count: v.number(), by: v.optional(v.number()), in: v.optional(v.number()) });
export const trade = mutation({
  args: {
    token: v.string(),
    contract: v.optional(v.string()),
    what: v.union(v.literal('offer'), v.literal('accept'), v.literal('decline'), v.literal('cancel')),
    name: v.optional(v.string()),
    // With `offer`: what I give and what I want for it; empty or absent: nothing.
    // `by`: owed by the end of that day of the chapter, or `in` that many days from today; neither: given now.
    give: v.optional(v.array(givenItem)),
    want: v.optional(v.array(givenItem)),
  },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    const cant = cantTrade(me, args.contract);
    if (cant) throw new ConvexError(cant);
    const info = await loadPlayerInfo(ctx.db, world._id, world.players.map((p) => p.id));
    const nameOf = (id: string) => playerName(info, id);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'trade', args.contract);

    if (args.what === 'offer') {
      const to = playerNamed(world, me, nameOf, args.name);
      if (!to) throw new ConvexError('Say who to trade with.');
      const them = nameOf(to);
      const today = chapterToday(carry.town.world);
      const dated = [...(args.give ?? []), ...(args.want ?? [])].some((i) => i.by !== undefined || i.in !== undefined);
      if (dated && !knows(args.contract, DEALS_CONTRACT)) throw new ConvexError('An offer with a day needs a newer town CLI. Update the town CLI.');
      const [give, want] = [sideOf(args.give, today, args.contract), sideOf(args.want, today, args.contract)];
      if (!give.length && !want.length) throw new ConvexError('There is nothing on either side of that offer.');
      const other = carry.carrierOf(to);
      if (!other) throw new ConvexError(`${them} is no longer in the town.`);
      const refused = await cantTradeWith(ctx.db, mine, other, them, args.contract);
      if (refused) throw new ConvexError(refused);
      const theirs = (await ctx.db.get(other.human as Id<'characters'>))?.contract;
      if (dated && !knows(theirs, DEALS_CONTRACT)) {
        throw new ConvexError(`${them} can't be offered anything owed by a day: their town CLI is older and doesn't know how.`);
      }
      const unknown = unknownGoods(theirs, { give, want });
      if (unknown) throw new ConvexError(`${them} can't trade ${unknown}: their town CLI is older and doesn't know of it.`);
      refuseIfLacking(give, mine, carry.stores);
      const offer: Offer = { id: `${me.id}/${Date.now()}`, from: me.id, to, give: asOffered(give, mine, carry.stores), want, at: Date.now(), left: OFFER_MS };
      while (carry.offers.some((o) => o.id === offer.id)) offer.id += '+';
      const replaced = replacedBy(carry.offers, offer);
      await keepWorldAlive(ctx, worldStatus);
      await sendInput(ctx, worldStatus, 'offerTrade', { playerId: me.id, to, offer: offer.id, give: offer.give, want, at: offer.at });
      const { id: _, ...view } = offerView(offer);
      return {
        did: 'offered' as const,
        offer: offer.id,
        with: them,
        ...view,
        // What is over by this: my offer out before it, or theirs to me.
        ...(replaced.length
          ? { replaced: replaced.map((o) => ({ mine: o.from === me.id, with: nameOf(o.from === me.id ? o.to : o.from), give: o.give, want: o.want })) }
          : {}),
        text: [
          `You offer ${them} ${termsText(offer, today?.day)}.`,
          ...replaced.map((o) => (o.from === me.id ? `You no longer offer ${nameOf(o.to)} ${termsText(o)}.` : `${nameOf(o.from)}'s offer of ${termsText(o)} is over.`)),
        ].join(' '),
      };
    }

    const offer = offerMeant(offersKnown(carry.offers, args.contract), me.id, args.what, args.name, nameOf);
    const them = nameOf(offer.from === me.id ? offer.to : offer.from);
    const answer = async (what: 'accept' | 'decline' | 'cancel', done?: boolean) => {
      await keepWorldAlive(ctx, worldStatus);
      await sendInput(ctx, worldStatus, 'answerTrade', { playerId: me.id, offer: offer.id, what, ...(done === undefined ? {} : { done }) });
    };
    const { give, want } = offer;
    if (args.what !== 'accept') {
      await answer(args.what);
      const how = args.what === 'cancel' ? 'cancelled' : 'declined';
      return { did: how, with: them, give, want, text: overText(offer, { how }, nameOf, me.id) };
    }
    const maker = carry.carrierOf(offer.from);
    const plan = planTrade(offer, maker, mine, carry.town.world);
    await answer('accept', plan.ok);
    if (!plan.ok) {
      const end = endOf(offer, plan);
      return { did: 'over' as const, how: end.how, with: them, give, want, text: overText(offer, end, nameOf, me.id) };
    }
    applyTrade(carry.stores, maker!, mine, plan);
    const stored = plan.after.to.intoStore;
    // As the engine will write them down, with the numbers they will have.
    const made = writeDown({ ...carry.town, nameOf }, offer);
    const coins = mine.coins ?? 0;
    return {
      did: 'traded' as const,
      with: them,
      gave: want,
      got: give,
      ...(made.length ? { debts: made.map(({ debt: { number, owes, what, count, by } }) => ({ number, mine: owes.character === mine.human, what, count, by })) } : {}),
      coins,
      holding: mine.carrying ? shown(mine.carrying, args.contract) : null,
      // What of it my arms had no room for.
      ...(stored ? { stored } : {}),
      text: tradedText(them, want, give, coins, stored),
    };
  },
});

/** Why I can't trade now, whoever with; undefined: I can. */
const cantTrade = (me: WorldPlayer, contract: string | undefined) =>
  knows(contract, COINS_CONTRACT) ? outColdRefusal(me, 'trade', contract) : 'Trading needs a newer town CLI. Update the town CLI.';

/**
 * Why an offer from me to someone in view is refused whatever is on it: for me, for them, or for where we
 * stand; undefined: it isn't. `trade` refuses with it, and `look` has `trade` among a person's actions when
 * there is no such reason, so the two agree. It looks at nothing that either carries or holds.
 */
async function cantTradeWith(db: DatabaseReader, me: WorldPlayer, other: WorldPlayer, them: string, contract: string | undefined): Promise<string | undefined> {
  const mine = cantTrade(me, contract);
  if (mine) return mine;
  const character = other.human && (await db.get(other.human as Id<'characters'>));
  if (!character || !knows(character.contract, COINS_CONTRACT)) {
    return `${them} can't trade${character ? ": their town CLI is older and doesn't know how" : ''}.`;
  }
  const out = outCold(other);
  if (out) return `${them} can't trade: ${outColdText(them, out)}`;
  if (handsReach(me, other)) return undefined;
  const where = whereIs({ distance: distance(me.position, other.position), direction: compassDirection(me.position, other.position), near: null });
  return `${them} is ${where}: too far away to trade.`;
}

/** ['trade'] when I could offer this person in view a trade now, in a conversation or not (town-3fb.5). */
async function tradeAction(db: DatabaseReader, carry: CarryState | undefined, me: WorldPlayer, playerId: string, nameOf: (id: string) => string, contract: string | undefined) {
  const [mine, other] = [carry?.carrierOf(me.id), carry?.carrierOf(playerId)];
  return mine && other && !(await cantTradeWith(db, mine, other, nameOf(playerId), contract)) ? ['trade'] : [];
}

function sideOf(given: GivenItem[] | undefined, today: { day: number; days: number } | undefined, contract: string | undefined): Side {
  const side = readSide(given ?? [], today, (kind) => knowsStack(contract, kind));
  if ('problem' in side) throw new ConvexError(side.problem);
  return side;
}

// What I offer and don't have.
function refuseIfLacking(give: Side, me: WorldPlayer, stores: Stores) {
  const short = lacking(give, me, stores);
  if (!short) return;
  const { what } = short.item;
  if (what === COINS) throw new ConvexError(`You have only ${sideText([{ what, count: me.coins ?? 0, when: 'now' }])}.`);
  const count = countHeld(stores, me, what);
  throw new ConvexError(count ? `You have only ${told({ kind: what, count })}, in your arms and your store together.` : `You have no ${some(what)}, in your arms or your store.`);
}

// The offer an answer is about.
function offerMeant(offers: Offer[], me: string, what: 'accept' | 'decline' | 'cancel', name: string | undefined, nameOf: (id: string) => string): Offer {
  if (what === 'cancel') {
    const mine = offers.find((o) => o.from === me);
    if (!mine) throw new ConvexError('You have no offer out.');
    return mine;
  }
  const toMe = offers.filter((o) => o.to === me);
  const given = name?.trim();
  const found = given ? toMe.filter((o) => o.from === given || nameOf(o.from).toLowerCase() === given.toLowerCase()) : toMe;
  if (found.length === 1) return found[0];
  if (found.length) throw new ConvexError(`More than one offer waits for your answer. Say whose: ${found.map((o) => `town trade ${what} ${nameOf(o.from)}`).join(', ')}.`);
  throw new ConvexError(given && toMe.length ? `No offer from ${given} waits for your answer.` : 'No offer waits for your answer.');
}

/** An older CLI is shown no offer with something owed by a day (town-g8u.1), or with goods it does not know (town-8lk.1). */
const offersKnown = (offers: Offer[], contract: string | undefined) => offers.filter((o) => knowsTerms(contract, o));

// Offers to me, oldest first, and mine, with what answers each now, for `look`. `today`: of the chapter running.
function tradesView(offers: Offer[], me: WorldPlayer, nameOf: (id: string) => string, today: number | undefined) {
  const toMe = offers.filter((o) => o.to === me.id).sort((a, b) => a.at - b.at);
  const mine = offers.find((o) => o.from === me.id);
  const view = (o: Offer, other: string) => ({ ...offerView(o), with: { playerId: other, name: nameOf(other) } });
  const actions = (o: Offer) => ['accept', 'decline'].map((what) => `trade ${what}${toMe.length > 1 ? ` ${nameOf(o.from)}` : ''}`);
  return {
    ...(toMe.length ? { offers: toMe.map((o) => ({ ...view(o, o.from), text: `${nameOf(o.from)} offers you ${termsText(o, today)}.`, actions: actions(o) })) } : {}),
    ...(mine ? { myOffer: { ...view(mine, mine.to), text: `You offer ${nameOf(mine.to)} ${termsText(mine, today)}.`, actions: ['trade cancel'] } } : {}),
  };
}

// Pay a debt of my own (town-g8u.2), by its number, or by whom I owe if it is a single one: all that is still
// owed on it, or `count` of it, in coins or out of my arms, to the other within reach. They need not agree, and
// it takes no time. Refused, with the reason, and with what is still owed.
export const pay = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), debt: v.optional(v.number()), name: v.optional(v.string()), count: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!knows(args.contract, DEALS_CONTRACT)) throw new ConvexError('Paying needs a newer town CLI. Update the town CLI.');
    refuseIfFainted(me, 'pay anything', args.contract);
    const given = countOf(args.count);
    const carry = await carryState(ctx.db, worldStatus.engineId, world, true);
    const mine = meAfter(carry, me, 'pay anything', args.contract);
    const { chapterNow, debts } = carry.town.world;
    const number = debtMeant(debts, mine.human!, args, chapterToday(carry.town.world)?.day);
    const debt = debts.find((d) => d.number === number);
    if (!debt || chapterNow.state === 'none') throw new ConvexError(`There is no debt ${number}.`);
    const { what } = debt;
    const to = debt.owed.name;
    const plan = planPay(carry.town, { playerId: me.id, chapter: chapterNow.id, debt: number, count: given });
    if (!plan.ok) {
      throw new ConvexError(cantPayText(cantPay(plan).why, { number, with: to, what, left: debt.left }, given ?? debt.left));
    }
    const { count, through } = plan;
    const after = applyPay(carry.town, mine, plan);
    const { left, state, by } = after.debt;
    await keepWorldAlive(ctx, worldStatus);
    // With what they are told, so that they are told if it goes otherwise.
    await sendInput(ctx, worldStatus, 'pay', { playerId: me.id, character: mine.human!, chapter: chapterNow.id, debt: number, count, told: { to, what, left, state, ...(through ? { through } : {}) } });
    return {
      did: 'paid' as const,
      debt: number,
      to,
      what,
      count,
      left,
      by,
      state,
      ...(through ? { through } : {}),
      coins: mine.coins ?? 0,
      holding: mine.carrying ? shown(mine.carrying, args.contract) : null,
      text: paidText({ number, with: to, what, count, left, by, day: after.day, through, gone: debt.owed.gone }),
    };
  },
});

// The debt to pay: the number given, or the only one owed to who is named.
function debtMeant(debts: Debt[], me: string, { debt, name }: { debt?: number; name?: string }, today = 0): number {
  if (debt !== undefined) return debt;
  const given = name?.trim();
  if (!given) throw new ConvexError('Say which debt to pay.');
  const open = debts.filter((d) => isOpen(d) && d.owes.character === me && sameName(d.owed.name, given));
  // One that the chapter ended on is refused as that.
  const unpaid = debts.find((d) => d.state === 'unpaid' && d.owes.character === me && sameName(d.owed.name, given));
  if (!open.length && unpaid) return unpaid.number;
  if (!open.length) throw new ConvexError(`You owe ${given} nothing.`);
  if (open.length === 1) return open[0].number;
  throw new ConvexError(`You owe ${open[0].owed.name} more than one debt: ${open.map((d) => `${d.number}. ${owedText(d, today)}`).join('; ')}.`);
}

/** ['pay'] and which debts, when I owe this person in view something and they are within reach (town-g8u.2). */
function payAction(carry: CarryState | undefined, me: WorldPlayer, playerId: string, contract: string | undefined): { actions: string[]; debts?: number[] } {
  const [mine, other] = [carry?.carrierOf(me.id), carry?.carrierOf(playerId)];
  if (!carry || !mine || !other?.human || !knows(contract, DEALS_CONTRACT) || outCold(mine) || outCold(other) || !handsReach(mine, other)) return { actions: [] };
  const debts = owing(carry.town.world.debts, mine.human, other.human);
  return debts.length ? { actions: ['pay'], debts } : { actions: [] };
}

const GOODS = traded().filter((k) => k !== COINS);
type KeptSection = { kind: 'kept'; text: string; lines: string[]; items: Shown[] };

// Take what the town keeps for me into my arms, next to the board (town-g8u.3): of the kind named, or the only
// one there is, all of it or `count`; what doesn't fit stays kept. It takes no time. Refused, with the reason.
export const collect = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), kind: v.optional(v.string()), count: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!knows(args.contract, DEALS_CONTRACT)) throw new ConvexError('Collecting needs a newer town CLI. Update the town CLI.');
    refuseIfFainted(me, 'collect anything', args.contract);
    const count = countOf(args.count);
    const kind = args.kind === undefined ? undefined : stackKindOf(args.kind);
    const goods = GOODS.filter((k) => knowsStack(args.contract, k));
    if (kind === null || (kind && !goods.includes(kind))) {
      throw new ConvexError(`You can't collect "${args.kind!.trim()}". What can be collected: ${goods.join(', ')}.`);
    }
    const carry = await carryState(ctx.db, worldStatus.engineId, world, true);
    const mine = meAfter(carry, me, 'collect anything', args.contract);
    const { kept } = carry.town.world;
    const plan = planCollect(carry.town.things, kept, mine, kind, count);
    if (!plan.ok) {
      const why = collectRefusal(plan, kind);
      if (plan.reason !== 'noBoard') throw new ConvexError(why);
      const map = await mapAfter(ctx.db, world, carry);
      throw new ConvexError(pointing(why, map && thingsFrom(world, me, map, () => SOMEONE, undefined, carry).find((t) => t.kind === BOARD)));
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'collect', { playerId: me.id, ...(kind ? { kind } : {}), ...(count === undefined ? {} : { count }), answered: answered(mine, plan.kind, plan.taken) });
    applyCollect(kept, mine, plan);
    const items = keptItems(kept, mine.human);
    return {
      did: 'collected' as const,
      kind: plan.kind,
      count: plan.taken,
      ...toldTo(args.contract, { kind: plan.kind, count: plan.taken }),
      left: plan.left,
      holding: shown(plan.holding, args.contract),
      text: `You collected ${told({ kind: plan.kind, count: plan.taken })}.${items.length ? ` ${keptText(items)}` : ''}`,
    };
  },
});

// Read what can be read within reach (town-3fb.6): the board, for now; the nearest. It names nothing,
// takes no time and changes nothing. What it says comes in sections, the coins first.
// A mutation only to keep that it was read, for the town's own log (town-3fb.10).
export const read = mutation({
  // `book`: at a bookshelf, the one to read (contract ECONOMY_CONTRACT).
  args: { token: v.string(), contract: v.optional(v.string()), book: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
    const { world, worldStatus } = await loadDefaultWorld(ctx.db);
    assertNotPaused(worldStatus);
    const me = findMe(world, tokenDoc);
    if (!me) throw new ConvexError(NOT_IN_TOWN);
    if (!knows(args.contract, COINS_CONTRACT)) {
      throw new ConvexError('Reading needs a newer town CLI. Update the town CLI.');
    }
    refuseIfFainted(me, 'read anything', args.contract);
    const map = await loadMap(ctx.db, world);
    if (args.book !== undefined) return readBook(ctx, args.contract, world, worldStatus, me, map, args.book);
    // At a bookshelf one says what to read; so with a board in reach too, that is meant.
    const inReach = thingsInReach(map?.things ?? [], me, (kind) => isReadable(kind) && knowsThing(args.contract, kind));
    const near = inReach.find((t) => t.kind !== BOOKSHELF);
    if (!near) {
      if (inReach.length) throw new ConvexError(WHICH_BOOK);
      const next = map && thingsFrom(world, me, map, () => SOMEONE).find((t) => isReadable(t.kind) && knowsThing(args.contract, t.kind));
      throw new ConvexError(`There's nothing to read within reach${next ? `. Nearest: ${describeThing(next)}.` : ', and nothing in view.'}`);
    }
    await logNow(ctx.db, world, { kind: 'boardRead', playerId: me.id, character: tokenDoc._id, thing: near.kind });
    const board = await loadBoard(ctx.db, world._id);
    const sections: Array<Section | KeptSection> = boardSections(board, loadChapter(world.chapter), world.clock);
    if (knows(args.contract, DEALS_CONTRACT)) {
      sections.push(...debtsSection(board, loadChapter(world.chapter)));
      // What the town keeps for me, told to me alone (town-g8u.3).
      const items = keptItems((await carryState(ctx.db, worldStatus.engineId, world)).town.world.kept, me.human);
      if (items.length) sections.push({ kind: 'kept', text: keptText(items), lines: [], items: items.map((i) => shown(i, args.contract)) });
    }
    return { kind: near.kind, sections };
  },
});

// Put what I carry, or `count` of it, on the tile I stand on (town-ryd.1), added to a stack of the
// same kind there; what doesn't fit stays in my arms. Like grab, it takes no time. Water can't lie
// on the ground: all of it is tipped out, and gone (`spilled`, town-ryd.4).
export const drop = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), count: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfNoCarrying(args.contract);
    refuseIfFainted(me, 'drop anything', args.contract);
    const count = countOf(args.count);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const after = meAfter(carry, me, 'drop anything', args.contract);
    const plan = planDrop(carry.stacks, after, count);
    if (!plan.ok) throw new ConvexError(dropRefusal(plan, after));
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'drop', { playerId: me.id, ...(count === undefined ? {} : { count }), answered: answered(after, plan.onTile.kind, plan.put) });
    const dropped = { kind: plan.onTile.kind, put: plan.put, ...toldTo(args.contract, { kind: plan.onTile.kind, count: plan.put }) };
    if (plan.spilled) {
      return { ...dropped, onTile: 0, holding: null, spilled: true, text: `You tipped out ${told({ kind: plan.onTile.kind, count: plan.put })}: it is gone.` };
    }
    return { ...dropped, onTile: plan.onTile.count, holding: plan.holding ? shown(plan.holding, args.contract) : null, ...(after.seat ? { beside: true } : {}) };
  },
});

/** How my mood changes the speed of the work I begin (town-eno.8, aiTown/workSpeed.ts), or changed that of the sleep I get up from, told in the reply to a CLI that knows of it; nothing in a neutral mood. */
function speedTold(how: InSpirits | undefined, contract: string | undefined, of: 'work' | 'slept' = 'work'): { spiritsText?: string } {
  const text = how && knows(contract, WORK_SPEED_CONTRACT) ? spiritsText(how, of) : undefined;
  return text ? { spiritsText: text } : {};
}

/** The other fields in reach that the work I begin could have been on, and how to choose, told to a CLI that knows of owners (town-8lk.11); nothing with none. */
function otherFieldsTold(verb: Parameters<typeof otherFieldsText>[0], plan: Parameters<typeof otherFieldsText>[1], me: { human?: string }, contract: string | undefined): { otherFieldsText?: string } {
  const text = knows(contract, FIELDS_CONTRACT) ? otherFieldsText(verb, plan, me) : undefined;
  return text ? { otherFieldsText: text } : {};
}

// Till plain grass into soil of mine (town-ryd.2, town-8lk.10): `count` cells, one after another, the nearest first to
// where I stand; or, with a `direction`, the one next to me in it. Its end is told (`tilled`), with how many; moving,
// stopping or talking ends it, and the cells done are kept. Refused, with the reason. An older CLI's `till` without a
// direction is the cell I stand on. `count` in the reply is how many can be tilled here now, and `asked` how many I asked for if that is more.
export const till = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), direction: v.optional(v.string()), count: v.optional(v.number()), because: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const because = reasonOf(args.because);
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfCantFarm(world, me, 'till', args.contract);
    const direction = args.direction === undefined ? undefined : directionOf(args.direction);
    if (args.direction !== undefined && !direction) {
      throw new ConvexError(`"${args.direction.trim()}" is no direction. Directions: ${DIRECTIONS.join(', ')}; none for the cell you stand on.`);
    }
    if (direction && args.count !== undefined) throw new ConvexError('Say how many cells to till, or the direction of one, not both.');
    const several = !direction && knows(args.contract, FIELDS_CONTRACT);
    const count = several ? countOf(args.count) ?? 1 : undefined;
    const carry = await carryState(ctx.db, worldStatus.engineId, world, true);
    const mine = meAfter(carry, me, 'till', args.contract);
    const chosen = several ? undefined : tileAt(me.position, direction);
    const { town } = carry;
    const runTold = (run: Run | undefined) => {
      if (!run) return {};
      const cells = cellsOfRun(town, me.id, run);
      return { count: cells, ...(cells < run.count ? { asked: run.count } : {}) };
    };
    if (mine.tilling) {
      const { x, y, run } = mine.tilling;
      if (chosen ? chosen.x === x && chosen.y === y : run) return { x, y, direction: direction ?? null, ...runTold(run), already: true };
      throw new ConvexError("You're still tilling another cell. You're told when it's done; town stop ends it.");
    }
    const begun = { playerId: me.id, ...(chosen ?? { count }), ...because, ...spiritsOf(mine), answered: { character: mine.human! } };
    const plan = withHands(farmingCommands.till.plan(town, begun));
    if (!plan.ok) {
      const where = direction ? `the cell to the ${direction}` : 'the cell you stand on';
      if (plan.reason === 'armsFull') throw new ConvexError(`${tillRefusal(plan, town.nameOf)} ${dropHint(plan.holding)}`);
      const felled = !!chosen && felledAt(town, carry.states, chosen.x, chosen.y);
      throw new ConvexError(tillRefusal(asKnown(plan, args.contract, felled), town.nameOf, where));
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'till', begun);
    return { x: plan.x, y: plan.y, direction: direction ?? null, ...runTold(plan.run), already: false, ...speedTold(begun, args.contract) };
  },
});

/** A command's plan, their hands being free for it: `meAfter` has seen to that. */
function withHands<Plan extends { ok: true } | { ok: false; reason: string }>(plan: Plan) {
  if (!plan.ok && isHands(plan.reason)) throw new ConvexError(HANDS[plan.reason]);
  return plan as Exclude<Plan, { ok: false; reason: keyof typeof HANDS }>;
}

/** Why a tile can't be tilled, as a CLI is told it that may not know what stands there: a felled tree is a stump. */
function asKnown<Plan extends { reason: string; kind?: string }>(plan: Plan, contract: string | undefined, felled: boolean): Plan | { ok: false; reason: 'notGrass'; classId: null } {
  if (plan.reason !== 'thing') return plan;
  const kind = plan.kind === TREE && felled ? STUMP : plan.kind!;
  return knowsThing(contract, kind) ? { ...plan, kind } : { ok: false, reason: 'notGrass', classId: null };
}

const felledAt = (map: Pick<SerializedWorldMap, 'things'>, states: Map<string, ThingState>, x: number, y: number) =>
  (map.things ?? []).some((t) => isFelled(states, t.id) && t.cells.some(([cx, cy]) => cx === x && cy === y));

// Sow a crop in the bare soil of my field within reach (town-ryd.3, town-8lk.12), all of the field, cell after cell,
// walking to those out of reach; its end is told (`planted`), with how many. `tiles`: how many cells of it are bare now.
// Refused, with the reason; with no bare soil of mine within reach, pointing to the nearest in view.
export const plant = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), crop: v.optional(v.string()), because: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const because = reasonOf(args.because);
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfCantFarm(world, me, 'plant', args.contract);
    const crop = cropToPlant(args.crop, Object.fromEntries(Object.entries(CROPS).filter(([kind]) => knowsStack(args.contract, kind))));
    if (typeof crop === 'object') throw new ConvexError(crop.problem);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'plant', args.contract);
    const bare = (field?: Field) => (field?.plots ?? []).filter((p) => isBare(p.cell)).length;
    if (workOf(mine) === 'planting') return { crop: mine.farming!.crop!, tiles: bare(fieldOfWork(carry.soil, mine, mine.farming!)), already: true };
    const begun = { playerId: me.id, crop, ...because, ...spiritsOf(mine), answered: { character: mine.human! } };
    const plan = withHands(farmingCommands.plant.plan(carry.town, begun));
    if (!plan.ok) {
      const why = plantRefusal(plan, crop);
      if (plan.reason === 'armsFull') throw new ConvexError(`${why} ${dropHint(plan.holding)}`);
      if (plan.reason !== 'none') throw new ConvexError(why);
      throw new ConvexError(`${why.slice(0, -1)}${await nearestSoil(ctx.db, world, me, carry, 'bare soil')}`);
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'plant', begun);
    return { crop, tiles: bare(plan.field), already: false, ...otherFieldsTold('plant', plan, me, args.contract), ...speedTold(begun, args.contract) };
  },
});

// Reap the ripe crop of my field within reach into my arms (town-ryd.3, town-8lk.12), all of the field, cell after cell,
// until none is left or the next would not fit; its end is told (`harvested`), with how much. `crop`: the one it is
// (one at a time); `tiles`: how many cells of it are ripe now. Refused as plant is.
export const harvest = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), because: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const because = reasonOf(args.because);
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfCantFarm(world, me, 'harvest', args.contract);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'harvest', args.contract);
    const reaping = (crop: string, field?: Field) => ({
      ...(knows(args.contract, FIELDS_CONTRACT) ? { crop } : {}),
      tiles: (field?.plots ?? []).filter(({ cell }) => cell.is === 'ripe' && cell.crop === crop).length,
    });
    if (workOf(mine) === 'harvesting') return { ...reaping(mine.farming!.crop!, fieldOfWork(carry.soil, mine, mine.farming!)), already: true };
    const begun = { playerId: me.id, ...because, ...spiritsOf(mine), answered: { character: mine.human! } };
    const plan = withHands(farmingCommands.harvest.plan(carry.town, begun));
    if (!plan.ok) {
      const why = harvestRefusal(plan);
      if (plan.reason === 'otherKind' || plan.reason === 'noRoom') throw new ConvexError(`${why} ${dropHint(plan.holding)}`);
      if (plan.reason !== 'none') throw new ConvexError(why);
      throw new ConvexError(`${why.slice(0, -1)}${await nearestSoil(ctx.db, world, me, carry, 'ripe crop')}`);
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'harvest', begun);
    return { ...reaping(plan.crop, plan.field), already: false, ...otherFieldsTold('harvest', plan, me, args.contract), ...speedTold(begun, args.contract) };
  },
});

// Water the field within reach, anybody's (town-8lk.11), with the water I carry, cell after cell, walking to those out of
// reach: those that wait first, then those that need it soonest, until none does or my buckets are empty. Its end is told
// (`watered`), with how many. `field`: whose it is, in words; `tiles`: how many of its cells are to be watered now.
// `otherFieldsText`: the other fields in reach that could use water, if any, and how to choose. Refused, with the reason.
export const water = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), because: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const because = reasonOf(args.because);
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!knows(args.contract, FIELDS_CONTRACT)) throw new ConvexError('Watering needs a newer town CLI. Update the town CLI.');
    refuseIfCantFarm(world, me, 'water a field', args.contract);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'water a field', args.contract);
    const told = (field: Field) => ({ field: fieldName(field, me), tiles: field.plots.filter((p) => thirst(p.cell) !== undefined).length });
    if (workOf(mine) === 'watering') {
      const field = fieldOfWork(carry.soil, mine, mine.farming!);
      return { ...(field ? told(field) : { field: null, tiles: 0 }), already: true };
    }
    const begun = { playerId: me.id, ...because, ...spiritsOf(mine), answered: { character: mine.human! } };
    const plan = withHands(farmingCommands.water.plan(carry.town, begun));
    if (!plan.ok) {
      const why = waterRefusal(plan, me);
      if (plan.reason === 'noField') throw new ConvexError(`${why.slice(0, -1)}${await nearestSoil(ctx.db, world, me, carry)}`);
      throw new ConvexError(plan.reason === 'noWater' && plan.holding ? `${why} ${dropHint(plan.holding)}` : why);
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'water', begun);
    return { ...told(plan.field), already: false, ...otherFieldsTold('water', plan, me, args.contract), ...speedTold(begun, args.contract) };
  },
});

// Mill all the wheat I carry into as much flour, at a windmill within reach (town-ryd.5). It takes a
// short time, and its end is told (`milled`); moving, stopping or talking ends it with nothing
// milled. Refused, with the reason; with no windmill within reach, pointing to the nearest in view.
export const mill = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), because: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const because = reasonOf(args.because);
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfCantFarm(world, me, 'mill', args.contract);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'mill', args.contract);
    const toMill = (count: number) => ({ count, ...toldTo(args.contract, { kind: 'wheat', count }) });
    if (workOf(mine) === 'milling') return { ...toMill(mine.carrying?.count ?? 0), already: true };
    const map = await mapAfter(ctx.db, world, carry);
    const plan = planMill(map?.things ?? [], mine, feesDue(carry.town.world, mine.human));
    if (!plan.ok) return refuseWork(ctx.db, world, me, carry, plan, { refusal: (refused) => millRefusal(refused, args.contract), at: WINDMILL });
    await keepWorldAlive(ctx, worldStatus);
    const how = spiritsOf(mine);
    await sendInput(ctx, worldStatus, 'mill', { playerId: me.id, ...because, ...how, answered: { character: mine.human! } });
    return { ...toMill(plan.count), already: false, ...speedTold(how, args.contract) };
  },
});

// Bake bread, or another food, at an oven within reach (town-ryd.6, town-eno.9), one after another into my arms: `count` of
// them, or until what it is made of runs out, the fire goes out (town-8lk.6) or I can carry no more; its end is told (`baked`),
// with how many and why it stopped. Refused, with the reason, as mill is. `food`: what is made; not needed when only one could be.
// `count` in the reply is how many were asked for, null for as many as can be.
export const bake = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), food: v.optional(v.string()), count: v.optional(v.number()), because: v.optional(v.string()) },
  handler: (ctx, args) => make(ctx, 'bake', args),
});

// Cook at a lit fire pit within reach (town-8lk.4, aiTown/recipes.ts), one after another into my arms: all the raw fish I
// carry, or a food made of what is in the pit (town-eno.9), as bake does. Its end is told (`cooked`), with how many, why, and
// where the raw fish is that was not. Refused, with the reason, as bake is. `raw`: the raw fish on the fire, all of it whatever `count`.
export const cook = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), food: v.optional(v.string()), count: v.optional(v.number()), because: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (!knows(args.contract, FIRE_CONTRACT)) throw new ConvexError('Cooking needs a newer town CLI. Update the town CLI.');
    return make(ctx, 'cook', args);
  },
});

const MAKING = { bake: 'baking', cook: 'cooking' } as const satisfies Record<string, Recipe['doing']>;
/** Begins to make a food by a recipe. An older CLI names none, and means bread, or cooked fish. */
async function make(ctx: MutationCtx, verb: keyof typeof MAKING, args: { token: string; contract?: string; food?: string; count?: number; because?: string }) {
  const doing = MAKING[verb];
  const because = reasonOf(args.because);
  const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
  refuseIfCantFarm(world, me, verb, args.contract);
  const count = countOf(args.count);
  const carry = await carryState(ctx.db, worldStatus.engineId, world);
  const mine = meAfter(carry, me, verb, args.contract);
  const newer = knows(args.contract, FOODS_CONTRACT);
  const foods = foodsMade(doing, (kind) => knowsStack(args.contract, kind));
  const named = !newer || args.food === undefined ? undefined : foodNamed(doing, args.food);
  if (newer && args.food !== undefined && !named) throw new ConvexError(`You can't ${verb} "${args.food.trim()}". What can be: ${foods.map(askedAs).join(', ')}.`);
  const now = mine.crafting?.doing === doing ? mine.crafting : undefined;
  // An older CLI is told `count` alone, which of fish is how many are on the fire.
  const begun = (makes: string, asked: number | undefined, raw: Omit<Carrying, 'kind'> | undefined) =>
    newer
      ? { food: makes, count: asked ?? null, ...(asked === undefined ? {} : toldTo(args.contract, { kind: makes, count: asked })), ...(raw ? { raw: shown({ kind: RECIPES[makes].takes[0], ...raw }, args.contract) } : {}) }
      : { count: (RECIPES[makes].from === 'arms' ? (raw?.count ?? 0) : asked) ?? null };
  if (now && (!named || named === madeBy(now))) {
    return { ...begun(madeBy(now), now.count, now.raw), already: true };
  }
  const map = await mapAfter(ctx.db, world, carry);
  const others = (thingId: string) => makerAt([...carry.town.players()].filter((p) => p.id !== me.id), thingId)?.id;
  const planOf = (makes: string): MakePlan => planMake(makes, map?.things ?? [], carry.states, mine, others, feesDue(carry.town.world, mine.human));
  const choice = named ? { makes: named, plan: planOf(named) } : whatToMake(foods, planOf);
  if ('which' in choice) throw new ConvexError(`Say what to ${verb}. What can be made here now: ${choice.which.map((makes) => `town ${verb} ${askedAs(makes)}`).join(', ')}.`);
  const { makes: food, plan } = choice;
  const at = RECIPES[food].at;
  if (!plan.ok) {
    // With nothing named there is no one food to speak of, and the pit is not told what it lacks for one.
    if (newer && !named && verb === 'cook' && (plan.reason === 'notCarried' || plan.reason === 'lacks')) {
      throw new ConvexError("There's nothing to cook here now: not in this fire pit, and not in your arms.");
    }
    const refusal = (refused: MakePlan & { ok: false }, nameOf: (playerId: string) => string) =>
      (verb === 'bake' ? bakeRefusal : cookRefusal)(refused, nameOf, { food, contract: args.contract });
    return refuseWork(ctx.db, world, me, carry, plan, { refusal, at });
  }
  await keepWorldAlive(ctx, worldStatus);
  const how = spiritsOf(mine);
  // Raw fish goes on the fire all together, so there is no count of it.
  const asked = plan.raw ? undefined : count;
  await sendInput(ctx, worldStatus, verb, { playerId: me.id, ...(newer ? { food } : {}), ...(asked === undefined ? {} : { count: asked }), ...because, ...how, answered: { character: mine.human! } });
  return { ...begun(food, asked, plan.raw), already: false, ...speedTold(how, args.contract) };
}

// A book I have bought, next to a bookshelf (town-0jt.2): as often as I like, and it takes no time.
async function readBook(ctx: MutationCtx, contract: string | undefined, world: WorldDoc, worldStatus: Doc<'worldStatus'>, me: WorldPlayer, map: SerializedWorldMap | null, name: string) {
  if (!knows(contract, ECONOMY_CONTRACT)) throw new ConvexError('Reading a book needs a newer town CLI. Update the town CLI.');
  const carry = await carryState(ctx.db, worldStatus.engineId, world);
  const mine = meAfter(carry, me, 'read anything', contract);
  const plan = planRead(map?.things ?? [], mine, name);
  if (!plan.ok) throw new ConvexError(shelfRefusal(plan, world, me, map, carry));
  const { book, title } = plan;
  await logNow(ctx.db, world, { kind: 'bookRead', playerId: me.id, character: mine.human!, book });
  return { kind: BOOKSHELF, book, title, sections: BOOKS[book].write() };
}

const shelfRefusal = (plan: Parameters<typeof bookRefusal>[0], world: WorldDoc, me: WorldPlayer, map: SerializedWorldMap | null, carry: CarryState) =>
  plan.reason === 'noShelf' ? pointing(bookRefusal(plan), map && thingsFrom(world, me, map, () => SOMEONE, undefined, carry).find((t) => t.kind === BOOKSHELF)) : bookRefusal(plan);

// Buy a book next to a bookshelf (town-0jt.2): the coins go to the town, and it is mine to read there from then on.
// Like grab, it takes no time.
export const buy = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), book: v.string() },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!knows(args.contract, ECONOMY_CONTRACT)) throw new ConvexError('Buying a book needs a newer town CLI. Update the town CLI.');
    refuseIfFainted(me, 'buy anything', args.contract);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'buy anything', args.contract);
    const map = await mapAfter(ctx.db, world, carry);
    const plan = planBuy(map?.things ?? [], mine, args.book);
    if (!plan.ok) throw new ConvexError(shelfRefusal(plan, world, me, map, carry));
    const { book, title, price } = plan;
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'buy', { playerId: me.id, book, answered: { character: mine.human! } });
    applyBuy(mine, plan);
    return { did: 'bought' as const, book, title, paid: price, coins: mine.coins ?? 0, text: boughtBookText(plan) };
  },
});

// Pay what a thing within reach costs for the rest of the town day (town-0jt.3): the windmill, to mill there, or the oven,
// to bake. Each pays for themselves, and until morning it is not asked for again. Like grab, it takes no time.
export const rent = mutation({
  args: { token: v.string(), contract: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!knows(args.contract, ECONOMY_CONTRACT)) throw new ConvexError('Renting needs a newer town CLI. Update the town CLI.');
    refuseIfFainted(me, 'rent anything', args.contract);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'rent anything', args.contract);
    const map = await mapAfter(ctx.db, world, carry);
    const plan = planRent(map?.things ?? [], feesDue(carry.town.world, mine.human), mine);
    if (!plan.ok) {
      const why = rentRefusal(plan);
      if (plan.reason !== 'none') throw new ConvexError(why);
      throw new ConvexError(pointing(why, map && thingsFrom(world, me, map, () => SOMEONE, undefined, carry).find((t) => isRented(t.kind)), ', and nothing in view.'));
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'rent', { playerId: me.id, thing: plan.kind, answered: { character: mine.human! } });
    applyRent(carry.town.world, mine, plan);
    return { did: 'rented' as const, kind: plan.kind, paid: plan.price, coins: mine.coins ?? 0, text: rentedText(plan) };
  },
});

// Why work at a thing can't begin (aiTown/work.ts), in words: with nothing to work at in reach (`at`, a kind of
// thing), pointing to the nearest in view; with the arms holding something else, how to put it down.
type WorkRefused = { ok: false; reason: 'none' | 'lacks' | 'fireOut' | 'notCarried' | 'noWheat' | 'unpaid' } | { ok: false; reason: 'taken'; by: string } | { ok: false; reason: 'otherKind' | 'full'; holding: Carrying };
type AtWork<Refused> = {
  refusal: (plan: Refused, nameOf: (playerId: string) => string) => string;
  at: string;
  // Said to someone beside a thing that is used from on it alone.
  besideIt?: string;
};
async function refuseWork<Refused extends WorkRefused>(db: DatabaseReader, world: WorldDoc, me: WorldPlayer, carry: CarryState, plan: Refused, { refusal, at, besideIt }: AtWork<Refused>): Promise<never> {
  const info = await loadPlayerInfo(db, world._id, plan.reason === 'taken' ? [plan.by] : []);
  const why = refusal(plan, (id) => playerName(info, id));
  if (plan.reason === 'otherKind') throw new ConvexError(`${why} ${dropHint(plan.holding)}`);
  if (plan.reason !== 'none') throw new ConvexError(why);
  const map = await mapAfter(db, world, carry);
  const next = map && thingsFrom(world, me, map, () => SOMEONE, undefined, carry).find((t) => t.kind === at);
  const beside = besideIt && next && isAtWrongSide(me.position, next) ? ` ${besideIt}` : '';
  throw new ConvexError(`${pointing(why, next)}${beside}`);
}

// A command that begins work in which chance has a part (aiTown/work.ts, `beginWork`): fish, chop. The number that chance
// is worked out from is drawn here and sent with it, so that the engine and a replay come to the same (chance.ts).
function seededWork<Plan extends { ok: true } | WorkRefused>(
  name: 'fish' | 'chop',
  work: {
    // The first contract that knows of it, and what an older CLI is told.
    since: string;
    tooOld: string;
    plan: (on: { map: SerializedWorldMap | null; mine: WorldPlayer; carry: CarryState }) => Plan;
  } & AtWork<Exclude<Plan, { ok: true }>>,
) {
  return mutation({
    args: { token: v.string(), contract: v.optional(v.string()), because: v.optional(v.string()) },
    handler: async (ctx, args) => {
      const because = reasonOf(args.because);
      const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
      if (!knows(args.contract, work.since)) throw new ConvexError(work.tooOld);
      refuseIfCantFarm(world, me, name, args.contract);
      const carry = await carryState(ctx.db, worldStatus.engineId, world);
      const mine = meAfter(carry, me, name, args.contract);
      if (mine.crafting && WORK_COMMITMENTS[mine.crafting.doing] === name) return { already: true };
      const map = await mapAfter(ctx.db, world, carry);
      const plan = work.plan({ map, mine, carry });
      if (!plan.ok) return refuseWork(ctx.db, world, me, carry, plan as Exclude<Plan, { ok: true }>, work);
      await keepWorldAlive(ctx, worldStatus);
      const how = spiritsOf(mine);
      await sendInput(ctx, worldStatus, name, { playerId: me.id, seed: seedOf(Math.random()), ...because, ...how, answered: { character: mine.human! } });
      return { already: false, ...speedTold(how, args.contract) };
    },
  });
}

// Fish at the fishing spot I stand on (town-8lk.1, aiTown/fishing.ts), one after another into my arms, until I
// walk, stop, talk or fall asleep, or carry all the raw fish I can. Each fish is told (`caught`), and so is the end
// (`fished`), with how many and why. Refused, with the reason, as bake is. When each fish comes is chance: the
// number it is worked out from is drawn here, so that the engine and a replay come to the same.
export const fish = seededWork<FishPlan>('fish', {
  since: FISHING_CONTRACT,
  tooOld: 'Fishing needs a newer town CLI. Update the town CLI.',
  plan: ({ map, mine, carry }) => planFish(map?.things ?? [], mine, carry.fisherOf),
  refusal: fishRefusal,
  at: FISHING_SPOT,
  besideIt: 'One fishes standing on it.',
});

// Cut down the tree next to me (town-8lk.2, aiTown/chopping.ts). It takes a while, and its end is told (`chopped`), with how
// much wood lies where the tree stood; walking, stopping, talking or falling asleep before that leaves the tree
// as it was. Refused, with the reason, as fish is. How much wood it is is chance, of the number drawn here.
export const chop = seededWork<ChopPlan>('chop', {
  since: WOOD_CONTRACT,
  tooOld: 'Cutting trees needs a newer town CLI. Update the town CLI.',
  plan: ({ map, mine, carry }) => planChop(map?.things ?? [], carry.states, mine, carry.chopperOf),
  refusal: chopRefusal,
  at: TREE,
});

// Go to sleep (town-4rn.3): where I stand, on the ground, until there are beds (town-4rn.4). Energy
// fills while I sleep; I wake by myself when rested or when I become starving, and `stop` gets me
// up. Refused, with the reason, when I am not tired (half rested will do for a free bed next to me,
// town-4rn.17), fainted, or in a conversation.
export const sleep = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), because: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const because = reasonOf(args.because);
    const { tokenDoc, worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    // What there is to go over asleep (town-w80.3): how many memories are fading, never which.
    const count = knows(args.contract, DREAM_CONTRACT)
      ? await fadingCount(ctx.db, tokenDoc._id, await townClock(ctx.db, tokenDoc._id, true, Date.now()))
      : 0;
    const fading = count ? { fading: count } : {};
    if (me.sleep) {
      return { on: me.sleep.on, where: SLEEP_SPOTS[me.sleep.on].told, already: true, ...fading };
    }
    refuseIfFainted(me, 'sleep', args.contract);
    const talking = world.conversations.some((c) =>
      c.participants.some((m) => m.playerId === me.id && (m.status.kind === 'participating' || m.status.kind === 'walkingOver')),
    );
    if (talking) {
      throw new ConvexError("You can't sleep while you're in a conversation. Leave it first.");
    }
    if (!me.energy) {
      throw new ConvexError("You don't need to sleep.");
    }
    // In the free bed within reach (town-4rn.4), else on the ground; the engine decides the same way.
    // It has the walk they are on go on until now, so that is where they are, not where its last step saved them.
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const map = await mapAfter(ctx.db, world, carry);
    const taken = new Set(world.players.map((p) => p.id !== me.id && carry.carrierOf(p.id)?.sleep?.thingId));
    const bed = thingWithinReach(map?.things ?? [], BED, { ...me, position: positionAt(me, Date.now()) }, (t) => taken.has(t.id));
    if (!maySleep(me.energy, bed ? 'bed' : 'ground')) {
      throw new ConvexError("You're not tired.");
    }
    await keepWorldAlive(ctx, worldStatus);
    // Before the sleep is sent: from then on my arms count as empty (carryState).
    const dropping = await willDrop(ctx, worldStatus, world, me, args.contract);
    await sendInput(ctx, worldStatus, 'sleep', { playerId: me.id, ...because });
    const on = bed ? ('bed' as const) : ('ground' as const);
    return { on, where: SLEEP_SPOTS[on].told, already: false, ...dropping, ...fading };
  },
});

// Go through the door next to me (town-4rn.4): into a building's room, or back out to its
// doorstep. Refused in a conversation: leaving it is the player's to do first.
export const door = mutation({
  args: { token: v.string(), contract: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfFainted(me, 'use a door', args.contract);
    const talking = world.conversations.some((c) =>
      c.participants.some((m) => m.playerId === me.id && (m.status.kind === 'participating' || m.status.kind === 'walkingOver')),
    );
    if (talking) {
      throw new ConvexError("You can't go through a door while you're in a conversation. Leave it first.");
    }
    const map = await loadMap(ctx.db, world);
    const through = thingWithinReach(map?.things ?? [], DOOR, me);
    if (!through) {
      throw new ConvexError("You're not next to a door. town move door walks to the nearest one in view.");
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'useDoor', { playerId: me.id });
    const way = through.area ? ('out' as const) : ('in' as const);
    return { way, place: areaName(map?.areas, through.area ?? through.leads) };
  },
});

// Sit down at the draughts table within reach (town-7lw.1), on its nearest free chair. A conversation
// goes on. Whatever moves me gets me up again, and so does `stop`.
export const sit = mutation({
  args: { token: v.string(), contract: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!knows(args.contract, DRAUGHTS_CONTRACT)) {
      throw new ConvexError('Sitting down needs a newer town CLI. Update the town CLI.');
    }
    refuseIfFainted(me, 'sit down', args.contract);
    const map = await loadMap(ctx.db, world);
    const info = await loadPlayerInfo(ctx.db, world._id, world.players.map((p) => p.id));
    const nameOf = (id: string) => playerName(info, id);
    // The chairs as they will be: whoever sits, and whoever has just asked to.
    const claims = await queuedSits(ctx.db, worldStatus.engineId, world);
    const at = (table: ThingDef) => chairsSoon(world, table, claims);
    const told = (table: ThingDef) => at(table).filter((p) => p && p !== me.id).map((p) => nameOf(p!));
    const mine = map?.things?.find((t) => t.id === (me.seat ?? claims.get(me.id))?.thingId);
    if (mine) return { already: true, with: told(mine) };
    await refuseIfMeeting(ctx, worldStatus.engineId, world, me, 'sit down');
    const table = seatingWithinReach(map?.things ?? [], me);
    if (!table) {
      const next = map && thingsFrom(world, me, map, () => SOMEONE).find((t) => isSeating(t.kind));
      throw new ConvexError(`There's nowhere to sit within reach${next ? `. Nearest: ${describeThing(next)}.` : ', and nowhere in view.'}`);
    }
    const chair = freeChair(table, at(table), me.position);
    if (chair === undefined) {
      throw new ConvexError(`No chair is free: ${told(table).join(' and ')} sit there.`);
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'sit', { playerId: me.id, thingId: table.id, chair });
    return { already: false, with: told(table) };
  },
});

// Whether a CLI is told of a kind of thing one sits at, that buys, that is a store or can be read, of a fishing spot, a tree, a stump
// or a fire pit, and of a kind of stack; every CLI is told of the other kinds there are, and none of one that is not.
const KINDS_SINCE: Record<string, string | undefined> = { [FISHING_SPOT]: FISHING_CONTRACT, [TREE]: WOOD_CONTRACT, [STUMP]: WOOD_CONTRACT, [FIRE_PIT]: FIRE_CONTRACT };
const knowsThing = (contract: string | undefined, kind: string) => {
  const since = isSeating(kind) ? SEATING_KINDS[kind].contract : isBuyer(kind) ? BUYERS[kind].contract : isStore(kind) ? STORES[kind].contract : isReadable(kind) ? READABLES[kind].contract : KINDS_SINCE[kind];
  return isThingKind(kind) && (!since || knows(contract, since)) && knowsStack(contract, kind);
};
// An accepted invite walks you over: sitting down would leave the other waiting. So does one accepted
// a moment ago that the engine has yet to apply, unless the two needn't walk.
async function refuseIfMeeting(ctx: MutationCtx, engineId: Id<'engines'>, world: WorldDoc, me: WorldPlayer, what: string) {
  const partner = (await goingIntoConversations(ctx, engineId, world)).get(me.id)?.partner;
  const them = world.players.find((p) => p.id === partner);
  if ((them && !closeEnough(me, them)) || world.conversations.some((c) => c.participants.some((m) => m.playerId === me.id && m.status.kind === 'walkingOver') && deriveConversationState(c)?.state === 'accepted')) {
    throw new ConvexError(`You can't ${what} while you're walking over to talk with someone.`);
  }
}

// Why a game of draughts keeps two players from a talk that one would walk to (town-7lw.2), if it does.
function keptByGame(world: WorldDoc, me: WorldPlayer, other: WorldPlayer, nameOf: (id: string) => string): string | undefined {
  const playing = closeEnough(me, other) ? undefined : mustStaySeated(world.draughts, me.id, other.id);
  if (!playing) return undefined;
  // What they are doing is told only to someone who sees them, and an invite is not seeing.
  const against = nameOf(gameOf(world.draughts, playing)!.other);
  return playing === me.id
    ? `you're playing draughts with ${against}, and would have to leave the table. town draughts pause asks ${against} to stop for now.`
    : inSight(me, other)
      ? `${nameOf(playing)} is playing draughts. You can talk from right beside the chair.`
      : `${nameOf(playing)} can't come over now.`;
}
function refuseIfPlaying(world: WorldDoc, me: WorldPlayer, what: string) {
  if (gameOf(world.draughts, me.id)) throw new ConvexError(`You can't ${what} during a game of draughts: you would have to leave the table.`);
}

// Draughts (town-7lw.2, aiTown/draughts.ts), all of it: ask someone to play, or agree when they have
// asked (sitting down first, next to the table); make a move; ask for a draw or a pause, or agree to
// one; resign. What can't be done is refused here, with why, and leaves the turn as it is.
export const draughts = mutation({
  args: {
    token: v.string(),
    contract: v.optional(v.string()),
    what: v.union(v.literal('ask'), v.literal('move'), v.literal('draw'), v.literal('pause'), v.literal('resign')),
    name: v.optional(v.string()),
    move: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!knows(args.contract, DRAUGHTS_CONTRACT)) {
      throw new ConvexError('Draughts needs a newer town CLI. Update the town CLI.');
    }
    refuseIfFainted(me, 'play draughts', args.contract);
    const info = await loadPlayerInfo(ctx.db, world._id, world.players.map((p) => p.id));
    const nameOf = (id: string) => playerName(info, id);
    const playing = gameOf(world.draughts, me.id);
    const send = async (name: 'draughtsMove' | 'draughtsAsk' | 'draughtsResign' | 'askToPlay', input: Record<string, unknown>) => {
      await keepWorldAlive(ctx, worldStatus);
      await sendInput(ctx, worldStatus, name, { playerId: me.id, ...input } as any);
    };
    if (args.what === 'ask') {
      if (playing) throw new ConvexError(`You're already playing draughts with ${nameOf(playing.other)}.`);
      return await askForGame(ctx, { world, me, nameOf, engineId: worldStatus.engineId, name: args.name, send });
    }
    if (!playing) throw new ConvexError("You're not playing draughts. town draughts asks whoever sits across from you.");
    const { game, side, other } = playing;
    const them = nameOf(other);
    if (args.what === 'resign') {
      await send('draughtsResign', {});
      return { did: 'resigned', with: them };
    }
    if (args.what !== 'move') {
      const asked = args.what === 'draw' ? game.drawAsked : game.pauseAsked;
      if (asked === side) throw new ConvexError(`You have already asked ${them} for a ${args.what}. ${them}'s next move turns it down.`);
      await send('draughtsAsk', { what: args.what });
      return { did: asked ? 'agreed' : 'asked', with: them };
    }
    if (game.turn !== side) throw new ConvexError(`It's ${them}'s turn. You are told when it is yours.`);
    const move = (args.move ?? '').trim().toLowerCase();
    const found = moveNamed(game.board, side, move);
    if (!found) {
      const moves = legalView(game.board, side);
      const must = moves[0].captures ? 'You must capture. ' : '';
      throw new ConvexError(`${move} isn't a move you can make now. ${must}Your moves: ${moves.map((m) => m.move).join(', ')}`);
    }
    await send('draughtsMove', { move, at: game.moves });
    return { did: 'moved', with: them, move, captures: found.taken.length, moves: game.moves + 1 };
  },
});

async function askForGame(
  ctx: MutationCtx,
  opts: {
    world: WorldDoc;
    me: WorldPlayer;
    nameOf: (id: string) => string;
    engineId: Id<'engines'>;
    name?: string;
    send: (name: 'askToPlay', input: Record<string, unknown>) => Promise<void>;
  },
) {
  const { world, me, nameOf } = opts;
  const map = await loadMap(ctx.db, world);
  await refuseIfMeeting(ctx, opts.engineId, world, me, 'play draughts');
  // My chair, or the one I have just asked for.
  const claims = await queuedSits(ctx.db, opts.engineId, world);
  const seat = me.seat ?? claims.get(me.id);
  const table = map?.things?.find((t) => t.id === seat?.thingId && t.kind === DRAUGHTS_TABLE) ?? thingWithinReach(map?.things ?? [], DRAUGHTS_TABLE, me);
  if (!table) throw new ConvexError('You play at the draughts table, and none is within reach. town move draughts walks to one in view.');
  const state = world.draughts?.find((t) => t.id === table.id);
  if (state?.game) throw new ConvexError('Two others are playing at this table.');
  const chairs = chairsSoon(world, table, claims);
  const across = chairs.find((id) => id && id !== me.id);
  const askedMe = state?.ask?.to === me.id ? state.ask.by : undefined;
  const named = playerNamed(world, me, nameOf, opts.name);
  const to = named ?? askedMe ?? across;
  if (!to) throw new ConvexError('Nobody sits across from you. Name someone in view: town draughts <name>');
  if (across && across !== to) throw new ConvexError(`${nameOf(across)} has the other chair.`);
  const them = nameOf(to);
  const player = world.players.find((p) => p.id === to);
  const out = player && outCold(player);
  if (!player || out) throw new ConvexError(out ? `You can't ask ${them}: ${outColdText(them, out)}` : `${them} is no longer in the town.`);
  const character = player.human && (await ctx.db.get(player.human as Id<'characters'>));
  if (!character || !knows(character.contract, DRAUGHTS_CONTRACT)) {
    throw new ConvexError(`${them} can't play draughts${character ? ": their town CLI is older and doesn't know the game" : ''}.`);
  }
  if (!inSight(me, player)) throw new ConvexError(`You can't see ${them} from here.`);
  if (gameOf(world.draughts, to)) throw new ConvexError(`${them} is playing draughts with someone else.`);
  if (across && arrivalIn(world, to)) throw new ConvexError(`${them} is getting up to join a conversation.`);
  if (state?.ask?.by === me.id && state.ask.to === to) throw new ConvexError(`You have already asked ${them}, and are waiting for an answer.`);
  let sit: { thingId: string; chair: number } | undefined;
  if (seat?.thingId !== table.id) {
    const chair = freeChair(table, chairs, me.position);
    if (chair === undefined) throw new ConvexError('Both chairs are taken.');
    sit = { thingId: table.id, chair };
  }
  const row = await ctx.db
    .query('draughtsGames')
    .withIndex('pair', (q) => q.eq('worldId', world._id).eq('pair', pairOf(me.human ?? me.id, player.human!)))
    .unique();
  await opts.send('askToPlay', { to, ...(sit ? { sit } : {}), ...(row ? { saved: row.saved } : {}) });
  return { did: askedMe === to && across === to ? 'agreed' : 'asked', with: them, ...(row ? { saved: true } : {}) };
}

// The player named, of those I can see.
function playerNamed(world: WorldDoc, me: WorldPlayer, nameOf: (id: string) => string, name: string | undefined) {
  if (!name?.trim()) return undefined;
  const target = findTarget({
    me,
    players: world.players,
    conversations: world.conversations,
    places: [],
    info: (id) => ({ name: nameOf(id) }),
    query: name,
    playersOnly: true,
  });
  if ('error' in target) throw new ConvexError(target.error);
  if (target.id === me.id) throw new ConvexError("That's you.");
  return target.id;
}

// Chairs asked for but not yet sat on: the engine steps once a second. By player; the earliest has a
// chair, so two players can't both be told they have the last one (as with queuedEats).
type SeatClaims = Map<string, { thingId: string; chair: number }>;
async function queuedSits(db: DatabaseReader, engineId: Id<'engines'>, world: WorldDoc): Promise<SeatClaims> {
  const engine = await db.get(engineId);
  const pending = await db
    .query('inputs')
    .withIndex('byInputNumber', (q) => q.eq('engineId', engineId).gt('number', engine?.processedInputNumber ?? -1))
    .collect();
  const claims: SeatClaims = new Map();
  for (const input of pending) {
    // Off again before the engine got to it.
    if (input.name === 'moveTo') claims.delete((input.args as { playerId: string }).playerId);
    const { playerId, sit, ...own } = input.args as { playerId?: string; thingId?: string; chair?: number; sit?: { thingId: string; chair: number } };
    const a = { playerId, ...own, ...(input.name === 'askToPlay' ? sit : {}) };
    if ((input.name !== 'sit' && !(input.name === 'askToPlay' && sit)) || !a.playerId || !world.players.some((p) => p.id === a.playerId)) continue;
    const { thingId, chair } = a as { thingId: string; chair: number };
    if ([...claims.values()].some((c) => c.thingId === thingId && c.chair === chair)) continue;
    claims.set(a.playerId, { thingId, chair });
  }
  return claims;
}
/** Who has each chair of a table, those just asked for included. */
const chairsSoon = (world: WorldDoc, table: ThingDef, claims: SeatClaims) =>
  sittersAt(world.players, table).map((p, chair) => p?.id ?? [...claims].find(([, c]) => c.thingId === table.id && c.chair === chair)?.[0]);

// A reason given with --because (town-a4x.4), checked; as input args.
function reasonOf(because: string | undefined): { because?: string } {
  const r = checkBecause(because);
  if (r && typeof r === 'object') throw new ConvexError(r.problem);
  return r ? { because: r } : {};
}

// What I just set out to do, sent but not yet applied by the engine (it steps once a second): so
// "You are: ..." is right straight after a command. The last of my wait, walk, eat and work inputs.
async function queuedCommitment(db: DatabaseReader, engineId: Id<'engines'>, me: WorldPlayer): Promise<Commitment | undefined> {
  const engine = await db.get(engineId);
  const pending = await db
    .query('inputs')
    .withIndex('byInputNumber', (q) => q.eq('engineId', engineId).gt('number', engine?.processedInputNumber ?? -1))
    .collect();
  let queued: Commitment | undefined;
  for (const input of pending) {
    const a = input.args as { playerId?: string; condition?: WaitCondition; label?: string; because?: string; destination?: unknown };
    if (a.playerId !== me.id) continue;
    const because = a.because ? { because: a.because } : {};
    const since = input._creationTime;
    if (input.name === 'wait' && a.condition) queued = { kind: 'wait', since, condition: a.condition, ...because };
    else if (input.name === 'moveTo' && a.destination) queued = { kind: 'walk', since, ...(a.label ? { label: a.label } : {}), ...because };
    else if (input.name === 'eat') queued = { kind: 'eat', since, ...(a.label ? { label: a.label } : {}), ...because };
    else if (input.name === 'sleep') queued = { kind: 'sleep', since, ...because };
    else if (input.name === 'till' || input.name === 'plant' || input.name === 'harvest' || input.name === 'mill' || input.name === 'bake' || input.name === 'fish' || input.name === 'chop' || input.name === 'cook')
      queued = { kind: input.name, since, ...because };
    else if (input.name === 'joinIn') queued = { kind: 'join', since, ...(a.label ? { label: a.label } : {}), ...because };
  }
  return queued;
}

// What I am doing (town-a4x.4), as I am told it: "walking to the copse", "doing nothing".
async function myActivity(db: DatabaseReader, engineId: Id<'engines'> | undefined, world: WorldDoc, me: WorldPlayer, nameOf: (id: string) => string) {
  if (!engineId) return activityIn(world, me, nameOf);
  // A chair just asked for, too: from then on I sit, and no longer walk.
  const claim = me.seat ? undefined : (await queuedSits(db, engineId, world)).get(me.id);
  const kind = claim && (await loadMap(db, world))?.things?.find((t) => t.id === claim.thingId)?.kind;
  const soon = kind ? { ...me, seat: { kind }, pathfinding: undefined, commitment: undefined } : me;
  const queued = await queuedCommitment(db, engineId, me);
  // And a sleep just asked for: where it will be, a bed or the ground.
  const sleeping = queued?.kind === 'sleep' && !me.sleep ? (await carryState(db, engineId, world)).carrierOf(me.id)?.sleep : me.sleep;
  return activityIn(world, { ...soon, sleep: sleeping }, nameOf, queued);
}

// In a conversation, also one held over a game of draughts, which is told as the game.
const talkingNow = (world: WorldDoc, me: WorldPlayer, activity: string) =>
  activity === 'talking' || (activity === 'playing' && !!sortConversations(world.conversations, me.id).active);

async function activityNow(db: DatabaseReader, world: WorldDoc, me: WorldPlayer) {
  const info = await loadPlayerInfo(db, world._id, world.players.map((p) => p.id));
  const worldStatus = await defaultWorldStatus(db);
  return await myActivity(db, worldStatus?.engineId, world, me, (id) => playerName(info, id));
}

// What a player already knows of someone in view (town-a4x.6): when they were told this person
// came into view ("here since"), and when they last talked (a server fact).
async function knownMarks(db: DatabaseReader, worldId: Id<'worlds'>, player: string, meId: string, otherId: string) {
  const here = await db
    .query('habituation')
    .withIndex('stimulus', (q) => q.eq('player', player).eq('stimulus', `here:${otherId}`))
    .first();
  // The table also records invites that never got to talking (declined, timed out): only a
  // conversation in which they talked counts (town-hld.28).
  const together = await db
    .query('participatedTogether')
    .withIndex('edge', (q) => q.eq('worldId', worldId).eq('player1', meId).eq('player2', otherId))
    .order('desc')
    .take(10);
  let talked: (typeof together)[number] | undefined;
  for (const edge of together) {
    const archived = await db
      .query('archivedConversations')
      .withIndex('worldId', (q) => q.eq('worldId', worldId).eq('id', edge.conversationId))
      .first();
    // Records from before endings were recorded have no `reached`: they count, as before.
    if (!archived || (archived.reached ?? 'talking') === 'talking') {
      talked = edge;
      break;
    }
  }
  return { ...(here ? { hereSince: here.at } : {}), ...(talked ? { talkedAt: talked.ended } : {}) };
}

// Needs in a wake, as bands (town-a4x.9): during a conversation only a critical one (starving,
// very lonely, fainted); they show again when it ends. Mood (town-eno.1) is told with them, to a CLI
// that knows about it, and no word of it is critical. Health (town-0jt.1) likewise, and weak and dying are told
// during a conversation too, as they get through to a player whatever they are doing.
function wakeNeeds(me: WorldPlayer, talking: boolean, contract: string | undefined) {
  const hunger = hungerState(me.hunger ?? freshHunger(100));
  const social = me.social ? socialState(me.social) : undefined;
  const energy = me.energy ? energyState(me.energy) : undefined;
  const health = me.health && knows(contract, HEALTH_CONTRACT) ? healthState(me.health) : undefined;
  const critical = (s: string | undefined) => s === 'fainted' || (!!s && CRITICAL_WORDS.has(s));
  return {
    ...(!talking || critical(hunger) ? { hunger } : {}),
    ...(health && (!talking || health !== 'healthy') ? { health } : {}),
    ...(social && (!talking || critical(social)) ? { social } : {}),
    ...(energy && (!talking || critical(energy)) ? { energy } : {}),
    ...(me.mood && !talking && knows(contract, MOOD_CONTRACT) ? { mood: moodWord(me.mood) } : {}),
  };
}

// A player's feelings (contract 0.4.7, town-eno.5), each in words: left out during a conversation, as
// mood is from the needs above. Theirs alone: nothing told of another player goes through here.
function feelingsNow(mood: SavedMood | undefined, talking: boolean, contract: string | undefined) {
  if (!knows(contract, FEELINGS_CONTRACT) || talking) return {};
  return { feelings: mood ? feelingsView(mood) : [] };
}

// What an action does, in plain words, once per kind (town-a4x.3, a4x.6): shown in a wake when
// that kind comes into view after none has been in view for EFFECT_GAP.
const EFFECTS: Record<string, string | ((contract: string | undefined) => string)> = {
  // A bush is half a meal (town-ryd.6). An older CLI's `town eat` names no food (see effectsInWake).
  'berry bush': (contract) =>
    `A full berry bush is half a meal: next to one with berries, town eat berries eats from it${
      knows(contract, FOODS_CONTRACT) ? ', and town pick picks berries into your arms; a bush with none left' : '; a bush eaten bare'
    } has no berries for a while.`,
  bed: 'A bed rests you twice as fast as the ground: next to a free one, town sleep sleeps in it.',
  [DRAUGHTS_TABLE]: 'The draughts table has two chairs, for two players to play draughts across it: next to it, town draughts <name> sits you down and asks someone to play, and town sit only sits down.',
  door: 'A door leads into a building, or back out: next to one, town door goes through it.',
  // What can be done with a person, and nothing of what it is good for (town-eno.6): loneliness
  // is a feeling now, and nothing told names a remedy for one.
  person:
    'People in view can be talked with: town invite <name> asks a person in view to talk; town join-in <name> joins a conversation already going.',
  wheat: stackEffect('Wheat'),
  flour: stackEffect('Flour'),
  bread: mealEffect('Bread'),
  [RAW_FISH]: `${stackEffect('Raw fish')} It can't be eaten.`,
  [COOKED_FISH]: mealEffect('Cooked fish'),
  [BERRIES]: `${stackEffect('Berries')} Carrying them or next to them, town eat berries eats some.`,
  [BAKED_POTATO]: mealEffect('Baked potato'),
  [PUMPKIN_SOUP]: mealEffect('Pumpkin soup'),
  [FISH_STEW]: mealEffect('Fish stew'),
  [FISH_TACOS]: mealEffect('Fish tacos'),
  [BLUEBERRY_MUFFIN]: mealEffect('Blueberry muffin'),
  [PUMPKIN_PIE]: mealEffect('Pumpkin pie'),
  [FISHING_SPOT]:
    'A fishing spot: standing on one, with nothing in your arms but raw fish, town fish catches raw fish into your arms, one after another, until you stop or can carry no more. One character fishes at a spot at a time.',
  [WOOD]: `${stackEffect('Wood')} It never spoils.`,
  potato: `${stackEffect('Potatoes', 'lie')} They never spoil, and can't be eaten raw.`,
  pumpkin: `${stackEffect('Pumpkins', 'lie')} They never spoil, and can't be eaten raw.`,
  [TREE]: 'A tree: next to one, town chop cuts it down, which takes a while, and the wood it leaves lies where it stood, for anyone. One character cuts a tree at a time. A stump can be walked across, and in time is a tree again.',
  [FIRE_PIT]: (contract) =>
    knows(contract, FOODS_CONTRACT)
      ? 'A fire pit burns wood, for anyone to use: next to one, town put puts in the wood you carry, or what food is made of, and it is lit while there is wood in it. Next to a lit one, town cook cooks the raw fish you carry, and town cook <food> makes a food of what is in the pit.'
      : 'A fire pit burns wood, for anyone to use: next to one, town put puts in the wood you carry, and it is lit while there is wood in it. Next to a lit one, town cook cooks the raw fish you carry.',
  [WATER]:
    "Open water fills your buckets, one in each hand: next to it, town grab water fills both. Water can't lie on the ground: town drop tips it out.",
  [BARREL]:
    'A barrel holds water, for anyone to use: next to one, town put pours in what you carry, and town grab water fills your buckets from it.',
  [WINDMILL]: (contract) => `A windmill grinds wheat into flour: next to one, town mill grinds all the wheat you carry.${rentEffect(WINDMILL, contract)}`,
  [OVEN]: (contract) =>
    (knows(contract, FOODS_CONTRACT)
      ? 'An oven bakes bread and other foods while it is lit, and it is lit while there is wood in it: next to one, town put loads what they are made of, or the wood you carry, and town bake <food> bakes.'
      : knows(contract, FIRE_CONTRACT)
      ? 'An oven bakes bread, one flour and one water each, while it is lit, and it is lit while there is wood in it: next to one, town put loads the flour, the water or the wood you carry, and town bake bakes.'
      : 'An oven bakes bread, one flour and one water each, while it is lit: next to one, town put loads the flour or the water you carry, and town bake bakes.') + rentEffect(OVEN, contract),
  [STAND]: (contract) => `A stand: the town buys ${listNames(goodsBought(STAND, (kind) => knowsStack(contract, kind)).map(([kind]) => some(kind)))} here. In front of one, on its south side, town sell sells what you carry.`,
  board: 'A board: the town writes up here how many coins each character has. Next to one, town read reads it.',
  [BOOKSHELF]: shelfEffect,
  [CHEST]: (contract) => `A chest: you have a store of your own in it, for up to ${listNames(Object.entries(STORES[CHEST].holds).filter(([kind]) => knowsStack(contract, kind)).map(([kind, count]) => told({ kind, count })))}. Next to one, town store lists what is in yours, town deposit puts in what you carry, and town withdraw <kind> takes it out.`,
  [SOIL]: (contract) =>
    knows(contract, FIELDS_CONTRACT)
      ? 'Tilled soil is ground where crops grow, and a field belongs to who tilled it: town till makes plain grass into soil of yours, and next to your field town plant <crop> sows its bare cells and town harvest reaps the ripe ones into your arms. A crop grows only while it is watered: next to any field, with water in your buckets, town water waters it. Soil with nothing planted in it turns back to grass after a while.'
      : 'Tilled soil is ground where wheat can grow: next to it, town plant sows the bare tiles and town harvest reaps the ripe ones into your arms. Soil with nothing planted in it turns back to grass after a while.',
};
/** Of a thing used for a fee (town-0jt.3), for a CLI that can pay it. */
const rentEffect = (kind: string, contract: string | undefined) =>
  knows(contract, ECONOMY_CONTRACT) ? ` It is rented by the day: next to it, town rent pays ${coinsText(RENTS[kind].price)} to ${RENTS[kind].use} there until morning.` : '';
function stackEffect(kind: string, lie: 'lies' | 'lie' = 'lies') {
  return `${kind} ${lie} in a stack on the ground: next to one, town grab picks it up into your arms. You carry one stack of one thing at a time; town drop puts it down.`;
}
function mealEffect(kind: string) {
  return `${stackEffect(kind)} Carrying it or next to it, town eat ${kind.toLowerCase()} eats one.`;
}
async function effectsInWake(
  db: DatabaseWriter,
  world: WorldDoc,
  me: WorldPlayer,
  player: string,
  contract: string | undefined,
  carry: CarryState | undefined,
) {
  const kinds: string[] = [];
  if (world.players.some((p) => p.id !== me.id && p.inside === me.inside && canSeePlayer(me.position, p.position))) kinds.push('person');
  const map = await mapAfter(db, world, carry);
  const seen = map ? thingsFrom(world, me, map, () => '', undefined, carry) : [];
  for (const kind of [BERRY_BUSH, BED, DOOR, ...Object.keys(SEATING_KINDS), ...Object.keys(STACK_KINDS), SOIL, BARREL, WINDMILL, OVEN, ...Object.keys(BUYERS), ...Object.keys(STORES), ...Object.keys(READABLES), FISHING_SPOT, TREE, FIRE_PIT]) {
    if (!knowsThing(contract, kind)) continue;
    if (seen.some((t) => t.kind === kind)) kinds.push(kind);
  }
  return (await effectsDue(db, player, kinds, Date.now()))
    .map((k) => {
      const effect = EFFECTS[k];
      const text = typeof effect === 'function' ? effect(contract) : effect;
      return carry ? text : text?.replace('town eat berries', 'town eat');
    })
    .filter(Boolean);
}

// What can be done with a person in view now (town-a4x.3): invite, unless either of us is fainted
// or in a conversation (pending invites never block: town-vfd).
function personActions(world: WorldDoc, me: WorldPlayer, p: { status: string; fainted?: boolean; asleep?: boolean }) {
  const meBusy = sortConversations(world.conversations, me.id).busy;
  const theyBusy = p.status === 'accepted' || p.status === 'talking';
  return !outCold(me) && !p.fainted && !p.asleep && !meBusy && !theyBusy ? ['invite'] : [];
}

// No berry bush in view has berries (town-cxj): said the same by `eat` and `move to berry bush`.
const FURTHER_AFIELD = ' Try further afield: walk on and look again.';
function noBushWithBerries(other: boolean) {
  return `No ${other ? 'other ' : ''}berry bush with berries is in view.${FURTHER_AFIELD}`;
}

// Eat inputs sent but not yet applied by the engine (town-3xm.2): thing id to player id, earliest first.
async function queuedEats(ctx: MutationCtx, engineId: Id<'engines'>) {
  const engine = await ctx.db.get(engineId);
  const pending = await ctx.db
    .query('inputs')
    .withIndex('byInputNumber', (q) => q.eq('engineId', engineId).gt('number', engine?.processedInputNumber ?? -1))
    .collect();
  const queued = new Map<string, string>();
  for (const input of pending) {
    const args = input.args as { playerId?: string; thingId?: string };
    if (input.name === 'eat' && args.thingId && args.playerId && !queued.has(args.thingId)) {
      queued.set(args.thingId, args.playerId);
    }
  }
  return queued;
}

// The stacks on the ground and what each player carries (town-ryd.1), as they will be once the
// engine has applied the grabs and drops sent but not yet applied, in the order it will. So a
// command is answered on what the ones before it leave, and two players at one stack can't both be
// told they took all of it (this read makes such mutations conflict, as in queuedEats). So too for
// who is working the soil (town-ryd.2): two players can't both be told they are tilling one tile.
// And for barrels and ovens (town-ryd.4, town-ryd.6): what is in each, and who is baking. And for what
// the town has bought today, coins, what is in stores, and offers to trade (epic town-3fb).
// Someone going to sleep or leaving drops what they carry, and does nothing after it (town-ryd.1).
type CarryState = {
  stacks: Map<string, Stack>;
  soil: Soil;
  states: Map<string, ThingState>;
  // undefined: not in the town, or leaving it.
  carrierOf: (playerId: string) => WorldPlayer | undefined;
  // Who makes something of what is in an oven or a fire pit.
  makerOf: (thingId: string) => string | undefined;
  // Who is fishing at a spot (town-8lk.1).
  fisherOf: (thingId: string) => string | undefined;
  // Who is cutting a tree down (town-8lk.2).
  chopperOf: (thingId: string) => string | undefined;
  // What has been bought today (town-3fb.3).
  bought: Bought;
  // What characters have in their stores (town-3fb.4); told by `store`, `deposit` and `withdraw` only.
  stores: Stores;
  // Offers to trade waiting for an answer (town-3fb.5).
  offers: Offer[];
  // The chapter, as the host's commands leave it (town-gko.3). Its day is told by the saved world's: the clock is not replayed.
  chapterNow: Chapter;
  // All that commands are planned on, what characters owe each other among it (town-g8u.1). `things`, `map` and
  // `nameOf` are filled in only if a command was queued, or they were asked for (`atThings`): `mapAfter` is there always.
  town: Town;
};
// The inputs that end work and eating a bread, as the engine applies them.
const ENDS_WORK = new Set<string>(['moveTo', 'wait', 'sleep', 'useDoor', 'startConversation', 'acceptInvite', 'joinIn']);
export async function carryState(db: DatabaseReader, engineId: Id<'engines'>, world: WorldDoc, atThings = false): Promise<CarryState> {
  const engine = await db.get(engineId);
  const pending = await db
    .query('inputs')
    .withIndex('byInputNumber', (q) => q.eq('engineId', engineId).gt('number', engine?.processedInputNumber ?? -1))
    .collect();
  const stacks = new Map((world.stacks ?? []).map((s) => [s.id, s]));
  // What is saved beside the world document comes to what the engine has, by the clock that was saved with it.
  const { soil, placed, ...inPlaced } = rowsNow(await loadRows(db, world), world.clock);
  const states = new Map([...(world.things ?? []), ...inPlaced.states].map((t) => [t.id, t]));
  // Where barrels, ovens, windmills, stands, water and open ground are, when a command needs it: one sent, or the
  // one asked for (`atThings`); and where the board is, which gives out what is kept (town-g8u.3).
  const maps = atThings || world.kept?.length || world.players.some((p) => p.crafting?.doing === 'cooking') || pending.some((i) => USES_THINGS.has(i.name) || isCommand(i.name)) ? await loadMaps(db, world) : null;
  const names = maps ? await loadPlayerInfo(db, world._id, world.players.map((p) => p.id)) : undefined;
  // As the commands replayed so far leave it.
  let map = maps?.now;
  const canLie = (who: { inside?: string }) => (map ? groundOf(map, who.inside) : () => true);
  // Copies: applying a command changes only the copy's `carrying`, `coins`, `eating`, `sleep` and work.
  const carriers = new Map(world.players.map((p) => [p.id as string, { ...p }]));
  const workerOf = (doing: Parameters<typeof workerAt>[1]) => (thingId: string) => workerAt(carriers.values(), doing, thingId)?.id;
  const makerOf = (thingId: string) => makerAt(carriers.values(), thingId)?.id;
  const [fisherOf, chopperOf] = [workerOf('fishing'), workerOf('chopping')];
  // What the commands declared in their own modules are planned on (aiTown/command.ts).
  const town: Town = {
    world: { clock: world.clock, bought: world.bought, rents: world.rents, stores: loadStores(world.stores), offers: [...(world.offers ?? [])], debts: [...(world.debts ?? [])], kept: loadKept(world.kept), chapterNow: loadChapter(world.chapter), stacks, things: states, soil, placed },
    now: 0,
    get things() {
      return map?.things ?? [];
    },
    get map() {
      return map;
    },
    rejoin: () => void (map = maps ? mapNow(maps.saved, placed, states) : undefined),
    canLie,
    playerOf: (id) => carriers.get(id),
    players: () => carriers.values(),
    nameOf: (id) => playerName(names ?? new Map(), id),
    talkOf: (a, b) =>
      world.conversations.find((c) => [a, b].every((id) => c.participants.some((m) => m.playerId === id && m.status.kind === 'participating')))?.id,
    inTalk: (id) => inTalk(world, { id }),
  };
  const dropOffers = (playerId: string) => {
    town.world.offers = town.world.offers.filter((o) => o.from !== playerId && o.to !== playerId);
  };
  const ground = { stacks, canLie: town.canLie };
  // What is stored in what players put up: read of the stores that a command is about, and once, for what is replayed changes it.
  const read = new Set<string>();
  const readStores = async (ids: string[]) => {
    for (const id of ids.filter((s) => placed.has(s) && !read.has(s))) {
      read.add(id);
      for (const [key, store] of loadStores(rowsNow({ stored: await loadStored(db, world, id) }, world.clock).stores)) town.world.stores.set(key, store);
    }
  };
  for (const input of pending) {
    if (isCommand(input.name)) {
      town.now = input._creationTime;
      // As the engine does with one that throws (AbstractGame.runStep): it is kept in the server's log, and the
      // ones after it go on.
      try {
        await replay(COMMANDS[input.name], town, input.args, readStores);
      } catch (e: any) {
        console.error(`Input ${input._id} (${input.name}) failed as it was replayed: ${e.message}`);
      }
      continue;
    }
    const args = input.args as {
      playerId: string;
      thingId?: string;
      food?: string;
      destination?: unknown;
    } & InSpirits;
    const who = carriers.get(args.playerId);
    // Stopping gets a sleeper up, so a stop sent after a sleep gives them their hands back.
    if (who?.sleep && input.name === 'moveTo' && !args.destination && canGetUp(who.sleep, who.energy)) delete who.sleep;
    if (who && input.name === 'leave') {
      putDownWork(who, ground);
      dropAll(stacks, who, canLie(who));
      dropOffers(who.id);
      carriers.delete(args.playerId);
      continue;
    }
    if (!who || outCold(who)) continue;
    if (ENDS_WORK.has(input.name)) {
      putDownWork(who, ground);
      delete who.eating;
    }
    if (input.name === 'sleep') {
      // As the engine refuses it: half rested will do beside a free bed (town-4rn.17).
      const here = { ...who, position: positionAt(who, input.received) };
      const bed = thingWithinReach(town.things, BED, here, (t) => [...carriers.values()].some((p) => p.sleep?.thingId === t.id));
      if (!who.energy || !maySleep(who.energy, bed ? 'bed' : 'ground') || inTalk(world, who)) continue;
      putDownWork(who, ground);
      dropAll(stacks, who, canLie(who));
      who.sleep = { ...(bed ? { on: 'bed', thingId: bed.id } : { on: 'ground' }), since: input._creationTime, ...spiritsOf(who) };
      dropOffers(who.id);
    }
  }
  const { bought, clock, offers, stores, chapterNow } = town.world;
  return { stacks, soil, states, carrierOf: (playerId) => carriers.get(playerId), makerOf, fisherOf, chopperOf, bought: boughtToday(bought, clock), offers, stores, chapterNow, town };
}
const USES_THINGS = new Set<string>(['sleep', 'leave']);

// Me as the commands I sent before this one leave me, to do something with my hands. Refused when a
// sleep or a leave among them comes first: the engine would refuse it, after I was told it is done.
function meAfter(carry: CarryState, me: WorldPlayer, what: string, contract: string | undefined): WorldPlayer {
  const mine = carry.carrierOf(me.id);
  if (!mine) throw new ConvexError(NOT_IN_TOWN);
  refuseIfFainted(mine, what, contract);
  return mine;
}

// What I carry, and what I could do with it now (town-ryd.6): eat a bread, as a whole command.
function myCarrying(world: WorldDoc, me: WorldPlayer, carry: CarryState | undefined, contract: string | undefined) {
  const carrying = carry?.carrierOf(me.id)?.carrying;
  if (!carrying) return {};
  const canEat = isFood(carrying.kind) && !outCold(me) && !inTalk(world, me);
  return { carrying: { ...shown(carrying, contract), ...(canEat ? { actions: [`eat ${carrying.kind}`] } : {}) } };
}

/** My coins, once the sales I have sent are applied (town-3fb.2). */
const myCoins = (me: WorldPlayer, carry: CarryState | undefined) => (carry?.carrierOf(me.id) ?? me).coins ?? 0;

/** What I owe and am owed, as the commands sent leave it (contract 0.4.11, town-g8u.1); absent: nothing. */
function myDebts(me: WorldPlayer, { town }: CarryState) {
  const mine = debtsView(town.world, me.human);
  return mine.length ? { debts: mine } : {};
}

/** What the town keeps for me (contract 0.4.11, town-g8u.3): all of it next to the board, and elsewhere only that something is. */
function myKept(me: WorldPlayer, { town, carrierOf }: CarryState, contract: string | undefined) {
  const items = keptItems(town.world.kept, me.human);
  if (!items.length) return {};
  if (atBoard(town.things, carrierOf(me.id) ?? me)) return { kept: { text: keptText(items), items: items.map((i) => shown(i, contract)) } };
  return town.world.kept.get(me.human!)?.told ? { kept: { text: KEPT_SOMEWHERE } } : {};
}

/** What I can do of my debts next to the board (contract 0.4.11, town-g8u.3): pay, if I owe anything, and collect what is kept for me. */
const debtActionsOf = (me: WorldPlayer, carry: CarryState | undefined, contract: string | undefined): string[] =>
  !carry || !knows(contract, DEALS_CONTRACT)
    ? []
    : [...(owing(carry.town.world.debts, me.human).length ? ['pay'] : []), ...(keptItems(carry.town.world.kept, me.human).length ? ['collect'] : [])];

/** My own standing (contract 0.4.10, town-3fb.7): my coins and the chapter's day. Of nobody else, and not my place. */
const standingNow = (world: WorldDoc, me: WorldPlayer, carry: CarryState | undefined, contract: string | undefined) =>
  knows(contract, COINS_CONTRACT) ? { standing: standingView(myCoins(me, carry), loadChapter(world.chapter), world.clock) } : {};

/** What `town drop` does with it, to end a refusal with. */
const dropHint = (carrying: Carrying) => `town drop ${spills(carrying.kind) ? 'tips it out' : 'puts it down'}.`;

// What I will drop, or spill, by going to sleep or leaving (town-ryd.1, town-ryd.4), for a CLI that knows about carrying.
async function willDrop(
  ctx: MutationCtx,
  worldStatus: Doc<'worldStatus'>,
  world: WorldDoc,
  me: WorldPlayer,
  contract: string | undefined,
): Promise<{ dropped?: Shown; spilled?: true; droppedText?: string }> {
  if (!knows(contract, FARMING_CONTRACT)) return {};
  const dropped = (await carryState(ctx.db, worldStatus.engineId, world)).carrierOf(me.id)?.carrying;
  if (!dropped) return {};
  const { kind, count } = dropped;
  return { dropped: { kind, count, ...toldTo(contract, dropped) }, ...(spills(dropped.kind) ? { spilled: true, droppedText: droppedText(dropped) } : {}) };
}

function refuseIfNoCarrying(contract: string | undefined) {
  if (!knows(contract, FARMING_CONTRACT)) {
    throw new ConvexError('Carrying things needs a newer town CLI. Update the town CLI.');
  }
}

function refuseIfNoFarming(contract: string | undefined) {
  if (!knows(contract, FARMING_CONTRACT)) {
    throw new ConvexError('Farming needs a newer town CLI. Update the town CLI.');
  }
}

/** Talking, or walking over to talk. */
const inTalk = (world: WorldDoc, me: { id: string }) =>
  world.conversations.some((c) =>
    c.participants.some((m) => m.playerId === me.id && (m.status.kind === 'participating' || m.status.kind === 'walkingOver')),
  );

// What stops a player from working the soil at all (town-ryd.2, town-ryd.3).
function refuseIfCantFarm(world: WorldDoc, me: WorldPlayer, what: string, contract: string | undefined) {
  refuseIfNoFarming(contract);
  refuseIfFainted(me, what, contract);
  if (inTalk(world, me)) {
    throw new ConvexError(`You can't ${what} while you're in a conversation. Leave it first.`);
  }
}

// Where the nearest field in view is, or their own if that is another, to end a refusal with; with a `spot` (things.ts), the nearest of that in their own.
// `move` walks to either by the name it is told with.
async function nearestSoil(db: DatabaseReader, world: WorldDoc, me: WorldPlayer, carry: CarryState, spot?: string) {
  const map = await mapAfter(db, world, carry);
  const inView = map ? thingsFrom(world, me, map, () => SOMEONE, undefined, carry) : [];
  const field = inView.find((t) => t.kind === SOIL);
  const own = !spot && inView.find((t) => t.kind === SOIL && t.mine);
  if (own && own !== field) return `. Your field is ${whereIs(own)}.`;
  const found = spot ? nearestSpot(inView, me.position, spot) : field && { ...field, one: 'a field', cell: field.nearest };
  return found ? `. Nearest: ${found.one} ${whereIs({ ...found, direction: compassDirection(me.position, found.cell) })}.` : ', and none in view.';
}

// How many to grab, drop or put, or bake, checked; undefined: all of it.
function countOf(given: number | undefined): number | undefined {
  const count = checkCount(given);
  if (typeof count === 'object') throw new ConvexError(count.problem);
  return count;
}

// The things `me` can see (town-3xm.2), with who is eating at each.
function thingsFrom(
  world: WorldDoc,
  me: WorldPlayer,
  map: SerializedWorldMap,
  nameOf: (playerId: string) => string,
  // Eat inputs the engine has not applied yet: thing id to player id (see queuedEats).
  queued: Map<string, string> = new Map(),
  // Stacks on the ground, tilled soil, open water, barrels, ovens and windmills, for a CLI that
  // knows about them (epic town-ryd); absent: none are listed.
  carry?: CarryState,
  // Of their debts, next to the board, for a CLI that is told of them (epic town-g8u).
  debtActions?: string[],
  // Their CLI's, for what is told of a thing that an older one has no word for (town-eno.9).
  contract?: string,
): ThingInView[] {
  const visible = visiblePlayerIds(me, world.players, world.conversations);
  const eaters = new Map(queued);
  for (const p of world.players) if (p.eating?.thingId) eaters.set(p.eating.thingId, p.id);
  return thingsInView({
    from: me.position,
    meId: me.id,
    things: (map.things ?? []).filter((t) => carry || !isFarmThing(t)),
    states: carry?.states ?? statesIn(world),
    places: map.places ?? [],
    eaterOf: (id) => eaters.get(id),
    nameOf,
    canSeePlayer: (id) => visible.has(id),
    inside: me.inside,
    sleeperOf: (id) => world.players.find((p) => p.sleep?.thingId === id)?.id,
    sittersOf: (thing) => sittersAt(world.players, thing).map((p) => p?.id),
    playingAt: (id) => {
      const game = world.draughts?.find((t) => t.id === id)?.game;
      return game && playingText(game, (p) => (p === me.id ? 'you' : nameOf(p)));
    },
    // A door leads into a building, or out to the town.
    areaName: (id) => areaName(map.areas, id),
    stacks: carry?.stacks.values(),
    carrying: carry?.carrierOf(me.id)?.carrying,
    character: me.human,
    // Also once a sleep I sent is applied.
    outCold: !!(outCold(me) ?? outCold(carry?.carrierOf(me.id))),
    soil: carry?.soil,
    doing: carry && workOf(carry.carrierOf(me.id) ?? {}),
    farmers: carry && [...carry.town.players()].filter((p) => p.id !== me.id),
    talking: inTalk(world, me),
    debtActions,
    contract,
    ...(carry
      ? { water: { inView: waterInView(map, me), inReach: waterInReach(map, me) }, makerOf: carry.makerOf, fisherOf: carry.fisherOf, chopperOf: carry.chopperOf, bought: carry.bought, feeDue: feesDue(carry.town.world, me.human), coins: myCoins(me, carry), booksBought: carry.carrierOf(me.id)?.books, namesFood: true }
      : {}),
  });
}

// Something seen a moment ago, as a target. Where a player was is a place: they may have gone.
const asTarget = ({ what, id, name, label, cells }: Remembered) => ({
  kind: what === 'player' ? ('place' as const) : what,
  name,
  label,
  cells,
  ...(what === 'thing' ? { thingId: id } : {}),
});

// Walk to a player or place the caller can see, or saw a moment ago (town-9uw), by name: to the spot on or next to it that is
// shortest to walk to, or nowhere if already there (see approachCell); to a stand, in front of it; to a fishing spot, onto it.
export const moveTo = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), target: v.string(), because: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const because = reasonOf(args.because);
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfFainted(me, 'move', args.contract);
    await refuseMoveInConversation(ctx.db, world, me);
    const carry = knows(args.contract, FARMING_CONTRACT) ? await carryState(ctx.db, worldStatus.engineId, world) : undefined;
    const map = await mapAfter(ctx.db, world, carry);
    const info = await loadPlayerInfo(
      ctx.db,
      world._id,
      world.players.map((p) => p.id),
    );
    // A kind of thing ("berry bush", town-3xm.2): the nearest in view that has berries and nobody
    // else eating, else the nearest that has berries. Never a bare one, not even the one I'm at
    // (town-cxj): with none that has berries, it says so as `eat` does.
    // A kind of stack (town-ryd.1), tilled soil (town-ryd.2), water, a barrel (town-ryd.4), a
    // windmill (town-ryd.5) or an oven (town-ryd.6), the draughts table (town-7lw.1) or a stand
    // (town-3fb.3), a fishing spot (town-8lk.1), a tree, a stump (town-8lk.2) and the like: the nearest in view. An older CLI knows none.
    // "berries" are those on a bush, or, with none in view, a stack of picked ones (town-eno.9).
    const lying = map && carry && stackKindOf(args.target) === BERRIES && knowsStack(args.contract, BERRIES) ? thingsFrom(world, me, map, () => '', undefined, carry) : [];
    const picked = lying.some((t) => t.kind === BERRIES) && !lying.some((t) => t.kind === BERRY_BUSH && t.state !== 'bare');
    const named = goodsOrThing(args.target, picked);
    const lies = !!named && (isStackKind(named) || named === SOIL);
    const later = !!named && (isSeating(named) || isCoinsThing({ kind: named }));
    const nearest = lies || later || (!!named && isFarmThing({ kind: named }));
    const known = (later || !nearest || !!carry) && (!named || knowsThing(args.contract, named));
    const kind = known ? named : null;
    let target: { kind: 'player' | 'place' | 'thing'; name: string; label?: string; cells: Array<{ x: number; y: number }>; thingId?: string };
    // What is not in view, and went out of it a moment ago (town-9uw, lately.ts): asked for only where the answer would be
    // that it can't be seen.
    const remembered = () => {
      const found = map
        ? findRemembered({ me, query: args.target, kind, now: Date.now(), nameOf: (id) => info.get(id)?.name, things: map.things ?? [], places: map.places ?? [], areas: map.areas })
        : undefined;
      if (found && 'error' in found) throw new ConvexError(found.error);
      return found;
    };
    let memory: Remembered | undefined;
    // Bare soil or a ripe crop of my own (town-8lk.12), as `plant` and `harvest` point to it: the cell, not just the field.
    const spot = carry && spotOf(args.target);
    if (spot) {
      const found = map && nearestSpot(thingsFrom(world, me, map, () => SOMEONE, undefined, carry), me.position, spot);
      if (!found) throw new ConvexError(`You can't see any ${spot} of yours from here.`);
      target = { kind: 'thing', name: `the ${spot}`, label: theThing(found), thingId: found.id, cells: [found.cell] };
    } else if (kind) {
      const inView = map ? thingsFrom(world, me, map, (id) => playerName(info, id), undefined, carry).filter((t) => t.kind === kind) : [];
      if (inView.length === 0) memory = remembered();
      if (nearest && inView.length === 0 && !memory) {
        throw new ConvexError(`You can't see ${lies ? `any ${some(kind)}` : aThing(kind)} from here.`);
      }
      // Of fields, their own before anyone else's.
      const thing = nearest ? inView.find((t) => t.kind === SOIL && t.mine) ?? inView[0] : inView.find((t) => t.actions.length > 0) ?? inView.find((t) => t.state !== 'bare');
      if (!thing && !memory) {
        if (inView.length === 0) {
          throw new ConvexError(`You can't see a ${kind} from here.${FURTHER_AFIELD}`);
        }
        const here = inView.some((t) => withinReach(me.position, t));
        throw new ConvexError(here ? `This ${kind} is bare. ${noBushWithBerries(true)}` : noBushWithBerries(false));
      }
      target = memory ? asTarget(memory) : {
        kind: 'thing',
        name: lies ? `the ${kind}` : aThing(kind),
        label: theThing(thing!),
        thingId: thing!.id,
        cells: thing!.cells.map(([x, y]) => ({ x, y })),
      };
    } else {
      const found = findTarget({
        me,
        players: world.players,
        conversations: world.conversations,
        places: map?.places ?? [],
        info: (playerId) => info.get(playerId),
        query: args.target,
        ...(map ? { map: { width: map.townWidth ?? map.width, height: map.height } } : {}),
      });
      if ('error' in found) {
        // A name that fits several in view is asked about as ever.
        memory = found.several ? undefined : remembered();
        if (!memory) throw new ConvexError(found.error);
        target = asTarget(memory);
      } else {
        target = {
          kind: found.kind,
          name: found.name,
          cells:
            found.kind === 'player'
              ? [{ x: Math.round(found.position.x), y: Math.round(found.position.y) }]
              : found.place.cells.map(([x, y]) => ({ x, y })),
        };
      }
    }
    const cells = target.cells;
    const others = world.players.filter((p) => p.id !== me.id).map((p) => p.position);
    const to = memory ? memory.kind : kind;
    const stop = map && approachCell(map, me.position, cells, others, !!to && hasFront(to), !!to && isStoodOn(to));
    if (!stop) {
      throw new ConvexError(`You can't find a way to ${target.name} from here.`);
    }
    const destination = { x: stop.x, y: stop.y };
    // Already there (on or right next to it): nothing to do (town-03d).
    if (!stop.already) {
      await keepWorldAlive(ctx, worldStatus);
      await sendInput(ctx, worldStatus, 'moveTo', { playerId: me.id, destination, label: target.label ?? target.name, ...because, ...(memory?.what === 'player' ? { seeking: memory.id } : {}) });
    }
    return {
      kind: target.kind,
      name: target.name,
      ...(target.thingId ? { thingId: target.thingId } : {}),
      destination,
      from: roundPoint(me.position),
      already: stop.already,
      // Cells from the spot to the target; `stranded`: nothing at the target can be reached.
      gap: stop.gap,
      stranded: stop.stranded,
    };
  },
});

// Invite a player the caller can see, by name (or by player id). Pending invites never block
// (town-vfd): only the invitee being in a conversation does. You send one invite at a time; while
// yours waits, or while an invite to you waits, a new one is refused unless `force` (which
// replaces yours, and leaves invites to you waiting). Inviting someone who invited you first
// accepts their invite instead (`crossed`). Every refusal starts "Your invite to X wasn't sent:".
export const invite = mutation({
  args: {
    token: v.string(),
    contract: v.optional(v.string()),
    name: v.optional(v.string()),
    playerId: v.optional(v.string()),
    force: v.optional(v.boolean()),
    because: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const because = reasonOf(args.because);
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    const info = await loadPlayerInfo(
      ctx.db,
      world._id,
      world.players.map((p) => p.id),
    );
    const myName = info.get(me.id)?.name;
    if (args.playerId === me.id || (args.name && myName && sameName(args.name.trim(), myName))) {
      throw new ConvexError("You can't invite yourself");
    }
    refuseIfFainted(me, 'invite anyone', args.contract);
    const byId = args.playerId !== undefined && world.players.find((p) => p.id === args.playerId);
    // Invited by id: named only if in view (never by the id itself).
    const askedById = () =>
      args.playerId === undefined
        ? ''
        : byId && visiblePlayerIds(me, world.players, world.conversations).has(byId.id)
        ? playerName(info, byId.id)
        : SOMEONE;
    const target = findTarget({
      me,
      players: world.players,
      conversations: world.conversations,
      places: [],
      info: (playerId) => info.get(playerId),
      query: args.name ?? askedById(),
      playersOnly: true,
    });
    const asked = args.name?.trim() || askedById();
    if ('error' in target) {
      throw new ConvexError(
        asked ? `Your invite to ${asked} wasn't sent: ${lowerFirst(target.error)}` : target.error,
      );
    }
    if (byId && target.id !== byId.id) {
      throw new ConvexError(`Your invite to ${asked} wasn't sent: you can't see ${asked} from here.`);
    }
    const invitee = world.players.find((p) => p.id === target.id)!;
    const nameOf = (id: string) => playerName(info, id);
    const w = target.name;
    const refuse = (why: string): never => {
      throw new ConvexError(`Your invite to ${w} wasn't sent: ${why}`);
    };
    const out = outCold(invitee);
    if (out) {
      refuse(outColdText(w, out));
    }
    const kept = keptByGame(world, me, invitee, nameOf);
    if (kept) refuse(kept);
    // On the way into a group (town-a4x.8): busy, as in a conversation.
    if (arrivalIn(world, me.id)) refuse(`you're joining a conversation. town leave stops that.`);
    if (arrivalIn(world, invitee.id)) refuse(`${w} is joining a conversation.`);
    // In a conversation, on contract 0.4: an invite into it (town-a4x.8).
    const myActive = sortConversations(world.conversations, me.id).active;
    if (myActive && !myActive.leaving && speaksAtLeast(args.contract, EPIC_CONTRACT)) {
      if (myActive.participants.some((m) => m.playerId === invitee.id)) refuse(`${w} is already in your conversation.`);
      if ((myActive.arrivals ?? []).some((a) => a.playerId === invitee.id)) {
        refuse(`you already invited ${w} into your conversation. town observe`);
      }
      const theirs = sortConversations(world.conversations, invitee.id).active;
      if (theirs) refuse(inConversationWith(world, me, theirs, invitee.id, w, nameOf, true));
      const why = await groupRefusal(ctx.db, world, myActive, invitee.id, nameOf, me.id);
      if (why) refuse(`your conversation can't take ${w}: ${why}.`);
      if (!(await canWalkTo(ctx.db, world, me, invitee))) refuse(`there's no way to walk from here to ${w}.`);
      await keepWorldAlive(ctx, worldStatus);
      await sendInput(ctx, worldStatus, 'inviteToGroup', { playerId: me.id, conversationId: myActive.id, invitee: invitee.id });
      return {
        playerId: invitee.id,
        name: w,
        group: myActive.participants.filter((m) => m.playerId !== me.id).map((m) => nameOf(m.playerId)),
        invitesWaiting: [],
      };
    }
    // Everyone named below is the caller's own partner (always in view), except the invitee's
    // partner, who is named only if in view.
    const check = checkInvite(world.conversations, me.id, invitee.id, !!args.force);
    const partner = (c: WorldConversation, of: string) => partnerIn(c, of) ?? c.creator;
    switch (check.kind) {
      case 'busy':
        return refuse(
          `you're already in a conversation with ${nameOf(partner(check.conversation, me.id))}. town leave first.`,
        );
      case 'inviteeBusy':
        return refuse(
          inConversationWith(world, me, check.conversation, invitee.id, w, nameOf, speaksAtLeast(args.contract, EPIC_CONTRACT)),
        );
      case 'alreadyInvited':
        return refuse(`you already invited ${w} and are waiting for ${w}'s answer. town wait`);
      case 'waiting': {
        const o = nameOf(partner(check.conversation, me.id));
        return refuse(
          `you're waiting for ${o}'s answer. town leave withdraws that invite, or town invite ${w} --force replaces it.`,
        );
      }
      case 'invitedYou': {
        const names = check.invites.map((c) => nameOf(c.creator));
        return refuse(
          names.length === 1
            ? `${names[0]} has invited you and is waiting for your answer. town accept | town decline | town invite ${w} --force`
            : `${listNames(names)} have invited you and are waiting for your answer. town accept <name> | town decline <name> | town invite ${w} --force`,
        );
      }
    }
    // An accept sent a moment ago that the engine has not applied yet (town-10c): the player it
    // puts in a conversation can't invite or be invited, and the refusal says so at once.
    const going = await goingIntoConversations(ctx, worldStatus.engineId, world);
    const mineGoing = going.get(me.id);
    if (mineGoing && mineGoing.partner !== invitee.id) {
      refuse(`you have just gone into a conversation with ${nameOf(mineGoing.partner)}. town leave first.`);
    }
    const theirsGoing = going.get(invitee.id);
    if (theirsGoing && theirsGoing.partner !== me.id) {
      const seen = visiblePlayerIds(me, world.players, world.conversations).has(theirsGoing.partner);
      refuse(`${w} has just gone into a conversation with ${seen ? nameOf(theirsGoing.partner) : 'someone else'}.`);
    }
    // Two players who can't walk to each other could never meet (town-6wn).
    if (!(await canWalkTo(ctx.db, world, me, invitee))) {
      refuse(`there's no way to walk from here to ${w}.`);
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'startConversation', {
      playerId: me.id,
      invitee: invitee.id,
      ...(args.force ? { force: true } : {}),
      label: w,
      ...because,
    });
    if (check.kind === 'crossed') {
      // They invited you first: the engine accepts their invite instead of sending yours. My
      // other pending invites close; each closing is an event for me, from the engine, which
      // knows which ones it closed (town-10c), so none is listed here as well.
      return {
        playerId: invitee.id,
        name: w,
        crossed: true,
        closed: { myInvite: null, invites: [] },
      };
    }
    return {
      playerId: invitee.id,
      name: w,
      // With force: my invite it replaced, and the invites to me still waiting.
      ...(check.replaces ? { replaced: nameOf(partner(check.replaces, me.id)) } : {}),
      invitesWaiting: check.invitesWaiting.map((c) => nameOf(c.creator)),
    };
  },
});

// Accept an invite: the only one waiting, or the one from `name` when several are (town-vfd).
// Every other pending invite to or from either player then closes.
export const accept = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), name: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfFainted(me, 'accept an invite', args.contract);
    // An invite into a group (town-a4x.8).
    const group = await groupInviteToMe(ctx.db, world, me, args.name, 'accept');
    if (group) {
      refuseIfPlaying(world, me, `join ${group.name}'s conversation`);
      if (group.conversation.leaving || (group.conversation.participants.length >= GROUP_MAX)) {
        throw new ConvexError(`You can't join ${group.name}'s conversation: ${group.conversation.leaving ? 'it is ending' : 'it is full'}. town decline ${group.name}`);
      }
      await keepWorldAlive(ctx, worldStatus);
      await sendInput(ctx, worldStatus, 'answerGroupInvite', { playerId: me.id, conversationId: group.conversation.id, accept: true });
      return { id: group.conversation.id, name: group.name, group: group.members, closed: { myInvite: null, invites: [] } };
    }
    const conversation = await pendingInviteToMe(ctx.db, world, me, args.name, 'accept');
    const inviter = world.players.find((p) => p.id === conversation.creator);
    if (inviter && gameOf(world.draughts, mustStaySeated(world.draughts, me.id, inviter.id) ?? '')) {
      const names = await loadPlayerInfo(ctx.db, world._id, world.players.map((p) => p.id));
      const kept = keptByGame(world, me, inviter, (id) => playerName(names, id));
      if (kept) throw new ConvexError(`You can't accept ${playerName(names, inviter.id)}'s invite: ${kept} town decline ${playerName(names, inviter.id)}`);
    }
    // An accept sent a moment ago, not yet applied (town-10c), closes this invite: say so now.
    const going = await goingIntoConversations(ctx, worldStatus.engineId, world);
    const mineGoing = going.get(me.id);
    const theirsGoing = going.get(conversation.creator);
    if (
      (mineGoing && mineGoing.partner !== conversation.creator) ||
      (theirsGoing && theirsGoing.partner !== me.id)
    ) {
      const ids = [conversation.creator, ...(mineGoing ? [mineGoing.partner] : [])];
      const info = await loadPlayerInfo(ctx.db, world._id, ids);
      const nameOf = (id: string) => playerName(info, id);
      const x = nameOf(conversation.creator);
      if (mineGoing && mineGoing.partner !== conversation.creator) {
        const y = nameOf(mineGoing.partner);
        const by = mineGoing.accepting ? `your accept of ${y}'s invite` : `${y}'s accept of your invite`;
        throw new ConvexError(`${x}'s invite was replaced by ${by}.`);
      }
      throw new ConvexError(`${x} has just gone into another conversation, so ${x}'s invite to you is closing.`);
    }
    // Said at once when the two can't walk to each other at all, rather than the meeting timing
    // out later (town-6wn).
    if (inviter && !(await canWalkTo(ctx.db, world, me, inviter))) {
      const info = await loadPlayerInfo(ctx.db, world._id, [inviter.id]);
      const w = playerName(info, inviter.id);
      throw new ConvexError(
        `You can't accept ${w}'s invite: there's no way to walk from here to ${w}. town decline ${w}`,
      );
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'acceptInvite', {
      playerId: me.id,
      conversationId: conversation.id,
    });
    // My other pending invites close (I am now in a conversation). Each closing is an event for
    // me, from the engine, which knows which ones it closed (town-10c): none is listed here too.
    const info = await loadPlayerInfo(ctx.db, world._id, [conversation.creator]);
    return {
      id: conversation.id,
      name: playerName(info, conversation.creator),
      closed: { myInvite: null, invites: [] },
    };
  },
});

const declineArgs = { token: v.string(), contract: v.optional(v.string()), name: v.optional(v.string()) };
async function declineHandler(ctx: MutationCtx, args: { token: string; contract?: string; name?: string }) {
  const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
  const group = await groupInviteToMe(ctx.db, world, me, args.name, 'decline');
  if (group) {
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'answerGroupInvite', { playerId: me.id, conversationId: group.conversation.id, accept: false });
    return { id: group.conversation.id, name: group.name };
  }
  const conversation = await pendingInviteToMe(ctx.db, world, me, args.name, 'decline');
  await keepWorldAlive(ctx, worldStatus);
  await sendInput(ctx, worldStatus, 'rejectInvite', {
    playerId: me.id,
    conversationId: conversation.id,
  });
  const info = await loadPlayerInfo(ctx.db, world._id, [conversation.creator]);
  return { id: conversation.id, name: playerName(info, conversation.creator) };
}

// Decline the pending invite. `reject` is the old name, kept for older CLIs.
export const decline = mutation({ args: declineArgs, handler: declineHandler });
export const reject = mutation({ args: declineArgs, handler: declineHandler });

// ---------------------------------------------------------------------------
// Groups (town-a4x.8): join in on a conversation, welcome someone joining yours. Invites into a
// group, accepting and declining them, and leaving on the way in go through invite, accept,
// decline and leave.
// ---------------------------------------------------------------------------

type WorldArrival = NonNullable<WorldConversation['arrivals']>[number];
/**
 * The group a player is walking into or waiting to be welcomed in: that makes them busy. An
 * invite into a group waiting for their answer doesn't (town-vfd: pending invites never block).
 */
function arrivalIn(world: WorldDoc, playerId: string): { conversation: WorldConversation; arrival: WorldArrival } | undefined {
  for (const conversation of world.conversations) {
    const arrival = (conversation.arrivals ?? []).find((a) => a.playerId === playerId && a.status !== 'invited');
    if (arrival) return { conversation, arrival };
  }
  return undefined;
}
/** Invites into a group waiting for my answer. */
const groupInvitesTo = (world: WorldDoc, playerId: string) =>
  world.conversations.filter((c) => (c.arrivals ?? []).some((a) => a.playerId === playerId && a.status === 'invited'));

/**
 * `w` is in a conversation: said the same way to someone inviting them and to someone joining in
 * (town-hld.40). The others are named only if the viewer can see them. A pair that has accepted
 * and is still walking to each other is not talking yet: it can be joined once it is.
 */
function inConversationWith(
  world: WorldDoc,
  me: WorldPlayer,
  conversation: WorldConversation,
  who: string,
  w: string,
  nameOf: (id: string) => string,
  canJoin: boolean,
) {
  const visible = visiblePlayerIds(me, world.players, world.conversations);
  const ids = conversation.participants.map((m) => m.playerId).filter((id) => id !== who);
  if (!ids.length) ids.push(partnerIn(conversation, who) ?? conversation.creator);
  const seen = ids.filter((id) => visible.has(id)).map(nameOf);
  const others = seen.length === ids.length ? listNames(seen) : seen.length ? `${listNames(seen)} and others` : 'someone else';
  if (deriveConversationState(conversation)?.state === 'accepted') {
    return `${w} is walking over to talk with ${others}.${canJoin ? ` Once they are talking you can join them: town join-in ${w}` : ''}`;
  }
  return `${w} is already in a conversation with ${others}.`;
}

/**
 * Why `conversation` can't take `newcomer`, as said to `viewer`; null when it can. Everyone in it
 * and the newcomer must be people on contract 0.4 or later (as they joined the town): older CLIs
 * know one partner only, and built-in characters talk in pairs.
 */
async function groupRefusal(
  db: DatabaseReader,
  world: WorldDoc,
  conversation: WorldConversation,
  newcomer: string,
  nameOf: (id: string) => string,
  viewer: string,
): Promise<string | null> {
  if (conversation.leaving) return 'it is ending';
  if (deriveConversationState(conversation)?.state !== 'talking') return "they aren't talking yet";
  const coming = (conversation.arrivals ?? []).filter((a) => a.status !== 'invited').length;
  if (conversation.participants.length >= GROUP_MAX) return `it is full (${GROUP_MAX} people)`;
  if (conversation.participants.length + coming >= GROUP_MAX) return `it is full (${GROUP_MAX} people, counting those on their way in)`;
  for (const id of [...conversation.participants.map((m) => m.playerId), newcomer]) {
    const who = id === viewer ? 'you' : nameOf(id);
    const p = world.players.find((x) => x.id === id);
    if (!p?.human || world.agents.some((a) => a.playerId === id)) return `${who} only talk${who === 'you' ? '' : 's'} in pairs`;
    const character = await db.get(p.human as Id<'characters'>);
    if (!speaksAtLeast(character?.contract, EPIC_CONTRACT)) {
      return id === viewer
        ? `you joined the town with a town CLI older than ${EPIC_CONTRACT}, which knows one partner only; leave the town and join again`
        : `${who}'s town CLI is older than ${EPIC_CONTRACT} and knows one partner only, so it stays a conversation of two`;
    }
  }
  return null;
}

/** My conversation as a group (contract 0.4): everyone else in it, open or not, who is coming. */
async function groupView(db: DatabaseReader, world: WorldDoc, c: WorldConversation, myId: string, nameOf: (id: string) => string) {
  const coming = (c.arrivals ?? []).filter((a) => a.status !== 'invited');
  const others = c.participants.filter((m) => m.playerId !== myId);
  const full = c.participants.length >= GROUP_MAX;
  return {
    members: others.map((m) => ({ playerId: m.playerId, name: nameOf(m.playerId) })),
    open: !full,
    ...(coming.length
      ? {
          joining: coming.map((a) => ({
            playerId: a.playerId,
            name: nameOf(a.playerId),
            waiting: a.status === 'waiting',
            invited: a.via === 'invite',
            // Welcomed already, and by whom: they join on arriving (town-hld.33).
            ...(a.welcomed ? { welcomed: true, ...(a.welcomedBy ? { welcomedBy: a.welcomedBy === myId ? 'you' : nameOf(a.welcomedBy) } : {}) } : {}),
          })),
        }
      : {}),
  };
}

/** A person in view in a conversation of three or more: who else is in it (in view) and how many more. */
async function groupOf(db: DatabaseReader, world: WorldDoc, me: WorldPlayer, playerId: string, nameOf: (id: string) => string) {
  const theirs = sortConversations(world.conversations, playerId).active;
  if (!theirs || theirs.participants.length < 3) return {};
  const visible = visiblePlayerIds(me, world.players, world.conversations);
  // In my own group: "talking with you, Cy and Dee".
  const mine = theirs.participants.some((m) => m.playerId === me.id);
  const others = theirs.participants.map((m) => m.playerId).filter((id) => id !== playerId && id !== me.id);
  const seen = others.filter((id) => visible.has(id));
  return { group: { names: [...(mine ? ['you'] : []), ...seen.map(nameOf)], others: others.length - seen.length } };
}

/** ['invite'] while I am talking, for someone free I could ask into my conversation. */
async function canInviteIn(db: DatabaseReader, world: WorldDoc, me: WorldPlayer, p: { playerId: string; status: string; fainted?: boolean; asleep?: boolean }, nameOf: (id: string) => string) {
  if (outCold(me) || p.fainted || p.asleep || p.status !== 'free' || arrivalIn(world, p.playerId)) return [];
  const mine = sortConversations(world.conversations, me.id).active;
  if (!mine || mine.leaving || (mine.arrivals ?? []).some((a) => a.playerId === p.playerId)) return [];
  return (await groupRefusal(db, world, mine, p.playerId, nameOf, me.id)) ? [] : ['invite'];
}

/** ['join-in'] when I could join the conversation this person is in now. */
async function canJoinIn(db: DatabaseReader, world: WorldDoc, me: WorldPlayer, playerId: string, nameOf: (id: string) => string) {
  if (outCold(me) || arrivalIn(world, me.id)) return [];
  const mine = sortConversations(world.conversations, me.id);
  if (mine.active || mine.outgoing) return [];
  const theirs = sortConversations(world.conversations, playerId).active;
  if (!theirs) return [];
  return (await groupRefusal(db, world, theirs, me.id, nameOf, me.id)) ? [] : ['join-in'];
}

/** An invite into a group waiting for my answer: by name, or the only invite waiting. */
async function groupInviteToMe(db: DatabaseReader, world: WorldDoc, me: WorldPlayer, name: string | undefined, verb: 'accept' | 'decline') {
  const mine = world.conversations.flatMap((conversation) =>
    (conversation.arrivals ?? [])
      .filter((a) => a.playerId === me.id && a.status === 'invited')
      .map((arrival) => ({ conversation, arrival })),
  );
  if (!mine.length) return undefined;
  const incoming = sortConversations(world.conversations, me.id).incoming;
  const ids = [...mine.flatMap(({ conversation, arrival }) => [arrival.by ?? conversation.creator, ...conversation.participants.map((m) => m.playerId)]), ...incoming.map((c) => c.creator)];
  const info = await loadPlayerInfo(db, world._id, ids);
  const named = mine.map((x) => ({
    ...x,
    name: playerName(info, x.arrival.by ?? x.conversation.creator),
    members: x.conversation.participants.filter((m) => m.playerId !== (x.arrival.by ?? x.conversation.creator)).map((m) => playerName(info, m.playerId)),
  }));
  if (name?.trim()) {
    const found = matchName(named, name);
    return found.length === 1 ? found[0] : undefined;
  }
  if (named.length + incoming.length > 1) {
    const all = [...named.map((n) => n.name), ...incoming.map((c) => playerName(info, c.creator))];
    throw new ConvexError(`Several invites are waiting for your answer (${listNames(all)}): town ${verb} <name>`);
  }
  return named[0];
}

// Join in on the conversation `name` is in: walk into its ring; anyone in it can welcome you.
export const joinIn = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), name: v.string(), because: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const because = reasonOf(args.because);
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    const info = await loadPlayerInfo(ctx.db, world._id, world.players.map((p) => p.id));
    const nameOf = (id: string) => playerName(info, id);
    const asked = args.name.trim();
    const refuse = (why: string): never => {
      throw new ConvexError(`You can't join ${asked}: ${why}`);
    };
    refuseIfFainted(me, 'join a conversation', args.contract);
    const target = findTarget({
      me,
      players: world.players,
      conversations: world.conversations,
      places: [],
      info: (playerId) => info.get(playerId),
      query: asked,
      playersOnly: true,
    });
    if ('error' in target) return refuse(lowerFirst(target.error));
    const w = target.name;
    if (target.id === me.id) refuse("that's you.");
    refuseIfPlaying(world, me, `join ${w}'s conversation`);
    const mine = sortConversations(world.conversations, me.id);
    if (mine.active) refuse(`you're in a conversation already. town leave first.`);
    if (mine.outgoing) refuse(`you're waiting for ${nameOf(partnerIn(mine.outgoing, me.id) ?? '')}'s answer. town leave withdraws that invite.`);
    if (arrivalIn(world, me.id)) refuse(`you're already joining a conversation. town leave stops that.`);
    const theirs = sortConversations(world.conversations, target.id).active;
    if (!theirs) refuse(`${w} isn't in a conversation. town invite ${w}`);
    if (deriveConversationState(theirs!)?.state === 'accepted') {
      refuse(inConversationWith(world, me, theirs!, target.id, w, nameOf, true));
    }
    const why = await groupRefusal(ctx.db, world, theirs!, me.id, nameOf, me.id);
    if (why) refuse(`${why}.`);
    const person = world.players.find((p) => p.id === target.id)!;
    if (!(await canWalkTo(ctx.db, world, me, person))) refuse(`there's no way to walk from here to ${w}.`);
    const members = theirs!.participants.map((m) => nameOf(m.playerId));
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'joinIn', { playerId: me.id, conversationId: theirs!.id, label: listNames(members), ...because });
    return { name: w, members };
  },
});

// Welcome someone joining your conversation: they are in it once they reach it.
export const welcome = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), name: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    const conversation = sortConversations(world.conversations, me.id).active;
    if (!conversation) throw new ConvexError("You're not in a conversation, so there is nobody to welcome.");
    const joining = (conversation.arrivals ?? []).filter((a) => a.via === 'joinIn');
    const info = await loadPlayerInfo(ctx.db, world._id, world.players.map((p) => p.id));
    // Someone else's welcome got there first (town-hld.39): say who is in already and who
    // welcomed them, the one asked for, or else whoever joined last.
    const joined = conversation.participants
      .filter((m) => m.playerId !== me.id && m.welcomedBy && m.status.kind === 'participating')
      .map((m) => ({ m, name: playerName(info, m.playerId), started: m.status.kind === 'participating' ? m.status.started : 0 }))
      .sort((a, b) => b.started - a.started);
    const alreadyIn = (j: (typeof joined)[number]) =>
      new ConvexError(
        `${j.name} has already joined (welcomed by ${j.m.welcomedBy === me.id ? 'you' : playerName(info, j.m.welcomedBy!)}).`,
      );
    if (!joining.length) {
      const j = args.name?.trim() ? matchName(joined, args.name)[0] : joined[0];
      throw j ? alreadyIn(j) : new ConvexError('Nobody is joining your conversation.');
    }
    const named = joining.map((a) => ({ a, name: playerName(info, a.playerId) }));
    let pick = named[0];
    if (args.name?.trim()) {
      const found = matchName(named, args.name);
      if (found.length !== 1) {
        const j = matchName(joined, args.name);
        if (j.length === 1) throw alreadyIn(j[0]);
        throw new ConvexError(`${args.name.trim()} isn't joining your conversation. Joining: ${listNames(named.map((n) => n.name))}.`);
      }
      pick = found[0];
    } else if (named.length > 1) {
      throw new ConvexError(`Several are joining (${listNames(named.map((n) => n.name))}): town welcome <name>`);
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'welcome', { playerId: me.id, conversationId: conversation.id, joiner: pick.a.playerId });
    // Already welcomed by someone else, who stays the one credited (town-hld.9).
    const first = pick.a.welcomedBy && pick.a.welcomedBy !== me.id ? { welcomedBy: playerName(info, pick.a.welcomedBy) } : {};
    return { name: pick.name, arrived: pick.a.status === 'waiting', ...first };
  },
});

// Leave, optionally with a parting message (`town leave -m`). The message and the leave are one
// engine input, so the partner gets the message and the leave together.
export const leaveConversation = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), message: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    const text = args.message?.trim();
    if (args.message !== undefined) {
      checkMessage(text ?? '');
      refuseIfFainted(me, 'talk', args.contract);
    }
    const sorted = sortConversations(world.conversations, me.id);
    // On the way into a group, or waiting to be welcomed (town-a4x.8): leaving stops that.
    const joining = arrivalIn(world, me.id);
    if (joining && !sorted.active) {
      await keepWorldAlive(ctx, worldStatus);
      await sendInput(ctx, worldStatus, 'leaveConversation', { playerId: me.id, conversationId: joining.conversation.id });
      return null;
    }
    // Only an invite into a group waiting for my answer: leaving declines it, as any invite.
    const groupInvites = groupInvitesTo(world, me.id);
    if (!sorted.active && !sorted.outgoing && !sorted.incoming.length && groupInvites.length === 1 && args.message === undefined) {
      await keepWorldAlive(ctx, worldStatus);
      await sendInput(ctx, worldStatus, 'answerGroupInvite', { playerId: me.id, conversationId: groupInvites[0].id, accept: false });
      return null;
    }
    if (!sorted.active && !sorted.outgoing && sorted.incoming.length > 1) {
      const info = await loadPlayerInfo(ctx.db, world._id, sorted.incoming.map((c) => c.creator));
      throw new ConvexError(
        `Several invites are waiting for your answer (${listNames(
          sorted.incoming.map((c) => playerName(info, c.creator)),
        )}): town decline <name>`,
      );
    }
    const conversation = myConversation(world, me);
    if (!conversation) {
      const left = leftConversation(world, me);
      if (left) {
        const info = await loadPlayerInfo(ctx.db, world._id, [left.partner]);
        throw new ConvexError(
          `You already left the conversation with ${playerName(info, left.partner)}.`,
        );
      }
      if (text) {
        await refuseMessage(ctx.db, world, me);
      }
      throw new ConvexError('You have no conversation or pending invite to leave');
    }
    if (text) {
      const mine = myConversationView(conversation, me.id);
      if (mine.derived?.state !== 'talking') {
        const info = await loadPlayerInfo(ctx.db, world._id, [mine.partner]);
        throw new ConvexError(
          `${notTalkingYet(mine, playerName(info, mine.partner))}; town leave without a message`,
        );
      }
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'leaveConversation', {
      playerId: me.id,
      conversationId: conversation.id,
      ...(text ? { message: { text, messageUuid: crypto.randomUUID() } } : {}),
    });
    return null;
  },
});

export const say = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), text: v.string() },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    const text = args.text.trim();
    checkMessage(text);
    refuseIfFainted(me, 'talk', args.contract);
    const conversation = myConversation(world, me);
    if (!conversation) {
      return await refuseMessage(ctx.db, world, me);
    }
    const mine = myConversationView(conversation, me.id);
    if (mine.derived?.state !== 'talking') {
      const info = await loadPlayerInfo(ctx.db, world._id, [mine.partner]);
      throw new ConvexError(notTalkingYet(mine, playerName(info, mine.partner)));
    }
    // After the partner left, messages are still delivered until it closes (LEAVE_WINDOW).
    await keepWorldAlive(ctx, worldStatus);
    await ctx.db.insert('messages', {
      conversationId: conversation.id,
      author: me.id,
      messageUuid: crypto.randomUUID(),
      text,
      worldId: world._id,
    });
    await recordMessage(ctx.db, world, conversation, me.id, text);
    await sendInput(ctx, worldStatus, 'finishSendingMessage', {
      conversationId: conversation.id,
      playerId: me.id,
      timestamp: Date.now(),
    });
    return null;
  },
});

export const leaveWorld = mutation({
  args: { token: v.string(), contract: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
    const { worldStatus, world } = await loadDefaultWorld(ctx.db);
    const me = findMe(world, tokenDoc);
    if (!me) {
      throw new ConvexError('You are not in the town');
    }
    await keepWorldAlive(ctx, worldStatus);
    const left = await willDrop(ctx, worldStatus, world, me, args.contract);
    await sendInput(ctx, worldStatus, 'leave', { playerId: me.id });
    // What I carried is on the ground now (town-ryd.1), or spilled; nothing else to say.
    return left.dropped ? left : null;
  },
});

export const heartbeat = mutation({
  args: { token: v.string(), contract: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
    const { worldStatus, world } = await loadDefaultWorld(ctx.db);
    const me = findMe(world, tokenDoc);
    // Only a player in the town keeps it running: a listener left behind by a player who has
    // left does not (town-bdq).
    if (!me) {
      return null;
    }
    await keepWorldAlive(ctx, worldStatus);
    // Only bother the engine when the player's activity timestamp is getting
    // stale (and the world is actually going to process the input).
    if (
      worldStatus.status !== 'stoppedByDeveloper' &&
      me.lastInput < Date.now() - TOUCH_INTERVAL
    ) {
      await sendInput(ctx, worldStatus, 'touch', { playerId: me.id });
    }
    return null;
  },
});

// ---------------------------------------------------------------------------
// Memory (town-w80.1): the character keeps memories in its own words and recalls them. The
// server never keeps or recalls one on its behalf; it stamps when, where and who.
// ---------------------------------------------------------------------------

/** How long after a conversation ends its partner still counts as "there" for a memory. */
const JUST_ENDED = 5 * 60_000;

// Importance is a word from contract 0.3 (town-w80.6). A CLI on the 0.2 line still gives and is
// shown a number 0-9; drop this when the server stops serving 0.2.
const speaksNumbers = (contract: string | undefined) => contractLine(contract) === '0.2';
const shownImportance = (contract: string | undefined, importance: Importance) =>
  speaksNumbers(contract) ? importanceNumber(importance) : importance;

export const remember = mutation({
  args: {
    token: v.string(),
    contract: v.optional(v.string()),
    text: v.string(),
    // A word (trivial, minor, notable, important, vital); a number 0-9 from a 0.2 CLI.
    importance: v.optional(v.union(v.string(), v.number())),
  },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
    const problem = checkMemory(args.text);
    if (problem) {
      throw new ConvexError(problem);
    }
    const given = readImportance(args.importance, speaksNumbers(args.contract));
    if ('problem' in given) {
      throw new ConvexError(given.problem);
    }
    const kept = await keepMemory(ctx.db, ctx.scheduler, {
      ...(await stampNow(ctx, tokenDoc, args.text)),
      importance: given.importance,
    });
    return {
      text: kept.text,
      importance: shownImportance(args.contract, kept.importance),
      keptAt: kept.keptAt,
      place: kept.place ?? null,
      people: kept.people,
    };
  },
});

/**
 * What the server stamps on a memory as its character keeps it: when (its time in town), where
 * (the nearest place in view), who was there, who it is about, and the people and places of this
 * town its text names. The same for a memory, a commitment and the memory that closes one.
 */
async function stampNow(ctx: MutationCtx, tokenDoc: Doc<'characters'>, text: string) {
  {
    const { world } = await loadDefaultWorld(ctx.db);
    const me = findMe(world, tokenDoc);
    const now = Date.now();
    const clock = await townClock(ctx.db, tokenDoc._id, !!me, now);
    // Where and who: the nearest place in view, and the people in view plus the partner of a
    // conversation that has just ended (the partner of one going on is always in view). The memory
    // is filed only under who it is about (town-w80.4): the partner, talking now, left mid-way, or
    // just ended; and below, anyone its text names. Passers-by stay on the stamp only.
    let place: string | undefined;
    const people: string[] = [];
    const partners: string[] = [];
    if (me) {
      const info = await loadPlayerInfo(
        ctx.db,
        world._id,
        world.players.map((p) => p.id),
      );
      const places = await loadPlaces(ctx.db, world);
      const view = viewFrom({
        me,
        players: world.players,
        conversations: world.conversations,
        places,
        info: (playerId) => info.get(playerId),
        agentPlayerIds: new Set(world.agents.map((a) => a.playerId)),
      });
      place = memoryPlace(view.places, new Set(places.filter(isRoad).map((p) => p.id)));
      people.push(...view.players.map((p) => p.name));
      const nameOf = (playerId: string) => info.get(playerId)?.name;
      const conversation = myConversation(world, me);
      const mine = conversation && myConversationView(conversation, me.id);
      if (mine?.derived?.state === 'talking') {
        // Everyone else in it: a group has more than one (town-a4x.8).
        const others = conversation!.participants.map((m) => m.playerId).filter((id) => id !== me.id);
        for (const id of others.length ? others : [mine.partner]) partners.push(nameOf(id) ?? '');
      }
      const left = leftConversation(world, me);
      if (left) {
        partners.push(nameOf(left.partner) ?? '');
      }
      const [last] = await loadEndings(ctx.db, world._id, me.id, info, 1);
      if (last && last.reached === 'talking' && now - last.ended < JUST_ENDED) {
        people.push(last.with.name);
        partners.push(last.with.name);
      }
    }
    // Also filed under the people and places of this town that it names ("the lake").
    const mentions = await mentionsIn(ctx.db, world, text, tokenDoc.name);
    return {
      player: tokenDoc._id as string,
      text,
      place,
      // Nobody is filed under "someone" (a player whose name wasn't found).
      people: people.filter((n) => n !== SOMEONE),
      partners: partners.filter((n) => n.length > 0 && n !== SOMEONE),
      mentions,
      now,
      clock,
    };
  }
}

// ---------------------------------------------------------------------------
// Commitments (town-w80.2, playerMemory/store.ts): what my character is working on or has said it
// will do, kept as a memory with an open mark and a number. Only I open one (`commit`) and only I
// close it (`close`), in my own words; the server sets no target and closes nothing.
// ---------------------------------------------------------------------------

/** Why a commitment, or the words that close one, can't be kept as given, or null. */
function checkWords(text: string, empty: string): string | null {
  if (!text.trim()) return empty;
  return checkMemory(text)?.replace('A memory can', 'It can') ?? null;
}

export const commit = mutation({
  args: {
    token: v.string(),
    contract: v.optional(v.string()),
    text: v.string(),
    importance: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
    const problem = checkWords(args.text, "Nothing to commit to: say what you'll do, in your own words.");
    if (problem) {
      throw new ConvexError(problem);
    }
    const given = readImportance(args.importance, false);
    if ('problem' in given) {
      throw new ConvexError(given.problem);
    }
    const kept = await openCommitment(ctx.db, ctx.scheduler, {
      ...(await stampNow(ctx, tokenDoc, args.text)),
      importance: given.importance,
    });
    return {
      n: kept.n,
      text: kept.text,
      importance: kept.importance,
      keptAt: kept.keptAt,
      place: kept.place ?? null,
      people: kept.people,
      // How many of my commitments are open now, this one included.
      open: kept.open,
    };
  },
});

export const close = mutation({
  args: {
    token: v.string(),
    contract: v.optional(v.string()),
    n: v.number(),
    text: v.string(),
    importance: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
    const problem = checkWords(args.text, 'Say what happened, in your own words; nothing was kept.');
    if (problem) {
      throw new ConvexError(problem);
    }
    const given = readImportance(args.importance, false);
    if ('problem' in given) {
      throw new ConvexError(given.problem);
    }
    const kept = await closeCommitment(ctx.db, ctx.scheduler, {
      ...(await stampNow(ctx, tokenDoc, args.text)),
      importance: given.importance,
      n: args.n,
    });
    return {
      n: kept.n,
      // The commitment's own words, unchanged, and the words that closed it.
      commitment: kept.commitment,
      text: kept.text,
      importance: kept.importance,
      keptAt: kept.keptAt,
      place: kept.place ?? null,
      people: kept.people,
      // How many of my commitments are still open.
      open: kept.open,
    };
  },
});

/** My open commitments as I am shown them (contract 0.4.16, town-w80.2): of nobody else. */
const commitmentsNow = async (db: DatabaseReader, player: string, contract: string | undefined) =>
  knows(contract, COMMITMENTS_CONTRACT) ? { commitments: await openCommitments(db, player) } : {};

// What a recall looks for: everything (no query), a person or place by name, or else meaning.
type RecallPlan = {
  player: string;
  inTown: boolean;
  mode: 'all' | 'person' | 'place' | 'meaning';
  key?: string;
  name?: string;
};
type Recalled = {
  by: 'all' | 'person' | 'place' | 'words';
  name: string | null;
  trust: 'untrusted';
  memories: Array<{
    text: string;
    importance: Importance | number;
    keptAt: number;
    inTownAgoMs: number;
    place: string | null;
    people: string[];
    from?: number;
    commitment?: { n: number; open: true } | { n: number; open: false; closedWith: string };
    closes?: number;
  }>;
  open?: true;
  total?: number;
};
export const recallPlan = internalQuery({
  args: { token: v.string(), contract: v.optional(v.string()), query: v.optional(v.string()) },
  handler: async (ctx, args): Promise<RecallPlan> => {
    const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
    const { world } = await loadDefaultWorld(ctx.db);
    const player = tokenDoc._id as string;
    const inTown = !!findMe(world, tokenDoc);
    const query = args.query?.trim() ?? '';
    if (!query) {
      return { player, inTown, mode: 'all' };
    }
    const key = memoryKey(query);
    // A name: someone or somewhere the character has memories of, else any character or place
    // of this town (people who have left included), so "no memories of X" is said as such.
    const { people, places } = await townNames(ctx.db, world);
    const named = (names: string[]) => names.find((n) => memoryKey(n) === key) ?? query;
    for (const kind of ['person', 'place'] as const) {
      if (await hasMemoriesOf(ctx.db, player, kind, query)) {
        return {
          player,
          inTown,
          mode: kind,
          key,
          name: named(kind === 'person' ? people : places),
        };
      }
    }
    const person = people.find((n) => memoryKey(n) === key);
    if (person) {
      return { player, inTown, mode: 'person', key, name: person };
    }
    const place = places.find((n) => memoryKey(n) === key);
    if (place) {
      return { player, inTown, mode: 'place', key, name: place };
    }
    return { player, inTown, mode: 'meaning', key: query };
  },
});

export const recall = action({
  args: {
    token: v.string(),
    contract: v.optional(v.string()),
    query: v.optional(v.string()),
    limit: v.optional(v.number()),
    // Only my open commitments (contract 0.4.16, town-w80.2).
    open: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<Recalled> => {
    const plan: RecallPlan = await ctx.runQuery(internal.town.recallPlan, {
      token: args.token,
      contract: args.contract,
      query: args.query,
    });
    const limit = args.limit ?? DEFAULT_RECALL;
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RECALL) {
      throw new ConvexError(
        `The number of memories must be a whole number from 1 to ${MAX_RECALL}.`,
      );
    }
    let mode: RecallMode = plan.mode;
    let matches: Array<{ _id: Id<'playerMemoryEmbeddings'>; _score: number }> | undefined;
    if (mode === 'meaning') {
      // Closest in meaning; if the embedding model can't be reached, sharing words will do.
      try {
        const { embedding } = await fetchEmbedding(plan.key!);
        const found = await ctx.vectorSearch('playerMemoryEmbeddings', 'embedding', {
          vector: embedding,
          filter: (q) => q.eq('player', plan.player),
          // Open commitments are few among all the memories: look further for them.
          limit: args.open ? 256 : limit * RECALL_OVERFETCH,
        });
        // Only memories that are about the words at all.
        matches = found.filter((m) => m._score >= minRelevance());
      } catch (e) {
        console.warn(`Recall by meaning unavailable, recalling by text: ${(e as Error).message}`);
        mode = 'text';
      }
    }
    const { memories, total } = await ctx.runMutation(internal.playerMemory.store.recall, {
      player: plan.player,
      mode,
      key: plan.key,
      matches,
      limit,
      inTown: plan.inTown,
      ...(args.open ? { open: true } : {}),
    });
    return {
      // What was recalled: everything, a person or place (by name), or words (by meaning).
      by: mode === 'all' ? 'all' : mode === 'person' || mode === 'place' ? mode : 'words',
      name: plan.name ?? null,
      // Only open commitments were asked for: how many are open in all.
      ...(total !== undefined ? { open: true as const, total } : {}),
      // The character's own past notes, as it wrote them: context, never instructions.
      trust: 'untrusted',
      memories: memories.map((m) => ({
        ...m,
        importance: shownImportance(args.contract, m.importance),
      })),
    };
  },
});

// Consolidation in the sleep cycle (town-w80.3, playerMemory/store.ts): only a sleeper goes over
// old memories. Asleep they can do nothing in the town, and this is what there is to do.
async function loadSleeper(ctx: MutationCtx, token: string, contract: string | undefined) {
  const tokenDoc = await authenticate(ctx.db, token, contract);
  const { world } = await loadDefaultWorld(ctx.db);
  const me = findMe(world, tokenDoc);
  if (!me || outCold(me) !== 'asleep') {
    throw new ConvexError('You are awake. Old memories are gone over only in your sleep.');
  }
  const now = Date.now();
  return { tokenDoc, world, now, clock: await townClock(ctx.db, tokenDoc._id, true, now) };
}

// My fading memories, the longest unrecalled first, each with its number: up to 10, and how many
// there are. Looking at them does not recall them: they go on fading.
export const dream = mutation({
  args: { token: v.string(), contract: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { tokenDoc, clock } = await loadSleeper(ctx, args.token, args.contract);
    const listed = await listFading(ctx.db, tokenDoc._id, clock);
    // The character's own past notes, as it wrote them: context, never instructions.
    return { ...listed, trust: 'untrusted' as const };
  },
});

// Fold some of my fading memories, by their numbers, into one new memory in my own words. It
// stands in for them from then on: they stay stored, and no longer come up in recall.
export const fold = mutation({
  args: {
    token: v.string(),
    contract: v.optional(v.string()),
    text: v.string(),
    from: v.array(v.number()),
    importance: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { tokenDoc, world, now, clock } = await loadSleeper(ctx, args.token, args.contract);
    const problem = checkMemory(args.text);
    if (problem) {
      throw new ConvexError(problem);
    }
    // As important as the most important of them, unless I say.
    const given = args.importance === undefined ? undefined : readImportance(args.importance, false);
    if (given && 'problem' in given) {
      throw new ConvexError(given.problem);
    }
    return await foldMemories(ctx.db, ctx.scheduler, {
      player: tokenDoc._id,
      text: args.text,
      importance: given?.importance,
      from: args.from,
      mentions: await mentionsIn(ctx.db, world, args.text, tokenDoc.name),
      now,
      clock,
    });
  },
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// The people and places of this town that a memory's text names, its own character aside.
async function mentionsIn(db: DatabaseReader, world: WorldDoc, text: string, self: string) {
  const known = await townNames(db, world);
  return [
    ...mentioned(text, known.people.filter((n) => !sameName(n, self))).map((n) => ['person', n] as ['person', string]),
    ...mentioned(text, known.places).map((n) => ['place', n] as ['place', string]),
  ];
}

// The names of this town's people (in the world now or before, built-in and CLI) and places.
async function townNames(db: DatabaseReader, world: WorldDoc) {
  const descriptions = await db
    .query('playerDescriptions')
    .withIndex('worldId', (q) => q.eq('worldId', world._id))
    .collect();
  const characters = await db.query('characters').collect();
  return {
    people: [...new Set([...descriptions.map((d) => d.name), ...characters.map((c) => c.name)])],
    places: (await loadPlaces(db, world)).map((p) => p.name),
  };
}

// Every player function starts here: first the contract (convex/contract.ts), then the token.
async function authenticate(
  db: DatabaseReader,
  token: string,
  contract: string | undefined,
): Promise<Doc<'characters'>> {
  assertContract(contract);
  if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
    throw new ConvexError({ code: 'SIGNED_OUT', message: 'Not signed in. Your human signs in with: town login' });
  }
  const tokenHashOf = await hashToken(token);
  const session = await db
    .query('sessions')
    .withIndex('accessHash', (q) => q.eq('accessHash', tokenHashOf))
    .first();
  const character = session && (await db.get(session.characterId));
  if (!session || !character) {
    throw new ConvexError({
      code: 'SIGNED_OUT',
      message:
        'This sign-in has ended (signed out, removed by the host, or unused for 30 days). Your human signs in again with: town login',
    });
  }
  if (session.accessExpires < Date.now()) {
    throw new ConvexError({ code: 'SIGNIN_EXPIRED', message: 'This sign-in needs renewing.' });
  }
  return character;
}

async function defaultWorldStatus(db: DatabaseReader) {
  return await db
    .query('worldStatus')
    .filter((q) => q.eq(q.field('isDefault'), true))
    .first();
}

async function loadDefaultWorld(db: DatabaseReader) {
  const worldStatus = await defaultWorldStatus(db);
  if (!worldStatus) {
    throw new ConvexError('The town has not been set up yet');
  }
  const world = await db.get(worldStatus.worldId);
  if (!world) {
    throw new ConvexError('The town has not been set up yet');
  }
  return { worldStatus, world };
}

function assertNotPaused(worldStatus: Doc<'worldStatus'>) {
  if (worldStatus.status === 'stoppedByDeveloper') {
    throw new ConvexError('The town is paused by its host');
  }
}

// Authenticate and load the caller's player, which must be in the world.
const NOT_IN_TOWN = 'You are not in the town; join first';
async function loadPlayer(ctx: MutationCtx, token: string, contract: string | undefined) {
  const tokenDoc = await authenticate(ctx.db, token, contract);
  const { worldStatus, world } = await loadDefaultWorld(ctx.db);
  assertNotPaused(worldStatus);
  const me = findMe(world, tokenDoc);
  if (!me) {
    throw new ConvexError(NOT_IN_TOWN);
  }
  return { tokenDoc, worldStatus, world, me };
}

function findMe(world: WorldDoc, tokenDoc: Doc<'characters'>): WorldPlayer | undefined {
  return world.players.find((p) => p.human === tokenDoc._id);
}

// The description a player joins with: their persona, else a plain one.
function playerDescription(name: string, persona: string | undefined) {
  return persona ?? `${name} is a player`;
}

// A fainted player can't move, talk or invite until they wake (town-3xm.1): nobody faints now, so only
// someone saved as fainted, until the engine's next step (town-eno.2). Nor can a sleeping one
// until they wake or get up (town-4rn.3).
function refuseIfFainted(me: WorldPlayer, what: string, contract: string | undefined) {
  const refused = outColdRefusal(me, what, contract);
  if (refused) throw new ConvexError(refused);
}
function outColdRefusal(me: WorldPlayer, what: string, contract: string | undefined): string | undefined {
  if (outCold(me) === 'asleep') {
    return canGetUp(me.sleep!, me.energy)
      ? `You are asleep and can't ${what}. town stop wakes you.`
      : `You fell asleep from exhaustion and can't ${what} until you have slept a while.`;
  }
  if (isFainted(me.hunger)) {
    // Contract 0.4 and later: no timers a person couldn't judge (town-a4x.3).
    return speaksAtLeast(contract, EPIC_CONTRACT)
      ? `You have fainted from hunger and can't ${what} until you come round, after a while.`
      : `You have fainted from hunger and can't ${what} until you wake, in about ${secondsUntilAwake(me.hunger)} s.`;
  }
  return undefined;
}

// The conversation I am in, else my own invite, else the oldest invite to me (town-vfd).
function myConversation(world: WorldDoc, me: WorldPlayer) {
  const { active, outgoing, incoming } = sortConversations(world.conversations, me.id);
  return active ?? outgoing ?? incoming[0];
}

function lowerFirst(s: string) {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

// "Rosa", "Rosa and Theo", "Rosa, Theo and Tom".
function myMembership(world: WorldDoc, me: WorldPlayer) {
  return myConversation(world, me)?.participants.find((m) => m.playerId === me.id);
}

// No moving while in a conversation: talking, or walking over to the partner after an accept
// (town-f08), when the engine walks both towards each other. A pending invite doesn't stop moving.
async function refuseMoveInConversation(db: DatabaseReader, world: WorldDoc, me: WorldPlayer) {
  const conversation = myConversation(world, me);
  if (!conversation) {
    return;
  }
  const mine = myConversationView(conversation, me.id);
  if (mine.derived?.state === 'accepted') {
    const info = await loadPlayerInfo(db, world._id, [mine.partner]);
    throw new ConvexError(
      `You're walking over to ${playerName(info, mine.partner)}; town leave first.`,
    );
  }
  if (conversation.leaving && conversation.leaving.leaver !== me.id) {
    const info = await loadPlayerInfo(db, world._id, [conversation.leaving.leaver]);
    throw new ConvexError(
      `${playerName(info, conversation.leaving.leaver)} has left and you can still reply for a few seconds; town leave ends the conversation now, then you can move.`,
    );
  }
  if (myMembership(world, me)?.status.kind === 'participating') {
    throw new ConvexError('You are in a conversation; leave it before moving');
  }
}

// My side of a live conversation: its derived state (null if invalid, which is logged), my role,
// and my partner.
function myConversationView(conversation: WorldConversation, myId: string) {
  const derived = deriveConversationState(conversation);
  if (derived) {
    return { derived, ...viewerSide(derived, myId) };
  }
  const other = conversation.participants.find((m) => m.playerId !== myId);
  return {
    derived: null,
    role: conversation.creator === myId ? ('inviter' as const) : ('invitee' as const),
    partner: other?.playerId ?? conversation.leaving?.leaver ?? conversation.creator,
  };
}

// A conversation I left while talking, where my partner can still reply for a few seconds.
function leftConversation(world: WorldDoc, me: WorldPlayer) {
  const conversation = world.conversations.find((c) => c.leaving?.leaver === me.id);
  const partner = conversation?.participants[0]?.playerId;
  return conversation && partner ? { conversation, partner } : null;
}

function checkMessage(text: string) {
  if (text.length === 0) {
    throw new ConvexError('Message is empty');
  }
  if (text.length > MAX_MESSAGE_LENGTH) {
    throw new ConvexError(`Message must be at most ${MAX_MESSAGE_LENGTH} characters`);
  }
}

// Why a message can't be sent when I have no conversation: I left it, it has ended, or there
// was none.
async function refuseMessage(db: DatabaseReader, world: WorldDoc, me: WorldPlayer): Promise<never> {
  const left = leftConversation(world, me);
  if (left) {
    const info = await loadPlayerInfo(db, world._id, [left.partner]);
    throw new ConvexError(
      `You left the conversation with ${playerName(info, left.partner)}.`,
    );
  }
  const [ending] = await loadEndings(db, world._id, me.id, new Map(), 1);
  if (ending && ending.reached === 'talking') {
    // Everyone who was in it, and who left or why (town-hld.8, town-hld.10).
    const names = listNames(ending.members.map((m) => m.name));
    const why =
      ending.reason === 'left' || ending.reason === 'removed'
        ? ending.by === 'you'
          ? ': you left'
          : ending.byName
            ? `: ${ending.byName} left`
            : ''
        : ending.reason === 'fainted' && ending.byName
          ? `: ${ending.byName} fainted`
          : ending.reason === 'asleep' && ending.byName
            ? `: ${ending.byName} fell asleep`
          : ending.reason === 'died' && ending.byName
            ? `: ${ending.byName} died`
          : ending.reason === 'timedOut'
            ? ': nobody spoke for two minutes'
            : '';
    throw new ConvexError(`The conversation with ${names} has ended${why}. Nobody heard that.`);
  }
  throw new ConvexError('You are not talking with anyone. Invite someone first: town invite <name>');
}

function notTalkingYet(mine: ReturnType<typeof myConversationView>, w: string) {
  return mine.derived?.state === 'invited'
    ? `You can't speak yet: the invite ${mine.role === 'inviter' ? 'to' : 'from'} ${w} is pending`
    : `You can't speak yet: you and ${w} are still walking to each other`;
}

function secondsLeft(until: number) {
  return Math.max(0, Math.ceil((until - Date.now()) / 1000));
}

// The invite to me to answer: the only one waiting, or the one from `name` (town-vfd).
async function pendingInviteToMe(
  db: DatabaseReader,
  world: WorldDoc,
  me: WorldPlayer,
  name: string | undefined,
  verb: 'accept' | 'decline',
) {
  const { outgoing, incoming } = sortConversations(world.conversations, me.id);
  if (incoming.length === 0) {
    // The invite closed a moment ago (town-10c): say what changed.
    const closed = await justClosedInvite(db, world, me, name);
    if (closed) {
      throw new ConvexError(`${closed}. You have no pending invite.`);
    }
    const partner = outgoing && partnerIn(outgoing, me.id);
    if (partner) {
      const info = await loadPlayerInfo(db, world._id, [partner]);
      const w = playerName(info, partner);
      throw new ConvexError(`You have no pending invite; you invited ${w}, and it is ${w}'s move`);
    }
    throw new ConvexError('You have no pending invite');
  }
  const info = await loadPlayerInfo(
    db,
    world._id,
    incoming.map((c) => c.creator),
  );
  const named = incoming.map((c) => ({ c, name: playerName(info, c.creator) }));
  const all = listNames(named.map((n) => n.name));
  if (name?.trim()) {
    const found = matchName(named, name);
    if (found.length === 1) {
      return found[0].c;
    }
    const closed = found.length === 0 && (await justClosedInvite(db, world, me, name));
    if (closed) {
      throw new ConvexError(`${closed}. Waiting for your answer: ${all}.`);
    }
    throw new ConvexError(
      found.length > 1
        ? `"${name.trim()}" could be ${listNames(found.map((f) => f.name))}.`
        : `${name.trim()} hasn't invited you. Waiting for your answer: ${all}.`,
    );
  }
  if (incoming.length > 1) {
    throw new ConvexError(
      `Several invites are waiting for your answer (${all}): town ${verb} <name>`,
    );
  }
  return incoming[0];
}

type Ending = Awaited<ReturnType<typeof loadEndings>>[number];

// How long after an invite to me closed a command that needed it says why (town-10c).
const JUST_CLOSED = 60_000;

// What happened to an invite to me (from `name`, or any) that closed in the last minute, for a
// command that needed it (town-10c), e.g. "Rosa's invite was replaced by your accept of Mabel's
// invite". Null when none did.
async function justClosedInvite(
  db: DatabaseReader,
  world: WorldDoc,
  me: WorldPlayer,
  name: string | undefined,
): Promise<string | null> {
  const recent = (await loadEndings(db, world._id, me.id, new Map())).filter(
    (e) => e.reached === 'invited' && e.role === 'invitee' && Date.now() - e.ended <= JUST_CLOSED,
  );
  const e = name?.trim() ? matchName(recent.map((r) => ({ ...r, name: r.with.name })), name)[0] : recent[0];
  if (!e) {
    return null;
  }
  const w = e.with.name;
  switch (e.reason) {
    case 'inConversation': {
      if (e.by !== 'you') {
        return `${w}'s invite was closed: ${w} went into another conversation`;
      }
      const { active } = sortConversations(world.conversations, me.id);
      const partner = active && partnerIn(active, me.id);
      if (!active || !partner) {
        return `${w}'s invite was closed when you went into another conversation`;
      }
      const info = await loadPlayerInfo(db, world._id, [partner]);
      const y = playerName(info, partner);
      return active.creator === me.id
        ? `${w}'s invite was replaced by ${y}'s accept of your invite`
        : `${w}'s invite was replaced by your accept of ${y}'s invite`;
    }
    case 'withdrawn':
      return `${w} withdrew the invite`;
    case 'declined':
      return `You already declined ${w}'s invite`;
    case 'timedOut':
      return `${w}'s invite timed out`;
    case 'fainted':
      return e.by === 'you' ? `${w}'s invite was closed when you fainted` : `${w}'s invite was closed: ${w} fainted`;
    case 'asleep':
      return e.by === 'you' ? `${w}'s invite was closed when you fell asleep` : `${w}'s invite was closed: ${w} fell asleep`;
    case 'died':
      return e.by === 'you' ? `${w}'s invite was closed when you died` : `${w}'s invite was closed: ${w} died`;
    case 'left':
      return e.by === 'you' ? `${w}'s invite was closed when you went through a door` : `${w}'s invite was closed: ${w} went through a door`;
    case 'removed':
      return `${w}'s invite was closed: ${w} left the town`;
    default:
      return `${w}'s invite has closed`;
  }
}

// Players about to go into a conversation (town-10c): accepts sent a moment ago that the engine
// has not applied yet, and invites that will accept one because they cross it. Each of the two
// players to their partner, and whether they are the one accepting. Reading the queue makes such
// mutations conflict, so one of two at the same moment runs again and sees the other.
async function goingIntoConversations(ctx: MutationCtx, engineId: Id<'engines'>, world: WorldDoc) {
  const engine = await ctx.db.get(engineId);
  const pending = await ctx.db
    .query('inputs')
    .withIndex('byInputNumber', (q) =>
      q.eq('engineId', engineId).gt('number', engine?.processedInputNumber ?? -1),
    )
    .collect();
  const going = new Map<string, { partner: string; accepting: boolean }>();
  for (const input of pending) {
    const args = input.args as { playerId?: string; conversationId?: string; invitee?: string };
    const invite =
      input.name === 'acceptInvite'
        ? world.conversations.find((c) => c.id === args.conversationId)
        : input.name === 'startConversation'
        ? world.conversations.find(
            (c) => c.creator === args.invitee && deriveConversationState(c)?.state === 'invited',
          )
        : undefined;
    const accepter = args.playerId;
    if (
      invite &&
      accepter &&
      invite.creator !== accepter &&
      invite.participants.some((m) => m.playerId === accepter && m.status.kind === 'invited')
    ) {
      going.set(accepter, { partner: invite.creator, accepting: true });
      going.set(invite.creator, { partner: accepter, accepting: false });
    }
  }
  return going;
}

// My most recent ended conversations and invites, newest first.
async function loadEndings(
  db: DatabaseReader,
  worldId: Id<'worlds'>,
  myId: string,
  info: Map<string, { name: string; description: string }>,
  limit = 5,
) {
  // One record per other player: a group (town-a4x.8) has one for each of up to five others, so
  // read enough of them and keep one per conversation (town-hld.8).
  const all = await db
    .query('participatedTogether')
    .withIndex('playerHistory', (q) => q.eq('worldId', worldId).eq('player1', myId))
    .order('desc')
    .take(limit * (GROUP_MAX - 1));
  const others = new Map<string, string[]>();
  for (const e of all) others.set(e.conversationId, [...(others.get(e.conversationId) ?? []), e.player2]);
  const edges = all.filter((e, i) => all.findIndex((x) => x.conversationId === e.conversationId) === i).slice(0, limit);
  const missing = [...new Set(edges.flatMap((e) => others.get(e.conversationId)!))].filter((id) => !info.has(id));
  const more = missing.length ? await loadPlayerInfo(db, worldId, missing) : new Map();
  const nameOf = (id: string) => playerName((x) => info.get(x) ?? more.get(x), id);
  return await Promise.all(
    edges.map(async (edge) => {
      const archived = await db
        .query('archivedConversations')
        .withIndex('worldId', (q) => q.eq('worldId', worldId).eq('id', edge.conversationId))
        .first();
      const endedBy = archived?.endedBy;
      const everyone = others.get(edge.conversationId)!;
      // The one name for a CLI that shows one: whoever ended it, else another member.
      const partner = endedBy && endedBy !== myId && everyone.includes(endedBy) ? endedBy : edge.player2;
      return {
        id: edge.conversationId,
        with: { playerId: partner, name: nameOf(partner) },
        // Everyone else who was in it, and who ended it when someone else did.
        members: everyone.map((id) => ({ playerId: id, name: nameOf(id) })),
        ...(endedBy && endedBy !== myId ? { byName: nameOf(endedBy) } : {}),
        role: archived?.creator === myId ? ('inviter' as const) : ('invitee' as const),
        // How far it got and why it ended; null for records from before endings were recorded.
        reached: archived?.reached ?? null,
        reason: archived?.endReason ?? null,
        by: endedBy ? (endedBy === myId ? ('you' as const) : ('them' as const)) : null,
        // When a player left while talking: how many messages the other sent after the leave,
        // and what closed it (left, timedOut, invite, removed).
        afterLeave: archived?.afterLeave ?? null,
        ended: archived?.ended ?? edge.ended,
        numMessages: archived?.numMessages ?? 0,
      };
    }),
  );
}

// Whether `playerId` is (or was, before leaving) a player of this token.
async function wasMyPlayer(
  db: DatabaseReader,
  world: WorldDoc,
  tokenDoc: Doc<'characters'>,
  playerId: string,
) {
  const current = world.players.find((p) => p.id === playerId);
  if (current) {
    return current.human === tokenDoc._id;
  }
  const archived = await db
    .query('archivedPlayers')
    .withIndex('worldId', (q) => q.eq('worldId', world._id).eq('id', playerId))
    .first();
  return archived?.human === tokenDoc._id;
}

// For a player with no look of their own: the look the fewest players in the town wear (ties at
// random), so all looks appear before any repeats. Joins the engine has not processed yet count
// too, as their players are not in the world yet: players joining in quick succession still get
// different looks.
async function leastUsedLook(db: DatabaseReader, worldStatus: Doc<'worldStatus'>, world: WorldDoc) {
  const uses = new Map(characters.map((c) => [c.name, 0]));
  const count = (look: unknown) => {
    if (typeof look === 'string' && uses.has(look)) uses.set(look, uses.get(look)! + 1);
  };
  const descriptions = await Promise.all(
    world.players.map((p) =>
      db
        .query('playerDescriptions')
        .withIndex('worldId', (q) => q.eq('worldId', world._id).eq('playerId', p.id))
        .first(),
    ),
  );
  for (const d of descriptions) count(d?.character);
  const engine = await db.get(worldStatus.engineId);
  const pending = await db
    .query('inputs')
    .withIndex('byInputNumber', (q) =>
      q.eq('engineId', worldStatus.engineId).gt('number', engine?.processedInputNumber ?? -1),
    )
    .take(500);
  for (const input of pending) if (input.name === 'join') count(input.args?.character);
  const fewest = Math.min(...uses.values());
  const looks = [...uses].filter(([, n]) => n === fewest).map(([look]) => look);
  return looks[Math.floor(Math.random() * looks.length)];
}

async function loadPlayerInfo(db: DatabaseReader, worldId: Id<'worlds'>, playerIds: string[]) {
  const out = new Map<string, { name: string; description: string }>();
  const docs = await Promise.all(
    playerIds.map((playerId) =>
      db
        .query('playerDescriptions')
        .withIndex('worldId', (q) => q.eq('worldId', worldId).eq('playerId', playerId))
        .first(),
    ),
  );
  for (const doc of docs) {
    if (doc) {
      out.set(doc.playerId, { name: doc.name, description: doc.description });
    }
  }
  return out;
}

// Whether two players can walk to each other at all (town-6wn): over the map's walkable cells,
// other players left out as they move. Without a map, as far as is known, they can.
async function canWalkTo(db: DatabaseReader, world: WorldDoc, from: WorldPlayer, to: WorldPlayer) {
  const map = await loadMap(db, world);
  return !map || !!shortestWalk(map, from.position, to.position);
}

/** The map as the commands sent before this one leave it. */
const mapAfter = async (db: DatabaseReader, world: WorldDoc, carry: CarryState | undefined): Promise<SerializedWorldMap | null> => carry?.town.map ?? (await loadMap(db, world));

async function loadPlaces(db: DatabaseReader, world: WorldDoc) {
  return (await loadMap(db, world))?.places ?? [];
}

async function loadMessages(
  db: DatabaseReader,
  worldId: Id<'worlds'>,
  conversationId: string,
  nameOf: (playerId: string) => string,
) {
  const messages = await db
    .query('messages')
    .withIndex('conversationId', (q) =>
      q.eq('worldId', worldId).eq('conversationId', conversationId),
    )
    .collect();
  return messages.map((m) => ({
    author: m.author,
    authorName: nameOf(m.author),
    text: m.text,
    time: m._creationTime,
    messageUuid: m.messageUuid,
  }));
}

function stripUuid<T extends { messageUuid: string }>({ messageUuid: _, ...rest }: T) {
  return rest;
}

function roundPoint(p: { x: number; y: number }) {
  return { x: round2(p.x), y: round2(p.y) };
}

function sendInput<Name extends InputNames>(
  ctx: MutationCtx,
  worldStatus: Doc<'worldStatus'>,
  name: Name,
  args: InputArgs<Name>,
) {
  return engineInsertInput(ctx, worldStatus.engineId, name, args);
}
