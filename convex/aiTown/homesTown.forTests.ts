// For tests only (not deployed, as its name has more than one dot): open grass with Bram's house on it, in the database as
// the engine saves it, and Bram and Rosa in its room, for what the player API answers there and what the engine does with
// it (epic town-mzt). Cells in the room are counted from its top left one, as its layout has them (data/rooms.js).
import type { PlacedRow } from './placed';
import type { StoredRow } from './stored';
import type { ThingDef, ThingState } from './things';
import { SERVED_CONTRACTS } from '../contract';
import { countDb } from './countDb.forTests';
import { makeMap } from './coinsTown.forTests';
import { BUILDS } from './builds';
import { TOWN_EDITION } from './edition';
import { Game } from './game';
import { Placed, addPlaced, finishPlaced } from './placed';
import { slotCorner } from './rooms';
import { listen, look } from '../town';
import { memoryDb } from '../util/memoryDb.forTests';
import { hashSecret } from '../util/signIn';

export const NEWEST = SERVED_CONTRACTS[0];
export const NOW = 1_800_000_000_000;
export const HOUSE = 'house:4,4';
/** Another building in its place (`building`), by its kind. */
export const inPlaceOf = (kind: string) => `${kind}:4,4`;
const corner = slotCorner(0);
/** A cell of the room, as the grid of the town has it. */
export const inRoom = (x: number, y: number) => ({ x: corner.x + x, y: corner.y + y });
const idIn = (kind: string, x: number, y: number) => `${kind}:${corner.x + x},${corner.y + y}`;
export const HEARTH = idIn('fireplace', 5, 4);
/** The places for beds and chests in the room, and where one stands to use each. */
export const BEDS = [idIn('bed', 3, 4), idIn('bed', 9, 4)];
export const CHESTS = [idIn('chest', 4, 4), idIn('chest', 8, 4)];
export const BY = { hearth: inRoom(6, 5), beds: [inRoom(4, 6), inRoom(8, 6)], chests: [inRoom(4, 5), inRoom(8, 5)], middle: inRoom(6, 7) };
const cellOf = (id: string) => id.split(':')[1].split(',').map(Number);

type Fitted = { id: string } & Partial<Pick<Placed, 'site' | 'price'>>;
type Own = { at?: { x: number; y: number }; outside?: boolean } & Record<string, unknown>;
/**
 * `fitted`: the beds and chests that are built in. `stored`: what is in the chests, by whose. `things`: more on the map.
 * `without`: what comes with the house and is not there. `states`: what is in things, by their ids. `world`: more in the document.
 * `building`: what stands there, if it isn't the house. `before`: changes what stands to what an earlier release would have saved.
 */
export async function homesTown({ bram = {}, rosa = {}, fitted = [], stored = [], things = [], without = [], states = [], world = {}, building = 'house', before = () => {} }: {
  bram?: Own; rosa?: Own; fitted?: Fitted[]; stored?: Array<{ store: string; who: 'Bram' | 'Rosa'; items: StoredRow['items']; part?: number }>; things?: ThingDef[]; without?: string[]; states?: ThingState[]; world?: Record<string, unknown>; building?: string; before?: (placed: Map<string, Placed>) => void;
} = {}) {
  // Tall enough for the room and the floor above it, where there is one.
  const size = BUILDS[building].upper ? 40 : 20;
  const layer = (fill: number) => Array.from({ length: size }, () => Array(size).fill(fill));
  const { db, rows } = memoryDb();
  const players = [];
  const characters: Record<string, string> = {};
  for (const [i, [name, { at, outside, ...own }]] of ([['Bram', bram], ['Rosa', rosa]] as const).entries()) {
    const character = await db.insert('characters', { owner: 'sam@example.com', name, character: 'f1' });
    characters[name] = character;
    await db.insert('sessions', { characterId: character, accessHash: await hashSecret(`tat_${name}`), accessExpires: 8.64e15, refreshHash: name, refreshExpires: 8.64e15 });
    const position = at ?? (outside ? { x: 6 + i, y: 12 } : i ? inRoom(7, 7) : BY.middle);
    players.push({ id: `p:${i + 1}`, human: character, lastInput: NOW, position, facing: { dx: 1, dy: 0 }, speed: 0, hunger: { value: 90 }, energy: { value: 90 }, ...(outside ? {} : { inside: inPlaceOf(building) }), ...own });
  }
  const engineId = await db.insert('engines', { running: true, generationNumber: 0, currentTime: NOW });
  const worldId = await db.insert('worlds', { nextId: 100, players, conversations: [], agents: [], clock: { time: 0 }, ...world });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: NOW, status: 'running', edition: TOWN_EDITION });
  await db.insert('maps', { worldId, ...makeMap([]), things, width: size, height: size, bgTiles: [layer(1)], objectTiles: [layer(-1)] });
  const put = { placed: new Map<string, Placed>() };
  const owner = { character: characters.Bram, name: 'Bram' };
  finishPlaced(put, addPlaced(put, { kind: building, x: 4, y: 4, owner }).id);
  for (const { id, ...more } of fitted) {
    const [x, y] = cellOf(id);
    addPlaced(put, { kind: id.split(':')[0], x, y, area: inPlaceOf(building), ...more });
  }
  for (const id of without) put.placed.delete(id);
  before(put.placed);
  const rowsPut: PlacedRow[] = [...put.placed.values()].map((p) => {
    const { id: _, ...state } = states.find((s) => s.id === p.id) ?? { id: p.id };
    return { ...p, ...(Object.keys(state).length ? { state } : {}), asOf: 0 };
  });
  for (const row of rowsPut) await db.insert('placed', { worldId, ...row });
  for (const { store, who, items, part = 0 } of stored) await db.insert('stored', { worldId, id: `${store}|${characters[who]}${part ? `|${items[0].kind}|${part}` : ''}`, store, character: characters[who], items, part, asOf: 0 });
  await db.patch(worldId, { things: states.filter((s) => !put.placed.has(s.id)) });
  for (const [i, name] of ['Bram', 'Rosa'].entries()) await db.insert('playerDescriptions', { worldId, playerId: `p:${i + 1}`, name, description: '', character: 'f1' });

  // What each function reads and writes, but not what the tests do themselves.
  const { db: counted, counts } = countDb(db);
  const as = (name: string, fn: any, args: object = {}, contract = NEWEST) => fn._handler({ db: counted }, { token: `tat_${name}`, contract, ...args });
  const refused = (name: string, fn: any, args: object = {}, contract = NEWEST) => as(name, fn, args, contract).then((r: any) => ({ done: r }), (e: any) => e.data ?? String(e));
  /** The engine takes in what was sent, and `ms` of game time passes. */
  const engine = async (ms = 0, change: (game: Game) => void = () => {}) => {
    const { engine: doc, gameState } = await Game.load(counted as any, worldId, 0);
    const game = new Game(doc, worldId, gameState);
    game.beginStep(NOW);
    game.tick(NOW);
    for (const input of rows('inputs').filter((i) => i.number > (doc.processedInputNumber ?? -1))) {
      try {
        game.handleInput(NOW, input.name, input.args);
      } catch {
        // It tells the player so itself (`notDone`).
      }
    }
    for (let past = 0; past < ms; past += 500) game.tick(NOW + past + 500);
    change(game);
    const diff = game.takeDiff();
    // Loaded in one transaction and saved in another.
    const loaded = counts();
    await Game.saveDiff({ db: counted } as any, worldId, diff);
    const saved = counts();
    await db.patch(engineId, { processedInputNumber: Math.max(-1, ...rows('inputs').map((i) => i.number)), currentTime: NOW });
    return { game, diff, loaded, saved };
  };
  /** What someone is told since they last asked. */
  const heard = async (name: string, contract = NEWEST) => {
    const { events, upTo, worldId: afterWorld } = await as(name, listen, { listener: name, follow: false, observe: true }, contract);
    await as(name, listen, { listener: name, follow: false, observe: true, done: true, after: upTo, afterWorld }, contract);
    return events as any[];
  };
  const thing = async (name: string, id: string, contract = NEWEST) => (await as(name, look, {}, contract)).things.find((t: any) => t.id === id);
  const me = async (name: string) => (await db.get(worldId)).players.find((p: any) => p.human === characters[name]);
  const change = async (name: string, fields: object) => {
    const { players: all } = await db.get(worldId);
    await db.patch(worldId, { players: all.map((p: any) => (p.human === characters[name] ? { ...p, ...fields } : p)) });
  };
  return { db, rows, worldId, engineId, characters, as, refused, engine, heard, thing, me, change, counts, counted };
}
