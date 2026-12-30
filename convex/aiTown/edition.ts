// The edition of the town: the town as it starts. A server that first runs a new one clears the town it has and
// makes it anew, by itself, with a new chapter (startAgain.ts, town-b4k.15).

import { v } from 'convex/values';
import type { Doc, TableNames } from '../_generated/dataModel';

/**
 * The town as it starts. Raising it clears the town of every server, for good, the next time it runs this version:
 * only a backup brings the old one back.
 */
export const TOWN_EDITION = 2;

// Kept with `worldStatus`: the edition its world was made in. Absent: made before there were editions, so the first.
export const editionField = v.optional(v.number());

/** Whether a world was made in an edition before this one: no rule of now may run on it, and it is to be cleared. */
export const isOldEdition = ({ edition = 1 }: Pick<Doc<'worldStatus'>, 'edition'>) => edition < TOWN_EDITION;

// What becomes of each table as the town starts again (town-3fb): `kept`, who may play and who they are, and what is
// not the town's; `cleared`, the town and all its past. The type checker asks for a row for a new table.
export const STARTING_AGAIN: Record<TableNames, 'kept' | 'cleared'> = {
  // Who may play, their characters (each as if new: `newCharacter`), and their sign-ins.
  approvedEmails: 'kept',
  characters: 'kept',
  sessions: 'kept',
  retiredRefreshTokens: 'kept',
  pairings: 'kept',
  codeAttempts: 'kept',
  formKeys: 'kept',
  accessListSync: 'kept',
  hostLog: 'kept',
  // Of no town: the background music, and the embeddings of texts, by the text's hash.
  music: 'kept',
  embeddingsCache: 'kept',
  // What is still to clear while the town is being cleared (startAgain.ts): it empties itself.
  clearings: 'kept',

  // The world, and what runs it.
  worlds: 'cleared',
  worldStatus: 'cleared',
  maps: 'cleared',
  placed: 'cleared',
  soilBlocks: 'cleared',
  stored: 'cleared',
  counters: 'cleared',
  playerDescriptions: 'cleared',
  agentDescriptions: 'cleared',
  boards: 'cleared',
  notices: 'cleared',
  holdings: 'cleared',
  boardSeen: 'cleared',
  draughtsGames: 'cleared',
  inputs: 'cleared',
  engines: 'cleared',
  // What happened in it, and what each was told.
  messages: 'cleared',
  archivedPlayers: 'cleared',
  archivedConversations: 'cleared',
  archivedAgents: 'cleared',
  participatedTogether: 'cleared',
  trades: 'cleared',
  gameEvents: 'cleared',
  playerEvents: 'cleared',
  listeners: 'cleared',
  wakeLog: 'cleared',
  activityLog: 'cleared',
  newsMarks: 'cleared',
  engineLog: 'cleared',
  // What characters remember, whom they know, what is no longer news to them, and their time in the town.
  playerMemories: 'cleared',
  plans: 'cleared',
  playerMemoryEmbeddings: 'cleared',
  playerMemoryCues: 'cleared',
  townClocks: 'cleared',
  familiarity: 'cleared',
  habituation: 'cleared',
  memories: 'cleared',
  memoryEmbeddings: 'cleared',
};

/** What stays of the characters as the town starts again, besides who they are. */
export type Keeps = { tables: readonly TableNames[]; books: boolean };

/** A host starts the town again (`testing:startAgain`): everyone comes in as a new character does. */
export const HOST_KEEPS: Keeps = { tables: [], books: false };

/**
 * A new edition: what is the character's own stays, as when a new chapter begins (town-b4k.15). They remember, know
 * whom they knew and have their books; the town, its goods, coins, debts and soil go.
 */
export const EDITION_KEEPS: Keeps = {
  tables: ['playerMemories', 'plans', 'playerMemoryEmbeddings', 'playerMemoryCues', 'townClocks', 'familiarity', 'habituation'],
  books: true,
};
