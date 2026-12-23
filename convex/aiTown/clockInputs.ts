// Host and development only (`npx convex run testing:setClock`): no player function sends it.
import { v } from 'convex/values';
import { inputHandler } from './inputHandler';
import { DAY_MS, PHASES, PhaseId, phaseStart, timeOfDay } from './clock';
import { freshEnergy } from './energy';

export const clockInputs = {
  // A host starts a new day for everyone (town-4rn.12, `testing:startDay`): the clock moves on to
  // the next daybreak and everyone in the town with energy is rested, so the whole town gets tired
  // together as night comes. A sleeper wakes at the next tick, rested, as after a night's sleep.
  // `first` (`testing:startOver`): the town's time starts again, at the first morning of all.
  startDay: inputHandler({
    args: { first: v.optional(v.boolean()) },
    handler: (game, now, args) => {
      const clock = game.world.clock;
      const morning = PHASES[0].id;
      const before = timeOfDay(clock);
      // Already the first moment of a day: the clock stays.
      if (args.first) {
        clock.time = 0;
        // The first day again, on which nothing has been bought (town-3fb.3).
        delete game.world.bought;
      } else if (before.dayProgress > 0) clock.time = (Math.floor(clock.time / DAY_MS) + 1) * DAY_MS;
      const rested = [...game.world.players.values()].filter((p) => p.energy);
      for (const p of rested) p.energy = freshEnergy();
      if (before.phase !== morning) {
        const awake = [...game.world.players.values()].filter((p) => p.human && !p.outCold).map((p) => p.id);
        if (awake.length) game.recordEvent({ kind: 'timeOfDay', phase: morning }, awake);
      }
      return { day: timeOfDay(clock).day, rested: rested.length };
    },
  }),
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
