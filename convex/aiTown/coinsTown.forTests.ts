// For tests only (not deployed, as its name has more than one dot): a small town with CLI players, and
// built-in ones (ids from p:9 on), run by the engine itself, for the stories of epic town-3fb.
import { RENTS } from './rents';
import { Game } from './game';
import { isStoodOn } from './reach';
import type { PlacedRow } from './placed';
import { SerializedPlayer } from './player';
import { SerializedWorld } from './world';
import { SerializedWorldMap } from './worldMap';
import type { Plot } from './soil';
import { blocksOf } from './soilBlocks';

const SIZE = 20;
export const NOW = 1000;

export function makeMap(things: NonNullable<SerializedWorldMap['things']> = [], areas?: SerializedWorldMap['areas']): SerializedWorldMap {
  const layer = (fill: number) => Array.from({ length: SIZE }, () => Array(SIZE).fill(fill));
  const objects = layer(-1);
  for (const { kind, cells } of things) if (!isStoodOn(kind)) for (const [x, y] of cells) objects[x][y] = 0;
  return { width: SIZE, height: SIZE, tileSetUrl: '', tileSetDimX: 32, tileSetDimY: 32, tileDim: 32, bgTiles: [layer(1)], objectTiles: [objects], animatedSprites: [], things, ...(areas ? { areas } : {}) };
}

/** As when these characters have paid every fee of a town day (town-0jt.3), for the tests that are not of fees. */
export const feesPaid = (characters: string[], day = 1) => ({ day, paid: characters.flatMap((character) => Object.keys(RENTS).map((thing) => ({ character, thing }))) });

/** Players stand in a row from (9, 5) on, unless told otherwise. */
export function coinsTown(
  players: Array<Partial<SerializedPlayer> & { id: string }>,
  opts: { names?: Record<string, string>; world?: Partial<SerializedWorld>; soil?: Plot[]; placed?: PlacedRow[]; things?: SerializedWorldMap['things'] } = {},
) {
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const serialized: SerializedWorld = {
    nextId: 100,
    conversations: [],
    agents: [],
    players: players.map((p, i) => ({
      ...(Number(p.id.slice(2)) >= 9 ? {} : { human: `human ${p.id}`, energy: { value: 90 }, hunger: { value: 90 } }),
      lastInput: 1e12,
      position: { x: 9 + i, y: 5 },
      facing: { dx: 1, dy: 0 },
      speed: 0,
      ...p,
    })),
    ...opts.world,
  };
  const game = new Game(engine, 'world' as any, { world: serialized, placed: opts.placed ?? [], soil: blocksOf(opts.soil ?? [], serialized.clock?.time ?? 0), playerDescriptions: Object.entries(opts.names ?? {}).map(([id, name]) => ({ playerId: id as any, name, description: '', character: 'f1' })), agentDescriptions: [], worldMap: makeMap(opts.things) });
  let now = NOW;
  const input = (name: any, args: any = {}) => game.handleInput(now, name, args);
  /** What it was refused with, or 'done'. */
  const attempt = (name: any, args: any = {}) => {
    try {
      input(name, args);
      return 'done';
    } catch (e) {
      return (e as Error).message;
    }
  };
  const pass = (ms: number) => game.tick((now += ms));
  const p = (id: string) => game.world.players.get(id as any)!;
  /** The events of some kinds since they were last asked for, as they are recorded. */
  const events = (...kinds: string[]) => {
    const all = game.events.filter((e) => !kinds.length || kinds.includes(e.data.kind));
    game.events = [];
    return all;
  };
  pass(0);
  return { game, input, attempt, pass, p, events, now: () => now };
}
