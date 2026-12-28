export const ACTION_TIMEOUT = 120_000; // more time for local dev
// export const ACTION_TIMEOUT = 60_000;// normally fine

export const IDLE_WORLD_TIMEOUT = 5 * 60 * 1000;
export const WORLD_HEARTBEAT_INTERVAL = 60 * 1000;

export const MAX_STEP = 10 * 60 * 1000;
export const TICK = 16;
export const STEP_INTERVAL = 1000;

// A walk takes as long as it takes; it is given up only after this long without getting nearer to
// where it goes, e.g. other players blocking the way (town-5gf), besides the time a way round takes.
export const PATHFINDING_NO_PROGRESS_TIMEOUT = 20 * 1000;
export const PATHFINDING_BACKOFF = 1000;
// Walkers in each other's way where there is no room to pass (town-beo). Stepping round someone costs
// up to `sidestep` cells; where the way round is longer, whoever is in the way within `ahead` cells is
// waited for, or one of the two makes way.
export const NARROW_WAY = { sidestep: 4, ahead: 8 };
// Next to each other, diagonals included (1.41 cells apart): town-hld.41.
export const CONVERSATION_DISTANCE = 1.5;
export const MIDPOINT_THRESHOLD = 4;
export const TYPING_TIMEOUT = 15 * 1000;
export const COLLISION_THRESHOLD = 0.75;

// How many human players can be in a world at once.
export const MAX_HUMAN_PLAYERS = 16;

// Don't talk to anyone for 15s after having a conversation.
export const CONVERSATION_COOLDOWN = 15000;

// Don't do another activity for 10s after doing one.
export const ACTIVITY_COOLDOWN = 10_000;

// Don't talk to a player within 60s of talking to them.
export const PLAYER_CONVERSATION_COOLDOWN = 60000;

// Invite 80% of invites that come from other agents.
export const INVITE_ACCEPT_PROBABILITY = 0.8;

// Wait for 1m for invites to be accepted.
export const INVITE_TIMEOUT = 60000;

// When a player leaves while talking, the other can still reply for this long; it then closes.
export const LEAVE_WINDOW = 20_000;

// The inviter speaks first; if they say nothing for this long after talking starts, the invitee
// is told they can start (town-l55).
export const INVITER_QUIET_NUDGE = 15_000;

// A conversation nobody speaks in (town-a6y): after this long both are told it has gone quiet,
// and after as long again it ends on its own.
export const QUIET_CONVERSATION_NUDGE = 60_000;
export const QUIET_CONVERSATION_END = 60_000;

// Wait for another player to say something before jumping in.
export const AWKWARD_CONVERSATION_TIMEOUT = 60_000; // more time locally
// export const AWKWARD_CONVERSATION_TIMEOUT = 20_000;

// Leave a conversation after participating too long.
export const MAX_CONVERSATION_DURATION = 10 * 60_000; // more time locally
// export const MAX_CONVERSATION_DURATION = 2 * 60_000;

// Leave a conversation if it has more than 8 messages;
export const MAX_CONVERSATION_MESSAGES = 8;

// Wait for 1s after sending an input to the engine. We can remove this
// once we can await on an input being processed.
export const INPUT_DELAY = 1000;

// How many memories to get from the agent's memory.
// This is over-fetched by 10x so we can prioritize memories by more than relevance.
export const NUM_MEMORIES_TO_SEARCH = 3;

// Wait for at least two seconds before sending another message.
export const MESSAGE_COOLDOWN = 2000;

// Don't run a turn of the agent more than once a second.
export const AGENT_WAKEUP_THRESHOLD = 1000;

// How old we let memories be before we vacuum them
export const VACUUM_MAX_AGE = 2 * 7 * 24 * 60 * 60 * 1000;
export const DELETE_BATCH_SIZE = 64;

export const HUMAN_IDLE_TOO_LONG = 5 * 60 * 1000;

export const ACTIVITIES = [
  { description: 'reading a book', emoji: '📖', duration: 60_000 },
  { description: 'daydreaming', emoji: '🤔', duration: 60_000 },
  { description: 'gardening', emoji: '🥕', duration: 60_000 },
];

export const ENGINE_ACTION_DURATION = 30000;

// Bound the number of times we plan a walk per game step. Where walkers are in each other's way a plan
// takes a few searches, one for each of those in the way.
export const MAX_PATHFINDS_PER_STEP = 16;

// Vision (town-lx6.2): how far things can be seen, in cells. A place of height h whose
// footprint covers n cells is visible within
//   baseRange + rangePerHeight * h + rangePerWidth * sqrt(n)
// measured to its nearest footprint cell. Players are visible within playerRange, set on its own
// (12, as the formula gives for height 1 and one cell; 16 was tried in V3 round 2 and players clumped).
// `town look --json` includes these values. Tuned in the V3 playtest.
export const VISION = {
  baseRange: 8,
  rangePerHeight: 3,
  rangePerWidth: 1,
  playerRange: 12,
  // How far ahead along a walking player's path (in cells) their heading is read from, and how
  // much closer or further that brings them before they count as walking towards or away.
  headingLookahead: 3,
  headingMinChange: 0.5,
};

// Roads as routes (town-db9, convex/aiTown/routes.ts): a ground.path place at least `minLength`
// cells from end to end is a road (shorter ones, like the crossroads, are where roads meet); a
// place is beside a road when one of its cells is within `reach` cells of one of the road's.
// Roads are two cells wide, so up to `here` steps along the road from where a route starts is
// still where the player is: no way that short, and places beside only that stretch are not
// "past" either way.
export const ROUTES = {
  minLength: 8,
  reach: 2.5,
  here: 1,
};
