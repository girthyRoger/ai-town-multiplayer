export const ACTION_TIMEOUT = 120_000; // more time for local dev
// export const ACTION_TIMEOUT = 60_000;// normally fine

export const IDLE_WORLD_TIMEOUT = 5 * 60 * 1000;
export const WORLD_HEARTBEAT_INTERVAL = 60 * 1000;

export const MAX_STEP = 10 * 60 * 1000;
export const TICK = 16;
export const STEP_INTERVAL = 1000;

// A walk takes as long as it takes; it is given up only after this long without moving at all,
// e.g. other players blocking the way (town-5gf).
export const PATHFINDING_NO_PROGRESS_TIMEOUT = 20 * 1000;
export const PATHFINDING_BACKOFF = 1000;
export const CONVERSATION_DISTANCE = 1.3;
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

// Bound the number of pathfinding searches we do per game step.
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

// Player contract version (docs/DESIGN.md §2, Versions). The `town` CLI checks it before every
// command. Bump it only for a change an existing CLI cannot handle (a removed or renamed command,
// field or argument, or a changed meaning); a change that only adds things keeps it.
export const PLAYER_CONTRACT_VERSION = 1;
