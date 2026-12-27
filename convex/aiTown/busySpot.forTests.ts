// For tests only (not deployed, as its name has more than one dot): one busy spot of the old town, always the same, for
// what a player is told of their surroundings (epic town-zy8).
//
// Tess stands on her own field, east of the north road. The field has a gap in it, and Theo's, a strip one cell wide, runs
// beside it with a column of grass between them. Around are the east house with its door in reach, the bakery, the
// windmill, the stand, the pond, a fire that is lit, a berry bush, woods, roads, and three stacks. Theo waters his field,
// Rosa and Finn talk, and Moss walks up the road with wheat in their arms.
//
//   const { on } = await busySpot();
//   await on(RELEASED_CONTRACT)('Tess', look);
//
// Each call makes a spot of its own, so a command given in one is not known in another. Times are told from `BUSY_NOW`:
// a test sets `Date.now` to it.

import { PLACES } from '../../data/places';
import { hashSecret } from '../util/signIn';
import { memoryDb } from '../util/memoryDb.forTests';
import { TOWN_EDITION } from './edition';
import type { Point } from '../util/types';
import type { Rows } from './asOf';
import { parseShape } from './cells';
import { DAY_MS } from './clock';
import { oldTown } from './oldTown.forTests';
import type { PlacedRow } from './placed';
import type { SerializedPlayer } from './player';
import type { Plot } from './soil';
import { plotIn } from './soil.forTests';
import { blocksOf } from './soilBlocks';
import { stackId } from './stacks';
import type { SerializedWorld } from './world';

export const BUSY_NOW = Date.UTC(2026, 11, 26, 12);
const MINUTE = 60_000;

/** What CLI 0.19.1 speaks, the last from before the ground was told by cells. */
export const RELEASED_CONTRACT = '0.4.17';
/**
 * How many characters that CLI prints for Tess here: all of `town status`, and of that the part `In view:`, up to
 * `Next:`. The view by cells is to be no longer (town-zy8.7).
 *
 * Measured on 26 Dec 2026 with the CLI at its commit 26cde71 (the release has no tag), from util/fixtures/busy-spot-look.json:
 * tools/standin.mjs there has `standin({ before: <the reply> })`, a server that answers `look` with it, and
 * `run(<town.mjs>, home, ['status'])`, whose `out` this is the `length` of. That server answers no `log`, so there is no
 * `Recent:` in it. Line ends count. The width of a terminal plays no part.
 */
export const PRINTED_BY_CLI_0_19_1 = { status: 3951, inView: 2875 };

/** The two fields, by whose they are: the state of the cells, the crop, and which they are. */
export const FIELDS: Record<string, Array<[state: Parameters<typeof plotIn>[2], crop: string, shape: string]>> = {
  Tess: [
    ['ripe', 'wheat', '20: 38, 41-42'],
    ['tall and green', 'wheat', '21: 38-42'],
    ['sown', 'potato', '22: 38-41'],
    ['bare', 'potato', '23: 40'],
  ],
  Theo: [
    ['growing', 'wheat', '14: 36-37; 15-19: 36'],
    ['sown', 'wheat', '20-22: 36'],
  ],
};

export const STACKS = [
  { kind: 'wheat', count: 6, x: 39, y: 23 },
  { kind: 'wood', count: 9, x: 43, y: 20 },
  { kind: 'bread', count: 3, x: 44, y: 22 },
];

export const PEOPLE: Record<string, { description: string } & Pick<SerializedPlayer, 'position' | 'facing'> & Partial<SerializedPlayer>> = {
  Tess: { description: 'Tess grows wheat.', position: { x: 39, y: 21 }, facing: { dx: 0, dy: 1 }, hunger: { value: 40, level: 1 }, carrying: { kind: 'wheat', count: 3 }, coins: 14 },
  Theo: {
    description: 'Theo is slow to trust, and never late.',
    position: { x: 35, y: 20 },
    facing: { dx: 1, dy: 0 },
    commitment: { kind: 'water', since: BUSY_NOW - MINUTE },
    farming: { doing: 'watering', at: { x: 36, y: 20 }, left: 4000, done: 6, bucket: 4 },
  },
  Rosa: { description: 'Rosa collects gossip.', position: { x: 43, y: 23 }, facing: { dx: 1, dy: 0 } },
  Finn: { description: 'Finn fishes, and says little.', position: { x: 44, y: 23 }, facing: { dx: -1, dy: 0 } },
  Moss: {
    description: 'Moss is always on the way somewhere.',
    position: { x: 34, y: 26 },
    facing: { dx: 0, dy: -1 },
    speed: 0.75,
    carrying: { kind: 'wheat', count: 12 },
    commitment: { kind: 'walk', label: '(34, 12)', since: BUSY_NOW },
    pathfinding: { destination: { x: 34, y: 12 }, started: BUSY_NOW, state: { kind: 'moving', path: [[34, 26, 0, -1, BUSY_NOW], [34, 12, 0, -1, BUSY_NOW + 20_000]] } },
  },
};
const NAMES = Object.keys(PEOPLE);
export const idOf = (name: string) => `p:${NAMES.indexOf(name) + 1}`;
const tokenOf = (name: string) => `tat_${name}`;
// The afternoon of the twelfth day.
const CLOCK = { time: 11.25 * DAY_MS };

/** The two fields, as the engine saves them beside the world. `characters`: the id of each one's, by their name. */
const soilOf = (characters: Map<string, string>) =>
  blocksOf(
    Object.entries(FIELDS).flatMap(([name, parts]) =>
      parts.flatMap(([state, crop, shape]): Plot[] => parseShape(shape)!.map(([x, y]) => plotIn(x, y, state, crop, characters.get(name), name))),
    ),
    CLOCK.time,
  );

/** The world as the engine saves it. */
function worldOf(characters: Map<string, string>): SerializedWorld {
  const talking = (name: string) => ({ playerId: idOf(name), invited: BUSY_NOW - 3 * MINUTE, status: { kind: 'participating' as const, started: BUSY_NOW - MINUTE } });
  return {
    nextId: 100,
    agents: [],
    players: Object.entries(PEOPLE).map(([name, { description: _, ...own }]): SerializedPlayer => ({
      id: idOf(name),
      human: characters.get(name),
      lastInput: BUSY_NOW,
      speed: 0,
      hunger: { value: 90, level: 0 },
      social: { value: 90, level: 0 },
      energy: { value: 90, level: 0 },
      health: { value: 100, level: 0 },
      mood: { feelings: [], level: 2 },
      coins: 0,
      knowsDebts: true,
      ...own,
    })),
    conversations: [{ id: 'c:1', creator: idOf('Rosa'), created: BUSY_NOW - 3 * MINUTE, numMessages: 0, participants: [talking('Rosa'), talking('Finn')] }],
    stacks: STACKS.map((s) => ({ id: stackId(s.x, s.y), ...s })),
    things: [{ id: 'fire-pit:1', burnsFor: DAY_MS / 4 }],
    chapter: { id: 1, firstDay: 1, days: 28 },
    clock: CLOCK,
  };
}

/** What each place of the old town is described as now, in the few words of data/places.ts; what is not on the new map, in as few. */
export const PLACES_NOW: Record<string, string> = {
  'east-house': 'A small orange house.',
  'west-house': 'A small house.',
  'west-windmill': 'A windmill.',
  bakery: 'A small bakery, with a loaf on its hanging sign.',
  ...Object.fromEntries(PLACES.map(({ id, description }) => [id, description])),
};

/** `placed`, `stored`: what players have put up there besides, and what is in it. `describedAs`: the places by their id, otherwise than then. */
export async function busySpot({ placed = [], stored = [], describedAs = {} }: Partial<Pick<Rows, 'placed' | 'stored'>> & { describedAs?: Record<string, string> } = {}) {
  const { db } = memoryDb();
  const characters = new Map<string, string>();
  for (const name of NAMES) {
    const characterId = await db.insert('characters', { owner: 'sam@example.com', name, character: 'f1', contract: RELEASED_CONTRACT });
    characters.set(name, characterId);
    // Both far ahead, as BUSY_NOW is not the time by the clock.
    await db.insert('sessions', { characterId, accessHash: await hashSecret(tokenOf(name)), accessExpires: 8.64e15, refreshHash: `unused-${name}`, refreshExpires: 8.64e15 });
  }
  const engineId = await db.insert('engines', { running: true, generationNumber: 0, currentTime: BUSY_NOW });
  const worldId = await db.insert('worlds', worldOf(characters));
  for (const row of soilOf(characters)) await db.insert('soilBlocks', { worldId, ...row });
  for (const row of placed) await db.insert('placed', { worldId, ...row });
  for (const row of stored) await db.insert('stored', { worldId, ...row });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: BUSY_NOW, status: 'running', edition: TOWN_EDITION });
  const town = oldTown();
  await db.insert('maps', { worldId, ...town, places: town.places!.map((p) => ({ ...p, description: describedAs[p.id] ?? p.description })) });
  for (const [name, { description }] of Object.entries(PEOPLE)) await db.insert('playerDescriptions', { worldId, playerId: idOf(name), name, description, character: 'f1' });
  // Tess has had the others in view for ten minutes.
  for (const name of NAMES.slice(1)) {
    await db.insert('habituation', { player: characters.get('Tess'), stimulus: `here:${idOf(name)}`, content: '', novelty: 1, at: BUSY_NOW - 10 * MINUTE });
  }
  /** The town's functions, for a CLI on a contract. */
  const on = (contract: string) => (name: string, fn: any, args: object = {}) => fn._handler({ db }, { token: tokenOf(name), contract, ...args });
  /** Someone is otherwise than PEOPLE has them. */
  const change = async (name: string, own: Partial<SerializedPlayer>) => {
    const { players } = await db.get(worldId);
    await db.patch(worldId, { players: players.map((p: SerializedPlayer) => (p.id === idOf(name) ? { ...p, ...own } : p)) });
  };
  /** Someone stands elsewhere. */
  const standAt = (name: string, position: Point) => change(name, { position });
  /** Someone is in a room, where its door brings them. */
  const enter = (name: string, room: string) => {
    const [x, y] = oldTown().things!.find((t) => t.leads === room)!.to!;
    return change(name, { position: { x, y }, inside: room });
  };
  /** The town is otherwise than `worldOf` has it. */
  const setWorld = (world: Partial<SerializedWorld>) => db.patch(worldId, world);
  /** The stacks that lie there. */
  const stacks = async () => (await db.get(worldId)).stacks as NonNullable<SerializedWorld['stacks']>;
  /** The commands sent to the engine so far. */
  const sent = async () => (await db.query('inputs').collect()).map(({ name, args }: { name: string; args: object }) => ({ name, args }));
  /** What a player has put up. */
  const putUp = (row: Omit<PlacedRow, 'asOf' | 'idleFor'>) => db.insert('placed', { worldId, asOf: CLOCK.time, idleFor: 0, ...row });
  /** Someone's character is saved with more. */
  const saveCharacter = (name: string, own: object) => db.patch(characters.get(name)!, own);
  /** The id of someone's character. */
  const characterOf = (name: string) => characters.get(name)!;
  return { db, on, standAt, enter, change, setWorld, stacks, sent, putUp, saveCharacter, characterOf };
}
