// The line on a character's sheet that says what they are doing (town-4rn.10): always one thing,
// and after it what they carry, if anything (town-ryd.1).
//
// The order and the cases are the server's, the same list the CLI's "You are: ..." line reads
// (activityIn, convex/aiTown/commitment.ts), told about someone else. The page only adds its own
// wording where a watcher is better served: the words in SAID, the room the character is in, and
// what they carry.
import { buildingOf, isUpstairs } from '../convex/aiTown/areas';
import { ActivityKind, Commitment, activityIn } from '../convex/aiTown/commitment';
import { Craft } from '../convex/aiTown/crafting';
import { Farming } from '../convex/aiTown/farming';
import { Carrying, WATER, freshness, told } from '../convex/aiTown/stacks';

// Said in place of the server's words.
const SAID: Partial<Record<ActivityKind, string>> = {
  fainted: 'fainted from hunger',
  nothing: 'standing around',
  gutting: 'gutting fish',
};
// What reads naturally with "in the east house" after it. Sleep says where itself, and there is no
// soil to work (town-ryd.2) in a room.
const WITH_ROOM: ActivityKind[] = ['nothing', 'sitting', 'playing', 'walking', 'waiting', 'eating', 'baking', 'cooking', 'milling', 'smelting', 'forging', 'gutting', 'repairing'];

type Doer = {
  id: string;
  hunger?: { faintedFor?: number };
  sleep?: { on: string };
  collapsed?: unknown;
  lifting?: string;
  liftedBy?: string;
  seat?: { kind: string };
  pathfinding?: { meeting?: unknown };
  eating?: unknown;
  tilling?: unknown;
  farming?: { doing: Farming['doing'] };
  crafting?: { doing: Craft; makes?: string };
  commitment?: Commitment;
  inside?: string;
  carrying?: Carrying;
};

// "12 wheat", "3 stale bread" (town-ryd.6); water by the bucket, as it is drawn (town-ryd.4).
function carried(c: Carrying): string {
  if (c.kind === WATER) return c.count === 1 ? 'a bucket of water' : `${c.count} buckets of water`;
  return told(freshness(c) === 'stale' ? { ...c, kind: `stale ${c.kind}` } : c);
}

export function doingLine(
  world: { conversations: Parameters<typeof activityIn>[0]['conversations']; draughts?: Parameters<typeof activityIn>[0]['draughts'] },
  player: Doer,
  nameOf: (id: string) => string,
  // The name of an area, as it is told ("the east house").
  areaName: (id: string) => string | undefined,
): string {
  const activity = activityIn(world, player, nameOf, undefined, 'they');
  const room = player.inside && WITH_ROOM.includes(activity.kind) ? areaName(buildingOf(player.inside)!) : undefined;
  // Which food or tool, where there are several (town-eno.9).
  const making = player.crafting?.makes && !SAID[activity.kind] && activity.kind === player.crafting.doing ? ` ${player.crafting.makes}` : '';
  const text = (SAID[activity.kind] ?? activity.text) + making + (room ? ` ${isUpstairs(player.inside) ? 'upstairs in' : 'in'} ${room}` : '') + (player.carrying ? `, carrying ${carried(player.carrying)}` : player.lifting ? `, carrying ${nameOf(player.lifting)}` : player.liftedBy ? `, carried by ${nameOf(player.liftedBy)}` : '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
