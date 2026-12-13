// Token-authenticated player API for external (CLI) players.
//
// The host creates an invite per player with
//   npx convex run town:createInvite '{"name":"sam"}'
// which prints a secret token once. Only its SHA-256 hash is stored. Every
// public function here takes that token, resolves it to a `playerTokens`
// document and only ever acts on that document's own player in the default
// world. A player's engine `tokenIdentifier` (the public `human` field of a
// world player) is the token document's _id, which is not secret: knowing it
// grants nothing, since authentication is always by token.

import { ConvexError, v } from 'convex/values';
import {
  DatabaseReader,
  MutationCtx,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from './_generated/server';
import { Doc, Id } from './_generated/dataModel';
import { internal } from './_generated/api';
import { characters, Descriptions } from '../data/characters';
import { mapheight, mapwidth } from '../data/gentle';
import { engineInsertInput } from './engine/abstractGame';
import { InputArgs, InputNames } from './aiTown/inputs';
import { keepWorldAlive } from './world';
import { approachCell, findTarget, viewFrom, visionRules } from './aiTown/vision';
import { deriveConversationState, viewerSide } from './aiTown/conversationState';
import { HUMAN_IDLE_TOO_LONG, MAX_HUMAN_PLAYERS } from './constants';
import {
  MAX_MESSAGE_LENGTH,
  MAX_PERSONA_LENGTH,
  MAX_TOKEN_LENGTH,
  generateToken,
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
// Host-only (internal) functions
// ---------------------------------------------------------------------------

export const createInvite = internalAction({
  args: { name: v.string(), url: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ name: string; token: string; code: string }> => {
    const url = (args.url ?? process.env.CONVEX_CLOUD_URL)?.replace(/\/+$/, '');
    if (!url) {
      throw new Error('No deployment URL known: pass one as "url".');
    }
    // Real randomness is only available in actions, which is why this is one.
    const token = generateToken();
    const tokenHash = await hashToken(token);
    await ctx.runMutation(internal.town.storeInvite, { name: args.name, tokenHash });
    return { name: args.name, token, code: `${url}#${token}` };
  },
});

export const storeInvite = internalMutation({
  args: { name: v.string(), tokenHash: v.string() },
  handler: async (ctx, args) => {
    const error = validatePlayerName(args.name);
    if (error) {
      throw new ConvexError(error);
    }
    if (Descriptions.some((d) => sameName(d.name, args.name))) {
      throw new ConvexError(`"${args.name}" is the name of an AI character`);
    }
    const existing = await ctx.db.query('playerTokens').collect();
    if (existing.some((t) => sameName(t.name, args.name))) {
      throw new ConvexError(`An invite named "${args.name}" already exists`);
    }
    await ctx.db.insert('playerTokens', { name: args.name, tokenHash: args.tokenHash });
    return null;
  },
});

export const revokeInvite = internalMutation({
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const tokenDoc = (await ctx.db.query('playerTokens').collect()).find((t) =>
      sameName(t.name, args.name),
    );
    if (!tokenDoc) {
      throw new ConvexError(`No invite named "${args.name}"`);
    }
    const worldStatus = await defaultWorldStatus(ctx.db);
    const world = worldStatus && (await ctx.db.get(worldStatus.worldId));
    const me = world && findMe(world, tokenDoc);
    if (worldStatus && me) {
      await sendInput(ctx, worldStatus, 'leave', { playerId: me.id });
    }
    await ctx.db.delete(tokenDoc._id);
    return null;
  },
});

export const listInvites = internalQuery({
  args: {},
  handler: async (ctx) => {
    const worldStatus = await defaultWorldStatus(ctx.db);
    const world = worldStatus && (await ctx.db.get(worldStatus.worldId));
    const tokens = await ctx.db.query('playerTokens').collect();
    return tokens.map((t) => ({
      name: t.name,
      inWorld: !!(world && findMe(world, t)),
      character: t.character ?? null,
    }));
  },
});

// ---------------------------------------------------------------------------
// Player API (public, token-authenticated)
// ---------------------------------------------------------------------------

export const join = mutation({
  args: {
    token: v.string(),
    persona: v.optional(v.string()),
    character: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token);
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
      character = characters[Math.floor(Math.random() * characters.length)].name;
    }
    if (persona !== tokenDoc.persona || character !== tokenDoc.character) {
      await ctx.db.patch(tokenDoc._id, { persona, character });
    }

    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'join', {
      name: tokenDoc.name,
      character,
      description: persona ?? `${tokenDoc.name} is a player`,
      tokenIdentifier: tokenDoc._id,
    });
    return null;
  },
});

export const look = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token);
    const { world } = await loadDefaultWorld(ctx.db);
    const me = findMe(world, tokenDoc);
    const info = await loadPlayerInfo(
      ctx.db,
      world._id,
      world.players.map((p) => p.id),
    );
    const nameOf = (playerId: string) => info.get(playerId)?.name ?? playerId;
    const agentPlayerIds = new Set(world.agents.map((a) => a.playerId));
    const conversationOf = new Map<string, WorldConversation>();
    for (const conversation of world.conversations) {
      for (const member of conversation.participants) {
        conversationOf.set(member.playerId, conversation);
      }
    }

    // Only what this player can see (town-lx6.2): nothing out of view is reported.
    const places = me ? await loadPlaces(ctx.db, world._id) : [];
    const view = me
      ? viewFrom({
          me,
          players: world.players,
          conversations: world.conversations,
          places,
          info: (playerId) => info.get(playerId),
          agentPlayerIds,
        })
      : { players: [], places: [] };

    // The conversation's state comes from the server (conversationState.ts), the same for both
    // players, each with their own role; clients do not work it out from memberships.
    let conversation = null;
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
      const current = conversationOf.get(me.id);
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
        conversation = {
          id: current.id,
          state: mine.derived?.state ?? ('unknown' as const),
          role: mine.role,
          with: { playerId: mine.partner, name: nameOf(mine.partner) },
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

    return {
      serverTime: Date.now(),
      me: {
        name: tokenDoc.name,
        inWorld: !!me,
        ...(me
          ? {
              playerId: me.id,
              position: roundPoint(me.position),
              moving: !!me.pathfinding,
              ...(me.pathfinding ? { destination: roundPoint(me.pathfinding.destination) } : {}),
            }
          : { moving: false }),
      },
      map: { width: mapwidth, height: mapheight },
      vision: visionRules(),
      players: view.players,
      places: view.places,
      conversation,
      // Conversations I left while my partner can still reply (see above).
      left,
      // My most recent ended conversations and invites, newest first, each with how far it got,
      // why it ended and who ended it ("you", "them", or null for a time-out).
      endings,
      lastConversation: endings[0] ?? null,
    };
  },
});

export const conversationMessages = query({
  args: { token: v.string(), conversationId: v.string() },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token);
    const { world } = await loadDefaultWorld(ctx.db);
    let participants: string[] | undefined;
    const current = world.conversations.find((c) => c.id === args.conversationId);
    if (current) {
      participants = current.participants.map((m) => m.playerId);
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
      (id) => info.get(id)?.name ?? id,
    );
    return messages.map(stripUuid);
  },
});

export const move = mutation({
  args: { token: v.string(), x: v.number(), y: v.number() },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token);
    if (!Number.isInteger(args.x) || !Number.isInteger(args.y)) {
      throw new ConvexError('Coordinates must be whole numbers');
    }
    const map = await loadMap(ctx.db, world._id);
    const width = map?.width ?? mapwidth;
    const height = map?.height ?? mapheight;
    if (args.x < 0 || args.y < 0 || args.x >= width || args.y >= height) {
      throw new ConvexError(`(${args.x}, ${args.y}) is outside the map (${width}x${height})`);
    }
    if (myMembership(world, me)?.status.kind === 'participating') {
      throw new ConvexError('You are in a conversation; leave it before moving');
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'moveTo', {
      playerId: me.id,
      destination: { x: args.x, y: args.y },
    });
    return null;
  },
});

export const stop = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const { worldStatus, me } = await loadPlayer(ctx, args.token);
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'moveTo', { playerId: me.id, destination: null });
    return null;
  },
});

// Walk to a player or place the caller can see, by name: next to a player, or to the nearest
// open cell on or next to a place.
export const moveTo = mutation({
  args: { token: v.string(), target: v.string() },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token);
    if (myMembership(world, me)?.status.kind === 'participating') {
      throw new ConvexError('You are in a conversation; leave it before moving');
    }
    const map = await loadMap(ctx.db, world._id);
    const info = await loadPlayerInfo(
      ctx.db,
      world._id,
      world.players.map((p) => p.id),
    );
    const target = findTarget({
      me,
      players: world.players,
      conversations: world.conversations,
      places: map?.places ?? [],
      info: (playerId) => info.get(playerId),
      query: args.target,
    });
    if ('error' in target) {
      throw new ConvexError(target.error);
    }
    const cells =
      target.kind === 'player'
        ? [{ x: Math.round(target.position.x), y: Math.round(target.position.y) }]
        : target.place.cells.map(([x, y]) => ({ x, y }));
    const others = world.players.filter((p) => p.id !== me.id).map((p) => p.position);
    const destination = map && approachCell(map, me.position, cells, others);
    if (!destination) {
      throw new ConvexError(`You can't find a way to ${target.name} from here.`);
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'moveTo', { playerId: me.id, destination });
    return { kind: target.kind, name: target.name, destination };
  },
});

// Invite a player the caller can see, by name (or by player id).
export const invite = mutation({
  args: { token: v.string(), name: v.optional(v.string()), playerId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token);
    const info = await loadPlayerInfo(
      ctx.db,
      world._id,
      world.players.map((p) => p.id),
    );
    const myName = info.get(me.id)?.name;
    if (args.playerId === me.id || (args.name && myName && sameName(args.name.trim(), myName))) {
      throw new ConvexError("You can't invite yourself");
    }
    const byId = args.playerId !== undefined && world.players.find((p) => p.id === args.playerId);
    const target = findTarget({
      me,
      players: world.players,
      conversations: world.conversations,
      places: [],
      info: (playerId) => info.get(playerId),
      query: args.name ?? (byId ? info.get(byId.id)?.name ?? byId.id : args.playerId ?? ''),
      playersOnly: true,
    });
    if ('error' in target) {
      throw new ConvexError(target.error);
    }
    if (byId && target.id !== byId.id) {
      throw new ConvexError(`You can't see ${info.get(byId.id)?.name ?? byId.id} from here.`);
    }
    const invitee = world.players.find((p) => p.id === target.id)!;
    const nameOf = (id: string) => info.get(id)?.name ?? id;
    const current = myConversation(world, me);
    const mine = current && myConversationView(current, me.id);
    // After the partner left, inviting someone closes what is left of the conversation.
    if (mine && !mine.derived?.leaving) {
      const w = nameOf(mine.partner);
      const sameTarget = mine.partner === invitee.id;
      const state = mine.derived?.state;
      if (state === 'invited' && mine.role === 'invitee') {
        throw new ConvexError(
          sameTarget
            ? `${w} invited you first: town accept (or town decline)`
            : `You have a pending invite from ${w}: town accept or town decline first`,
        );
      }
      if (state === 'invited') {
        throw new ConvexError(
          sameTarget
            ? `You already invited ${w}; waiting for their answer`
            : `You have a pending invite to ${w}; town leave withdraws it`,
        );
      }
      if (state === 'accepted') {
        throw new ConvexError(`You and ${w} are walking to each other; town leave first`);
      }
      throw new ConvexError(`You are already talking with ${w}; town leave first`);
    }
    const theirs = world.conversations.find((c) =>
      c.participants.some((m) => m.playerId === invitee.id),
    );
    if (theirs && !theirs.leaving) {
      const state = deriveConversationState(theirs)?.state;
      throw new ConvexError(
        state === 'invited'
          ? `${target.name} has a pending invite`
          : state === 'accepted'
            ? `${target.name} is about to talk with someone`
            : `${target.name} is already in a conversation`,
      );
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'startConversation', {
      playerId: me.id,
      invitee: invitee.id,
    });
    return { playerId: invitee.id, name: target.name };
  },
});

export const accept = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token);
    const conversation = await pendingInviteToMe(ctx.db, world, me);
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'acceptInvite', {
      playerId: me.id,
      conversationId: conversation.id,
    });
    return null;
  },
});

const declineArgs = { token: v.string() };
async function declineHandler(ctx: MutationCtx, args: { token: string }) {
  const { worldStatus, world, me } = await loadPlayer(ctx, args.token);
  const conversation = await pendingInviteToMe(ctx.db, world, me);
  await keepWorldAlive(ctx, worldStatus);
  await sendInput(ctx, worldStatus, 'rejectInvite', {
    playerId: me.id,
    conversationId: conversation.id,
  });
  return null;
}

// Decline the pending invite. `reject` is the old name, kept for older CLIs.
export const decline = mutation({ args: declineArgs, handler: declineHandler });
export const reject = mutation({ args: declineArgs, handler: declineHandler });

// Leave, optionally with a parting message (`town leave -m`). The message and the leave are one
// engine input, so the partner gets the message and the leave together.
export const leaveConversation = mutation({
  args: { token: v.string(), message: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token);
    const text = args.message?.trim();
    if (args.message !== undefined) {
      checkMessage(text ?? '');
    }
    const conversation = myConversation(world, me);
    if (!conversation) {
      const left = leftConversation(world, me);
      if (left) {
        const info = await loadPlayerInfo(ctx.db, world._id, [left.partner]);
        throw new ConvexError(
          `You already left the conversation with ${info.get(left.partner)?.name ?? left.partner}.`,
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
          `${notTalkingYet(mine, info.get(mine.partner)?.name ?? mine.partner)}; town leave without a message`,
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
  args: { token: v.string(), text: v.string() },
  handler: async (ctx, args) => {
    const { worldStatus, world, me } = await loadPlayer(ctx, args.token);
    const text = args.text.trim();
    checkMessage(text);
    const conversation = myConversation(world, me);
    if (!conversation) {
      return await refuseMessage(ctx.db, world, me);
    }
    const mine = myConversationView(conversation, me.id);
    if (mine.derived?.state !== 'talking') {
      const info = await loadPlayerInfo(ctx.db, world._id, [mine.partner]);
      throw new ConvexError(notTalkingYet(mine, info.get(mine.partner)?.name ?? mine.partner));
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
    await sendInput(ctx, worldStatus, 'finishSendingMessage', {
      conversationId: conversation.id,
      playerId: me.id,
      timestamp: Date.now(),
    });
    return null;
  },
});

export const leaveWorld = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token);
    const { worldStatus, world } = await loadDefaultWorld(ctx.db);
    const me = findMe(world, tokenDoc);
    if (!me) {
      throw new ConvexError('You are not in the town');
    }
    await keepWorldAlive(ctx, worldStatus);
    await sendInput(ctx, worldStatus, 'leave', { playerId: me.id });
    return null;
  },
});

export const heartbeat = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const tokenDoc = await authenticate(ctx.db, args.token);
    const { worldStatus, world } = await loadDefaultWorld(ctx.db);
    await keepWorldAlive(ctx, worldStatus);
    const me = findMe(world, tokenDoc);
    // Only bother the engine when the player's activity timestamp is getting
    // stale (and the world is actually going to process the input).
    if (
      me &&
      worldStatus.status !== 'stoppedByDeveloper' &&
      me.lastInput < Date.now() - TOUCH_INTERVAL
    ) {
      await sendInput(ctx, worldStatus, 'touch', { playerId: me.id });
    }
    return null;
  },
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function authenticate(db: DatabaseReader, token: string): Promise<Doc<'playerTokens'>> {
  if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
    throw new ConvexError('Invalid token');
  }
  const tokenHash = await hashToken(token);
  const tokenDoc = await db
    .query('playerTokens')
    .withIndex('tokenHash', (q) => q.eq('tokenHash', tokenHash))
    .first();
  if (!tokenDoc) {
    throw new ConvexError('Invalid token');
  }
  return tokenDoc;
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
async function loadPlayer(ctx: MutationCtx, token: string) {
  const tokenDoc = await authenticate(ctx.db, token);
  const { worldStatus, world } = await loadDefaultWorld(ctx.db);
  assertNotPaused(worldStatus);
  const me = findMe(world, tokenDoc);
  if (!me) {
    throw new ConvexError('You are not in the town; join first');
  }
  return { tokenDoc, worldStatus, world, me };
}

function findMe(world: WorldDoc, tokenDoc: Doc<'playerTokens'>): WorldPlayer | undefined {
  return world.players.find((p) => p.human === tokenDoc._id);
}

function myConversation(world: WorldDoc, me: WorldPlayer) {
  return world.conversations.find((c) => c.participants.some((m) => m.playerId === me.id));
}

function myMembership(world: WorldDoc, me: WorldPlayer) {
  return myConversation(world, me)?.participants.find((m) => m.playerId === me.id);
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
      `You left the conversation with ${info.get(left.partner)?.name ?? left.partner}.`,
    );
  }
  const [ending] = await loadEndings(db, world._id, me.id, new Map(), 1);
  if (ending && ending.reached === 'talking') {
    throw new ConvexError(`The conversation with ${ending.with.name} has ended.`);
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

async function pendingInviteToMe(db: DatabaseReader, world: WorldDoc, me: WorldPlayer) {
  const conversation = myConversation(world, me);
  const mine = conversation && myConversationView(conversation, me.id);
  if (!conversation || !mine || mine.derived?.state !== 'invited') {
    throw new ConvexError('You have no pending invite');
  }
  if (mine.role !== 'invitee') {
    const info = await loadPlayerInfo(db, world._id, [mine.partner]);
    throw new ConvexError(
      `You have no pending invite; you invited ${info.get(mine.partner)?.name ?? mine.partner}, and it is their move`,
    );
  }
  return conversation;
}

type Ending = Awaited<ReturnType<typeof loadEndings>>[number];

// My most recent ended conversations and invites, newest first.
async function loadEndings(
  db: DatabaseReader,
  worldId: Id<'worlds'>,
  myId: string,
  info: Map<string, { name: string; description: string }>,
  limit = 5,
) {
  const edges = await db
    .query('participatedTogether')
    .withIndex('playerHistory', (q) => q.eq('worldId', worldId).eq('player1', myId))
    .order('desc')
    .take(limit);
  const missing = edges.map((e) => e.player2).filter((id) => !info.has(id));
  const more = missing.length ? await loadPlayerInfo(db, worldId, missing) : new Map();
  return await Promise.all(
    edges.map(async (edge) => {
      const archived = await db
        .query('archivedConversations')
        .withIndex('worldId', (q) => q.eq('worldId', worldId).eq('id', edge.conversationId))
        .first();
      const name = info.get(edge.player2)?.name ?? more.get(edge.player2)?.name ?? edge.player2;
      const endedBy = archived?.endedBy;
      return {
        id: edge.conversationId,
        with: { playerId: edge.player2, name },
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
  tokenDoc: Doc<'playerTokens'>,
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

async function loadMap(db: DatabaseReader, worldId: Id<'worlds'>) {
  return await db
    .query('maps')
    .withIndex('worldId', (q) => q.eq('worldId', worldId))
    .first();
}

async function loadPlaces(db: DatabaseReader, worldId: Id<'worlds'>) {
  return (await loadMap(db, worldId))?.places ?? [];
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
