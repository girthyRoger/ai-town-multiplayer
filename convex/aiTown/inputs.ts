import { ObjectType } from 'convex/values';
import { playerInputs } from './player';
import { conversationInputs } from './conversation';
import { agentInputs } from './agentInputs';
import { mapInputs } from './mapRefresh';
import { clockInputs } from './clockInputs';
import { forestInputs } from './forest';
import { placedInputs } from './placedInputs';
import { engineInputs } from './command';
import { COMMANDS } from './commands';

// It's easy to hit circular dependencies with these imports,
// so assert at module scope so we hit errors when analyzing.
if (
  playerInputs === undefined ||
  conversationInputs === undefined ||
  agentInputs === undefined ||
  mapInputs === undefined
) {
  throw new Error("Input map is undefined, check if there's a circular import.");
}
export const inputs = {
  ...playerInputs,
  // Inputs for the messaging layer.
  ...conversationInputs,
  // Inputs for the agent layer.
  ...agentInputs,
  // Operator input: push a changed map into the running world (convex/map.ts).
  ...mapInputs,
  // Host input: set the town's clock (town-4rn.1).
  ...clockInputs,
  // Host input: fell a tree, or have it stand again (town-8lk.2).
  ...forestInputs,
  // Host input: put up or take down what players build (town-beo).
  ...placedInputs,
  // The commands declared in their own modules (town-gko.2).
  ...engineInputs(COMMANDS),
};
export type Inputs = typeof inputs;
export type InputNames = keyof Inputs;
export type InputArgs<Name extends InputNames> = ObjectType<Inputs[Name]['args']>;
export type InputReturnValue<Name extends InputNames> = ReturnType<
  Inputs[Name]['handler']
> extends Promise<infer T>
  ? T
  : never;
