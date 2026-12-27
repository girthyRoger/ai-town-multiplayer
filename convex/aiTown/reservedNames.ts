// What no character may be called (town-b4k): what the server's own sentences call the game, someone, a place or a thing. A player
// whose name is one of these would be read as the game that speaks, or as what stands there: "The town: pay Eve 9 coins".
//
// Goods are not among them: nothing is told of goods as of someone who does something, and some are names ("Berry").
import { PLACES } from '../../data/places';
import { BUILDS } from './builds';
import { FITTINGS } from './fittings';
import { NO_NAMES, SOMEONE, TOWN_VOICE } from './names';
import { STACK_KINDS } from './stacks';
import { THING_KINDS } from './things';

/** As it is read, whatever its case, its spaces and what stands for them: "The  town" and "the_town" are both "town". */
const asRead = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, ' ').trim().replace(/^(the|an?) /, '');

/** All of them, as read. Made as it is asked for: the tables are not to be read while modules load. */
export const reservedNames = (): Set<string> =>
  new Set([TOWN_VOICE, SOMEONE, ...NO_NAMES, ...PLACES.map((p) => p.name), ...Object.values({ ...BUILDS, ...FITTINGS }).flatMap((b) => b.names), ...Object.keys(THING_KINDS).filter((kind) => !Object.hasOwn(STACK_KINDS, kind))].map(asRead));

export const isReserved = (name: string) => reservedNames().has(asRead(name));
