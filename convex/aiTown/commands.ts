// Every command declared as command.ts says (town-gko.2). The engine's inputs (inputs.ts) and the player
// API's replay of those still queued (`carryState` in convex/town.ts) both run from this list. The older
// commands with goods (grab, drop, put, mill, bake, till, plant, harvest, eat, sleep) are not on it yet:
// they are inputs in player.ts, and replayed one by one in `carryState`.
import { sellCommands } from './buyers';
import { chapterCommands } from './chapter';
import { storeCommands } from './stores';
import { tradeCommands } from './trades';

export const COMMANDS = { ...sellCommands, ...storeCommands, ...tradeCommands, ...chapterCommands };
export const isCommand = (name: string): name is keyof typeof COMMANDS => Object.hasOwn(COMMANDS, name);
