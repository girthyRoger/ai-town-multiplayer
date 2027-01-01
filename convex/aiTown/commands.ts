// Every command declared as command.ts says (town-gko.2). The engine's inputs (inputs.ts) and the player
// API's replay of those still queued (`carryState` in convex/playerApi.ts) both run from this list. What moves a player, puts them
// to sleep, brings them into a conversation or takes them out of the town is not on it: those are inputs by themselves (player.ts,
// conversation.ts and others), and `carryState` does by hand what follows from them for the goods, the work and the sleep of who sent them.
import { buildCommands } from './buildCommands';
import { sellCommands } from './buyers';
import { chapterCommands } from './chapter';
import { choppingCommands } from './choppingCommands';
import { debtCommands } from './debts';
import { eatCommands } from './eating';
import { farmingCommands } from './farmingCommands';
import { feedingCommands } from './feeding';
import { fishingCommands } from './fishingCommands';
import { furnishingCommands } from './furnishingCommands';
import { goodsCommands } from './goods';
import { liftingCommands } from './lifting';
import { merchantCommands } from './merchantCommands';
import { jobCommands } from './jobs';
import { jobPostCommands } from './jobPosts';
import { keptCommands } from './kept';
import { permissionCommands } from './permissions';
import { pickCommands } from './picking';
import { bookCommands } from './bookCommands';
import { counterCommands } from './counterCommands';
import { millingCommands } from './millingCommands';
import { miningCommands } from './miningCommands';
import { recipeCommands } from './recipeCommands';
import { rentCommands } from './rentCommands';
import { storeCommands } from './stores';
import { termsCommands } from './terms';
import { toolCommands } from './toolCommands';
import { tradeCommands } from './trades';
import { upkeepCommands } from './upkeepCommands';

export const COMMANDS = { ...sellCommands, ...storeCommands, ...goodsCommands, ...pickCommands, ...eatCommands, ...farmingCommands, ...fishingCommands, ...choppingCommands, ...buildCommands, ...furnishingCommands, ...millingCommands, ...miningCommands, ...recipeCommands, ...rentCommands, ...counterCommands, ...bookCommands, ...tradeCommands, ...debtCommands, ...permissionCommands, ...jobCommands, ...jobPostCommands, ...termsCommands, ...keptCommands, ...chapterCommands, ...toolCommands, ...upkeepCommands, ...merchantCommands, ...liftingCommands, ...feedingCommands };
/** The commands that are about one thing within reach, which is said with them (`aimedAtOnce`). */
export type Aimed = { [Name in keyof typeof COMMANDS]: (typeof COMMANDS)[Name] extends { aimed: true } ? Name : never }[keyof typeof COMMANDS];
export const isCommand = (name: string): name is keyof typeof COMMANDS => Object.hasOwn(COMMANDS, name);
