// For tests only (not deployed, as its name has more than one dot): a town of one lawn with a board on it and a map of the
// town in a room, and Tess and Theo beside the board, for what can be read there (town-b4k.13, town-8lk.40).
import { hashSecret } from '../util/signIn';
import { memoryDb } from '../util/memoryDb.forTests';
import { listen } from '../town';
import { DAY_MS } from './clock';
import { TOWN_EDITION } from './edition';
import { appendEvents, makeEvent } from './eventLog';
import type { SerializedPlayer } from './player';
import { scorer } from './salience';
import type { SerializedWorldMap } from './worldMap';

const [WIDTH, HEIGHT, TOWN_WIDTH] = [40, 20, 30];
const layer = (fill: number) => Array.from({ length: WIDTH }, () => Array(HEIGHT).fill(fill));
export const HALL = 'public-building';
export const LAWN: SerializedWorldMap = {
  width: WIDTH, height: HEIGHT, townWidth: TOWN_WIDTH, tileSetUrl: '', tileSetDimX: 0, tileSetDimY: 0, tileDim: 16,
  bgTiles: [layer(1)], objectTiles: [layer(-1)], animatedSprites: [],
  areas: [{ id: HALL, name: 'the public building', rect: [32, 0, 39, 7] }],
  places: [
    { id: HALL, name: 'the public building', classId: 'structure.house', description: 'A long house of old boards.', height: 5, blocksSight: true, cells: [[14, 2], [15, 2], [14, 3], [15, 3]] },
  ],
  things: [
    { id: 'board:1', kind: 'board', cells: [[6, 4]] },
    { id: 'door:1', kind: 'door', cells: [[14, 3]], leads: HALL, to: [34, 6] },
    { id: 'town map:1', kind: 'town map', cells: [[35, 1]], area: HALL },
  ],
};
export const BY_BOARD = { position: { x: 5, y: 5 }, inside: undefined };
export const BY_MAP = { position: { x: 35, y: 2 }, inside: HALL };

export async function readingSpot(map: SerializedWorldMap = LAWN) {
  const { db, rows } = memoryDb();
  const engineId = await db.insert('engines', { running: true, generationNumber: 0, currentTime: 0 });
  const characters: Record<string, string> = {};
  const players: SerializedPlayer[] = [];
  for (const [i, name] of ['Tess', 'Theo', 'Rosa'].entries()) {
    characters[name] = await db.insert('characters', { owner: 'sam@example.com', name, character: 'f1' });
    await db.insert('sessions', { characterId: characters[name], accessHash: await hashSecret(`tat_${name}`), accessExpires: 8.64e15, refreshHash: `unused-${name}`, refreshExpires: 8.64e15 });
    players.push({ id: `p:${i}`, human: characters[name], lastInput: Date.now(), speed: 0, facing: { dx: 0, dy: -1 }, hunger: { value: 90 }, energy: { value: 90 }, ...BY_BOARD });
  }
  const worldId = await db.insert('worlds', { nextId: 100, agents: [], conversations: [], players, clock: { time: 10 * DAY_MS } });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: Date.now(), status: 'running', edition: TOWN_EDITION });
  await db.insert('maps', { worldId, ...map });
  for (const [i, name] of Object.keys(characters).entries()) await db.insert('playerDescriptions', { worldId, playerId: `p:${i}`, name, description: '', character: 'f1' });
  /** The town's functions, for a CLI on a contract. */
  const on = (contract: string) => (name: string, fn: any, args: object = {}) => fn._handler({ db }, { token: `tat_${name}`, contract, ...args });
  return {
    db, rows, worldId, characters, on,
    set: async (name: string, fields: Partial<SerializedPlayer>) =>
      await db.patch(worldId, { players: (await db.get(worldId)).players.map((p: SerializedPlayer) => (p.human === characters[name] ? { ...p, ...fields } : p)) }),
    /** What is explained to someone of the things in view as something wakes them: each once. */
    effects: async (contract: string, name: string): Promise<string[]> => {
      const world = await db.get(worldId);
      const { id: playerId, human } = world.players.find((p: SerializedPlayer) => p.human === characters[name]);
      await appendEvents(db as any, worldId as any, [makeEvent({ kind: 'fainted', playerId, wakesIn: 1 }, [playerId])], () => human, scorer(db as any, worldId as any, world, Date.now()));
      return (await on(contract)(name, listen, { listener: 'w', follow: false, observe: true })).wake.effects;
    },
    /** The town's days go by. */
    pass: async (days: number) => await db.patch(worldId, { clock: { time: (await db.get(worldId)).clock.time + days * DAY_MS } }),
  };
}
/** What it was refused with, or 'done'. */
export const refusal = (asked: Promise<unknown>): Promise<string> => asked.then(() => 'done', (e: any) => e.data ?? String(e));
