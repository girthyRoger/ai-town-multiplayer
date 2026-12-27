// For tests only (not deployed, as its name has more than one dot): the town as its map was before the new one of
// epic town-b4k, with two houses, a bakery and a windmill, for the tests that need a town and check nothing of the
// one we have now. It never changes: a test of the map itself takes `defaultWorldMap`.
//
// The file is what `defaultWorldMap` gave at server 0.18.1 (d80a5e4): positions, names and tile numbers.

import town from '../util/fixtures/old-town.json';
import type { SerializedWorldMap } from './worldMap';

export const oldTown = (): SerializedWorldMap => ({ ...town });
