// The line on a character's sheet that says what they are doing (town-4rn.10): always one thing,
// and after it what they carry, if anything (town-ryd.1).
//
// The order and the cases are the server's, the same list the CLI's "You are: ..." line reads
// (activityIn, convex/aiTown/commitment.ts), told about someone else. The page only adds its own
// wording where a watcher is better served: the words in SAID, and the room the character is in.
import { ActivityKind, Commitment, activityIn } from '../convex/aiTown/commitment';
import { Farming } from '../convex/aiTown/farming';
import { Carrying, told } from '../convex/aiTown/stacks';

// Said in place of the server's words.
const SAID: Partial<Record<ActivityKind, string>> = {
  fainted: 'fainted from hunger',
  nothing: 'standing around',
};
// What reads naturally with "in the east house" after it. Sleep says where itself, and there is no
// soil to work in a room (town-ryd.2).
const WITH_ROOM: ActivityKind[] = ['nothing', 'walking', 'waiting', 'eating'];

type Doer = {
  id: string;
  hunger?: { faintedFor?: number };
  sleep?: { on: string };
  pathfinding?: { meeting?: unknown };
  eating?: unknown;
  tilling?: unknown;
  farming?: { doing: Farming['doing'] };
  commitment?: Commitment;
  inside?: string;
  carrying?: Carrying;
};

export function doingLine(
  world: { conversations: Parameters<typeof activityIn>[0]['conversations'] },
  player: Doer,
  nameOf: (id: string) => string,
  // The name of an area, as it is told ("the east house").
  areaName: (id: string) => string | undefined,
): string {
  const activity = activityIn(world, player, nameOf, undefined, 'they');
  const room = player.inside && WITH_ROOM.includes(activity.kind) ? areaName(player.inside) : undefined;
  const text = (SAID[activity.kind] ?? activity.text) + (room ? ` in ${room}` : '') + (player.carrying ? `, carrying ${told(player.carrying)}` : '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
