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
import { characters, Descriptions } from '../data/characterList';
// The town's own size: the grid is wider, for the rooms inside buildings (areas.ts).
import { mapheight, townwidth as mapwidth } from '../data/town-map';
import { areaAt, areaName, buildingOf, floorOf, insideText, isUpstairs } from './aiTown/areas';
import { keepWorldAlive } from './world';
import {
  approachCell,
  DIRECTIONS,
  canSeePlayer,
  compassDirection,
  findTarget,
  matchName,
  placesNamed,
  viewFrom,
  inSight,
  visiblePlayerIds,
  visionRules,
  walkTarget,
} from './aiTown/vision';
import { isRoad } from './aiTown/routes';
import { comingText, shortestWalk } from './aiTown/meeting';
import {
  checkInvite,
  deriveConversationState,
  partnerIn,
  sortConversations,
  viewerSide,
} from './aiTown/conversationState';
import { eventLogStatus, listen as listenForEvents, logNow, readDelivered, streamRunning } from './aiTown/eventLog';
import { recordMessage } from './aiTown/perception';
import { PUBLIC_HOUSE } from './aiTown/publicHouse';
import {
  BREAD,
  Carrying,
  STACK_KINDS,
  WATER,
  WOOD,
  BEANS,
  BEAN_HOTPOT,
  CABBAGE,
  PICKLED_CABBAGE,
  SALT,
  SALTED_FISH,
  GUTTED_FISH,
  RAW_FISH,
  BAKED_POTATO,
  BERRIES,
  BLUEBERRY_MUFFIN,
  COOKED_FISH,
  FISH_STEW,
  FISH_TACOS,
  PUMPKIN_PIE,
  PUMPKIN_SOUP,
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
  HOLDS_IN_ALL,
  OVEN,
  applyFill,
  applyPut,
  planTakeBack,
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
import { MILLS, Making, WINDMILL, doingSince, eatingSeen, goesOnWith, planMill, seenAt, workOf } from './aiTown/crafting';
import { FOODS, isFilling, isFood } from './aiTown/foods';
import { planPour } from './aiTown/merchantCommands';
import { MERCHANT } from './aiTown/merchantPlace';
import { useText } from './aiTown/merchantWords';
import { CURES, PICKLING_BARREL, SALTING_BARREL, curedIn, curingText, isCuring } from './aiTown/curing';
import { nutritionTold } from './aiTown/nutrients';
import { TREATS, isStaple, isTreat } from './aiTown/treats';
import { MakePlan, RECIPES, askedAs, foodNamed, foodsMade, madeBy, makerAt, planMake, whatToMake } from './aiTown/recipes';
import { outOfArms } from './aiTown/recipeTable';
import { applyPick, planPick } from './aiTown/picking';
import { RENTS, USE_OF, feesDue, isByNight, isRented, kindsToRent, lettingTo, planRent, rentRefusal, rentedText } from './aiTown/rents';
import { applyRent } from './aiTown/rentCommands';
import { FishPlan, planFish } from './aiTown/fishing';
import { seedOf } from './aiTown/chance';
import { FIREPLACE, FIRE_PIT, STOVE, burnsLogs, fireShown } from './aiTown/fires';
import { ANVIL, FURNACE } from './aiTown/fittings';
import { ChopPlan, planChop } from './aiTown/chopping';
import { isFelled } from './aiTown/trees';
import { loadMap } from './aiTown/loadMap';
import type { SerializedWorldMap } from './aiTown/worldMap';
import { waterInReach } from './aiTown/water';
import { cellText, didYouMean, whereText } from './aiTown/cells';
import { countersInReach } from './aiTown/counters';
import { fetchRefusal } from './aiTown/counterWords';
import { waitingWithered } from './aiTown/withered';
import { Run, alreadyTillingText, cellsOfBox, cropToPlant, directionOf, otherFieldsText, tileAt, tillingText } from './aiTown/farming';
import { boxAsked, cellsOfRun, farmingCommands } from './aiTown/farmingCommands';
import { fieldOfWork } from './aiTown/fieldWork';
import { Field, fieldName, isOwn } from './aiTown/fields';
import { CROPS, isBare, thirst } from './aiTown/soil';
import { aThing, capital, listNames, playerName, SOMEONE } from './aiTown/names';
import { About, Asked, aboutOf } from './aiTown/about';
import {
  BED,
  bedFor,
  BERRY_BUSH,
  DOOR,
  STAIRS,
  SOIL,
  ThingInView,
  ThingState,
  berriesOf,
  describeThing,
  fieldFor,
  isCoinsThing,
  isFarmThing,
  kindOf,
  kindsOf,
  nearestSpot,
  spotOf,
  theThing,
  thingWithinReach,
  seatingWithinReach,
  ThingDef,
} from './aiTown/things';
import { kindName, knowsGround, tooFar, whereTold } from './aiTown/telling';
import { mineTold, placeByCells, playerByCells, surroundings, thingByCells } from './aiTown/groundView';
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
import { CommitmentsView, fadingCount, hasMemoriesOf, memoryKey, openCommitments, readTownClock, townClock } from './playerMemory/core';
import { fetchEmbedding } from './util/llm';
import { freshHunger, hungerState, hungerView, isFainted, secondsUntilAwake, upFromFaint } from './aiTown/hunger';
import { socialState } from './aiTown/social';
import { CRITICAL_WORDS, storedLevel } from './aiTown/needs';
import { closePlan, plansDefs } from './api/plans';
import { plansNow, withPlans } from './aiTown/plans';
import { buildDef, takeDownDef } from './api/building';
import { repairDef } from './api/upkeep';
import { BUILDING_SITE } from './aiTown/builds';
import { siteTold } from './aiTown/sites';
import { BUYERS, STAND, applySell, goodsBought, isBuyer, planSell } from './aiTown/buyers';
import { FISHING_SPOT, STUMP, TREE, hasFront, isAtWrongSide, isStoodOn, withinReach } from './aiTown/reach';
import { energyState } from './aiTown/energy';
import { COLLAPSED_TEXT, TooWeak, bodyOf, freshBody, healthState, tooWeakFor } from './aiTown/body';
import { isCold, shelterOf, temperatureTold, warmthState } from './aiTown/cold';
import { SavedMood, feelingsView, moodWord, usedTo, usedToText } from './aiTown/mood';
import { DRAUGHTS_TABLE, SEATING_KINDS, chairsAt, freeChair, isSeating, keepsSeat, sittersAt } from './aiTown/seating';
import { foodNear, foodText, tableFood } from './aiTown/tableFood';
import { draughtsView, gameOf, legalView, mustStaySeated, pairOf } from './aiTown/draughts';
import { closeEnough, planMeeting } from './aiTown/conversation';
import { moveNamed } from './aiTown/draughtsRules';
import { SLEEP_SPOTS, bedOf, canGetUp, helpless, maySleep, outCold, outColdText, sleptOut, spotFor, spotIn } from './aiTown/rest';
import { dayGone, timeView } from './aiTown/clock';
import {
  CHEST,
  STORED_KINDS,
  STORES,
  applyDeposit,
  applyWithdraw,
  planDeposit,
  planWithdraw,
  storeView,
  storedView,
  withHouse,
  storeKind,
  storesInReach,
  storesOf,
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
import { Keeping, countHeld } from './aiTown/belongings';
import { beltTold, planUnequip } from './aiTown/belt';
import { waysToEquip } from './aiTown/equip';
import { toolDoes, toolEffect, toolGot } from './aiTown/toolWords';
import type { Taking } from './aiTown/belt';
import { shelterTold } from './aiTown/bookOf';
import { IN_YOUR_HOME, LEAN_TO, STRAW_BED, WORKBENCH } from './aiTown/builds';
import { COUNTER, MILLSTONE, SAW_BENCH } from './aiTown/fittings';
import { TOOLS, isTool } from './aiTown/tools';
import * as toolsApi from './api/tools';
import * as metalApi from './api/metal';
import * as tradeApi from './api/trade';
import * as treatsApi from './api/treats';
import * as liftingApi from './api/lifting';
import { writeBook } from './aiTown/bookText';
import { applyBuy, bookNamed, bookRefusal, boughtBookText, knowsBook, planBuy, planRead, shelfEffect, shelfFor, whichBook } from './aiTown/books';
import { BOARD, BOOKSHELF, READABLES, Section, boardNow, boardSections, isReadable, withWaiting } from './aiTown/board';
import type { Actor } from './aiTown/actor';
import { countersNow } from './aiTown/countersNow';
import { noteBoardRead } from './aiTown/boardSaved';
import { noticeDef } from './api/notices';
import { grabPlaced, place as placeDef } from './api/furniture';
import { TABLE, isFurniture } from './aiTown/furniture';
import { planPlace } from './aiTown/furnishing';
import { hireDef, jobDef, offerActions, offersKnown, offersView, tradeDef } from './api/offers';
import { allowDef, disallowDef } from './api/permissions';
import { answerChangeDef, changeDef } from './api/terms';
import { myPosts, postsToTake } from './aiTown/jobPosts';
import { jobsView } from './aiTown/jobs';
import { mayWork, permissionsView } from './aiTown/permissions';
import { tradeTold } from './aiTown/practice';
import { moodSpeedsWork, spiritsOf } from './aiTown/workSpeed';
import { homeWordIn } from './aiTown/comfort';
import { bedsOnBoard, mayEmpty, storeCalled } from './aiTown/homes';
import { unpack } from './aiTown/placed';
import { loadPlaced } from './aiTown/rows';
import { COPPER_ROCK, IRON_ROCK, RUBBLE, TOWN_MAP, kindFor } from './aiTown/toldKinds';
import { townMapSections } from './aiTown/townMap';
import { inWordsOf, takeBackRefusal, pickRefusal, bakeRefusal, carryingNo, chopRefusal, collectRefusal, cookRefusal, depositRefusal, goesIn, dropRefusal, fillRefusal, fishRefusal, grabRefusal, harvestRefusal, meetingRefusal, millRefusal, nothingToCook, plantRefusal, putRefusal, sellRefusal, tillRefusal, waterRefusal, withdrawRefusal } from './aiTown/refusals';
import { KEPT_SOMEWHERE, applyCollect, atBoard, coinsWaiting, keptItems, keptText, planCollect } from './aiTown/kept';
import { Chapter, StoredChapter, beganWhileAway, byGoodDays, coinsAway, coinsText, hasNutrition, hasVisited, loadChapter, practiceAway, standingView } from './aiTown/chapter';
import { Remembered, findRemembered } from './aiTown/lately';
import { SHIELDS, WORK_COMMITMENTS, WaitCondition, activityIn, invitesWake, waitText } from './aiTown/commitment';
import { effectsDue } from './aiTown/salience';
import { GROUP_MAX, joinsFromHere } from './aiTown/group';
import { HUMAN_IDLE_TOO_LONG, MAX_HUMAN_PLAYERS } from './constants';
import {
  COINS_CONTRACT,
  DEALS_CONTRACT,
  JOBS_CONTRACT,
  POSTS_CONTRACT,
  PLANS_CONTRACT,
  FISHING_CONTRACT,
  FOODS_CONTRACT,
  FURNITURE_CONTRACT,
  HOMES_CONTRACT,
  NEW_TOWN_CONTRACT,
  WOOD_CONTRACT,
  FIRE_CONTRACT,
  HEALTH_CONTRACT,
  FEWER_REQUESTS_CONTRACT,
  ECONOMY_CONTRACT,
  SAWMILL_CONTRACT,
  FIELDS_CONTRACT,
  DRAUGHTS_CONTRACT,
  FARMING_CONTRACT,
  FEELINGS_CONTRACT,
  MOOD_CONTRACT,
  EPIC_CONTRACT,
  SERVED_CONTRACTS,
  SERVER_VERSION,
  DREAM_CONTRACT,
  COMMITMENTS_CONTRACT,
  NOTICES_CONTRACT,
  TITLES_CONTRACT,
  USED_TO_CONTRACT,
  PRACTICE_CONTRACT,
  REST_CONTRACT,
  SMITHY_CONTRACT,
  SWAP_CONTRACT,
  TOOLS_CONTRACT,
  contractLine,
  knows,
  speaksAtLeast,
  serverBuild,
  verdictFor,
  NUTRITION_CONTRACT,
} from './contract';
import { Importance, importanceNumber, readImportance } from './playerMemory/importance';
import {
  MAX_PERSONA_LENGTH,
  round2,
  sameName,
  validatePlayerName,
} from './util/playerToken';
import {
  answered,
  assertNotPaused,
  asTarget,
  asTold,
  AtWork,
  authenticate,
  carryState,
  CarryState,
  checkMessage,
  countOf,
  defaultWorldStatus,
  dropHint,
  findMe,
  inTalk,
  isMeeting,
  knowsThing,
  loadDefaultWorld,
  loadPlaces,
  loadPlayer,
  loadPlayerInfo,
  mapAfter,
  meAfter,
  myCoins,
  myCount,
  NOT_IN_TOWN,
  goneFrom,
  notInTown,
  outColdRefusal,
  pointing,
  queuedCommitment,
  reasonOf,
  refuseIfCantFarm,
  refuseIfFainted,
  refuseIfTooFar,
  refuseIfNoCarrying,
  refuseIfNoFarming,
  refuseIfNoStore,
  refuseNoStoreInReach,
  refuseWork,
  sendInput,
  speedTold,
  thingsFrom,
  withHands,
  WorkRefused,
  WorldDoc,
  WorldPlayer,
  playerNamed,
} from './playerApi';

// Heartbeats only send a `touch` input to the engine when the player hasn't done
// anything for this long, so frequent heartbeats stay cheap.
const TOUCH_INTERVAL = Math.min(60_000, HUMAN_IDLE_TOO_LONG / 4);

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
    const gone = goneFrom(tokenDoc, world);
    if (gone) throw new ConvexError(gone);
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
      ...(knows(args.contract, HEALTH_CONTRACT) ? { body: bodyOf(tokenDoc) ?? freshBody(), ...(tokenDoc.warmth ? { warmth: tokenDoc.warmth } : {}) } : {}),
      // And their coins (town-3fb.2), kept whatever their CLI knows; a new character has none.
      ...(tokenDoc.coins ? { coins: tokenDoc.coins } : {}),
      // And their good time (town-3fb.17), of a chapter in which good days counted.
      ...(tokenDoc.goodTime === undefined ? {} : { goodTime: tokenDoc.goodTime }),
      // And their trade in it (town-3fb.21).
      ...(tokenDoc.practice ? { practice: tokenDoc.practice } : {}),
      // And the books they have bought (town-0jt.2).
      ...(tokenDoc.books ? { books: tokenDoc.books } : {}),
      // And the tools on their belt (town-p59.6).
      ...(tokenDoc.belt ? { belt: tokenDoc.belt } : {}),
      // And the chapter they left in (town-3fb.1), so that they are told what they missed; of the one
      // running they are told each time (town-3fb.7), by a CLI that knows about chapters.
      ...(tokenDoc.chapter ? { chapter: tokenDoc.chapter } : {}),
      ...(hasVisited(tokenDoc) ? {} : { isNew: true }),
      ...(knows(args.contract, COINS_CONTRACT) ? {} : { unaware: true }),
      // And of their debts (epic town-g8u), by a CLI that is told of them.
      ...(knows(args.contract, DEALS_CONTRACT) ? { deals: true } : {}),
      ...(knows(args.contract, SAWMILL_CONTRACT) ? { takings: true } : {}),
    });
    return null;
  },
});

/** What `look <thing>` asks for. `from`: who asks and what they see; absent: they are not in the town, or their CLI is older. */
function allAbout(query: string, contract: string | undefined, from: Omit<Asked, 'known' | 'effect'> | undefined, chapter: Chapter, gone?: string): About {
  if (!knowsGround(contract)) throw new ConvexError('Looking at one thing needs a newer town CLI. Update the town CLI.');
  if (!from) throw new ConvexError(gone ?? NOT_IN_TOWN);
  const { me, map } = from;
  const known = placesNamed(me, map.places ?? [], { width: map.townWidth ?? map.width, height: map.height });
  const found = aboutOf(query, { ...from, known, effect: (kind) => effectOf(kind, contract, from.things, chapter) });
  if ('error' in found) throw new ConvexError(found.error);
  return found;
}

export const look = query({
  // `about`: what to tell all about, besides (aiTown/about.ts), for a CLI that knows the ground.
  args: { token: v.string(), contract: v.optional(v.string()), about: v.optional(v.string()) },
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
    const lookMap = me || knowsGround(args.contract) ? await mapAfter(ctx.db, world, carry) : null;
    const places = lookMap?.places ?? [];
    const carried = (playerId: string) => {
      const carrying = carry?.carrierOf(playerId)?.carrying;
      return carrying && knowsStack(args.contract, carrying.kind) ? { carrying: shown(carrying, args.contract) } : {};
    };
    // The tools on someone's belt (town-p59.6), to whoever is told of tools: no more than what each is.
    const beltOf = (playerId: string) => {
      const belt = (carry?.carrierOf(playerId)?.belt ?? []).map((t) => t.kind).filter((kind) => knowsStack(args.contract, kind));
      return belt.length ? { belt } : {};
    };
    // Their trade, where there are trades (town-3fb.21).
    const tradeOf = (playerId: string) => {
      const trade = byGoodDays(loadChapter(world.chapter)) && world.players.find((p) => p.id === playerId)?.practice?.trade;
      return trade && knows(args.contract, PRACTICE_CONTRACT) ? { trade } : {};
    };
    // Someone working is seen at it (town-ryd.2, .3, .5 and .6), and someone eating a bread; who
    // eats at a bush is told with the bush too. Of what their CLI has no word for, nothing.
    const working = (playerId: string) => {
      const them = carry?.carrierOf(playerId) ?? {};
      const activity = seenAt(them) ?? eatingSeen(them);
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
    const thingsSeen = (closer: boolean) => asTold(args.contract, (me && lookMap ? thingsFrom(world, me, lookMap, (id) => playerName(info, id), undefined, carry, debtActionsOf(me, carry, args.contract), args.contract, closer) : [])
      // Trees stand all about: one is told of within reach alone (town-8lk.2).
      .filter((t) => t.kind !== TREE || withinReach(me!.position, t)))
      .map((t) => shelfFor(fieldFor(t, args.contract), args.contract))
      // An older CLI knows nothing of fires; an oven says what is in it all the same (town-8lk.6).
      .map(({ fire, burns, ...t }) => (knows(args.contract, FIRE_CONTRACT) ? { ...t, ...(fire ? { fire } : {}), ...(burns ? { burns } : {}) } : t))
      // Nor of fees (town-0jt.3): what they are for is not among its actions until it is paid, which it can't be.
      .map(({ rent, ...t }) => (!rent ? t : knows(args.contract, ECONOMY_CONTRACT) ? { ...t, rent } : { ...t, actions: t.actions.filter((a) => a !== 'rent') }));
    const things = thingsSeen(false);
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

    // By its cells, for a CLI that knows the ground (epic town-zy8).
    const ground = me && lookMap && carry && knowsGround(args.contract) ? { me, map: lookMap, soil: carry.soil, placed: carry.town.world.placed, states: carry.states } : undefined;
    const withered = ground && waitingWithered(carry!.town.world.kept.get(me!.human!)?.news);

    const around = ground && surroundings(ground);
    const about = args.about === undefined ? undefined : allAbout(args.about, args.contract, ground && { ...ground, ...around, ...(withered ? { withered } : {}), tools: toolsOf(carry!.carrierOf(me!.id) ?? {}), things: thingsSeen(true), players: view.players }, loadChapter(world.chapter), goneFrom(tokenDoc, world));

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
    // An older CLI, to which they are a door into a room, waits after `door` until it is told that it is in one: until the engine has
    // taken the stairs it is in none, or it would show the floor that it is leaving.
    const onStairs = !!me?.inside && kindFor(args.contract, STAIRS) !== STAIRS && (await hasSent(ctx.db, worldStatus.engineId, me.id, 'useStairs'));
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
              ...liftingApi.myBody(carry?.carrierOf(me.id) ?? me, nameOf, args.contract),
              // In a room (town-4rn.4): which building's; and where there are two floors, on which (town-1cf.1).
              ...(me.inside && !onStairs ? { inside: { id: me.inside, name: areaName(lookMap?.areas, me.inside), ...insideFloor(lookMap?.areas, me.inside), ...homeNow(me.inside, carry) } } : {}),
              // How cold it is here, and outside (cold.ts). A CLI from before that is told it only while a hard winter is on.
              ...(lookMap && carry && knows(args.contract, isCold(world.winter) ? HEALTH_CONTRACT : FEWER_REQUESTS_CONTRACT) ? { temperature: temperatureTold(shelterOf(me, lookMap.things ?? [], carry.states), world.clock, isCold(world.winter), carry.states) } : {}),
              // Asleep, and where (town-4rn.3).
              // `canGetUp`: whether town stop wakes me (not while spent after collapsing).
              ...(outCold(me) === 'asleep' ? { asleep: true, sleepingOn: spotFor(me.sleep!.on, args.contract), canGetUp: canGetUp(me.sleep!, me.energy) } : {}),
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
              ...myBelt(carry?.carrierOf(me.id), args.contract),
              // My coins (town-3fb.2): told to nobody else.
              ...(knows(args.contract, COINS_CONTRACT) ? { coins: myCoins(me, carry) } : {}),
              // With the chapter's day, as a wake tells it (town-3fb.7), but during a conversation too.
              ...standingNow(world, me, carry, args.contract),
              // Offers to trade made to me, and the one I have out (town-3fb.5).
              ...(knows(args.contract, COINS_CONTRACT) && carry ? offersView(offersKnown(carry.offers, args.contract), me, nameOf, chapterToday(carry.town.world)?.day) : {}),
              // What I owe and am owed (town-g8u.1): told to nobody else here.
              ...(knows(args.contract, DEALS_CONTRACT) && carry ? { ...myDebts(me, carry), ...myKept(me, carry, args.contract) } : {}),
              // My jobs, those I do and those done for me (town-g8u.22), likewise.
              ...(knows(args.contract, JOBS_CONTRACT) && carry ? myJobs(me, carry) : {}),
              // Those I have on the board, and, next to it, how many I could take (town-g8u.23).
              ...(knows(args.contract, POSTS_CONTRACT) && carry ? jobsOnBoard(me, carry) : {}),
              // Who may work my fields, and whose I may (town-g8u.20): told to nobody else.
              ...(knows(args.contract, JOBS_CONTRACT) && carry ? myPermissions(me, carry) : {}),
              // What I am doing, and why (town-a4x.4).
              ...(doing ? { doing } : {}),
              // My needs as a wake tells them (contract 0.4.3, town-ol3.7): bands, and during a
              // conversation only a critical one. One rule for every place a player reads them.
              ...(doing ? { needs: wakeNeeds(me, talkingNow(world, me, doing.kind), args.contract) } : {}),
              // What I feel and why, in words (contract 0.4.7, town-eno.5); not during a conversation.
              ...(doing ? feelingsNow(me.mood, talkingNow(world, me, doing.kind), args.contract) : {}),
              // What I have eaten lately, by what it carries (town-0jt.7).
              ...(doing && !talkingNow(world, me, doing.kind) ? nutritionNow(world, me, args.contract) : {}),
              ...(doing && !talkingNow(world, me, doing.kind) ? myTrade(world, me, args.contract) : {}),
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
          : { moving: false, ...(goneFrom(tokenDoc, world) ? { gone: goneFrom(tokenDoc, world) } : {}) }),
      },
      map: { width: mapwidth, height: mapheight },
      ...(knowsGround(args.contract) && carry ? { worldId: world._id, mine: mineTold({ soil: carry.soil, placed: carry.town.world.placed }, { human: tokenDoc._id }, places) } : {}),
      ...around,
      ...(about ? { about } : {}),
      // The time of day, as a word (town-4rn.1).
      time: timeView(world.clock),
      vision: visionRules(),
      players:
        epic && me
          ? await Promise.all(
              view.players.map(async (p) => {
                const { actions: pays, ...owed } = payAction(carry, me, p.playerId, args.contract);
                return {
                  ...(ground ? playerByCells(p, me, world.players.find((other) => other.id === p.playerId)) : p),
                  ...carried(p.playerId),
                  ...liftingApi.carriedNow(carry, me, p.playerId, nameOf, args.contract),
                  ...beltOf(p.playerId),
                  ...tradeOf(p.playerId),
                  ...working(p.playerId),
                  ...playing(p.playerId),
                  ...(await groupOf(ctx.db, world, me, p.playerId, nameOf)),
                  actions: [
                    ...personActions(world, me, p),
                    ...(await canInviteIn(ctx.db, world, me, p, nameOf)),
                    ...(await canJoinIn(ctx.db, world, me, p.playerId, nameOf)),
                    ...(await offerActions(ctx.db, carry, me, p.playerId, nameOf, args.contract)),
                    ...pays,
                    ...treatsApi.giveAction(carry, me, p.playerId),
                    ...liftingApi.liftAction(carry, me, p.playerId, args.contract),
                  ],
                  ...owed,
                  ...(await knownMarks(ctx.db, world._id, tokenDoc._id, me.id, p.playerId)),
                };
              }),
            )
          : view.players,
      places: ground ? view.places.map((p) => placeByCells(p, ground)) : view.places,
      // Things in view (town-3xm.2): berry bushes, by kind, state, nearest place and what can be done;
      // stacks on the ground, with how many there are (town-ryd.1); and fields of tilled soil, each
      // once, with its tiles by state (town-ryd.2).
      things: ground ? things.map((t) => thingByCells(t, ground)) : things,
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
    const body = bodyOf(me ?? tokenDoc);
    const conditions = liftingApi.conditionsOf(me ?? tokenDoc, args.contract);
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
      ...(!me && goneFrom(tokenDoc, world) ? { gone: goneFrom(tokenDoc, world) } : {}),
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
      ...(knows(args.contract, HEALTH_CONTRACT) ? { health: body ? { state: healthState({ body, collapsed: me?.collapsed }) } : null } : {}),
      // What my body suffers from, the worst first, each in words.
      ...(conditions ? { conditions, ...(me?.collapsed ? { collapsed: true } : {}) } : {}),
      // What they have eaten lately, by what it carries (town-0jt.7), where that counts.
      ...nutritionNow(world, me ?? tokenDoc, args.contract),
      // And how warm they are, while a hard winter is on (cold.ts).
      ...(me && body && isCold(world.winter) && knows(args.contract, HEALTH_CONTRACT) ? { warmth: { state: warmthState(me.warmth) } } : {}),
      // Mood (town-eno.1), as a word, likewise.
      ...(knows(args.contract, MOOD_CONTRACT) ? { mood: mood ? { state: moodWord(mood) } : null } : {}),
      // What I feel and why, in words (town-eno.5): as in `look`, not during a conversation.
      ...feelingsNow(mood, !!doing && !!me && !!world && talkingNow(world, me, doing.kind), args.contract),
      // What I carry (town-ryd.1): nothing while out of the town, as it is dropped on leaving.
      ...(knows(args.contract, FARMING_CONTRACT)
        ? { carrying: (me && myCarrying(world, me, carry, args.contract).carrying) ?? null }
        : {}),
      // The tools on my belt (town-p59.6), which I keep while I am out of the town.
      ...(knows(args.contract, TOOLS_CONTRACT) ? { belt: beltTold((me ? carry?.carrierOf(me.id) : tokenDoc) ?? {}) } : {}),
      // My coins (town-3fb.2), those I left with while out of the town.
      ...(knows(args.contract, COINS_CONTRACT) ? { coins: me ? myCoins(me, carry) : coinsAway(loadChapter(world.chapter), withWaiting([tokenDoc], coinsWaiting(world.kept ?? []))[0]) } : {}),
      // And my trade, where there are trades (town-3fb.21).
      ...myTrade(world, me ?? { practice: practiceAway(loadChapter(world.chapter), tokenDoc) }, args.contract),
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
    // Contract 0.4.33 (town-v4u.13): read what is waiting and let go, in the one call that used to be two.
    once: v.optional(v.boolean()),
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
    // And of debts (epic town-g8u), and of what became of what is theirs.
    const takings = knows(args.contract, SAWMILL_CONTRACT);
    if (me && ((!me.knowsDebts && knows(args.contract, DEALS_CONTRACT)) || (!me.knowsTakings && takings))) {
      await sendInput(ctx, worldStatus, 'tellDebts', { playerId: me.id, ...(takings ? { takings } : {}) });
    }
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
    // And a body, whose conditions are its health (town-0jt.1). With an older CLI, which can't tell them of it, they have none: it is kept as it was.
    if (me && !bodyOf(me) && knows(args.contract, HEALTH_CONTRACT)) {
      await sendInput(ctx, worldStatus, 'startHealth', { playerId: me.id, ...(bodyOf(tokenDoc) ? { body: bodyOf(tokenDoc) } : {}) });
    } else if (me && bodyOf(me) && !knows(args.contract, HEALTH_CONTRACT)) {
      await ctx.db.patch(tokenDoc._id, { body: bodyOf(me), health: undefined });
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
      ...(doing ? { wake: { shield: SHIELDS[doing.kind], invites: invitesWake(doing.kind, !!mine?.active) } } : {}),
      ...(args.timedOut ? { timedOut: true } : {}),
      ...(args.pausable ? { pausable: true } : {}),
    });
    // Read and let go at once: as the `done` that used to follow, saying that all of it was shown.
    if (args.once && result.status === 'ok') {
      await listenForEvents(ctx.db, { worldId: world._id, player: tokenDoc._id, listener: args.listener, follow: !!args.follow, after: result.upTo, done: true });
    }
    // Where I am, beside events that tell where something is by its cell (town-zy8.8).
    const you = me && knowsGround(args.contract) ? { you: { where: cellText(me.position) } } : {};
    if (result.status === 'ok' && result.wake && me && doing) {
      const talking = talkingNow(world, me, doing.kind);
      const carry = knows(args.contract, FARMING_CONTRACT) ? await carryState(ctx.db, worldStatus.engineId, world) : undefined;
      return {
        ...result,
        ...you,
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
    return { ...result, ...you, worldId: world._id, inWorld: !!me };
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
    const others = world.players.filter((p) => p.id !== me.id && p.liftedBy === undefined).map((p) => p.position);
    // The two numbers the other way round, as a shape has its rows first: said if that is a cell they can walk to, or one of a place or a thing.
    const swapped = { x: args.y, y: args.x };
    const meant = () =>
      map && knowsGround(args.contract) && args.x !== args.y && !me.inside && swapped.x >= 0 && swapped.x < (map.townWidth ?? width) && swapped.y >= 0 && swapped.y < height &&
      (walkTarget(map, me.position, swapped, others)?.reachable || [...(map.places ?? []), ...(map.things ?? [])].some((p) => p.cells.some(([x, y]) => x === swapped.x && y === swapped.y)))
        ? didYouMean(swapped)
        : undefined;
    if (args.x < 0 || args.y < 0 || args.x >= width || args.y >= height || (!there && !inTown)) {
      const hint = meant();
      throw new ConvexError(`(${args.x}, ${args.y}) is outside the map (${map?.townWidth ?? width}x${height})${hint ? `. ${hint}` : ''}`);
    }
    if (there !== me.inside) {
      // An older CLI knows the stairs as a door.
      const stairs = kindFor(args.contract, STAIRS) === STAIRS ? 'town move stairs, then town stairs' : 'town move door, then town door';
      const [here, building] = [buildingOf(me.inside), buildingOf(there)];
      const cell = `(${args.x}, ${args.y})`;
      throw new ConvexError(
        me.inside && here === building
          ? `${cell} is ${isUpstairs(there) ? 'upstairs' : 'downstairs'}. The stairs lead there: ${stairs}.`
          : isUpstairs(me.inside)
            ? `${cell} is outside ${areaName(map?.areas, here)}. The stairs lead down to its door: ${stairs}.`
            : me.inside
              ? `${cell} is outside this room. The door leads out: town move door, then town door.`
              : `${cell} is ${insideText(map?.areas, there!)}. Its door leads in${isUpstairs(there) ? ', and its stairs up' : ''}: town move door, then town door.`,
      );
    }
    refuseIfFainted(me, 'move', args.contract);
    await refuseMoveInConversation(ctx.db, world, me);
    // A spot that can't be reached is said up front, with the nearest one walked to instead
    // (town-5gf).
    const requested = { x: args.x, y: args.y };
    const spot = map ? walkTarget(map, me.position, requested, others) : null;
    const destination = spot ? { x: spot.x, y: spot.y } : requested;
    refuseIfTooFar(map, me, destination);
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'moveTo', { playerId: me.id, destination, label: `(${destination.x}, ${destination.y})`, ...because });
    const hint = spot && !spot.reachable ? meant() : undefined;
    return { requested, destination, reachable: spot ? spot.reachable : true, ...(hint ? { hint } : {}) };
  },
});

export const stop = mutation({
  args: { token: v.string(), contract: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { worldStatus, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfFainted({ ...me, sleep: undefined }, 'move', args.contract);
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
    refuseIfFainted(me, 'wait', args.contract, 'can');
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
// bush is bare, or the player moves or stops (a `stoppedEating` event says which).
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
    // In a conversation too (town-eno.25), but for the way over to one.
    await refuseIfMeeting(ctx, worldStatus.engineId, world, me, 'eat');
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
      const at = (kind: string) => foodNear(carry.town.world, map?.things ?? [], eater, kind);
      // "berries" are the picked ones where there are some, as "bread" is the one carried; the bush has a name of its own.
      const named = args.food === undefined ? undefined : goodsOrThing(args.food, at(BERRIES) !== undefined && knowsStack(args.contract, BERRIES));
      // "fish" is the raw one everywhere else; here, the one that can be eaten, if there is one.
      const food = named === RAW_FISH && !/raw/i.test(args.food!) && foods.includes(COOKED_FISH) && at(COOKED_FISH) ? COOKED_FISH : named;
      if (food === RAW_FISH && knowsStack(args.contract, RAW_FISH)) throw new ConvexError("Raw fish can't be eaten.");
      if (food !== BERRY_BUSH && !foods.some((kind) => kind === food)) {
        // Every command that works here and now, and no other.
        const works = [...foods.filter(at).map((kind) => `town eat ${kind}`), ...(reach.some(hasFood) ? [at(BERRIES) && foods.includes(BERRIES) ? 'town eat berry bush' : 'town eat berries'] : [])];
        const next = inView.find((t) => foods.includes(t.kind) || hasFood(t) || tableFood(carry.states, t).some((f) => foods.includes(f.kind)));
        const inArms = eater.carrying?.kind;
        const what = food === undefined ? 'Say what to eat' : `You can't eat "${args.food!.trim()}"`;
        throw new ConvexError(
          works.length
            ? `${what}. What works here: ${works.join(', ')}.`
            : `${food !== undefined ? `${what}. ` : inArms === RAW_FISH && knowsStack(args.contract, inArms) ? "Raw fish can't be eaten. " : ''}There's nothing to eat within reach${next ? `. Nearest: ${describeThing(next, args.contract)}.` : ', and none in view.'}`,
        );
      }
      if (food !== BERRY_BUSH) {
        const kind = food!;
        if (eater.eating?.breadLeft !== undefined && (eater.eating.food ?? BREAD) === kind) return { kind, already: true };
        if (!at(kind)) {
          const next = inView.find((t) => t.kind === kind || tableFood(carry.states, t).some((f) => f.kind === kind));
          throw new ConvexError(`You carry no ${some(kind)}, and there's none within reach${next ? `. Nearest: ${describeThing(next, args.contract)}.` : ' or in view.'}`);
        }
        if (me.hunger.value >= 100 && isFilling(kind)) {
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
      if (next) return ` Nearest: ${describeThing(next, args.contract)}.`;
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
        throw new ConvexError(fill.reason === 'none' ? pointing(args.contract, why, next) : fill.reason === 'otherKind' ? `${why} ${dropHint(fill.holding)}` : why);
      }
      await keepWorldAlive(ctx, worldStatus);
      await sendInput(ctx, worldStatus, 'grab', { playerId: me.id, kind: WATER, ...(count === undefined ? {} : { count }), answered: answered(mine, WATER, fill.taken) });
      applyFill(carry.states, mine, fill);
      const barrel = fill.source.barrel;
      // How the barrel looks afterwards; open water never runs out, so it has nothing to say.
      return { kind: WATER, taken: fill.taken, ...toldTo(args.contract, { kind: WATER, count: fill.taken }), holding: shown(fill.holding, args.contract), ...(barrel ? { from: BARREL, state: barrelWord(carry.states, barrel.id) } : {}) };
    }
    const plan = planGrab(stacks, mine, kind, count);
    // Out of what I put it into myself, with none of it on the ground: mine to take, whoever may use the thing by now; and out of a thing of mine, whoever put it in.
    if (!plan.ok && plan.reason === 'none' && kind && knows(args.contract, SAWMILL_CONTRACT)) {
      const back = planTakeBack(map?.things ?? [], carry.states, carry.town.world.putBy, mine, kind, count, (t) => mayEmpty(carry.town.world.placed, t, mine));
      if (back.ok) {
        const { from, taken, left, holding } = back;
        await keepWorldAlive(ctx, worldStatus);
        await sendInput(ctx, worldStatus, 'grab', { playerId: me.id, kind, from: from.id, ...(count === undefined ? {} : { count }), answered: answered(mine, kind, taken) });
        return { kind, taken, ...toldTo(args.contract, { kind, count: taken }), left, from: kindName(args.contract, from.kind), holding: holding ? shown(holding, args.contract) : null, ...nowOnBelt(back, mine) };
      }
      if (back.reason !== 'none') throw new ConvexError(takeBackRefusal(back, (k) => kindName(args.contract, k)));
    }
    // A piece of furniture that is placed (town-eno.24); one that is only taken out for whose it is (town-eno.31), with full arms too.
    const lifted = !plan.ok && kind && isFurniture(kind) ? await grabPlaced(ctx, args.contract, { worldStatus, carry, mine, things: map?.things ?? [] }, kind, plan.reason !== 'none') : undefined;
    if (lifted) return lifted;
    if (!plan.ok) {
      const why = grabRefusal(plan, kind);
      if (plan.reason === 'none') {
        const inView = map ? thingsFrom(world, me, map, () => SOMEONE, undefined, carry) : [];
        throw new ConvexError(pointing(args.contract, why, inView.find((t) => (kind ? t.kind === kind || tableFood(carry.states, t).some((f) => f.kind === kind) : isStackKind(t.kind) && known(t.kind) && t.kind !== WATER))));
      }
      if (plan.reason === 'beltFull' && kind) throw new ConvexError(`${why}${toolsApi.swapHint(mine, kind, { arms: false, near: [], stores: carry.stores, stacks }, args.contract)}`);
      throw new ConvexError(plan.reason === 'otherKind' ? `${why} ${dropHint(plan.holding)}` : why);
    }
    await keepWorldAlive(ctx, worldStatus);
    // The kind they are told, so that the engine can't take another if the stacks change in between.
    await sendInput(ctx, worldStatus, 'grab', { playerId: me.id, kind: plan.stack.kind, ...(count === undefined ? {} : { count }), answered: answered(mine, plan.stack.kind, plan.taken) });
    return { kind: plan.stack.kind, taken: plan.taken, ...toldTo(args.contract, { kind: plan.stack.kind, count: plan.taken }), left: plan.left, holding: plan.holding ? shown(plan.holding, args.contract) : null, ...nowOnBelt(plan, mine) };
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
        throw new ConvexError(next ? `${why} Nearest: ${describeThing(next, args.contract)}.` : `${why} ${noBushWithBerries(plan.reason !== 'none')}`);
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
    // Of all that it may mean, what something is put into: a table is the draughts table too.
    const into = args.kind === undefined ? undefined : kindsOf(args.kind).find((k) => (k in CONTAINERS || k === BUILDING_SITE) && knowsThing(args.contract, k)) ?? null;
    if (into === null) {
      throw new ConvexError(`"${args.kind!.trim()}" is nothing you can put things into.`);
    }
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'put anything down', args.contract);
    const map = await mapAfter(ctx.db, world, carry);
    // Of what they are told of alone, and by the kind they are told it is: into a stove, for one who calls it a fire pit.
    const isMeant = (told: string | undefined) => !!told && (into === undefined || told === into);
    const plan = planPut((map?.things ?? []).filter((t) => isMeant(kindFor(args.contract, t.kind))), carry.states, mine, undefined, count, (container, k) => knowsTaken(args.contract, container, k), carry.town.world.placed, feesDue(carry.town.world, mine.human));
    if (!plan.ok) {
      const why = putRefusal(plan, into, (kind) => knowsStack(args.contract, kind) && (plan.reason !== 'wrongKind' || knowsTaken(args.contract, plan.into, kind)), (kind) => kindName(args.contract, kind), mine);
      switch (plan.reason) {
        case 'none': {
          // The nearest of what was named; else, for water, the nearest barrel (town-ryd.4, criterion 12).
          const sought = into ?? (plan.holding.kind === WATER ? BARREL : undefined);
          const next = sought && map && asTold(args.contract, thingsFrom(world, me, map, () => SOMEONE, undefined, carry)).find((t) => t.kind === sought);
          throw new ConvexError(`${pointing(args.contract, why, next || null, into ? undefined : '.')} ${dropHint(plan.holding)}`);
        }
        case 'wrongKind':
          throw new ConvexError(`${why} ${dropHint(plan.holding)}`);
        case 'which':
          throw new ConvexError(`${why} Say which: ${plan.kinds.map((k) => `town put ${kindName(args.contract, k)}${count === undefined ? '' : ` ${count}`}`).join(', ')}.`);
        default:
          throw new ConvexError(why);
      }
    }
    await keepWorldAlive(ctx, worldStatus);
    // The kind they are told, as in grab.
    await sendInput(ctx, worldStatus, 'put', { playerId: me.id, at: plan.thing.id, into: plan.thing.kind, ...(count === undefined ? {} : { count }), answered: answered(mine, plan.kind, plan.put, kindFor(args.contract, plan.thing.kind)) });
    applyPut(carry.states, mine, plan, carry.town.world.placed);
    return {
      kind: plan.kind,
      put: plan.put,
      ...toldTo(args.contract, { kind: plan.kind, count: plan.put }),
      into: kindName(args.contract, plan.thing.kind),
      ...putInto(plan.thing, carry, args.contract, mine),
      holding: plan.holding ? shown(plan.holding, args.contract) : null,
    };
  },
});

/** What is in a thing once something is put into it, as it is told of in view. */
function putInto(thing: ThingDef, { states, makerOf, town }: CarryState, contract: string | undefined, who: Pick<Actor, 'human' | 'books'>) {
  if (thing.kind === BUILDING_SITE) return siteTold(town.world.placed, thing.id, who);
  if (thing.kind === BARREL) return { state: barrelWord(states, thing.id) };
  const holds = knows(contract, FOODS_CONTRACT) ? { holds: goodsIn(states, thing, contract) } : {};
  if (thing.kind === TABLE) return { ...holds, text: foodText(states, thing) };
  if (isCuring(thing.kind)) return { ...holds, text: curingText(thing.kind, states.get(thing.id)?.holds ?? [], states.get(thing.id)?.curing) };
  if (thing.kind === OVEN) return { state: ovenWord(states, thing.id, !!makerOf(thing.id), contract), ...(knows(contract, FIRE_CONTRACT) ? fireShown(states, thing) : {}), ...holds };
  if (!burnsLogs(thing.kind)) return holds;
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
    if (!me) throw notInTown(tokenDoc, world);
    refuseIfNoStore(args.contract);
    refuseIfFainted(me, 'look into your store', args.contract);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'look into your store', args.contract);
    const map = await mapAfter(ctx.db, world, carry);
    const [near] = storesInReach(map?.things ?? [], carry.town.world.placed, mine);
    if (!near) refuseNoStoreInReach(args.contract, world, me, map, carry);
    await carry.readStores([near]);
    // The ways to hang a tool there on my belt (town-p59.25), to a CLI that has them.
    const hangs = (kind: string) => (isTool(kind) && knows(args.contract, SWAP_CONTRACT) ? waysToEquip(mine, kind, { arms: false, near: [near], stores: carry.stores, stacks: [] }) : []);
    const items = storeView(carry.stores, near, mine.human, args.contract, carry.town.world).filter((i) => knowsStack(args.contract, i.kind));
    return {
      kind: kindName(args.contract, storeKind(near)),
      ...notTheirOwn(carry, near, args.contract),
      items: items.map((i) => { const actions = i.count ? hangs(i.kind) : []; return actions.length ? { ...i, actions } : i; }),
    };
  },
});

/** `called`: what to call a store in reach that is not their own, to a CLI that knows of houses. */
function notTheirOwn({ town }: CarryState, store: string, contract: string | undefined): { called?: string } {
  const called = knows(contract, HOMES_CONTRACT) ? storeCalled(town.world.placed, store) : undefined;
  return called ? { called } : {};
}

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
    const near = storesInReach(map?.things ?? [], carry.town.world.placed, mine);
    await carry.readStores(near.flatMap((s) => withHouse(carry.town.world.placed, s)));
    const plan = planDeposit(near, carry.stores, mine, count, carry.town.world);
    if (!plan.ok) {
      if (plan.reason === 'noStore') refuseNoStoreInReach(args.contract, world, me, map, carry);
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
      into: kindName(args.contract, storeKind(plan.store)),
      ...notTheirOwn(carry, plan.store, args.contract),
      store: storedView(carry.stores, plan.store, mine.human, plan.kind, args.contract, carry.town.world),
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
    const near = storesInReach(map?.things ?? [], carry.town.world.placed, mine);
    await carry.readStores(near);
    const plan = planWithdraw(near, carry.stores, mine, kind, count);
    if (!plan.ok) {
      if (plan.reason === 'noStore') refuseNoStoreInReach(args.contract, world, me, map, carry);
      const hint = plan.reason === 'beltFull' ? toolsApi.swapHint(mine, kind, { arms: false, near, stores: carry.stores, stacks: [] }, args.contract) : '';
      throw new ConvexError(`${withdrawRefusal(plan, kind, 'store' in plan ? storeCalled(carry.town.world.placed, plan.store) : undefined)}${hint}`);
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'withdraw', { playerId: me.id, store: plan.store, kind, ...(count === undefined ? {} : { count }), answered: answered(mine, kind, plan.taken) });
    const onBelt = nowOnBelt(plan, mine);
    applyWithdraw(carry.stores, mine, plan);
    return {
      kind,
      withdrawn: plan.taken,
      ...toldTo(args.contract, { kind, count: plan.taken }),
      from: kindName(args.contract, storeKind(plan.store)),
      ...notTheirOwn(carry, plan.store, args.contract),
      store: storedView(carry.stores, plan.store, mine.human, kind, args.contract, carry.town.world),
      holding: plan.holding ? shown(plan.holding, args.contract) : null,
      ...onBelt,
    };
  },
});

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
    const carry = await carryState(ctx.db, worldStatus.engineId, world, true);
    const mine = meAfter(carry, me, 'sell anything', args.contract);
    // What somebody has ordered at a counter in reach comes first (town-beo.21).
    const brought = await tradeApi.bringOrdered(ctx, { worldStatus, carry, mine, contract: args.contract }, count);
    if (brought) return brought;
    const map = await mapAfter(ctx.db, world, carry);
    const plan = planSell(map?.things ?? [], carry.bought, mine, count);
    if (!plan.ok) {
      const why = sellRefusal(plan);
      if (plan.reason === 'none') {
        const seen = map ? thingsFrom(world, me, map, () => SOMEONE, undefined, carry) : [];
        // Whoever asks for what they carry comes before a buyer of other goods.
        const wants = knows(args.contract, SAWMILL_CONTRACT) ? tradeApi.askedForAt(carry, mine) : () => false;
        const next = seen.find((t) => wants(t) || (isBuyer(t.kind) && !!mine.carrying && mine.carrying.kind in BUYERS[t.kind].buys)) ?? seen.find((t) => isBuyer(t.kind));
        const side = next && isAtWrongSide(me.position, next) ? ' It buys only from in front, on its south side.' : '';
        throw new ConvexError(`${pointing(args.contract, why, next, ', and nothing in view.')}${side}`);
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

// Trades (town-3fb.5) and jobs (town-g8u.22): api/offers.ts.
export const trade = mutation(tradeDef);
export const hire = mutation(hireDef);
export const job = mutation(jobDef);
// Changing what two have agreed on, a job or a debt (town-g8u.24): api/terms.ts.
export const change = mutation(changeDef);
export const answerChange = mutation(answerChangeDef);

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
    const job = carry.town.world.jobs.find((j) => j.number === number && j.hirer.character === mine.human);
    if (!debt && job?.state === 'taken') throw new ConvexError(`Nothing is owed on job ${number} until you accept the work.`);
    if (!debt && job) throw new ConvexError(`Nothing is owed on job ${number}.`);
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

// Pour the tea I carry for those I talk with, and give the gift I carry to someone within reach (town-3fb.20).
export const pour = mutation(treatsApi.pour);
export const give = mutation(treatsApi.give);

// Someone who has collapsed is picked up, and put down (api/lifting.ts).
export const lift = mutation(liftingApi.lift);
export const layDown = mutation(liftingApi.layDown);
// And fed.
export const feed = mutation(liftingApi.feed);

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
  if (!carry || !mine || !other?.human || !knows(contract, DEALS_CONTRACT) || helpless(mine) || helpless(other) || !handsReach(mine, other)) return { actions: [] };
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
    // What waits for me at a counter in reach comes first (town-beo.21).
    const fetched = await tradeApi.collectWaiting(ctx, { worldStatus, carry, mine, contract: args.contract }, kind, count);
    if (fetched) return fetched;
    const { kept } = carry.town.world;
    const plan = planCollect(carry.town.things, kept, mine, kind, count);
    if (!plan.ok) {
      // At a counter it is that they mean.
      if (plan.reason === 'noBoard' && knows(args.contract, SAWMILL_CONTRACT) && countersInReach(carry.town.things, mine).length) {
        throw new ConvexError(`${fetchRefusal({ ok: false, reason: 'nothing' })}${keptItems(kept, mine.human).length ? ` ${KEPT_SOMEWHERE}` : ''}`);
      }
      const why = collectRefusal(plan, kind);
      if (plan.reason !== 'noBoard') throw new ConvexError(why);
      const map = await mapAfter(ctx.db, world, carry);
      throw new ConvexError(pointing(args.contract, why, map && thingsFrom(world, me, map, () => SOMEONE, undefined, carry).find((t) => t.kind === BOARD)));
    }
    await keepWorldAlive(ctx, worldStatus);
    if (!knowsStack(args.contract, plan.kind)) throw new ConvexError(`${keptText(keptItems(kept, mine.human))} Collecting it needs a newer town CLI. Update the town CLI.`);
    const { text: onBelt, ...belt } = nowOnBelt(plan, mine);
    await sendInput(ctx, worldStatus, 'collect', { playerId: me.id, ...(kind ? { kind } : {}), ...(count === undefined ? {} : { count }), answered: answered(mine, plan.kind, plan.taken) });
    applyCollect(kept, mine, plan);
    const items = keptItems(kept, mine.human);
    return {
      did: 'collected' as const,
      kind: plan.kind,
      count: plan.taken,
      ...toldTo(args.contract, { kind: plan.kind, count: plan.taken }),
      left: plan.left,
      holding: plan.holding ? shown(plan.holding, args.contract) : null,
      ...belt,
      text: `You collected ${told({ kind: plan.kind, count: plan.taken })}.${onBelt ? ` ${onBelt}` : ''}${items.length ? ` ${keptText(items)}` : ''}`,
    };
  },
});

// Read what can be read within reach (town-3fb.6): the board, for now; the nearest. It names nothing,
// takes no time and changes nothing in the town. What it says comes in sections, the coins first.
// A mutation to keep that it was read, for the town's own log (town-3fb.10), and what of it is no longer new to them (town-7wv).
export const read = mutation({
  // `book`: at a bookshelf, the one to read (contract ECONOMY_CONTRACT).
  args: { token: v.string(), contract: v.optional(v.string()), book: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token, args.contract);
    const { world, worldStatus } = await loadDefaultWorld(ctx.db);
    assertNotPaused(worldStatus);
    const me = findMe(world, tokenDoc);
    if (!me) throw notInTown(tokenDoc, world);
    if (!knows(args.contract, COINS_CONTRACT)) {
      throw new ConvexError('Reading needs a newer town CLI. Update the town CLI.');
    }
    refuseIfFainted(me, 'read anything', args.contract);
    const map = await loadMap(ctx.db, world);
    // The map of the town is asked for as a book is, or read as the board is (town-b4k.13).
    const theMap = args.book !== undefined && kindOf(args.book) === TOWN_MAP && knowsThing(args.contract, TOWN_MAP);
    if (args.book !== undefined && !theMap) return readBook(ctx, args.contract, world, worldStatus, me, map, args.book);
    const wanted = (kind: string) => (theMap ? kind === TOWN_MAP : (isReadable(kind) || kind === TOWN_MAP) && knowsThing(args.contract, kind));
    // At a bookshelf one says what to read; so with a board in reach too, that is meant.
    const inReach = thingsInReach(map?.things ?? [], me, wanted);
    const near = inReach.find((t) => t.kind !== BOOKSHELF);
    if (!near) {
      if (inReach.length) throw new ConvexError(whichBook(meAfter(await carryState(ctx.db, worldStatus.engineId, world), me, 'read anything', args.contract), knowsBook(args.contract)));
      const next = map && thingsFrom(world, me, map, () => SOMEONE).find((t) => wanted(t.kind));
      throw new ConvexError(`There's ${theMap ? 'no map of the town' : 'nothing to read'} within reach${next ? `. Nearest: ${describeThing(next, args.contract)}.` : `, and ${theMap ? 'none' : 'nothing'} in view.`}`);
    }
    if (near.kind === TOWN_MAP) return { kind: near.kind, sections: townMapSections(map!) };
    await logNow(ctx.db, world, { kind: 'boardRead', playerId: me.id, character: tokenDoc._id, thing: near.kind });
    const counters = await countersNow(ctx.db, world);
    await noteBoardRead(ctx.db, world, tokenDoc._id, counters);
    const sections: Array<Section | KeptSection> = boardSections({ ...(await boardNow(ctx.db, world, tokenDoc._id)), beds: bedsOnBoard(unpack(await loadPlaced(ctx.db, world)), world.clock, (bed) => world.players.some((p) => bedOf(p) === bed)), counters, plans: await plansNow(ctx.db, world._id, tokenDoc._id) }, args.contract);
    if (knows(args.contract, DEALS_CONTRACT)) {
      // What the town keeps for me, told to me alone (town-g8u.3).
      const items = keptItems((await carryState(ctx.db, worldStatus.engineId, world)).town.world.kept, me.human);
      if (items.length) sections.push({ kind: 'kept', text: keptText(items), lines: [], items: items.map((i) => shown(i, args.contract)) });
    }
    return { kind: near.kind, sections };
  },
});

export const notice = mutation(noticeDef);

// Put what I carry, or `count` of it, on the tile I stand on (town-ryd.1), added to a stack of the
// same kind there; what doesn't fit stays in my arms. Like grab, it takes no time. Water can't lie
// on the ground: all of it is tipped out, and gone (`spilled`, town-ryd.4). `tool`: that one, off my belt, whatever
// my arms hold; or out of them, with none of it on the belt (town-p59.6).
export const drop = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), count: v.optional(v.number()), tool: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfNoCarrying(args.contract);
    refuseIfFainted(me, 'drop anything', args.contract);
    const count = countOf(args.count);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const after = meAfter(carry, me, 'drop anything', args.contract);
    const kind = args.tool === undefined ? undefined : stackKindOf(args.tool);
    if (kind === null) throw new ConvexError(`"${args.tool!.trim()}" is nothing you can put down.`);
    // Goods are only ever in the arms, so naming them says no more than `drop` does.
    if (kind && !isTool(kind) && after.carrying?.kind !== kind) throw new ConvexError(carryingNo(kind));
    const tool = kind && isTool(kind) ? kind : undefined;
    const plan = planDrop(carry.stacks, after, count, tool);
    if (!plan.ok) throw new ConvexError(dropRefusal(plan, after));
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'drop', { playerId: me.id, ...(count === undefined ? {} : { count }), ...(tool ? { tool } : {}), answered: answered(after, plan.onTile.kind, plan.put) });
    const dropped = { kind: plan.onTile.kind, put: plan.put, ...toldTo(args.contract, { kind: plan.onTile.kind, count: plan.put }) };
    if (plan.spilled) {
      return { ...dropped, onTile: 0, holding: null, spilled: true, text: `You tipped out ${told({ kind: plan.onTile.kind, count: plan.put })}: it is gone.` };
    }
    return { ...dropped, onTile: plan.onTile.count, holding: plan.holding ? shown(plan.holding, args.contract) : null, ...(plan.belt ? { belt: beltTold(plan), text: `The ${plan.onTile.kind} is off your belt, and on the ground.` } : {}), ...(after.seat ? { beside: true } : {}) };
  },
});

/** The other fields in reach that the work I begin could have been on, and how to choose, told to a CLI that knows of owners (town-8lk.11); nothing with none. */
function otherFieldsTold(verb: Parameters<typeof otherFieldsText>[0], plan: Parameters<typeof otherFieldsText>[1], me: { human?: string }, contract: string | undefined): { otherFieldsText?: string } {
  const text = knows(contract, FIELDS_CONTRACT) ? otherFieldsText(verb, plan, me) : undefined;
  return text ? { otherFieldsText: text } : {};
}

// Till plain grass into soil of mine (town-ryd.2, town-8lk.10): `count` cells, one after another, the nearest first to
// where I stand; or, with a `direction`, the one next to me in it. Its end is told (`tilled`), with how many; moving,
// stopping or talking ends it, and the cells done are kept. Refused, with the reason. An older CLI's `till` without a
// direction is the cell I stand on. `box`: all that can be tilled of a box of cells, as typed (town-zy8.5); the reply says which
// cells that is, and what is passed over and why. `count` in the reply is how many can be tilled here now, and `asked` how many I asked for if that is more.
export const till = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), direction: v.optional(v.string()), count: v.optional(v.number()), box: v.optional(v.string()), because: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const because = reasonOf(args.because);
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfCantFarm(world, me, 'till', args.contract);
    const byCells = knowsGround(args.contract);
    const { box } = args;
    if (box !== undefined && !byCells) throw new ConvexError('Tilling a box of cells needs a newer town CLI. Update the town CLI.');
    if (box !== undefined && (args.direction !== undefined || args.count !== undefined)) throw new ConvexError('Say a box of cells to till, how many, or the direction of one: only one of these.');
    const direction = args.direction === undefined ? undefined : directionOf(args.direction);
    if (args.direction !== undefined && !direction) {
      throw new ConvexError(`"${args.direction.trim()}" is no direction. Directions: ${DIRECTIONS.join(', ')}; none for the cell you stand on.`);
    }
    if (direction && args.count !== undefined) throw new ConvexError('Say how many cells to till, or the direction of one, not both.');
    const several = !direction && knows(args.contract, FIELDS_CONTRACT);
    const count = several && box === undefined ? countOf(args.count) ?? 1 : undefined;
    const carry = await carryState(ctx.db, worldStatus.engineId, world, true);
    const mine = meAfter(carry, me, 'till', args.contract);
    const chosen = several ? undefined : tileAt(me.position, direction);
    const { town } = carry;
    const runTold = (run: Run | undefined): { count?: number; asked?: number } => {
      if (!run) return {};
      const cells = cellsOfRun(town, me.id, run);
      return { count: cells, ...(cells < run.count ? { asked: run.count } : {}) };
    };
    if (mine.tilling) {
      const { x, y, run } = mine.tilling;
      const same = chosen ? chosen.x === x && chosen.y === y : box !== undefined ? !!run?.box && !!town.map && run.box.asked === boxAsked(town.map, box) : run && !run.box;
      const told = byCells ? { ...(run?.box ? { where: whereText(cellsOfBox(run.box).left) } : {}), text: alreadyTillingText({ x, y, run }) } : {};
      if (same) return { x, y, direction: direction ?? null, ...runTold(run), ...told, already: true };
      throw new ConvexError("You're still tilling another cell. You're told when it's done; town stop ends it.");
    }
    const begun = { playerId: me.id, ...(chosen ?? (box === undefined ? { count } : { box })), ...because, ...spiritsOf(mine, carry.town.world.chapterNow), answered: { character: mine.human! } };
    const plan = withHands(farmingCommands.till.plan(town, begun));
    if (!plan.ok) {
      const where = direction ? `the cell to the ${direction}` : 'the cell you stand on';
      if (plan.reason === 'armsFull') throw new ConvexError(`${tillRefusal(plan, town.nameOf)} ${dropHint(plan.holding)}`);
      const felled = !!chosen && felledAt(town, carry.states, chosen.x, chosen.y);
      throw new ConvexError(tillRefusal(asKnown(plan, args.contract, felled), town.nameOf, where));
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'till', begun);
    const { x, y, run, passed } = plan;
    const of = runTold(run);
    // Which cells it will be: of a run by count, that is known only as each is done, and told at its end (`tilled`).
    const where = run?.box ? cellsOfBox(run.box).left : run ? undefined : [[x, y]];
    const told = byCells ? { ...(where ? { where: whereText(where) } : {}), ...(passed ? { passed } : {}), text: tillingText({ ...plan, ...(of.count ? { run: { ...run!, count: of.count } } : {}), asked: of.asked }) } : {};
    return { x, y, direction: direction ?? null, ...of, ...told, already: false, ...speedTold(begun, args.contract) };
  },
});

/** Why a tile can't be tilled, as a CLI is told it that may not know what stands there: a felled tree is a stump. */
function asKnown<Plan extends { reason: string; kind?: string }>(plan: Plan, contract: string | undefined, felled: boolean): Plan | { ok: false; reason: 'notGrass'; classId: null } {
  if (plan.reason !== 'thing') return plan;
  const kind = plan.kind === TREE && felled ? STUMP : plan.kind!;
  return knowsThing(contract, kind) ? { ...plan, kind } : { ok: false, reason: 'notGrass', classId: null };
}

const felledAt = (map: Pick<SerializedWorldMap, 'things'>, states: Map<string, ThingState>, x: number, y: number) =>
  (map.things ?? []).some((t) => isFelled(states, t.id) && t.cells.some(([cx, cy]) => cx === x && cy === y));

/** Whose field is worked, in words, if it is another's who lets me (town-g8u.20). */
const anothers = (field: Field, me: WorldPlayer) => (isOwn(field, me) ? {} : { field: fieldName(field, me) });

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
    if (workOf(mine) === 'planting') return { crop: mine.farming!.crop!, tiles: bare(fieldOfWork(carry.soil, mine, mine.farming!, mayWork(carry.town.world, mine))), already: true };
    const begun = { playerId: me.id, crop, ...because, ...spiritsOf(mine, carry.town.world.chapterNow), answered: { character: mine.human! } };
    const plan = withHands(farmingCommands.plant.plan(carry.town, begun));
    if (!plan.ok) {
      const why = plantRefusal(plan, crop);
      if (plan.reason === 'armsFull') throw new ConvexError(`${why} ${dropHint(plan.holding)}`);
      if (plan.reason !== 'none') throw new ConvexError(why);
      throw new ConvexError(`${why.slice(0, -1)}${await nearestSoil(args.contract, ctx.db, world, me, carry, 'bare soil')}`);
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'plant', begun);
    return { crop, tiles: bare(plan.field), ...anothers(plan.field, me), already: false, ...otherFieldsTold('plant', plan, me, args.contract), ...speedTold(begun, args.contract) };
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
    if (workOf(mine) === 'harvesting') return { ...reaping(mine.farming!.crop!, fieldOfWork(carry.soil, mine, mine.farming!, mayWork(carry.town.world, mine))), already: true };
    const begun = { playerId: me.id, ...because, ...spiritsOf(mine, carry.town.world.chapterNow), answered: { character: mine.human! } };
    const plan = withHands(farmingCommands.harvest.plan(carry.town, begun));
    if (!plan.ok) {
      const why = harvestRefusal(plan);
      if (plan.reason === 'otherKind' || plan.reason === 'noRoom') throw new ConvexError(`${why} ${dropHint(plan.holding)}`);
      if (plan.reason !== 'none') throw new ConvexError(why);
      throw new ConvexError(`${why.slice(0, -1)}${await nearestSoil(args.contract, ctx.db, world, me, carry, 'ripe crop')}`);
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'harvest', begun);
    return { ...reaping(plan.crop, plan.field), ...anothers(plan.field, me), already: false, ...otherFieldsTold('harvest', plan, me, args.contract), ...speedTold(begun, args.contract) };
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
    const begun = { playerId: me.id, ...because, ...spiritsOf(mine, carry.town.world.chapterNow), answered: { character: mine.human! } };
    const plan = withHands(farmingCommands.water.plan(carry.town, begun));
    if (!plan.ok) {
      const why = waterRefusal(plan, me);
      if (plan.reason === 'noField') throw new ConvexError(`${why.slice(0, -1)}${await nearestSoil(args.contract, ctx.db, world, me, carry)}`);
      throw new ConvexError(plan.reason === 'noWater' && plan.holding ? `${why} ${dropHint(plan.holding)}` : why);
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'water', begun);
    return { ...told(plan.field), already: false, ...otherFieldsTold('water', plan, me, args.contract), ...speedTold(begun, args.contract) };
  },
});

// Mill all the wheat I carry into as much flour, at a millstone within reach (town-ryd.5, town-r1r.3). It takes a
// short time, and its end is told (`milled`); moving or stopping ends it with nothing
// milled. Refused, with the reason; with no millstone within reach, pointing to the nearest in view.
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
    const plan = planMill(map?.things ?? [], mine, feesDue(carry.town.world, mine.human), carry.town.world.things);
    if (!plan.ok) return refuseWork(args.contract, ctx.db, world, me, carry, plan, { refusal: (refused) => millRefusal(refused, args.contract), at: MILLS });
    await keepWorldAlive(ctx, worldStatus);
    const how = spiritsOf(mine, carry.town.world.chapterNow);
    await sendInput(ctx, worldStatus, 'mill', { playerId: me.id, at: plan.thing.id, ...because, ...how, answered: { character: mine.human! } });
    return { ...toMill(plan.count), already: false, ...speedTold(how, args.contract) };
  },
});

// Bake bread, or another food, at an oven within reach (town-ryd.6, town-eno.9), one after another into my arms: `count` of
// them, or until what it is made of runs out, the fire goes out (town-8lk.6) or I can carry no more; its end is told (`baked`),
// with how many and why it stopped. Refused, with the reason, as mill is. `food`: what is made; not needed when only one could be.
// `count` in the reply is how many were asked for, null for as many as can be.
export const bake = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), food: v.optional(v.string()), count: v.optional(v.number()), because: v.optional(v.string()) },
  handler: (ctx, args) => makeFood(ctx, 'bake', args),
});

// Cook at a lit fire pit within reach (town-8lk.4, aiTown/recipes.ts), one after another into my arms: all the raw fish I
// carry, or a food made of what is in the pit (town-eno.9), as bake does. Its end is told (`cooked`), with how many, why, and
// where the raw fish is that was not. Refused, with the reason, as bake is. `raw`: the raw fish on the fire, all of it whatever `count`.
export const cook = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), food: v.optional(v.string()), count: v.optional(v.number()), because: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (!knows(args.contract, FIRE_CONTRACT)) throw new ConvexError('Cooking needs a newer town CLI. Update the town CLI.');
    return makeFood(ctx, 'cook', args);
  },
});

const MAKING = { bake: 'baking', cook: 'cooking' } as const satisfies Record<string, Making['doing']>;
/** Begins to make a food by a recipe. An older CLI names none, and means bread, or cooked fish. */
async function makeFood(ctx: MutationCtx, verb: keyof typeof MAKING, args: { token: string; contract?: string; food?: string; count?: number; because?: string }) {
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
  if (newer && args.food !== undefined && !named) throw new ConvexError(`You can't ${verb} "${args.food.trim()}". What can be: ${foods.map((makes) => askedAs(makes)).join(', ')}.`);
  const now = mine.crafting?.doing === doing ? mine.crafting : undefined;
  // An older CLI is told `count` alone, which of fish is how many are on the fire.
  const begun = (makes: string, asked: number | undefined, raw: Omit<Carrying, 'kind'> | undefined) =>
    newer
      ? { food: makes, count: asked ?? null, ...(asked === undefined ? {} : toldTo(args.contract, { kind: makes, count: asked })), ...(raw ? { raw: shown({ kind: outOfArms(RECIPES[makes])[0], ...raw }, args.contract) } : {}) }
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
    // With nothing named there is no one food to speak of, and the fire is not told what it lacks for one.
    if (newer && !named && verb === 'cook' && (plan.reason === 'notCarried' || plan.reason === 'lacks')) {
      throw new ConvexError(nothingToCook(kindName(args.contract, ('at' in plan && plan.at) || at!), { contract: args.contract, reader: mine }));
    }
    const refusal = (refused: MakePlan & { ok: false }, nameOf: (playerId: string) => string) =>
      (verb === 'bake' ? bakeRefusal : cookRefusal)(refused, nameOf, { food, contract: args.contract, reader: mine });
    return refuseWork(args.contract, ctx.db, world, me, carry, plan, { refusal, at });
  }
  await keepWorldAlive(ctx, worldStatus);
  const how = spiritsOf(mine, carry.town.world.chapterNow);
  // Raw fish goes on the fire all together, so there is no count of it.
  const asked = plan.raw ? undefined : count;
  await sendInput(ctx, worldStatus, verb, { playerId: me.id, at: plan.thing!.id, ...(newer ? { food } : {}), ...(asked === undefined ? {} : { count: asked }), ...because, ...how, answered: { character: mine.human! } });
  return { ...begun(food, asked, plan.raw), already: false, ...speedTold(how, args.contract) };
}

// The commands for tools (epic town-p59) are in convex/api/tools.ts.
export const equip = mutation(toolsApi.equip);
export const unequip = mutation(toolsApi.unequip);
// At a workbench, or an anvil; and the rest of what is done with ore, metal and a knife (api/metal.ts).
export const make = mutation(metalApi.make);
// Set the piece of furniture I carry in its place in my house (town-eno.24).
export const place = mutation(placeDef);
export const smelt = mutation(metalApi.smelt);
export const mine = mutation(metalApi.mine);
export const gut = mutation(metalApi.gut);

// A book I have bought, next to a bookshelf (town-0jt.2): as often as I like, and it takes no time.
async function readBook(ctx: MutationCtx, contract: string | undefined, world: WorldDoc, worldStatus: Doc<'worldStatus'>, me: WorldPlayer, map: SerializedWorldMap | null, name: string) {
  if (!knows(contract, ECONOMY_CONTRACT)) throw new ConvexError('Reading a book needs a newer town CLI. Update the town CLI.');
  const carry = await carryState(ctx.db, worldStatus.engineId, world);
  const mine = meAfter(carry, me, 'read anything', contract);
  const plan = planRead(map?.things ?? [], mine, name, knowsBook(contract));
  if (!plan.ok) throw new ConvexError(shelfRefusal(contract, plan, world, me, map, carry));
  const { book, title } = plan;
  await logNow(ctx.db, world, { kind: 'bookRead', playerId: me.id, character: mine.human!, book });
  return { kind: BOOKSHELF, book, title, sections: writeBook(book, { contract, map, evenPaced: !moodSpeedsWork(carry.town.world.chapterNow), winter: !!world.winter, nutrition: hasNutrition(carry.town.world.chapterNow) }) };
}

const shelfRefusal = (contract: string | undefined, plan: Parameters<typeof bookRefusal>[0], world: WorldDoc, me: WorldPlayer, map: SerializedWorldMap | null, carry: CarryState) =>
  plan.reason === 'noShelf' ? pointing(contract, bookRefusal(plan), map && thingsFrom(world, me, map, () => SOMEONE, undefined, carry).find((t) => t.kind === BOOKSHELF)) : bookRefusal(plan, knowsBook(contract));

// Buy a book next to a bookshelf (town-0jt.2): the coins go to the town, and it is mine to read there from then on. Or, by a CLI
// that is told of counters, `what`: a book by its name, and else goods, `count` of them or one, that somebody sells at a counter
// within reach (town-beo.21). `price`: what I was told it costs, or one of the goods: refused if it is more by now. Like grab, it takes no time.
export const buy = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), book: v.optional(v.string()), what: v.optional(v.string()), count: v.optional(v.number()), price: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    const name = args.book ?? args.what ?? '';
    if (!knows(args.contract, ECONOMY_CONTRACT)) throw new ConvexError('Buying a book needs a newer town CLI. Update the town CLI.');
    refuseIfFainted(me, 'buy anything', args.contract);
    const carry = await carryState(ctx.db, worldStatus.engineId, world, true);
    const mine = meAfter(carry, me, 'buy anything', args.contract);
    const map = await mapAfter(ctx.db, world, carry);
    const goods = args.what === undefined || bookNamed(name, knowsBook(args.contract)) || !knows(args.contract, SAWMILL_CONTRACT) ? undefined : stackKindOf(name);
    if (goods && (isTreat(goods) || isStaple(goods)) && knowsStack(args.contract, goods)) {
      const bought = await treatsApi.buyTreat(ctx, { worldStatus, carry, mine, contract: args.contract }, { kind: goods, count: countOf(args.count), price: args.price });
      if (bought) return bought;
    }
    if (goods && knowsStack(args.contract, goods)) {
      return tradeApi.buyGoods(ctx, { worldStatus, carry, mine, contract: args.contract }, { kind: goods, count: countOf(args.count), price: args.price }, (why) => {
        throw new ConvexError(pointing(args.contract, why, map && thingsFrom(world, me, map, () => SOMEONE, undefined, carry, undefined, args.contract).find((t) => t.kind === COUNTER)));
      });
    }
    const plan = planBuy(map?.things ?? [], mine, name, knowsBook(args.contract), args.price);
    if (!plan.ok) throw new ConvexError(shelfRefusal(args.contract, plan, world, me, map, carry));
    const { book, title, price } = plan;
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'buy', { playerId: me.id, book, price, answered: { character: mine.human! } });
    applyBuy(mine, plan);
    return { did: 'bought' as const, book, title, paid: price, coins: mine.coins ?? 0, text: boughtBookText(plan) };
  },
});

// Pay what a thing within reach costs for the rest of the town day (town-0jt.3): what the town asks for the windmill or the
// oven, or what its owner asks for one of theirs (town-r1r.4). `kind`: which, where there are several within reach. Each pays for themselves, and until morning it is not asked for again.
// `price`: what I was told it costs: refused if it is more by now. Like grab, it takes no time.
export const rent = mutation({
  args: { token: v.string(), contract: v.optional(v.string()), kind: v.optional(v.string()), price: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!knows(args.contract, ECONOMY_CONTRACT)) throw new ConvexError('Renting needs a newer town CLI. Update the town CLI.');
    refuseIfFainted(me, 'rent anything', args.contract);
    const wanted = args.kind === undefined ? undefined : kindOf(args.kind);
    if (wanted !== undefined && !(wanted !== null && isRented(wanted) && knowsThing(args.contract, wanted))) throw new ConvexError(`"${args.kind!.trim()}" is nothing that is rented.`);
    const carry = await carryState(ctx.db, worldStatus.engineId, world);
    const mine = meAfter(carry, me, 'rent anything', args.contract);
    const map = await mapAfter(ctx.db, world, carry);
    // By the kind they are told it is: a lean-to is a bed to an older CLI.
    const isWanted = ({ kind }: { kind: string }) => wanted === undefined || kindFor(args.contract, kind) === wanted;
    const on = [(map?.things ?? []).filter(isWanted), lettingTo(carry.town.world, mine.human), mine, (id: string) => world.players.some((p) => bedOf(carry.carrierOf(p.id) ?? {}) === id)] as const;
    // A CLI from before homes can't say which, and pays for the nearest.
    const kinds = knows(args.contract, HOMES_CONTRACT) ? kindsToRent(...on) : [];
    if (kinds.length > 1) throw new ConvexError(`More than one thing to rent is within reach. Say which: ${kinds.map((k) => `town rent ${kindName(args.contract, k)}`).join(', ')}.`);
    const plan = planRent(...on, args.price);
    if (!plan.ok) {
      const why = inWordsOf(args.contract, rentRefusal(plan, wanted));
      if (plan.reason !== 'none') throw new ConvexError(why);
      throw new ConvexError(pointing(args.contract, why, map && thingsFrom(world, me, map, () => SOMEONE, undefined, carry).find((t) => isWanted(t) && (isByNight(t.kind) ? t.rent : isRented(t.kind))), ', and nothing in view.'));
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'rent', { playerId: me.id, thing: plan.thing, price: plan.price, answered: { character: mine.human! } });
    applyRent(carry.town, mine, plan);
    return { did: 'rented' as const, kind: kindName(args.contract, plan.kind), paid: plan.price, coins: mine.coins ?? 0, text: inWordsOf(args.contract, rentedText(plan)) };
  },
});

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
      if (!plan.ok) return refuseWork(args.contract, ctx.db, world, me, carry, plan as Exclude<Plan, { ok: true }>, work);
      await keepWorldAlive(ctx, worldStatus);
      const how = spiritsOf(mine, carry.town.world.chapterNow);
      await sendInput(ctx, worldStatus, name, { playerId: me.id, seed: seedOf(Math.random()), ...because, ...how, answered: { character: mine.human! } });
      return { already: false, ...speedTold(how, args.contract) };
    },
  });
}

// Fish at the fishing spot I stand on (town-8lk.1, aiTown/fishing.ts), one after another into my arms, until I
// walk, stop or fall asleep, or carry all the raw fish I can. Each fish is told (`caught`), and so is the end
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
// much wood lies where the tree stood; walking, stopping or falling asleep before that leaves the tree
// as it was. Refused, with the reason, as fish is. How much wood it is is chance, of the number drawn here.
export const chop = seededWork<ChopPlan | TooWeak>('chop', {
  since: WOOD_CONTRACT,
  tooOld: 'Cutting trees needs a newer town CLI. Update the town CLI.',
  plan: ({ map, mine, carry }) => tooWeakFor(mine) ?? planChop(map?.things ?? [], carry.states, mine, carry.chopperOf),
  refusal: chopRefusal,
  at: TREE,
});

// Place and raise what players build, and give up a building site (epics town-p59, town-beo; api/building.ts).
export const build = mutation(buildDef);
export const takeDown = mutation(takeDownDef);
// Repair what stands (epics town-b4k, town-beo; api/upkeep.ts).
export const repair = mutation(repairDef);
// Let others work my fields, or no longer (town-g8u.20; api/permissions.ts).
export const allow = mutation(allowDef);
export const disallow = mutation(disallowDef);
export const price = mutation(tradeApi.price);
export const saw = mutation(tradeApi.saw);
export const stock = mutation(tradeApi.stock);
export const want = mutation(tradeApi.want);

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
      return { on: spotFor(me.sleep.on, args.contract), where: SLEEP_SPOTS[me.sleep.on].told, already: true, ...fading };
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
    // In the free bed within reach (town-4rn.4), else on the ground; which the engine is told, as it decides the same way.
    // It has the walk they are on go on until now, so that is where they are, not where its last step saved them.
    const carry = await carryState(ctx.db, worldStatus.engineId, world, true);
    const { bed } = bedFor(carry.town, { ...me, position: positionAt(me, Date.now()) });
    const on = spotIn(bed);
    if (!maySleep(me.energy, on, me.body)) {
      throw new ConvexError("You're not tired.");
    }
    await keepWorldAlive(ctx, worldStatus);
    // Before the sleep is sent: from then on my arms count as empty (carryState).
    const dropping = await willDrop(ctx, worldStatus, world, me, args.contract);
    await sendInput(ctx, worldStatus, 'sleep', { playerId: me.id, ...(bed ? { at: bed.id } : {}), ...because });
    return { on: spotFor(on, args.contract), where: SLEEP_SPOTS[on].told, already: false, ...dropping, ...fading };
  },
});

// Go through the door next to me (town-4rn.4): into a building's room, or back out to its
// doorstep. Refused in a conversation: leaving it is the player's to do first.
export const door = mutation({
  args: { token: v.string(), contract: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfFainted(me, 'use a door', args.contract);
    if (isTalking(world, me.id)) {
      throw new ConvexError("You can't go through a door while you're in a conversation. Leave it first.");
    }
    const map = await loadMap(ctx.db, world);
    const things = map?.things ?? [];
    // An older CLI is told that the stairs are a door, into the other floor.
    const knowsStairs = kindFor(args.contract, STAIRS) === STAIRS;
    const through = thingWithinReach(knowsStairs ? things : things.map((t) => (t.kind === STAIRS ? { ...t, kind: DOOR } : t)), DOOR, me);
    if (!through) {
      throw new ConvexError(
        knowsStairs && isUpstairs(me.inside)
          ? "There's no door up here. The stairs lead down to it: town move stairs, then town stairs."
          : "You're not next to a door. town move door walks to the nearest one in view.",
      );
    }
    await keepWorldAlive(ctx, worldStatus);
    if (through.area && through.leads) {
      await sendInput(ctx, worldStatus, 'useStairs', { playerId: me.id });
      return { way: 'in' as const, place: areaName(map?.areas, through.leads) };
    }
    await sendInput(ctx, worldStatus, 'useDoor', { playerId: me.id });
    const way = through.area ? ('out' as const) : ('in' as const);
    return { way, place: areaName(map?.areas, through.area ?? through.leads) };
  },
});

/** Whether someone is in a conversation, or on their way to one: they don't leave the room then. */
const isTalking = (world: WorldDoc, id: string) =>
  world.conversations.some((c) => c.participants.some((m) => m.playerId === id && (m.status.kind === 'participating' || m.status.kind === 'walkingOver')));

/** Whether someone has sent an input that the engine has not taken in yet. */
async function hasSent(db: DatabaseReader, engineId: Id<'engines'>, playerId: string, name: string): Promise<boolean> {
  const engine = await db.get(engineId);
  const pending = await db
    .query('inputs')
    .withIndex('byInputNumber', (q) => q.eq('engineId', engineId).gt('number', engine?.processedInputNumber ?? -1))
    .collect();
  return pending.some((input) => input.name === name && input.args?.playerId === playerId);
}

/** Of a building with two floors, which one someone is on, and what the building is called. */
function insideFloor(areas: Parameters<typeof floorOf>[0], id: string) {
  // None once it is taken down, until the engine has put them out of it.
  const floor = areas?.some((a) => a.id === id) && floorOf(areas, id);
  return floor ? { floor, building: areaName(areas, buildingOf(id)) } : {};
}

// Take the stairs next to me (town-1cf.1) to the other floor of the building. Refused in a conversation, as a door is.
export const stairs = mutation({
  args: { token: v.string(), contract: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token, args.contract);
    refuseIfFainted(me, 'use the stairs', args.contract);
    if (isTalking(world, me.id)) {
      throw new ConvexError("You can't use the stairs while you're in a conversation. Leave it first.");
    }
    const map = await loadMap(ctx.db, world);
    const flight = thingWithinReach(map?.things ?? [], STAIRS, me);
    if (!flight) {
      throw new ConvexError("You're not next to any stairs. town move stairs walks to those in view.");
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'useStairs', { playerId: me.id });
    return { way: isUpstairs(flight.leads) ? ('up' as const) : ('down' as const), place: areaName(map?.areas, buildingOf(flight.area)) };
  },
});

// Sit down at the table within reach, the draughts table (town-7lw.1) or one with chairs in a house (town-eno.23), on its nearest
// free chair. `text`: where that is and who else sits there, and what is on it. A conversation goes on. Whatever moves me gets me up again, and so does `stop`.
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
    if (mine) return { already: true, with: told(mine), text: satText(mine, told(mine), true) };
    await refuseIfMeeting(ctx, worldStatus.engineId, world, me, 'sit down');
    const seating = (map?.things ?? []).filter((t) => isSeating(t.kind) && knows(args.contract, SEATING_KINDS[t.kind].contract));
    const table = seatingWithinReach(seating, me);
    if (!table) {
      const bare = thingWithinReach(seating, undefined, me);
      if (bare) throw new ConvexError(`There are no chairs at this ${bare.kind} to sit on.`);
      const next = map && thingsFrom(world, me, map, () => SOMEONE).find((t) => seating.some((s) => s.id === t.id && chairsAt(s).length));
      throw new ConvexError(`There's nowhere to sit within reach${next ? `. Nearest: ${describeThing(next, args.contract)}.` : ', and nowhere in view.'}`);
    }
    const chair = freeChair(table, at(table), me.position);
    if (chair === undefined) {
      throw new ConvexError(`No chair is free: ${listNames(told(table))} ${told(table).length > 1 ? 'sit' : 'sits'} there.${table.kind === TABLE ? ' Standing beside the table, you can talk with them and eat what is on it all the same.' : ''}`);
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'sit', { playerId: me.id, thingId: table.id, chair });
    return { already: false, with: told(table), text: satText(table, told(table), false) };
  },
});

/** Where someone sits now, and with whom: "You sit down at the table. Rosa and Finn sit there too." */
function satText({ kind }: ThingDef, others: string[], already: boolean): string {
  return `${already ? 'You are sitting' : 'You sit down'} at the ${kind}${already ? ' already' : ''}. ${others.length ? `${listNames(others)} ${others.length > 1 ? 'sit' : 'sits'} there too.` : 'Nobody else sits there.'}`;
}

// An accepted invite walks you over: sitting down would leave the other waiting. So does one accepted
// a moment ago that the engine has yet to apply, unless the two needn't walk.
async function refuseIfMeeting(ctx: MutationCtx, engineId: Id<'engines'>, world: WorldDoc, me: WorldPlayer, what: string) {
  const partner = (await goingIntoConversations(ctx, engineId, world)).get(me.id)?.partner;
  const them = world.players.find((p) => p.id === partner);
  if ((them && !closeEnough(me, them)) || isMeeting(world, me)) {
    throw new ConvexError(`You can't ${what} while ${goesOnWith(me) || keepsSeat(me) ? 'someone is walking over to talk with you' : "you're walking over to talk with someone"}.`);
  }
}

/**
 * What is told of how I and the inviter come together as I accept (conversation.ts, planMeeting), the commands we have both sent
 * being done. Refused, with why, when we can't: the invite stays open.
 */
async function meetingTold(ctx: MutationCtx, engineId: Id<'engines'>, world: WorldDoc, me: WorldPlayer, inviter: WorldPlayer, w: string, contract: string | undefined): Promise<{ text?: string }> {
  const carry = await carryState(ctx.db, engineId, world);
  const map = await mapAfter(ctx.db, world, carry);
  if (!map) return {};
  const [mine, theirs] = [me, inviter].map((p) => carry.carrierOf(p.id) ?? p);
  const plan = planMeeting(map, theirs, mine, world.players);
  if (plan.ok) {
    const text = comingText(plan, me.id, w, contract);
    return text ? { text } : {};
  }
  // Said at once when the two can't walk to each other at all, rather than the meeting timing out later (town-6wn).
  if (plan.reason === 'noWay') throw new ConvexError(`You can't accept ${w}'s invite: there's no way to walk from here to ${w}. town decline ${w}`);
  // What they are at is told only to someone who sees them, and has a word for it.
  const at = goesOnWith(theirs);
  const told = at && inSight(me, inviter) && knows(contract, doingSince(at)!) ? { theirs: at } : {};
  throw new ConvexError(meetingRefusal({ reason: plan.reason, mine: goesOnWith(mine), ...told }, w));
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
  const out = player && helpless(player);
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
// very lonely, fainted), and hungry, as one can eat in it (town-eno.25); they show again when it ends. Mood (town-eno.1) is told with them, to a CLI
// that knows about it, and no word of it is critical. Health (town-0jt.1) likewise, and weak and dying are told
// during a conversation too, as they get through to a player whatever they are doing.
function wakeNeeds(me: WorldPlayer, talking: boolean, contract: string | undefined) {
  const hunger = hungerState(me.hunger ?? freshHunger(100));
  const social = me.social ? socialState(me.social) : undefined;
  const energy = me.energy ? energyState(me.energy) : undefined;
  const body = bodyOf(me);
  const health = body && knows(contract, HEALTH_CONTRACT) ? healthState({ body, collapsed: me.collapsed }) : undefined;
  // In a conversation, only those that weigh on them.
  const conditions = liftingApi.conditionsOf(me, contract)?.filter(({ stage }) => !talking || stage !== 'minor');
  const critical = (s: string | undefined) => s === 'fainted' || (!!s && CRITICAL_WORDS.has(s));
  return {
    ...(!talking || hunger !== 'fine' ? { hunger } : {}),
    ...(health && (!talking || health !== 'healthy') ? { health } : {}),
    ...(conditions?.length ? { conditions } : {}),
    // How warm they are is told like health, while it is cold (cold.ts).
    ...(health && me.warmth && (!talking || warmthState(me.warmth) !== 'warm') ? { warmth: warmthState(me.warmth) } : {}),
    ...(social && (!talking || critical(social)) ? { social } : {}),
    ...(energy && (!talking || critical(energy)) ? { energy } : {}),
    ...(me.mood && !talking && knows(contract, MOOD_CONTRACT) ? { mood: moodWord(me.mood) } : {}),
  };
}

/** Where I stand with each nutrient (contract 0.4.38), in a chapter in which that counts. */
function nutritionNow(world: WorldDoc, { body }: Pick<WorldPlayer, 'body'>, contract: string | undefined) {
  return body?.covered && knows(contract, NUTRITION_CONTRACT) && hasNutrition(loadChapter(world.chapter)) ? { nutrition: nutritionTold(body.covered) } : {};
}

// A player's feelings (contract 0.4.7, town-eno.5), each in words, and what life they are used to (town-eno.20): left out during a conversation, as
// mood is from the needs above. Theirs alone: nothing told of another player goes through here.
function feelingsNow(mood: SavedMood | undefined, talking: boolean, contract: string | undefined) {
  if (!knows(contract, FEELINGS_CONTRACT) || talking) return {};
  const state = mood && knows(contract, USED_TO_CONTRACT) ? usedTo(mood) : undefined;
  return { feelings: mood ? feelingsView(mood) : [], ...(state ? { usedTo: { state, text: usedToText(state) } } : {}) };
}

// What an action does, in plain words, once per kind (town-a4x.3, a4x.6): shown in a wake when
// that kind comes into view after none has been in view for EFFECT_GAP.
// `price`: what a day's use of the one in view costs them.
const EFFECTS: Record<string, string | ((contract: string | undefined, price?: number, chapter?: Chapter) => string)> = {
  // A bush is half a meal (town-ryd.6). An older CLI's `town eat` names no food (see effectsInWake).
  'berry bush': (contract) =>
    `A full berry bush is half a meal: next to one with berries, town eat berries eats from it${
      knows(contract, FOODS_CONTRACT) ? ', and town pick picks berries into your arms; a bush with none left' : '; a bush eaten bare'
    } has no berries for a while.`,
  [BED]: bedEffect(BED),
  'iron bed': bedEffect('iron bed'),
  [DRAUGHTS_TABLE]: 'The draughts table has two chairs, for two players to play draughts across it: next to it, town draughts <name> sits you down and asks someone to play, and town sit only sits down.',
  door: 'A door leads into a building, or back out: next to one, town door goes through it.',
  [STAIRS]: 'Stairs lead to the other floor of a building: next to them, town stairs takes you up or down.',
  // What can be done with a person, and nothing of what it is good for (town-eno.6): loneliness
  // is a feeling now, and nothing told names a remedy for one.
  [MERCHANT]: 'The visiting merchant sells what nobody in the town can make, for coins: next to them, town look merchant tells what there is and for how much, and town buy <what> buys one.',
  person:
    'People in view can be talked with: town invite <name> asks a person in view to talk; town join-in <name> joins a conversation already going.',
  wheat: stackEffect('Wheat'),
  flour: stackEffect('Flour'),
  bread: mealEffect('Bread'),
  [RAW_FISH]: (contract) => `${stackEffect('Raw fish')} It can't be eaten.${knows(contract, SMITHY_CONTRACT) ? ' With a knife on your belt, town gut guts what you carry, and it keeps longer.' : ''}`,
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
  ...Object.fromEntries(Object.keys(TREATS).map((kind) => [kind, `${stackEffect(capital(some(kind)), 'lie')} They never spoil. ${useText(kind)}`])),
  [BEANS]: `${stackEffect('Beans', 'lie')} They never spoil, and can't be eaten raw.`,
  [CABBAGE]: `${stackEffect('Cabbages', 'lie')} They never spoil, and can't be eaten raw.`,
  [SALT]: `${stackEffect('Salt')} It never spoils.`,
  [BEAN_HOTPOT]: mealEffect('Bean hotpot'),
  [SALTED_FISH]: `${stackEffect('Salted fish')} It never spoils, cooks as raw fish does, and can't be eaten as it is.`,
  [PICKLED_CABBAGE]: `${mealEffect('Pickled cabbage')} It never spoils.`,
  [SALTING_BARREL]: curingEffect(SALTING_BARREL),
  [PICKLING_BARREL]: curingEffect(PICKLING_BARREL),
  potato: `${stackEffect('Potatoes', 'lie')} They never spoil, and can't be eaten raw.`,
  pumpkin: `${stackEffect('Pumpkins', 'lie')} They never spoil, and can't be eaten raw.`,
  [TREE]: (contract) =>
    `A tree: next to one, town chop cuts it down, which takes a while, and the wood it leaves lies where it stood, for anyone. One character cuts a tree at a time. A stump can be walked across, and in time is a tree again${
      knows(contract, NEW_TOWN_CONTRACT) ? ', but not while something is built on its ground or in the gap round it. A building may stand where trees were cut down' : ''
    }.`,
  [FIRE_PIT]: (contract) =>
    knows(contract, NEW_TOWN_CONTRACT)
      ? campfireEffect(kindName(contract, FIRE_PIT))
      : knows(contract, FOODS_CONTRACT)
      ? // It is told that the stove is one too (toldKinds.ts), and not every food is cooked at both.
        'A fire pit burns wood, for anyone to use: next to one, town put puts in the wood you carry, or what food is made of, and it is lit while there is wood in it. Next to a lit one, town cook <food> cooks what you carry, or makes a food of what is in the pit: some foods at one fire pit, others at another.'
      : 'A fire pit burns wood, for anyone to use: next to one, town put puts in the wood you carry, and it is lit while there is wood in it. Next to a lit one, town cook cooks the raw fish you carry.',
  [FIREPLACE]: campfireEffect(FIREPLACE),
  [STOVE]: 'A stove burns wood, for anyone to use: next to one, town put puts in the wood you carry, or what food is made of, and it is lit while there is wood in it. Next to a lit one, town cook <food> makes a food of what is in the stove.',
  [WATER]:
    "Open water fills your buckets, one in each hand: next to it, town grab water fills both. Water can't lie on the ground: town drop tips it out.",
  [BARREL]:
    'A barrel holds water, for anyone to use: next to one, town put pours in what you carry, and town grab water fills your buckets from it.',
  [WINDMILL]: (contract, price) => `A windmill grinds wheat into flour: next to one, town mill grinds all the wheat you carry.${rentEffect(WINDMILL, contract, price)}`,
  [MILLSTONE]: (_, price) => `A millstone grinds wheat into flour: next to one, town mill grinds all the wheat you carry. ${ownedEffect(MILLSTONE, price)}`,
  [SAW_BENCH]: (_, price) => `A saw bench is where logs are sawn into planks: next to one, town saw saws the logs you carry. ${ownedEffect(SAW_BENCH, price)}`,
  [COUNTER]:
    `A counter is where characters sell goods and ask for goods, there or away. Next to one, town buy <what> [<count>] buys, and town sell brings what is wanted, for coins at once. At one in a building of yours, or for one kind of each in ${PUBLIC_HOUSE}, town stock <count> <price> puts up for sale what you carry, town want <count> <what> <price> sets coins aside for what others bring, and town collect takes what waits there for you.`,
  [OVEN]: (contract, price) =>
    (knows(contract, FOODS_CONTRACT)
      ? 'An oven bakes bread and other foods while it is lit, and it is lit while there is wood in it: next to one, town put loads what they are made of, or the wood you carry, and town bake <food> bakes.'
      : knows(contract, FIRE_CONTRACT)
      ? 'An oven bakes bread, one flour and one water each, while it is lit, and it is lit while there is wood in it: next to one, town put loads the flour, the water or the wood you carry, and town bake bakes.'
      : 'An oven bakes bread, one flour and one water each, while it is lit: next to one, town put loads the flour or the water you carry, and town bake bakes.') + rentEffect(OVEN, contract, price),
  [STAND]: (contract) => `A stand: the town buys ${listNames(goodsBought(STAND, (kind) => knowsStack(contract, kind)).map(([kind]) => some(kind)))} here. In front of one, on its south side, town sell sells what you carry.`,
  ...Object.fromEntries(Object.keys(TOOLS).map((kind) => [kind, toolEffect(kind)])),
  // What these take is told for nothing, as no other building's is (town-4rn.22).
  [STRAW_BED]: `A straw bed is slept on out in the town, by whoever made it: next to one of yours, town sleep sleeps on it. ${shelterTold(STRAW_BED)} town build straw bed makes one of the wheat you carry. It wears out after some nights.`,
  [LEAN_TO]: `A lean-to is a roof over a straw bed, for one to sleep in: its builder, or whoever pays the price that they ask for a night, with town rent next to it. ${shelterTold(LEAN_TO)} Next to a straw bed of yours, town build lean-to puts one over it. It stays when the straw wears out, and new straw can be laid in it.`,
  [WORKBENCH]: (contract) =>
    `A workbench is where tools are made, for anyone to use: next to one, town make <tool> makes one of what you carry.${
      knows(contract, FURNITURE_CONTRACT) ? ` Furniture is made there too, with a hammer on your belt: town put workbench puts in what you carry, and town make <piece> makes one of what is in it. ${goesIn(WORKBENCH)}` : ''
    }`,
  // Of ore and metal (town-beo.6, town-beo.7), never what anything is made of, or how much comes of it: the books tell that.
  [COPPER_ROCK]: 'A copper rock has ore in it: next to one, with a pickaxe on your belt, town mine mines it, which takes a while, and the ore lies at your feet, for anyone. A mined rock is rubble, and in time has ore again.',
  [IRON_ROCK]: 'An iron rock has ore in it, and wants a harder pickaxe than copper ore does: next to one, with such a pickaxe on your belt, town mine mines it, which takes a while, and the ore lies at your feet, for anyone. A mined rock is rubble, and in time has ore again.',
  [RUBBLE]: 'Rubble is what is left of a rock that was mined. In time it has ore again.',
  [FURNACE]: (_, price) => `A furnace is where ore is smelted into metal: next to it, town put furnace puts in what you carry, and town smelt smelts it. ${goesIn(FURNACE)} ${ownedEffect(FURNACE, price)}`,
  [ANVIL]: (_, price) => `An anvil is where metal is forged into tools and other goods, with a hammer on your belt: next to it, town put anvil puts in what you carry, and town make <what> makes one. ${goesIn(ANVIL)} ${ownedEffect(ANVIL, price)}`,
  'copper ore': stackEffect('Copper ore'),
  copper: stackEffect('Copper'),
  'copper scrap': `${stackEffect('Copper scrap')} It can be smelted again.`,
  'copper blade': stackEffect('A copper blade'),
  nails: stackEffect('Nails', 'lie'),
  'iron ore': stackEffect('Iron ore'),
  iron: stackEffect('Iron'),
  'iron scrap': `${stackEffect('Iron scrap')} It can be smelted again.`,
  [GUTTED_FISH]: `${stackEffect('Gutted fish')} It keeps longer than raw fish does, cooks as raw fish does, and can't be eaten as it is.`,
  [BOOKSHELF]: shelfEffect,
  [TOWN_MAP]: 'A map of the town: next to it, town read map tells where everything in the town is, by its cells.',
  [CHEST]: (contract, _, chapter) => `A chest: you have a store of your own in it, for up to ${listNames(Object.entries(STORES[CHEST].holds).filter(([kind]) => knowsStack(contract, kind)).map(([kind, count]) => told({ kind, count })))}. Next to one, town store lists what is in yours, town deposit puts in what you carry, and town withdraw <kind> takes it out.${knows(contract, HOMES_CONTRACT) ? ` A chest in a house holds as much as you like${chapter && hasNutrition(chapter) ? ', but for food: of each kind a house keeps one armful, in all its chests. It' : ', and'} is for the owner of the house alone.` : ''}${pieceEffect(CHEST, contract, ' once it is empty')}`,
  [TABLE]: (contract) => `A table in a house is for company: anyone may sit on a free chair there with town sit, set out the food they carry with town put table, up to ${HOLDS_IN_ALL[TABLE]} pieces in all, and eat or take what is on it. Who stands beside it can do so too, and talk with those who sit.${pieceEffect(TABLE, contract, ' once nobody sits there and nothing is on it')}`,
  chair: (contract) => `A chair is furniture: it is sat on once it stands at a table.${pieceEffect('chair', contract, ' while nobody sits on it')}`,
  candlestick: (contract) => `A candlestick is furniture, and its candle is lit where it is placed.${pieceEffect('candlestick', contract)}`,
  'potted plant': (contract) => `A potted plant is furniture.${pieceEffect('potted plant', contract)}`,
  'iron chest': (contract) => `An iron chest is a chest that lasts longer.${pieceEffect('iron chest', contract, ' once it is empty')}`,
  'cushioned chair': (contract) => `A cushioned chair is furniture: it is sat on once it stands at a table.${pieceEffect('cushioned chair', contract, ' while nobody sits on it')}`,
  'iron lantern': (contract) => `An iron lantern is furniture, and is lit where it is placed.${pieceEffect('iron lantern', contract)}`,
  'copper hen': (contract) => `A copper hen is furniture.${pieceEffect('copper hen', contract)}`,
  [SOIL]: (contract) =>
    knows(contract, FIELDS_CONTRACT)
      ? 'Tilled soil is ground where crops grow, and a field belongs to who tilled it: town till makes plain grass into soil of yours, and next to your field town plant <crop> sows its bare cells and town harvest reaps the ripe ones into your arms. A crop grows only while it is watered: next to any field, with water in your buckets, town water waters it. Soil with nothing planted in it turns back to grass after a while.'
      : 'Tilled soil is ground where wheat can grow: next to it, town plant sows the bare tiles and town harvest reaps the ripe ones into your arms. Soil with nothing planted in it turns back to grass after a while.',
};
/** `standings`: what the town writes up of everyone. */
function boardEffect(contract: string | undefined, standings: string): string {
  if (!knows(contract, NOTICES_CONTRACT)) return `A board: the town writes up here ${standings}. Next to one, town read reads it.`;
  if (knows(contract, POSTS_CONTRACT))
    return `A board: the town writes up here ${standings}, and characters put up notices, and jobs for anyone to take. Next to one, town read reads it, town notice "<title>" "<description>" puts up a notice of yours, and town hire anyone puts up a job.${knows(contract, PLANS_CONTRACT) ? ' town notice plan <number> puts up a commitment of yours that has steps, for others to take one.' : ''}`;
  const notice = knows(contract, TITLES_CONTRACT) ? '"<title>" "<description>"' : '"<text>"';
  return `A board: the town writes up here ${standings}, and characters put up notices. Next to one, town read reads it, and town notice ${notice} puts up one of yours.`;
}
/** `seen`: the things in view, the nearest first. */
function effectOf(kind: string, contract: string | undefined, seen: ThingInView[], chapter: Chapter): string | undefined {
  const effect = EFFECTS[kind];
  if (kind === BOARD) return boardEffect(contract, byGoodDays(chapter) ? 'its news' : 'how many coins each character has');
  return typeof effect === 'function' ? effect(contract, seen.find((t) => t.kind === kind)?.rent?.price, chapter) : effect;
}
/** Of a thing that stands in somebody's building (town-r1r.4). `price`: what this one costs them for the day, if it is let. */
const ownedEffect = (kind: string, price: number | undefined) =>
  `It is its owner's, and others use it only at the owner's price${price === undefined ? '.' : `: next to it, town rent pays ${coinsText(price)} to ${USE_OF[kind]} there until morning.`}`;
/** Of a thing used for a fee (town-0jt.3), for a CLI that can pay it. */
const rentEffect = (kind: string, contract: string | undefined, price: number | undefined) =>
  price !== undefined && knows(contract, ECONOMY_CONTRACT) ? ` It is rented by the day: next to it, town rent pays ${coinsText(price)} to ${USE_OF[kind]} there until morning.` : '';
/** Of a fire on the ground, and of a house's, which does the same. */
function campfireEffect(kind: string) {
  return `${capital(aThing(kind))} burns wood, for anyone to use: next to one, town put puts in the wood you carry, or what food is made of, and it is lit while there is wood in it. Next to a lit one, town cook cooks the raw fish you carry, and town cook <food> makes a food of what is in the ${kind}.`;
}
/** Of a barrel in which salt keeps food (curing.ts): what goes in, as its book tells how much. */
function curingEffect(kind: string) {
  const makes = curedIn(kind)!;
  return `${capital(aThing(kind))} is where ${some(CURES[makes].of)} and salt become ${some(makes)}, which never spoils: next to one, town put ${kind} puts in what you carry, and a day later it is ready there. What is in it is taken out by who put it in, and by its owner, with town grab ${makes}.`;
}
/** Of a bed of any make. */
function bedEffect(kind: string) {
  return (contract: string | undefined) => `${capital(aThing(kind))} rests you twice as fast as the ground: next to a free one, town sleep sleeps in it.${knows(contract, HOMES_CONTRACT) ? ' A bed in somebody\'s home is for its owner, or for whoever pays the price that the owner asks for a night, with town rent next to it.' : ''}${pieceEffect(kind, contract)}`;
}
/** Of furniture (town-eno.24), for a CLI that can place it. */
const pieceEffect = (kind: string, contract: string | undefined, when = '') =>
  knows(contract, FURNITURE_CONTRACT) ? ` Lying on the ground it is anyone's, and does nothing: next to it, town grab ${kind} picks it up, and ${IN_YOUR_HOME} town place puts what you carry in its place. Next to one of yours that is placed, town grab ${kind} takes it up again${when}. It wears with the nights that someone sleeps in that home, and town repair mends it.` : '';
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
  const seen = map ? asTold(contract, thingsFrom(world, me, map, () => '', undefined, carry)) : [];
  // Furniture is goods too, and is told of once.
  for (const kind of new Set([BERRY_BUSH, BED, DOOR, STAIRS, ...Object.keys(SEATING_KINDS), ...Object.keys(STACK_KINDS), SOIL, BARREL, WINDMILL, OVEN, ...Object.keys(BUYERS), ...Object.keys(STORES), ...Object.keys(READABLES), TOWN_MAP, FISHING_SPOT, TREE, FIRE_PIT, STOVE, FIREPLACE, WORKBENCH, STRAW_BED, LEAN_TO, COPPER_ROCK, IRON_ROCK, RUBBLE, FURNACE, ANVIL, MILLSTONE, SAW_BENCH, COUNTER, MERCHANT, SALTING_BARREL, PICKLING_BARREL])) {
    if (!knowsThing(contract, kind)) continue;
    if (seen.some((t) => t.kind === kind)) kinds.push(kind);
  }
  return (await effectsDue(db, player, kinds, Date.now()))
    .map((k) => {
      const text = effectOf(k, contract, seen, loadChapter(world.chapter));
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

// What I carry, and what I could do with it now (town-ryd.6): eat a bread, as a whole command.
function myCarrying(world: WorldDoc, me: WorldPlayer, carry: CarryState | undefined, contract: string | undefined) {
  const carrying = carry?.carrierOf(me.id)?.carrying;
  if (!carrying) return {};
  const canEat = isFood(carrying.kind) && !helpless(me) && !isMeeting(world, me);
  // One that wants a flag is for a CLI that has it.
  const hangs = isTool(carrying.kind) && knows(contract, TOOLS_CONTRACT) && !helpless(me) ? waysToEquip(carry!.carrierOf(me.id)!, carrying.kind, { arms: true, near: [], stores: carry!.stores, stacks: [] }).filter((way) => !way.includes('--') || knows(contract, SWAP_CONTRACT)) : [];
  const canGut = knows(contract, SMITHY_CONTRACT) && !helpless(me) && !inTalk(world, me) && planMake(GUTTED_FISH, [], carry!.states, carry!.carrierOf(me.id)!, () => undefined, () => undefined).ok;
  const canPlace = knows(contract, FURNITURE_CONTRACT) && !helpless(me) && !inTalk(world, me) && planPlace(carry!.town.world, carry!.carrierOf(me.id)!).ok;
  const actions = [...(canPlace ? [`place ${carrying.kind}`] : []), ...(canEat ? [`eat ${carrying.kind}`] : []), ...hangs, ...(canGut ? ['gut'] : []), ...(carry && planPour(carry.town, me.id).ok ? ['pour tea'] : [])];
  return { carrying: { ...shown(carrying, contract), ...(isTool(carrying.kind) && knows(contract, TOOLS_CONTRACT) ? { does: toolDoes(carrying.kind) } : {}), ...(actions.length ? { actions } : {}) } };
}

/** The word for the home I am in (town-eno.27), if it is one, and not the workshop under it: never what it lacks. A CLI may ignore it. */
function homeNow(inside: string, carry: CarryState | undefined) {
  const home = carry && homeWordIn(carry.town.world.placed, carry.states, inside);
  return home ? { home } : {};
}

/** Every tool that I have with me, for whoever asks about one. */
const toolsOf = ({ belt = [], carrying }: Pick<WorldPlayer, 'belt' | 'carrying'>) => [
  ...belt.map((tool) => ({ tool, at: 'belt' as const })),
  ...(carrying && isTool(carrying.kind) ? [{ tool: carrying, at: 'arms' as const }] : []),
];
/** The tools on my belt, to a CLI that is told of tools, and what can be done with each now; absent: none. */
const myBelt = (me: WorldPlayer | undefined, contract: string | undefined) =>
  me?.belt?.length && knows(contract, TOOLS_CONTRACT)
    ? { belt: beltTold(me).map((tool) => ({ ...tool, does: toolDoes(tool.kind), ...(!helpless(me) && planUnequip(me, tool.kind).ok ? { actions: [`unequip ${tool.kind}`] } : {}) })) }
    : {};
/** Where a tool that I took is now, and what it does. With `onto` it hangs on my belt (town-p59.6): so my arms are as they were. */
const nowOnBelt = ({ gets, onto }: Taking, me: WorldPlayer): { belt?: ReturnType<typeof beltTold>; text?: string } =>
  isTool(gets.kind) ? { ...(onto ? { belt: beltTold({ belt: [...(me.belt ?? []), gets] }) } : {}), text: `The ${gets.kind} is ${onto ? 'on your belt' : 'in your arms'}. ${toolGot(gets.kind, onto ?? 'arms')}` } : {};

/** What I owe and am owed, as the commands sent leave it (contract 0.4.11, town-g8u.1); absent: nothing. */
function myDebts(me: WorldPlayer, { town }: CarryState) {
  const mine = debtsView(town.world, me.human);
  return mine.length ? { debts: mine } : {};
}

/** Jobs on the board for anyone (contract 0.4.24): mine, and next to it how many others' there are. Absent: none. */
function jobsOnBoard(me: WorldPlayer, { town }: CarryState): { jobPosts?: ReturnType<typeof myPosts>; jobsToTake?: number } {
  const mine = myPosts(town.world, me.human);
  const others = atBoard(town.things, me) ? postsToTake(town.world, me.human) : 0;
  return { ...(mine.length ? { jobPosts: mine } : {}), ...(others ? { jobsToTake: others } : {}) };
}

/** My jobs of the chapter that are open (contract 0.4.21), or were left unfinished as it ended; absent: none. */
function myJobs(me: WorldPlayer, { town }: CarryState): { jobs?: ReturnType<typeof jobsView> } {
  const mine = jobsView(town.world, me.human);
  return mine.length ? { jobs: mine } : {};
}

/** Whom I let work what is mine, and who lets me (contract 0.4.21); absent: nobody. */
function myPermissions(me: WorldPlayer, { town }: CarryState): { allowed?: ReturnType<typeof permissionsView> } {
  const mine = permissionsView(town.world, me.human);
  return mine.length ? { allowed: mine } : {};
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

/** My trade, or that I have none yet, in a chapter in which there are trades (contract 0.4.27, town-3fb.21). */
const myTrade = (world: { chapter?: StoredChapter }, { practice }: Pick<WorldPlayer, 'practice'>, contract: string | undefined) =>
  knows(contract, PRACTICE_CONTRACT) && byGoodDays(loadChapter(world.chapter)) ? { trade: tradeTold(practice ?? {}) } : {};

/** My own standing (contract 0.4.10, town-3fb.7): my coins and the chapter's day. Of nobody else, and not my place. */
const standingNow = (world: WorldDoc, me: WorldPlayer, carry: CarryState | undefined, contract: string | undefined) =>
  knows(contract, COINS_CONTRACT) ? { standing: standingView(myCount(me, carry), loadChapter(world.chapter), world.clock) } : {};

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

// Where the nearest field in view is, or their own if that is another, to end a refusal with; with a `spot` (things.ts), the nearest of that in their own.
// `move` walks to either by the name it is told with.
async function nearestSoil(contract: string | undefined, db: DatabaseReader, world: WorldDoc, me: WorldPlayer, carry: CarryState, spot?: string) {
  const map = await mapAfter(db, world, carry);
  const inView = map ? thingsFrom(world, me, map, () => SOMEONE, undefined, carry) : [];
  const field = inView.find((t) => t.kind === SOIL);
  const own = !spot && inView.find((t) => t.kind === SOIL && t.mine);
  if (own && own !== field) return `. Your field is ${whereTold(contract, own)}.`;
  const found = spot ? nearestSpot(inView, me.position, spot) : field && { ...field, one: 'a field', cell: field.nearest };
  return found ? `. Nearest: ${found.one} ${whereTold(contract, { ...found, direction: compassDirection(me.position, found.cell) })}.` : ', and none in view.';
}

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
    // A table is the draughts table too, and so is a chair: whichever is in view is meant, and an older CLI knows no other.
    const meant = goodsOrThing(args.target, picked);
    const alike = meant && isFurniture(meant) ? kindsOf(args.target).filter((k) => knowsThing(args.contract, k)) : [];
    const around = map && alike.length > 1 ? asTold(args.contract, thingsFrom(world, me, map, () => SOMEONE, undefined, carry)) : [];
    const named = alike.find((k) => around.some((t) => t.kind === k)) ?? alike[0] ?? meant;
    const lies = !!named && ((isStackKind(named) && !isFurniture(named)) || named === SOIL);
    const later = !!named && (isSeating(named) || isCoinsThing({ kind: named }));
    const nearest = lies || later || (!!named && isFarmThing({ kind: named }));
    const known = (later || !nearest || !!carry) && (!named || knowsThing(args.contract, named));
    const kind = known ? named : null;
    let target: { kind: 'player' | 'place' | 'thing'; name: string; label?: string; cells: Array<{ x: number; y: number }>; thingId?: string };
    // What is not in view, and went out of it a moment ago (town-9uw, lately.ts): asked for only where the answer would be
    // that it can't be seen.
    const remembered = () => {
      const found = map
        ? findRemembered({ me: { ...me, lately: me.lately?.flatMap(({ kind, ...l }) => (kind ? asTold(args.contract, [{ ...l, kind }]) : [l])) }, query: args.target, kind, now: Date.now(), nameOf: (id) => info.get(id)?.name, things: map.things ?? [], places: map.places ?? [], areas: map.areas, contract: args.contract })
        : undefined;
      if (found && 'error' in found) throw new ConvexError(found.error);
      return found;
    };
    let memory: Remembered | undefined;
    let placeId: string | undefined;
    // Bare soil or a ripe crop of my own (town-8lk.12), as `plant` and `harvest` point to it: the cell, not just the field.
    const spot = carry && spotOf(args.target);
    if (spot) {
      const found = map && nearestSpot(thingsFrom(world, me, map, () => SOMEONE, undefined, carry), me.position, spot);
      if (!found) throw new ConvexError(`You can't see any ${spot} of yours from here.`);
      target = { kind: 'thing', name: `the ${spot}`, label: theThing(found), thingId: found.id, cells: [found.cell] };
    } else if (kind) {
      const inView = map ? asTold(args.contract, thingsFrom(world, me, map, (id) => playerName(info, id), undefined, carry)).filter((t) => t.kind === kind) : [];
      if (inView.length === 0) memory = remembered();
      if (nearest && inView.length === 0 && !memory) {
        throw new ConvexError(
          kind === STAIRS ? "You can't see any stairs from here. A smithy, a bakery and a mill have them inside." : `You can't see ${lies ? `any ${some(kind)}` : aThing(kindName(args.contract, alike.length > 1 ? meant! : kind))} from here.`,
        );
      }
      // Of fields, their own before anyone else's; of doors in a room, the way out before the stairs, which an older CLI is told are one.
      const thing = nearest ? inView.find((t) => t.kind === SOIL && t.mine) ?? inView[0] : inView.find((t) => t.kind === DOOR && t.state === 'out') ?? inView.find((t) => t.actions.length > 0) ?? inView.find((t) => t.state !== 'bare');
      if (!thing && !memory) {
        if (inView.length === 0 && kind === DOOR && isUpstairs(me.inside)) {
          throw new ConvexError("There's no door up here. The stairs lead down to it: town move stairs, then town stairs.");
        }
        if (inView.length === 0) {
          throw new ConvexError(`You can't see a ${kind} from here.${FURTHER_AFIELD}`);
        }
        const here = inView.some((t) => withinReach(me.position, t));
        throw new ConvexError(here ? `This ${kind} is bare. ${noBushWithBerries(true)}` : noBushWithBerries(false));
      }
      target = memory ? asTarget(memory) : {
        kind: 'thing',
        name: lies ? `the ${kind}` : aThing(kindName(args.contract, kind)),
        label: theThing(thing!, args.contract),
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
        if (found.kind === 'place') placeId = found.place.id;
        target = {
          kind: found.kind,
          name: found.name,
          cells:
            // Of one laid in a bed, the cell beside it that they were laid from.
            found.kind === 'player'
              ? [world.players.find((p) => p.id === found.id)?.collapsed?.bed?.from ?? { x: Math.round(found.position.x), y: Math.round(found.position.y) }]
              : found.place.cells.map(([x, y]) => ({ x, y })),
        };
      }
    }
    // A building is gone to by its door, to the cells in front of it, where `door` works.
    const building = memory?.id ?? target.thingId ?? placeId;
    const itsDoor = building && !me.inside && knowsGround(args.contract) ? map?.things?.find((t) => t.kind === DOOR && t.area === undefined && t.leads === building) : undefined;
    const cells = itsDoor ? itsDoor.cells.map(([x, y]) => ({ x, y })) : target.cells;
    const others = world.players.filter((p) => p.id !== me.id && p.liftedBy === undefined).map((p) => p.position);
    const to = memory ? memory.kind : kind;
    const stop = map && approachCell(map, me.position, cells, others, !!itsDoor || (!!to && hasFront(to)), !!to && isStoodOn(to));
    if (!stop) {
      throw new ConvexError(`You can't find a way to ${target.name} from here.`);
    }
    const destination = { x: stop.x, y: stop.y };
    refuseIfTooFar(map, me, destination);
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
    refuseIfFainted(me, 'invite anyone', args.contract, 'can');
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
    // Inviting someone who has invited me is accepting.
    const meeting = check.kind === 'crossed' ? await meetingTold(ctx, worldStatus.engineId, world, me, invitee, w, args.contract) : {};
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
        ...meeting,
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
    refuseIfFainted(me, 'accept an invite', args.contract, 'can');
    // An invite into a group (town-a4x.8).
    const group = await groupInviteToMe(ctx.db, world, me, args.name, 'accept');
    if (group) {
      refuseIfPlaying(world, me, `join ${group.name}'s conversation`);
      if (group.conversation.leaving || (group.conversation.participants.length >= GROUP_MAX)) {
        throw new ConvexError(`You can't join ${group.name}'s conversation: ${group.conversation.leaving ? 'it is ending' : 'it is full'}. town decline ${group.name}`);
      }
      const mine = (await carryState(ctx.db, worldStatus.engineId, world)).carrierOf(me.id) ?? me;
      const members = group.conversation.participants.map((m) => m.playerId);
      const doing = goesOnWith(mine);
      const here = joinsFromHere(mine, world.players.filter((p) => members.includes(p.id)));
      if (doing && !here) {
        throw new ConvexError(meetingRefusal({ reason: 'outsideRing', mine: doing }, group.name));
      }
      const text = doing ? comingText({ here: true, goesOn: [{ playerId: me.id, doing }] }, me.id, group.name, args.contract) : here ? 'You join them from where you are.' : undefined;
      await keepWorldAlive(ctx, worldStatus);
      await sendInput(ctx, worldStatus, 'answerGroupInvite', { playerId: me.id, conversationId: group.conversation.id, accept: true });
      return { id: group.conversation.id, name: group.name, group: group.members, ...(text ? { text } : {}), closed: { myInvite: null, invites: [] } };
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
    const info = await loadPlayerInfo(ctx.db, world._id, [conversation.creator]);
    const name = playerName(info, conversation.creator);
    const meeting = inviter ? await meetingTold(ctx, worldStatus.engineId, world, me, inviter, name, args.contract) : {};
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'acceptInvite', {
      playerId: me.id,
      conversationId: conversation.id,
    });
    // My other pending invites close (I am now in a conversation). Each closing is an event for
    // me, from the engine, which knows which ones it closed (town-10c): none is listed here too.
    return {
      id: conversation.id,
      name,
      ...meeting,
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
    // One who is at work stays there, and it is the other who walks.
    const they = world.players.find((p) => p.id === who);
    if (they && (goesOnWith(they) || keepsSeat(they))) return `${w} is about to talk with ${others}.${canJoin ? ` Once they are talking you can join them: town join-in ${w}` : ''}`;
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
    if (id === newcomer && p?.collapsed) return `${who} ${who === 'you' ? 'have' : 'has'} collapsed and can't walk over`;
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
async function canInviteIn(db: DatabaseReader, world: WorldDoc, me: WorldPlayer, p: { playerId: string; status: string; fainted?: boolean; asleep?: boolean; collapsed?: boolean }, nameOf: (id: string) => string) {
  if (outCold(me) || p.fainted || p.asleep || p.collapsed || p.status !== 'free' || arrivalIn(world, p.playerId)) return [];
  const mine = sortConversations(world.conversations, me.id).active;
  if (!mine || mine.leaving || (mine.arrivals ?? []).some((a) => a.playerId === p.playerId)) return [];
  return (await groupRefusal(db, world, mine, p.playerId, nameOf, me.id)) ? [] : ['invite'];
}

/** ['join-in'] when I could join the conversation this person is in now. */
async function canJoinIn(db: DatabaseReader, world: WorldDoc, me: WorldPlayer, playerId: string, nameOf: (id: string) => string) {
  if (helpless(me) || arrivalIn(world, me.id)) return [];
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
    // `here`: those at my table and I needn't come any nearer, so I stay where I am.
    const here = joinsFromHere(me, world.players.filter((p) => theirs!.participants.some((m) => m.playerId === p.id)));
    return { name: w, members, ...(here ? { here } : {}) };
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
      refuseIfFainted(me, 'talk', args.contract, 'can');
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
    refuseIfFainted(me, 'talk', args.contract, 'can');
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
      throw new ConvexError(goneFrom(tokenDoc, world) ?? 'You are not in the town');
    }
    // Whoever has collapsed stays, and can be helped.
    if (me.collapsed) throw new ConvexError(COLLAPSED_TEXT);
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
    await closePlan(ctx, tokenDoc, args.n);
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
async function commitmentsNow(db: DatabaseReader, player: string, contract: string | undefined): Promise<{ commitments?: CommitmentsView }> {
  if (!knows(contract, COMMITMENTS_CONTRACT)) return {};
  const open = await openCommitments(db, player);
  return { commitments: knows(contract, PLANS_CONTRACT) ? await withPlans(db, player, open) : open };
}

// Plans (town-w80.8): commitments with steps.
const plansOfMine = plansDefs({ stamp: stampNow, checkWords });
export const commitPlan = mutation(plansOfMine.keep);
export const closeStep = mutation(plansOfMine.closeStep);
export const pinPlan = mutation(plansOfMine.pin);
export const plan = query(plansOfMine.whole);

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
    // Of a commitment with steps: how many are done.
    steps?: { done: number; of: number };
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

// The description a player joins with: their persona, else a plain one.
function playerDescription(name: string, persona: string | undefined) {
  return persona ?? `${name} is a player`;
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
    const w = playerName(info, mine.partner);
    throw new ConvexError(goesOnWith(me) || keepsSeat(me) ? `${w} is walking over to you; town leave first.` : `You're walking over to ${w}; town leave first.`);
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

// Whether two players can walk to each other at all (town-6wn): over the map's walkable cells,
// other players left out as they move. Without a map, as far as is known, they can.
async function canWalkTo(db: DatabaseReader, world: WorldDoc, from: WorldPlayer, to: WorldPlayer) {
  const map = await loadMap(db, world);
  return !map || !!shortestWalk(map, from.position, to.position);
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

