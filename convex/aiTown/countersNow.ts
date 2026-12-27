// The counters of the town as they are saved, for who reads the board (town-beo.21). By itself, as board.ts is what the things of
// the map stand on, and the rows of the town are read by way of them. What is told of them is in counterWords.ts.
import type { Doc } from '../_generated/dataModel';
import type { DatabaseReader } from '../_generated/server';
import { rowsNow } from './asOf';
import { CounterAt, countersAt } from './counterWords';
import { loadMap } from './loadMap';
import { loadCounters, loadPlaced } from './rows';

export async function countersNow(db: DatabaseReader, world: Doc<'worlds'>): Promise<CounterAt[]> {
  const [map, saved, onCounters] = await Promise.all([loadMap(db, world), loadPlaced(db, world), loadCounters(db, world)]);
  const { placed, counters } = rowsNow({ placed: saved, counters: onCounters }, world.clock);
  return map ? countersAt(map, placed, counters) : [];
}
