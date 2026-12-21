// Host and development only (`npx convex run testing:setClock`): no player function sends it.
import { v } from 'convex/values';
import { inputHandler } from './inputHandler';
import { DAY_MS, PHASES, PhaseId, phaseStart, timeOfDay } from './clock';

export const clockInputs = {
  // Moves the clock on to the next start of a time of day, so the change is told as it would be.
  setClock: inputHandler({
    args: { phase: v.string() },
    handler: (game, now, args) => {
      if (!PHASES.some((p) => p.id === args.phase)) {
        throw new Error(
          `No such time of day: ${args.phase}. One of: ${PHASES.map((p) => p.id).join(', ')}`,
        );
      }
      const clock = game.world.clock;
      const before = timeOfDay(clock).phase;
      const day = Math.floor(clock.time / DAY_MS) * DAY_MS;
      let time = day + phaseStart(args.phase as PhaseId);
      if (time <= clock.time) time += DAY_MS;
      clock.time = time;
      if (before !== args.phase) {
        const awake = [...game.world.players.values()]
          .filter((p) => p.human && !p.outCold)
          .map((p) => p.id);
        if (awake.length)
          game.recordEvent({ kind: 'timeOfDay', phase: args.phase as PhaseId }, awake);
      }
      return null;
    },
  }),
};
