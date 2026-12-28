// The map as it is now (mapNow.ts), for whatever reads it from the database: the player API, the events' texts, a host's
// tools. The engine has its own (`WorldMap`), and so has the page.

import type { Doc } from '../_generated/dataModel';
import type { DatabaseReader } from '../_generated/server';
import { mapNow } from './mapNow';
import { standsAt } from './merchant';
import { unpack } from './placed';
import { loadPlaced } from './rows';

type Maps = { saved: Doc<'maps'>; now: Doc<'maps'> };
type OfWorld = Pick<Doc<'worlds'>, '_id' | 'things' | 'clock' | 'merchant'>;

export const statesIn = (world: Pick<OfWorld, 'things'>) => new Map((world.things ?? []).map((t) => [t.id, t]));

async function readMaps(db: DatabaseReader, world: OfWorld): Promise<Maps | null> {
  const saved = await db
    .query('maps')
    .withIndex('worldId', (q) => q.eq('worldId', world._id))
    .first();
  if (!saved) return null;
  // What is where does not change as time goes by, so the rows are taken as they were saved.
  const { placed } = unpack(await loadPlaced(db, world));
  return { saved, now: mapNow(saved, placed, statesIn(world), standsAt(world)) };
}

const read = new WeakMap<OfWorld, Promise<Maps | null>>();
/** The map that is saved, and as it is now: once for each world document that was read, as its rows are (rows.ts). */
export function loadMaps(db: DatabaseReader, world: OfWorld): Promise<Maps | null> {
  const maps = read.get(world) ?? readMaps(db, world);
  read.set(world, maps);
  return maps;
}

/** The map as it is now. */
export const loadMap = async (db: DatabaseReader, world: OfWorld) => (await loadMaps(db, world))?.now ?? null;
