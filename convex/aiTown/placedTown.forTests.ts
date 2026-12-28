// For tests only (not deployed, as its name has more than one dot): the town of the repository's map, with what players have put
// up in it, run by the engine as it runs (town-beo).
import { defaultWorldMap } from '../map';
import { footprint } from './builds';
import { groundProblem, thingsByCell } from './farming';
import { Game } from './game';
import { misfits } from './ground';
import { inMainArea, isWalkable } from './mapRefresh';
import { Placed, PlacedRow, finishPlaced, addPlaced } from './placed';
import type { SerializedPlayer } from './player';
import type { Plot } from './soil';
import { blocksOf } from './soilBlocks';
import type { SerializedWorld } from './world';
import type { SerializedWorldMap } from './worldMap';

export const NOW = 1000;
export const map = defaultWorldMap();
export const TOWN = { x0: 0, y0: 0, x1: map.townWidth! - 1, y1: map.height - 1 };
export const BRAM = { character: 'character:bram', name: 'Bram' };
export const ROSA = { character: 'character:rosa', name: 'Rosa' };

/** What stands, finished one after another as players would, or is being built (`site`). */
export function standing(...built: Array<{ kind: string; x: number; y: number; owner?: Placed['owner']; site?: Placed['site'] }>): Map<string, Placed> {
  const placed = new Map<string, Placed>();
  for (const { site, ...thing } of built) {
    const { id } = addPlaced({ placed }, { owner: BRAM, ...thing, site: site ?? { brought: [], done: 0 } });
    if (!site) finishPlaced({ placed }, id);
  }
  return placed;
}

/** Where any building fits, no two of them near each other; round the first, the ground is open two cells deep. */
export const LOTS = (() => {
  const corners = footprint({ kind: 'mill', x: 0, y: 0 });
  const open = ({ x, y }: { x: number; y: number }) =>
    corners.every(([dx, dy]) => [-2, 2].every((a) => [-2, 2].every((b) => inMainArea(map, { x: x + dx + a, y: y + dy + b }))));
  // Looked at once for each cell, not again for each corner: with that, the whole town is gone through in a moment.
  const thingAt = thingsByCell(map);
  const grass = Array.from({ length: map.width }, (_, x) => Array.from({ length: map.height }, (__, y) => !groundProblem(map, x, y, thingAt)));
  const all: Array<{ x: number; y: number }> = [];
  for (let x = 0; x <= TOWN.x1; x++) for (let y = 0; y <= TOWN.y1; y++) if (corners.every(([dx, dy]) => grass[x + dx]?.[y + dy]) && !misfits('mill', { x, y }, { map, soil: new Map() }).length) all.push({ x, y });
  const found: typeof all = [];
  for (const lot of [...all.filter(open), ...all]) if (found.every((f) => Math.abs(f.x - lot.x) > 8 || Math.abs(f.y - lot.y) > 9)) found.push(lot);
  return found;
})();

export const person = (id: string, x: number, y: number, extra: Partial<SerializedPlayer> = {}): SerializedPlayer => ({
  id, human: `human ${id}`, lastInput: 1e12, position: { x, y }, facing: { dx: 1, dy: 0 }, speed: 0,
  hunger: { value: 100 }, social: { value: 100 }, energy: { value: 90 }, knowsTakings: true, ...extra,
});

export function placedTown(
  players: SerializedPlayer[],
  { placed = new Map(), soil = [], world = {}, worldMap = map }: { placed?: Map<string, Placed>; soil?: Plot[]; world?: Partial<SerializedWorld>; worldMap?: SerializedWorldMap } = {},
) {
  const engine = { _id: 'engine', _creationTime: 0, generationNumber: 0, running: true } as any;
  const rows: PlacedRow[] = [...placed.values()].map((p) => ({ ...p, asOf: 0 }));
  const game = new Game(engine, 'world' as any, {
    world: { nextId: 100, players, conversations: [], agents: [], ...world }, placed: rows, soil: blocksOf(soil, 0), playerDescriptions: [], agentDescriptions: [], worldMap,
  });
  let now = NOW;
  const events: any[] = [];
  const p = (id: string) => game.world.players.get(id as any)!;
  const allOnOpenGround = () => {
    for (const { id, position, sleep } of game.world.players.values()) {
      if (!sleep?.thingId && !isWalkable(game.worldMap, position)) throw new Error(`${id} is on blocked ground at (${position.x}, ${position.y})`);
    }
  };
  return {
    game, p, events, now: () => now,
    input: (name: any, args: any) => game.handleInput(now, name, args),
    /** A step a second, in ticks of 16 ms, as the engine does; nobody is on blocked ground at any of them. */
    pass: (seconds: number) => {
      for (let s = 0; s < seconds; s++) {
        game.beginStep(now);
        for (const end = now + 1000; now < end; ) {
          game.tick((now += 16));
          allOnOpenGround();
        }
        events.push(...game.events.splice(0).map((e) => e.data));
      }
    },
    /** What someone was told of since the last time it was asked for. */
    told: (id: string) => {
      events.push(...game.events.splice(0).map((e) => e.data));
      const mine = events.filter((e) => e.playerId === id);
      events.length = 0;
      return mine;
    },
  };
}
