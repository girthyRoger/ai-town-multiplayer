// Whether an event could wake a player by what they are doing in a world as it is saved: `appendEvents` marks those (news.ts).
// A command of theirs still on its way may lower that: then what they do changes within a step, and their CLI asks again for that.
import type { Doc } from '../_generated/dataModel';
import { SHIELDS, activityIn } from './commitment';
import type { EventData } from './eventLog';
import { couldWake } from './wake';

export const mayWakeIn = (world: Pick<Doc<'worlds'>, 'players' | 'conversations' | 'draughts'>) => (data: EventData, playerId: string, base: number) => {
  const p = world.players.find((q) => q.id === playerId);
  return !p || couldWake(data, base, SHIELDS[activityIn(world, p, () => '').kind]);
};
