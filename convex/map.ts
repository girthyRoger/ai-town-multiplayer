import { internalMutation } from './_generated/server';
import * as gentle from '../data/gentle';
import { PLACES } from '../data/places';
import { insertInput } from './aiTown/insertInput';
import { SerializedWorldMap } from './aiTown/worldMap';
import { validateWorldMap, worldMapsEqual } from './aiTown/mapRefresh';

// The map as data/gentle.js defines it, in the shape stored in `maps`.
export function defaultWorldMap(): SerializedWorldMap {
  return {
    width: gentle.mapwidth,
    height: gentle.mapheight,
    tileSetUrl: gentle.tilesetpath,
    tileSetDimX: gentle.tilesetpxw,
    tileSetDimY: gentle.tilesetpxh,
    tileDim: gentle.tiledim,
    bgTiles: gentle.bgtiles,
    objectTiles: gentle.objmap,
    animatedSprites: gentle.animatedsprites,
    places: PLACES,
  };
}

// Internal: run by the host with `npx convex run map:refresh` after changing
// data/gentle.js (and deploying it). Pushes the map into the default world
// without resetting it.
//
// The running engine owns the `maps` and `worlds` documents (it holds them in
// memory and writes them back), so this doesn't edit them: it queues a
// `refreshMap` input that the engine applies (see aiTown/mapRefresh.ts). Does
// nothing if the world already has this map or a refresh to it is queued.
export const refresh = internalMutation({
  args: {},
  handler: async (ctx) => {
    const worldStatus = await ctx.db
      .query('worldStatus')
      .filter((q) => q.eq(q.field('isDefault'), true))
      .unique();
    if (!worldStatus) {
      throw new Error('No default world. Run "npx convex run init" to create one.');
    }
    const { worldId, engineId } = worldStatus;
    const mapDoc = await ctx.db
      .query('maps')
      .withIndex('worldId', (q) => q.eq('worldId', worldId))
      .unique();
    if (!mapDoc) {
      throw new Error(`No map for world ${worldId}`);
    }
    const { _id, _creationTime, worldId: _worldId, ...current } = mapDoc;
    const map = defaultWorldMap();
    validateWorldMap(map);
    if (worldMapsEqual(current, map)) {
      return { status: 'unchanged' as const };
    }

    const engine = await ctx.db.get(engineId);
    if (!engine) {
      throw new Error(`No engine ${engineId} for world ${worldId}`);
    }
    // Inputs the engine hasn't processed yet.
    const unprocessed = await ctx.db
      .query('inputs')
      .withIndex('byInputNumber', (q) =>
        q.eq('engineId', engineId).gt('number', engine.processedInputNumber ?? -1),
      )
      .filter((q) => q.eq(q.field('name'), 'refreshMap'))
      .collect();
    const queued = unprocessed.find(
      (input) => input.returnValue === undefined && worldMapsEqual(input.args.map, map),
    );
    if (queued) {
      return { status: 'alreadyQueued' as const, inputId: queued._id };
    }

    const changedCells = countChangedCells(current, map);
    const inputId = await insertInput(ctx, worldId, 'refreshMap', { map });
    if (!engine.running) {
      console.warn(
        `Engine ${engineId} is not running; the map will be applied when it resumes ("npx convex run testing:resume").`,
      );
    }
    // The input's result (who was moved) is available from
    // `npx convex run aiTown/main:inputStatus '{"inputId": "<inputId>"}'`.
    return { status: 'queued' as const, inputId, engineRunning: engine.running, changedCells };
  },
});

function countChangedCells(before: SerializedWorldMap, after: SerializedWorldMap) {
  const count = (a: number[][][], b: number[][][]) => {
    let n = 0;
    const layers = Math.max(a.length, b.length);
    for (let i = 0; i < layers; i++) {
      for (let x = 0; x < after.width; x++) {
        for (let y = 0; y < after.height; y++) {
          if (a[i]?.[x]?.[y] !== b[i]?.[x]?.[y]) {
            n++;
          }
        }
      }
    }
    return n;
  };
  return {
    objectTiles: count(before.objectTiles, after.objectTiles),
    bgTiles: count(before.bgTiles, after.bgTiles),
  };
}
