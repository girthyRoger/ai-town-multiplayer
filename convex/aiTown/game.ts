import { retrying } from '../engine/retrying';
import { SavedGame, savedGameValidator, tickDraughts } from './draughts';
import { groundOf, leaveLostSeats, makeWay } from './mapRefresh';
import type { Rejoined } from './player';
import { lapse } from './raising';
import { perceptionEvents, Snapshot, snapshot } from './perception';
import { rememberSeen } from './lately';
import { noteConversation, scorer } from './salience';
import { activityIn } from './commitment';
import { mayWakeIn } from './mayWake';
import { plansWaited } from './plansSaved';
import { ConvexError, Infer, v } from 'convex/values';
import { Doc, Id } from '../_generated/dataModel';
import {
  ActionCtx,
  DatabaseReader,
  MutationCtx,
  internalMutation,
  internalQuery,
} from '../_generated/server';
import { keepsSeat } from './seating';
import { SerializedWorld, World, serializedWorld } from './world';
import { WorldMap, serializedWorldMap } from './worldMap';
import { isKnown } from './mapNow';
import { addUpstairs } from './placed';
import { WORK_INPUTS } from './works';
import { Carrying, carryingValidator } from './stacks';
import { PlayerDescription, serializedPlayerDescription } from './playerDescription';
import { Location, locationFields, playerLocation } from './location';
import { runAgentOperation } from './agent';
import { GameId, IdTypes, allocGameId } from './ids';
import { InputArgs, InputNames, inputs } from './inputs';
import {
  AbstractGame,
  EngineUpdate,
  applyEngineUpdate,
  engineUpdate,
  loadEngine,
} from '../engine/abstractGame';
import { internal } from '../_generated/api';
import { HistoricalObject } from '../engine/historicalObject';
import { AgentDescription, serializedAgentDescription } from './agentDescription';
import { parseMap, serializeMap } from '../util/object';
import { EndedConversation, endedConversationFields } from './conversation';
import { isOldEdition } from './edition';
import {
  EventData,
  LogData,
  RecordedEvent,
  appendEvents,
  listKey,
  logged,
  makeEvent,
  recordedEvent,
  visionEvents,
} from './eventLog';
import { updateTownClocks } from '../playerMemory/core';
import { joiningOf, withdrawArrival } from './group';
import { EndedOffer, endedOfferValidator, tickTrades } from './trades';
import { AsOf, BOARD, BoardWriting, Waiting, boardWritingValidator, everyonesCoins, heldNow, saveBoard, withWaiting } from './board';
import { noticesEnding, tellOnBoard } from './boardSaved';
import { debtsUp } from './debts';
import { jobsUp } from './jobs';
import { coinsWaiting } from './kept';
import { StoredMark, chapterId, chapterMarkValidator, loadChapter } from './chapter';
import { hungerValidator } from './hunger';
import { socialValidator } from './social';
import { energyValidator } from './energy';
import { bodyOf, bodyValidator } from './body';
import { settleLifting } from './lifting';
import { townOf } from './command';
import { Happened, follow } from './happenings';
import { standsAt } from './merchant';
import { tickMerchant } from './merchantVisit';
import { Practice, practiceValidator } from './practice';
import { newDay } from './morning';
import { netWorth } from './worth';
import { Gone, goneValidator, stockOf } from './winter';
import { settleWinter, tickCold } from './winterWork';
import { isCold } from './cold';
import { PhaseId, timeOfDay } from './clock';
import { moodValidator } from './mood';
import { COUNTERS, ChangedRows, PLACED, Rows, SOIL_BLOCKS, STORED, Table, byKey, changedRows, changedRowsValidators, rowsValidators } from './asOf';
import { loadRows, loadStored, saveRows } from './rows';
import { GONE_A_STEP, storeOfRow } from './stored';

const gameState = v.object({
  world: v.object(serializedWorld),
  playerDescriptions: v.array(v.object(serializedPlayerDescription)),
  agentDescriptions: v.array(v.object(serializedAgentDescription)),
  worldMap: v.object(serializedWorldMap),
  // What is saved beside the world document; absent: nothing is.
  placed: v.optional(rowsValidators.placed),
  soil: v.optional(rowsValidators.soil),
  stored: v.optional(rowsValidators.stored),
  counters: v.optional(rowsValidators.counters),
});
type GameState = Infer<typeof gameState>;

// The needs, body and mood of someone who died in the step they left in (town-0jt.1).
const needsValidator = v.object({ hunger: v.optional(hungerValidator), social: v.optional(socialValidator), energy: v.optional(energyValidator), body: v.optional(bodyValidator), mood: v.optional(moodValidator) });

const gameStateDiff = v.object({
  world: v.object(serializedWorld),
  playerDescriptions: v.optional(v.array(v.object(serializedPlayerDescription))),
  agentDescriptions: v.optional(v.array(v.object(serializedAgentDescription))),
  worldMap: v.optional(v.object(serializedWorldMap)),
  // The rows beside the world document that the step changed (asOf.ts).
  ...changedRowsValidators,
  agentOperations: v.array(v.object({ name: v.string(), args: v.any() })),
  endedConversations: v.optional(v.array(v.object(endedConversationFields))),
  messages: v.optional(
    v.array(
      v.object({
        conversationId: v.string(),
        author: v.string(),
        text: v.string(),
        messageUuid: v.string(),
      }),
    ),
  ),
  // Games of draughts paused or finished in the step: saved for the pair, or no longer (draughts.ts).
  savedDraughts: v.optional(v.array(v.object({ pair: v.string(), saved: v.optional(savedGameValidator) }))),
  // Coins, good time, trade, and tools on the belt, of the CLI players who left in the step, to be kept with their characters (town-3fb.2, town-p59),
  // and the chapter they left in (town-3fb.1).
  keptCoins: v.optional(v.array(v.object({ character: v.string(), coins: v.number(), goodTime: v.optional(v.number()), practice: v.optional(practiceValidator), books: v.optional(v.array(v.string())), belt: v.optional(v.array(carryingValidator)), chapter: v.optional(chapterMarkValidator), needs: v.optional(needsValidator), gone: v.optional(goneValidator) }))),
  // Offers to trade that ended in the step (town-3fb.5).
  trades: v.optional(v.array(endedOfferValidator)),
  // The board written up in the step (town-3fb.6).
  board: v.optional(boardWritingValidator),
  // Events recorded during the step (eventLog.ts), written with it.
  events: v.optional(v.array(recordedEvent)),
});
type GameStateDiff = Infer<typeof gameStateDiff>;

// The player's own actions, each of which ends a wait they were in (town-a4x.4).
export const STOPS_A_JOIN = new Set<string>([...WORK_INPUTS, 'moveTo', 'eat', 'wait', 'sleep', 'sit', 'askToPlay', 'useDoor', 'useStairs']);
export const ENDS_A_WAIT = new Set<string>([
  ...WORK_INPUTS,
  'placeSite',
  'moveTo',
  'eat',
  'sleep',
  'sit',
  'useDoor',
  'useStairs',
  'startConversation',
  'acceptInvite',
  'rejectInvite',
  'leaveConversation',
  'startTyping',
  'finishSendingMessage',
  'askToPlay',
  'draughtsMove',
  'draughtsAsk',
  'draughtsResign',
]);

const rowsByKey = ({ placed = [], soil = [], stored = [], counters = [] }: Partial<Rows>) => ({ counters: byKey(COUNTERS, counters), placed: byKey(PLACED, placed), soil: byKey(SOIL_BLOCKS, soil), stored: byKey(STORED, stored) });

/** What has changed in one of the tables; undefined: nothing. What is `saved` is as it will be once that is written. `goneNow`: which of the rows that are no more go in this step; the others are told again in the next. */
function takeChanges<Row extends { asOf: number }>(table: Table<Row>, saved: Map<string, Row>, now: Map<string, Row>, goneNow = (gone: string[]) => gone) {
  const { put, gone } = changedRows(table, saved, now);
  const changes = { put, gone: goneNow(gone) };
  for (const row of changes.put) saved.set(table.keyOf(row), row);
  for (const key of changes.gone) saved.delete(key);
  return changes.put.length || changes.gone.length ? changes : undefined;
}

export class Game extends AbstractGame {
  tickDuration = 16;
  stepDuration = 1000;
  maxTicksPerStep = 600;
  maxInputsPerStep = 32;

  world: World;
  /** The rows beside the world document as they are saved, with which those of now are compared. */
  savedRows: ReturnType<typeof rowsByKey>;

  historicalLocations: Map<GameId<'players'>, HistoricalObject<Location>>;

  descriptionsModified: boolean;
  worldMap: WorldMap;
  playerDescriptions: Map<GameId<'players'>, PlayerDescription>;
  agentDescriptions: Map<GameId<'agents'>, AgentDescription>;

  pendingOperations: Array<{ name: string; args: any }> = [];

  // Conversations that ended since the last save, as they were at that moment.
  endedConversations: EndedConversation[] = [];

  // Messages sent from within the engine (a parting message sent with a leave), stored by
  // saveDiff in the same transaction as the step that counted them.
  newMessages: Array<{
    conversationId: GameId<'conversations'>;
    author: GameId<'players'>;
    text: string;
    messageUuid: string;
  }> = [];

  // What happened to players during this step (eventLog.ts), written by saveDiff in the same
  // transaction as the state it describes.
  events: RecordedEvent[] = [];

  // Games of draughts paused or finished since the last save (draughts.ts).
  savedDraughts: Array<{ pair: string; saved?: SavedGame }> = [];

  // Coins of the CLI players who left since the last save, as they left (town-3fb.2): coins paid in the
  // step they leave in are in no saved world.
  boardWriting?: BoardWriting;
  endedOffers: EndedOffer[] = [];
  keptCoins: Array<{ character: string; coins: number; goodTime?: number; practice?: Practice; books?: string[]; belt?: Carrying[]; chapter?: StoredMark; needs?: Infer<typeof needsValidator>; gone?: Gone }> = [];
  /** Who has died since the last save (engine ids). */
  died = new Set<string>();

  numPathfinds: number;
  // The world as perception saw it at the start of this step (perception.ts, town-a4x.7).
  perceived?: Snapshot;

  // The time of the last tick simulated, so needs run down by game time (town-3xm.1). It starts at
  // the engine's clock, which a restart moves to the present: time while stopped never counts.
  lastTick?: number;
  // The game time for which nobody's warmth has been worked out yet (winterWork.ts).
  coldFor = 0;

  constructor(
    engine: Doc<'engines'>,
    public worldId: Id<'worlds'>,
    state: GameState,
  ) {
    super(engine);

    this.world = new World(state.world, state);
    this.savedRows = rowsByKey(state);
    const { placed } = this.world;
    const unknown = [...placed.values()].filter((p) => !isKnown(placed, p));
    if (unknown.length) console.warn(`Left out of the map, as this release does not know what they are: ${unknown.map((p) => p.id).join(', ')}`);
    delete this.world.historicalLocations;

    this.descriptionsModified = false;
    this.worldMap = new WorldMap(state.worldMap);
    this.worldMap.rejoin(this.world.placed, this.world.things, standsAt(this.world));
    this.agentDescriptions = parseMap(state.agentDescriptions, AgentDescription, (a) => a.agentId);
    this.playerDescriptions = parseMap(
      state.playerDescriptions,
      PlayerDescription,
      (p) => p.playerId,
    );

    this.historicalLocations = new Map();

    this.numPathfinds = 0;
    this.lastTick = engine.currentTime;
    if (addUpstairs(this.world.placed)) this.rejoin('putUp');
  }

  static async load(
    db: DatabaseReader,
    worldId: Id<'worlds'>,
    generationNumber: number,
  ): Promise<{ engine: Doc<'engines'>; gameState: GameState }> {
    const worldDoc = await db.get(worldId);
    if (!worldDoc) {
      throw new Error(`No world found with id ${worldId}`);
    }
    const worldStatus = await db
      .query('worldStatus')
      .withIndex('worldId', (q) => q.eq('worldId', worldId))
      .unique();
    if (!worldStatus) {
      throw new Error(`No engine found for world ${worldId}`);
    }
    if (isOldEdition(worldStatus)) {
      throw new ConvexError({ kind: 'engineNotRunning', message: `World ${worldId} is of an earlier edition of the town, and is about to be cleared` });
    }
    const engine = await loadEngine(db, worldStatus.engineId, generationNumber);
    return { engine, gameState: await Game.loadState(db, worldDoc) };
  }

  /** The town as it was last saved, whether its engine runs or not. */
  static async loadState(db: DatabaseReader, worldDoc: Doc<'worlds'>): Promise<GameState> {
    const worldId = worldDoc._id;
    const playerDescriptionsDocs = await db
      .query('playerDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', worldId))
      .collect();
    const agentDescriptionsDocs = await db
      .query('agentDescriptions')
      .withIndex('worldId', (q) => q.eq('worldId', worldId))
      .collect();
    const worldMapDoc = await db
      .query('maps')
      .withIndex('worldId', (q) => q.eq('worldId', worldId))
      .unique();
    if (!worldMapDoc) {
      throw new Error(`No map found for world ${worldId}`);
    }
    // Discard the system fields and historicalLocations from the world state.
    const { _id, _creationTime, historicalLocations: _, ...world } = worldDoc;
    const playerDescriptions = playerDescriptionsDocs
      // Discard player descriptions for players that no longer exist.
      .filter((d) => !!world.players.find((p) => p.id === d.playerId))
      .map(({ _id, _creationTime, worldId: _, ...doc }) => doc);
    const agentDescriptions = agentDescriptionsDocs
      .filter((a) => !!world.agents.find((p) => p.id === a.agentId))
      .map(({ _id, _creationTime, worldId: _, ...doc }) => doc);
    const {
      _id: _mapId,
      _creationTime: _mapCreationTime,
      worldId: _mapWorldId,
      ...worldMap
    } = worldMapDoc;
    return {
      world,
      playerDescriptions,
      agentDescriptions,
      worldMap,
      ...(await loadRows(db, worldDoc)),
      stored: await loadStored(db, worldDoc),
    };
  }

  allocId<T extends IdTypes>(idType: T): GameId<T> {
    const id = allocGameId(idType, this.world.nextId);
    this.world.nextId += 1;
    return id;
  }

  /** The town writes up the board (board.ts): what those in the town hold now, saved with the step. */
  writeBoard(asOf: AsOf) {
    this.boardWriting = { asOf, held: heldNow(this.world.players.values()), ...this.coinsWaiting(), ...(this.world.debts.length ? { debts: debtsUp(this.world.debts) } : {}), ...(this.world.jobs.length ? { jobs: jobsUp(this.world) } : {}), ...(this.world.winterComing || this.world.winterDay !== undefined ? { stock: stockOf({ ...this.world, players: this.world.players.values() }) } : {}) };
  }

  /** The coins that wait now for those away (kept.ts), to be counted with theirs as the step is saved. */
  coinsWaiting(): { waiting?: Waiting } {
    const waiting = coinsWaiting(this.world.kept.values());
    return waiting.length ? { waiting } : {};
  }

  /** What follows from what has happened, in order (happenings.ts). */
  happened(happened: Happened[]) {
    for (const h of happened) follow(this, h);
  }

  /** Whether something can lie on a tile, for goods put down where someone is: ground of the area they are in. */
  canLie = (who: { inside?: string }) => groundOf(this.worldMap, who.inside);

  /**
   * Something was put up, taken down or felled, or stands again: the map is as it is now. Whoever and whatever is on ground
   * that is blocked by it is moved to the nearest that is free, and they are told `why`; where ground has only `opened`, nobody is.
   */
  rejoin(why: Rejoined) {
    this.worldMap.rejoin(this.world.placed, this.world.things, standsAt(this.world));
    leaveLostSeats(this);
    if (why !== 'opened') makeWay(this, this.lastTick ?? 0, why);
  }

  /** Nobody cared for something players put up for too long, and it goes (raising.ts). */
  lapse(id: string) {
    lapse(this, id);
  }

  /** For the town's own log, told to nobody (town-3fb.10). */
  log(data: LogData) {
    this.events.push(logged(data, timeOfDay(this.world.clock).day));
  }

  // The time of day changing is told to every CLI player who can notice it (town-4rn.1). On a new day of a chapter each is
  // also pointed to the board, once: those asleep, as they wake (town-eno.38).
  tellTimeOfDay(phase: PhaseId, newDay: boolean) {
    const players = [...this.world.players.values()].filter((p) => p.human);
    const awake = players.filter((p) => !p.outCold).map((p) => p.id);
    const look = newDay && this.world.chapterNow.state === 'running' && [...this.worldMap.things.values()].some((t) => t.kind === BOARD);
    if (awake.length) this.recordEvent({ kind: 'timeOfDay', phase, ...(look ? { look, ...this.winterTold() } : {}) }, awake);
    if (look) for (const { sleep } of players) if (sleep) sleep.toldToLook = true;
  }

  /** Of the winter that the board announces, its day, or which of its days it is, for the morning's pointer to the board. */
  winterTold(): { winter?: number; winterDay?: number } {
    const { winterComing, winterDay, winter } = this.world;
    // On its first morning they are told that it has come.
    return winterComing ? { winter: winterComing.day } : winterDay !== undefined && isCold(winter) ? { winterDay } : {};
  }

  // Record an event for the players told (`to`); a player's own actions aren't news to them.
  recordEvent(data: EventData, to: string[]) {
    this.events.push(makeEvent(data, to));
  }

  scheduleOperation(name: string, args: unknown) {
    this.pendingOperations.push({ name, args });
  }

  handleInput<Name extends InputNames>(now: number, name: Name, args: InputArgs<Name>) {
    const handler = inputs[name]?.handler;
    if (!handler) {
      throw new Error(`Invalid input: ${name}`);
    }
    // Any input naming a player counts as activity for the idle kick.
    this.markPlayerActive(now, args);
    // Doing anything else ends a wait, untold: the player knows what they did (town-a4x.4).
    if (ENDS_A_WAIT.has(name)) {
      const playerId = (args as { playerId?: string }).playerId;
      const player = playerId && this.world.players.get(playerId as GameId<'players'>);
      if (player && player.commitment?.kind === 'wait') delete player.commitment;
    }
    // Walking off, eating or waiting stops joining a group (town-a4x.8); its members are told. Once they have no further to go, eating doesn't: a meal
    // goes on through a conversation, so also while one waits to be let in (town-eno.23).
    if (STOPS_A_JOIN.has(name)) {
      const playerId = (args as { playerId?: string }).playerId;
      const player = playerId && this.world.players.get(playerId as GameId<'players'>);
      const joining = player && joiningOf(this, player.id);
      if (player && joining && !(name === 'eat' && (keepsSeat(player) || joining.arrival.status === 'waiting'))) withdrawArrival(this, now, joining.conversation, player);
    }
    return handler(this, now, args as any);
  }

  markPlayerActive(now: number, args: unknown) {
    const playerId = (args as { playerId?: unknown } | null | undefined)?.playerId;
    if (typeof playerId !== 'string') {
      return;
    }
    const player = this.world.players.get(playerId as GameId<'players'>);
    if (player && player.lastInput < now) {
      player.lastInput = now;
    }
  }

  beginStep(_now: number) {
    // Store the current location of all players in the history tracking buffer.
    this.historicalLocations.clear();
    for (const player of this.world.players.values()) {
      this.historicalLocations.set(
        player.id,
        new HistoricalObject(locationFields, playerLocation(player)),
      );
    }
    this.numPathfinds = 0;
    this.perceived = this.snapshot();
  }

  snapshot(): Snapshot {
    return snapshot(
      this.world.players.values(),
      [...this.world.conversations.values()].map((c) => ({ id: c.id, participants: [...c.participants.values()] })),
      this.worldMap.things,
      this.world.things,
      this.world.soil,
    );
  }

  // What each CLI player noticed this step: changes in view, conversations within earshot.
  perceive() {
    if (!this.perceived) return;
    this.events.push(
      ...perceptionEvents(this.perceived, {
        players: [...this.world.players.values()],
        conversations: [...this.world.conversations.values()].map((c) => ({ id: c.id, participants: [...c.participants.values()] })),
        things: this.worldMap.things,
        states: this.world.things,
        soil: this.world.soil,
        places: this.worldMap.places,
        areas: this.worldMap.areas,
      }),
    );
    for (const p of this.world.players.values()) p.noticeWithered(this);
    // What went out of a CLI player's view is remembered for a while (town-9uw), but nothing seen while out cold.
    const at = this.lastTick;
    if (at !== undefined) {
      const players = [...this.world.players.values()];
      const seen = { things: this.worldMap.things, states: this.world.things, stacks: [...this.world.stacks.values()], soil: this.world.soil, places: this.worldMap.places, map: this.worldMap };
      for (const p of players) {
        if (p.human && (p.outCold ? p.lately?.length : true)) {
          p.lately = rememberSeen(p, p.outCold ? [] : players, this.perceived.players, seen, at);
        }
      }
    }
    this.perceived = undefined;
  }

  tick(now: number) {
    const dt = this.lastTick === undefined ? 0 : Math.max(0, now - this.lastTick);
    this.lastTick = now;
    settleWinter(this);
    tickCold(this, dt);
    // Before anyone is removed for idling: when both have gone quiet, the one to move loses (town-7lw.2).
    tickDraughts(this, dt);
    for (const player of this.world.players.values()) {
      player.tick(this, now);
    }
    for (const player of [...this.world.players.values()]) {
      // First, so that a feeling that starts now is not worn down by the time before it.
      player.tickFeelings(this, dt);
      player.tickHunger(this, dt);
      player.tickSocial(this, dt);
      player.tickEnergy(this, now, dt);
      player.tickBody(this, now, dt);
    }
    this.happened(this.world.tickThings(dt, this.worldMap.heldTrees, this.worldMap.isIndoors));
    // After the soil's and the bread's own time, so what is tilled, sown or baked now starts whole.
    for (const player of this.world.players.values()) {
      player.tickCarried(this, dt);
      player.tickWork(this, now, dt);
    }
    const { phase, newDay: day } = this.world.moveClock(dt);
    if (phase) this.tellTimeOfDay(phase, !!day);
    if (day) newDay(this, day, now);
    this.happened(tickMerchant(townOf(this, now), dt));
    for (const player of this.world.players.values()) {
      player.tickPathfinding(this, now);
    }
    for (const player of this.world.players.values()) {
      player.tickPosition(this, now);
    }
    settleLifting(this);
    for (const player of this.world.players.values()) {
      player.noticeStores(this);
      player.noticeKept(this);
      player.noticeCounters(this);
    }
    // Once everyone is where they are now: offers end as the two part (town-3fb.5).
    this.happened(tickTrades(townOf(this, now), dt));
    for (const conversation of this.world.conversations.values()) {
      conversation.tick(this, now);
    }
    for (const player of this.world.players.values()) {
      player.tickWait(this, now);
    }
    for (const agent of this.world.agents.values()) {
      agent.tick(this, now);
    }
    this.tickWalkingOver(now);
    // Last, after everything that starts or ends a feeling (town-eno.2).
    for (const player of this.world.players.values()) {
      player.settleMood(this);
    }

    // Save each player's location into the history buffer at the end of
    // each tick.
    for (const player of this.world.players.values()) {
      let historicalObject = this.historicalLocations.get(player.id);
      if (!historicalObject) {
        historicalObject = new HistoricalObject(locationFields, playerLocation(player));
        this.historicalLocations.set(player.id, historicalObject);
      }
      historicalObject.update(now, playerLocation(player));
    }
  }

  // Players without an agent (humans) who have accepted or started a conversation
  // walk over to the other participant automatically, just like agents do.
  tickWalkingOver(now: number) {
    if (this.world.conversations.size === 0) {
      return;
    }
    const agentPlayerIds = new Set([...this.world.agents.values()].map((a) => a.playerId));
    for (const player of [...this.world.players.values()]) {
      if (agentPlayerIds.has(player.id)) {
        continue;
      }
      this.world.walkingConversation(player)?.tickWalkingOver(this, now, player);
    }
  }

  async saveStep(ctx: ActionCtx, engineUpdate: EngineUpdate): Promise<void> {
    // Taken once: a save that is tried again is the same save (town-v4u.11).
    const diff = this.takeDiff();
    await retrying('Saving the world', () =>
      ctx.runMutation(internal.aiTown.game.saveWorld, {
        engineId: this.engine._id,
        engineUpdate,
        worldId: this.worldId,
        worldDiff: diff,
      }),
    );
  }

  takeDiff(): GameStateDiff {
    const historicalLocations = [];
    let bufferSize = 0;
    for (const [id, historicalObject] of this.historicalLocations.entries()) {
      const buffer = historicalObject.pack();
      if (!buffer) {
        continue;
      }
      historicalLocations.push({ playerId: id, location: buffer });
      bufferSize += buffer.byteLength;
    }
    if (bufferSize > 0) {
      console.debug(
        `Packed ${Object.entries(historicalLocations).length} history buffers in ${(
          bufferSize / 1024
        ).toFixed(2)}KiB.`,
      );
    }
    this.historicalLocations.clear();
    this.perceive();

    const result: GameStateDiff = {
      world: { ...this.world.serialize(), historicalLocations },
      agentOperations: this.pendingOperations,
      endedConversations: this.endedConversations,
      ...(this.newMessages.length ? { messages: this.newMessages } : {}),
      ...(this.savedDraughts.length ? { savedDraughts: this.savedDraughts } : {}),
      ...(this.keptCoins.length ? { keptCoins: this.keptCoins } : {}),
      ...(this.endedOffers.length ? { trades: this.endedOffers } : {}),
      ...(this.boardWriting ? { board: this.boardWriting } : {}),
      ...(this.events.length ? { events: this.events } : {}),
      ...this.takeChangedRows(),
    };
    this.savedDraughts = [];
    this.keptCoins = [];
    this.died.clear();
    delete this.boardWriting;
    this.endedOffers = [];
    this.pendingOperations = [];
    this.endedConversations = [];
    this.newMessages = [];
    this.events = [];
    if (this.descriptionsModified) {
      result.playerDescriptions = serializeMap(this.playerDescriptions);
      result.agentDescriptions = serializeMap(this.agentDescriptions);
      result.worldMap = this.worldMap.serialize();
      this.descriptionsModified = false;
    }
    return result;
  }

  /** The rows that the step is to write, which are the saved ones from here on. */
  takeChangedRows(): ChangedRows {
    const now = rowsByKey(this.world.rows());
    const placed = takeChanges(PLACED, this.savedRows.placed, now.placed);
    const soil = takeChanges(SOIL_BLOCKS, this.savedRows.soil, now.soil);
    // A store that is taken down may have any number of rows. Nobody reads them any more, and an engine that starts with some left deletes them (World).
    const isStanding = (id: string) => this.world.placed.has(storeOfRow(id));
    const stored = takeChanges(STORED, this.savedRows.stored, now.stored, (gone) => [...gone.filter(isStanding), ...gone.filter((id) => !isStanding(id)).slice(0, GONE_A_STEP)]);
    const counters = takeChanges(COUNTERS, this.savedRows.counters, now.counters);
    return { ...(placed && { placed }), ...(soil && { soil }), ...(stored && { stored }), ...(counters && { counters }) };
  }

  static async saveDiff(ctx: MutationCtx, worldId: Id<'worlds'>, diff: GameStateDiff) {
    const existingWorld = await ctx.db.get(worldId);
    if (!existingWorld) {
      throw new Error(`No world found with id ${worldId}`);
    }
    const newWorld = diff.world;
    // Archive newly deleted players, conversations, and agents.
    for (const player of existingWorld.players) {
      if (!newWorld.players.some((p) => p.id === player.id)) {
        await ctx.db.insert('archivedPlayers', { worldId, ...player });
        // A CLI player's hunger stays with their character, so they find it as they left it when they
        // come back (town-3xm.1): the meter as of the save before the step they left in. The visit
        // ends: its wall time is added to their time in the town.
        const tokenId = player.human && ctx.db.normalizeId('characters', player.human);
        const token = tokenId && (await ctx.db.get(tokenId));
        if (token) {
          await ctx.db.patch(token._id, {
            ...(player.hunger ? { hunger: player.hunger } : {}),
            ...(player.social ? { social: player.social } : {}),
            ...(player.energy ? { energy: player.energy } : {}),
            ...(player.mood ? { mood: player.mood } : {}),
            ...(bodyOf(player) ? { body: bodyOf(player), health: undefined } : {}),
            warmth: player.warmth,
            ...(token.visitStartedAt !== undefined
              ? {
                  timeInTown: (token.timeInTown ?? 0) + Math.max(0, Date.now() - token.visitStartedAt),
                  visitStartedAt: undefined,
                }
              : {}),
          });
        }
      }
    }
    for (const { character, coins, goodTime, practice, books, belt, chapter, needs, gone } of diff.keptCoins ?? []) {
      const id = ctx.db.normalizeId('characters', character);
      if (id && (await ctx.db.get(id))) await ctx.db.patch(id, { coins, goodTime, practice, chapter, belt, ...(books ? { books } : {}), ...needs, ...(gone ? { gone, warmth: undefined } : {}) });
    }
    for (const trade of diff.trades ?? []) {
      await ctx.db.insert('trades', { worldId, ...trade });
    }
    if (diff.board) await saveBoard(ctx.db, worldId, diff.board, loadChapter(newWorld.chapter));
    // Messages sent with a leave are stored with the step that made the leave, before archiving,
    // so the partner sees both together and the archive counts them.
    for (const message of diff.messages ?? []) {
      await ctx.db.insert('messages', { worldId, ...message });
    }
    // Ended conversations are archived from the record taken when they ended (town-1oq,
    // town-33n), not from the world as saved before this step.
    const ended = [...(diff.endedConversations ?? [])];
    for (const conversation of existingWorld.conversations) {
      const gone = !newWorld.conversations.some((c) => c.id === conversation.id);
      if (gone && !ended.some((e) => e.id === conversation.id)) {
        // Should not happen: every ending goes through Conversation.end.
        console.warn(`Conversation ${conversation.id} disappeared without an ending`);
        ended.push({
          id: conversation.id,
          creator: conversation.creator,
          created: conversation.created,
          ended: Date.now(),
          lastMessage: conversation.lastMessage,
          numMessages: conversation.numMessages,
          participants: conversation.participants.map((p) => p.playerId),
          reached: 'invited',
          endReason: 'left',
        });
      }
    }
    for (const conversation of ended) {
      await archiveConversation(ctx, worldId, conversation);
      await noteConversation(ctx.db, worldId, conversation, [...existingWorld.players, ...newWorld.players], Date.now());
    }
    for (const conversation of existingWorld.agents) {
      if (!newWorld.agents.some((a) => a.id === conversation.id)) {
        await ctx.db.insert('archivedAgents', { worldId, ...conversation });
      }
    }
    for (const { pair, saved } of diff.savedDraughts ?? []) {
      const row = await ctx.db
        .query('draughtsGames')
        .withIndex('pair', (q) => q.eq('worldId', worldId).eq('pair', pair))
        .unique();
      if (saved && row) await ctx.db.patch(row._id, { saved });
      else if (saved) await ctx.db.insert('draughtsGames', { worldId, pair, saved });
      else if (row) await ctx.db.delete(row._id);
    }
    // Update the world state.
    await ctx.db.replace(worldId, newWorld);
    await saveRows(ctx.db, worldId, diff);
    // CLI characters' time in town, on which their memories fade (playerMemory/core.ts).
    await updateTownClocks(ctx.db, existingWorld.players, newWorld.players, Date.now());

    // The events of this step, then players coming into and going out of view since the last
    // save, into the history and each player's list (eventLog.ts).
    const keys = new Map<string, string>();
    for (const player of [...existingWorld.players, ...newWorld.players]) {
      keys.set(player.id, listKey(player));
    }
    const events = (diff.events ?? []) as RecordedEvent[];
    let dayOver: { held: Array<{ character: string; coins: number }>; characters: Doc<'characters'>[]; inTown: Set<string>; chapter: number } | undefined;
    for (const { data } of events) {
      // Told to its player even if they had left before it: they hear of it as they come back.
      if (data.kind === 'notDone') keys.set(data.playerId, data.character);
      if (data.kind === 'dayEnded') {
        const [characters, chapter] = [await ctx.db.query('characters').collect(), loadChapter(newWorld.chapter)];
        const inTown = new Set((data.coins as BoardWriting['held']).map((c) => c.character));
        data.coins = everyonesCoins(withWaiting(characters, data.waiting), data.coins, chapter);
        delete data.waiting;
        dayOver = { held: data.coins, characters, inTown, chapter: chapterId(chapter) };
      }
      // It comes right after the end of its day (morning.ts).
      if (data.kind === 'netWorth' && data.now && dayOver) {
        Object.assign(data, netWorth(data.now, dayOver.held, dayOver.characters, dayOver.inTown, dayOver.chapter));
        delete data.now;
      }
    }
    await tellOnBoard(ctx.db, worldId, events, (playerId) => keys.get(playerId));
    await appendEvents(
      ctx.db,
      worldId,
      [...events, ...(await noticesEnding(ctx.db, worldId, existingWorld, newWorld)), ...(await plansWaited(ctx.db, existingWorld, newWorld)), ...visionEvents(existingWorld, newWorld)],
      (playerId) => keys.get(playerId),
      scorer(ctx.db, worldId, newWorld, Date.now()),
      // By what each is doing as this step leaves them.
      mayWakeIn(newWorld),
    );
    await logActivities(ctx.db, worldId, existingWorld, newWorld, Date.now());

    // Update the larger description tables if they changed.
    const { playerDescriptions, agentDescriptions, worldMap } = diff;
    if (playerDescriptions) {
      for (const description of playerDescriptions) {
        const existing = await ctx.db
          .query('playerDescriptions')
          .withIndex('worldId', (q) =>
            q.eq('worldId', worldId).eq('playerId', description.playerId),
          )
          .unique();
        if (existing) {
          await ctx.db.replace(existing._id, { worldId, ...description });
        } else {
          await ctx.db.insert('playerDescriptions', { worldId, ...description });
        }
      }
    }
    if (agentDescriptions) {
      for (const description of agentDescriptions) {
        const existing = await ctx.db
          .query('agentDescriptions')
          .withIndex('worldId', (q) => q.eq('worldId', worldId).eq('agentId', description.agentId))
          .unique();
        if (existing) {
          await ctx.db.replace(existing._id, { worldId, ...description });
        } else {
          await ctx.db.insert('agentDescriptions', { worldId, ...description });
        }
      }
    }
    if (worldMap) {
      const existing = await ctx.db
        .query('maps')
        .withIndex('worldId', (q) => q.eq('worldId', worldId))
        .unique();
      if (existing) {
        await ctx.db.replace(existing._id, { worldId, ...worldMap });
      } else {
        await ctx.db.insert('maps', { worldId, ...worldMap });
      }
    }
    // Start the desired agent operations.
    for (const operation of diff.agentOperations) {
      await runAgentOperation(ctx, operation.name, operation.args);
    }
  }
}

// The message count is the number of stored messages: a message stored while the conversation was
// live in the world document is counted even if the engine saw it only after the ending. Players
// and agents only store messages for a conversation that is live in the world document, and this
// runs in the same transaction that takes it out, so the count is exact.
// What each CLI player is doing, when it changes (town-a4x.11: idle fraction): "away" once they
// leave the world.
async function logActivities(
  db: MutationCtx['db'],
  worldId: Id<'worlds'>,
  before: SerializedWorld,
  after: SerializedWorld,
  now: number,
) {
  const kindIn = (world: SerializedWorld, human: string) => {
    const p = world.players.find((q) => q.human === human);
    return p ? activityIn(world, p, () => '').kind : 'away';
  };
  const humans = new Set([...before.players, ...after.players].map((p) => p.human).filter((h): h is string => !!h));
  for (const human of humans) {
    const was = kindIn(before, human);
    const is = kindIn(after, human);
    if (was !== is) await db.insert('activityLog', { worldId, player: human, at: now, activity: is });
  }
}

async function archiveConversation(
  ctx: MutationCtx,
  worldId: Id<'worlds'>,
  conversation: EndedConversation,
) {
  const messages = await ctx.db
    .query('messages')
    .withIndex('conversationId', (q) =>
      q.eq('worldId', worldId).eq('conversationId', conversation.id),
    )
    .collect();
  if (messages.length !== conversation.numMessages) {
    console.log(
      `Conversation ${conversation.id}: ${messages.length} messages stored, ${conversation.numMessages} counted by the engine`,
    );
  }
  await ctx.db.insert('archivedConversations', {
    worldId,
    ...conversation,
    numMessages: messages.length,
  });
  const participants = conversation.participants;
  for (const player1 of participants) {
    for (const player2 of participants) {
      if (player1 === player2) {
        continue;
      }
      await ctx.db.insert('participatedTogether', {
        worldId,
        conversationId: conversation.id,
        player1,
        player2,
        ended: conversation.ended,
      });
    }
  }
}

export const loadWorld = internalQuery({
  args: {
    worldId: v.id('worlds'),
    generationNumber: v.number(),
  },
  handler: async (ctx, args) => {
    return await Game.load(ctx.db, args.worldId, args.generationNumber);
  },
});

export const saveWorld = internalMutation({
  args: {
    engineId: v.id('engines'),
    engineUpdate,
    worldId: v.id('worlds'),
    worldDiff: gameStateDiff,
  },
  handler: async (ctx, args) => {
    await applyEngineUpdate(ctx, args.engineId, args.engineUpdate);
    await Game.saveDiff(ctx, args.worldId, args.worldDiff);
  },
});
