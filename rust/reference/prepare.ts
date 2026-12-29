// Writes what the Rust server starts from:
//   node prepare.mjs tables <rust/rules/data/tables.json>      the game's tables and texts, as the newest CLI is told them
//   node prepare.mjs town <folder of an export's tables> <town.json>   a saved town, with its map as it is now
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { forRust } from '../../convex/town';
import { mapNow } from '../../convex/aiTown/mapNow';
import { unpack } from '../../convex/aiTown/placed';
import { standsAt } from '../../convex/aiTown/merchant';
import { isKeptFree } from '../../convex/aiTown/merchantPlace';
import { isGrassy } from '../../convex/aiTown/gap';
import { isRoadCell, tileProps, topTile } from '../../convex/aiTown/tileClasses';
import { className } from '../../convex/aiTown/vision';
import { THING_KINDS } from '../../convex/aiTown/things';
import { STACK_KINDS, stackLimit, told } from '../../convex/aiTown/stacks';
import { BUYERS, boughtToday, offers } from '../../convex/aiTown/buyers';
import { BUILDS } from '../../convex/aiTown/builds';
import { FITTINGS } from '../../convex/aiTown/fittings';
import { FEELINGS } from '../../convex/aiTown/mood';
import { RECIPES, foodsMade, doFor } from '../../convex/aiTown/recipes';
import { kindName } from '../../convex/aiTown/telling';
import { isCoinsThing, isFarmThing, isNotable, isThingKind } from '../../convex/aiTown/things';
import { isFood } from '../../convex/aiTown/foods';
import { GROUND_CONTRACT, SERVED_CONTRACTS } from '../../convex/contract';

const [, , what, from, to] = process.argv;
const CONTRACT = SERVED_CONTRACTS[0];

function tables() {
  const kinds = [...new Set([...Object.keys(THING_KINDS), ...Object.keys(BUILDS), ...Object.keys(FITTINGS)])];
  const sizeOf = (kind: string) => (BUILDS[kind] ?? FITTINGS[kind])?.size;
  const chapter: any = { state: 'running', id: 1, firstDay: 1, days: 1, score: 'goodDays' };
  return {
    contract: CONTRACT,
    kinds: Object.fromEntries(kinds.map((kind) => [kind, {
      height: THING_KINDS[kind]?.height ?? 1,
      name: kindName(CONTRACT, kind),
      // As it is told when it comes into view.
      seen: kindName(GROUND_CONTRACT, kind),
      notable: isNotable({ kind }),
      // Told as what lies ahead of someone who walks.
      ahead: isThingKind(kind) && !isFarmThing({ kind }) && !isCoinsThing({ kind }),
      ...(sizeOf(kind) ? { size: sizeOf(kind), called: (BUILDS[kind] ?? FITTINGS[kind]).names[0] } : {}),
    }])),
    stacks: Object.fromEntries(Object.entries(STACK_KINDS).map(([kind, def]: [string, any]) => [kind, {
      limit: stackLimit(kind),
      ...(def.keepsMs === undefined ? {} : { keepsMs: def.keepsMs, keepsOutdoorsMs: def.keepsOutdoorsMs }),
      food: isFood(kind),
      told: Array.from({ length: Math.min(60, stackLimit(kind) * 2) }, (_, i) => told({ kind, count: i + 1 })),
    }])),
    buys: offers(boughtToday(undefined, undefined), 'stand', () => true).map((b: any) => ({ ...b, told: told({ kind: b.kind, count: b.wants }) })),
    bought: Object.keys(BUYERS.stand.buys),
    workbench: (['toolmaking', 'woodworking'] as const).flatMap((doing) => foodsMade(doing, () => true)).map((makes) => {
      const recipe: any = RECIPES[makes];
      const [[kind, count]] = Object.entries(recipe.takes) as Array<[string, number]>;
      return { makes, takes: doFor(recipe, kind), count, ...(recipe.needs ? { needs: recipe.needs } : {}) };
    }),
    feelings: Object.entries(FEELINGS).map(([kind, def]) => ({ kind, ...def })),
    effects: forRust.effectKinds.map((kind: string) => ({ kind, text: forRust.effectOf(kind, CONTRACT, [], chapter) ?? null })),
  };
}

const TABLES = ['characters', 'sessions', 'worlds', 'worldStatus', 'engines', 'maps', 'playerDescriptions', 'playerEvents', 'gameEvents', 'habituation', 'listeners', 'placed', 'soilBlocks', 'familiarity', 'townClocks', 'wakeLog', 'activityLog'];
function town(dir: string) {
  const rows = Object.fromEntries(TABLES.map((table) => {
    let text = '';
    try { text = readFileSync(join(dir, table, 'documents.jsonl'), 'utf8'); } catch { /* an empty table */ }
    return [table, text.split('\n').filter(Boolean).map((l) => JSON.parse(l)).sort((a: any, b: any) => a._creationTime - b._creationTime)];
  }));
  const [world] = rows.worlds;
  delete world.historicalLocations;
  const { placed, states } = unpack(rows.placed);
  const things = new Map([...(world.things ?? []), ...states].map((t: any) => [t.id, t]));
  const map: any = mapNow(rows.maps[0], placed, things as any, standsAt(world));
  // Of each cell, column by column: whether it is blocked 1, a road 2, open water 4, grass 8, kept free for the merchant 16.
  const cells: number[] = [];
  for (let x = 0; x < map.width; x++) {
    for (let y = 0; y < map.height; y++) {
      const blocked = map.objectTiles.some((layer: number[][]) => layer[x][y] !== -1);
      cells.push((blocked ? 1 : 0) | (isRoadCell(map, x, y) ? 2 : 0) | (tileProps(topTile(map, x, y))?.classId === 'water.open' ? 4 : 0) | (isGrassy(map, x, y) ? 8 : 0) | (isKeptFree(map, x, y) ? 16 : 0));
    }
  }
  const { width, height, townWidth, areas = [] } = map;
  return {
    map: { width, height, townWidth: townWidth ?? width, cells, areas, places: map.places.map((p: any) => ({ ...p, kind: className(p.classId) })), things: map.things },
    world,
    placed: [...placed.values()],
    states,
    soil: rows.soilBlocks.flatMap((b: any) => b.plots),
    engine: rows.engines[0],
    // Of a character only what the rules use: never who owns it.
    characters: rows.characters.map(({ _id, name, contract }: any) => ({ id: _id, name, contract })),
    sessions: rows.sessions.map(({ characterId, accessHash, accessExpires }: any) => ({ characterId, accessHash, accessExpires })),
    names: rows.playerDescriptions.map(({ playerId, name, description, character }: any) => ({ playerId, name, description, character })),
    gameEvents: rows.gameEvents, playerEvents: rows.playerEvents, habituation: rows.habituation, listeners: rows.listeners,
    familiarity: rows.familiarity, townClocks: rows.townClocks, wakeLog: rows.wakeLog, activityLog: rows.activityLog,
  };
}

if (what === 'tables') writeFileSync(from, JSON.stringify(tables(), null, 1) + '\n');
else writeFileSync(to, JSON.stringify(town(from)));
