// For tests only (not deployed, as its name has more than one dot): two characters on open grass, who send commands through the
// player API, with the engine taking them in (town-beo).
import { Game } from '../aiTown/game';
import { makeMap } from '../aiTown/coinsTown.forTests';
import { TOWN_EDITION } from '../aiTown/edition';
import type { PlacedRow } from '../aiTown/placed';
import { SERVED_CONTRACTS } from '../contract';
import { listen, look } from '../town';
import { memoryDb } from '../util/memoryDb.forTests';
import { hashSecret } from '../util/signIn';

export const NEWEST = SERVED_CONTRACTS[0];
export const NOW = 1_800_000_000_000;

export const MALLET = { belt: [{ kind: 'mallet', count: 1 }] };
export const wood = (count: number) => ({ carrying: { kind: 'wood', count } });
export const site = (kind: string, brought: Record<string, number>, more: Partial<PlacedRow> = {}): PlacedRow =>
  ({ id: `${kind.replaceAll(' ', '-')}:4,4`, kind, x: 4, y: 4, site: { brought: Object.entries(brought).map(([k, count]) => ({ kind: k, count })), done: 0 }, idleFor: 0, asOf: 0, ...more });

/** Open grass, `size` cells each way; Bram stands at (3, 5) and Rosa at (3, 7). */
export async function grass({ bram = {}, rosa = {}, placed = [], size = 20 }: { bram?: object; rosa?: object; placed?: PlacedRow[]; size?: number } = {}) {
  const layer = (fill: number) => Array.from({ length: size }, () => Array(size).fill(fill));
  const { db, rows } = memoryDb();
  const people = [['Bram', { x: 3, y: 5 }, bram], ['Rosa', { x: 3, y: 7 }, rosa]] as const;
  const players = [];
  const characters: Record<string, string> = {};
  for (const [i, [name, position, own]] of people.entries()) {
    const character = await db.insert('characters', { owner: 'sam@example.com', name, character: 'f1' });
    characters[name] = character;
    await db.insert('sessions', { characterId: character, accessHash: await hashSecret(`tat_${name}`), accessExpires: 8.64e15, refreshHash: name, refreshExpires: 8.64e15 });
    players.push({ id: `p:${i + 1}`, human: character, lastInput: NOW, position, facing: { dx: 1, dy: 0 }, speed: 0, hunger: { value: 90 }, energy: { value: 90 }, ...own });
  }
  const engineId = await db.insert('engines', { running: true, generationNumber: 0, currentTime: NOW });
  const worldId = await db.insert('worlds', { nextId: 100, players, conversations: [], agents: [], clock: { time: 0 } });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: NOW, status: 'running', edition: TOWN_EDITION });
  await db.insert('maps', { worldId, ...makeMap([]), width: size, height: size, bgTiles: [layer(1)], objectTiles: [layer(-1)] });
  for (const row of placed) await db.insert('placed', { worldId, ...row, ...(row.owner ? { owner: { ...row.owner, character: characters[row.owner.name] } } : {}) });
  for (const [i, [name]] of people.entries()) await db.insert('playerDescriptions', { worldId, playerId: `p:${i + 1}`, name, description: '', character: 'f1' });
  const as = (name: string, fn: any, args: object = {}, contract = NEWEST) => fn._handler({ db }, { token: `tat_${name}`, contract, ...args });
  const refused = (name: string, fn: any, args: object = {}, contract = NEWEST) => as(name, fn, args, contract).then((r: any) => ({ done: r }), (e: any) => e.data);
  /** The engine takes in what was sent, and `ms` of game time passes; `moved`: who is somewhere else by the end of it. */
  const engine = async (ms = 0, moved: Record<string, { x: number; y: number }> = {}) => {
    const { engine: doc, gameState } = await Game.load(db as any, worldId, 0);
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
    for (const [id, position] of Object.entries(moved)) game.world.players.get(id as any)!.position = position;
    await Game.saveDiff({ db } as any, worldId, game.takeDiff());
    await db.patch(engineId, { processedInputNumber: Math.max(-1, ...rows('inputs').map((i) => i.number)), currentTime: NOW });
  };
  /** What someone is told since they last asked. */
  const heard = async (name: string, contract = NEWEST) => {
    const listener = name;
    const { events, upTo, worldId: afterWorld } = await as(name, listen, { listener, follow: false, observe: true }, contract);
    await as(name, listen, { listener, follow: false, observe: true, done: true, after: upTo, afterWorld }, contract);
    return events as any[];
  };
  const thing = async (name: string, kind: string, contract = NEWEST) => (await as(name, look, {}, contract)).things.find((t: any) => t.kind === kind);
  return { db, rows, as, refused, engine, heard, thing };
}
