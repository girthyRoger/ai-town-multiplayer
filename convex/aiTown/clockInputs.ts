// Host and development only (`npx convex run testing:setClock`): no player function sends these.
import { v } from 'convex/values';
import { inputHandler } from './inputHandler';
import { DAY_MS, PHASES, PhaseId, phaseStart, timeOfDay } from './clock';
import { freshEnergy } from './energy';
import { endChapter, startChapter } from './chapter';
import { newDay } from './morning';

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
        // Nothing in anyone's store (town-3fb.4), and no chapter yet (town-3fb.1).
        game.world.stores.clear();
        delete game.world.chapter;
      } else if (before.dayProgress > 0) clock.time = (Math.floor(clock.time / DAY_MS) + 1) * DAY_MS;
      const rested = [...game.world.players.values()].filter((p) => p.energy);
      for (const p of rested) p.energy = freshEnergy();
      if (before.phase !== morning) {
        const awake = [...game.world.players.values()].filter((p) => p.human && !p.outCold).map((p) => p.id);
        if (awake.length) game.recordEvent({ kind: 'timeOfDay', phase: morning }, awake);
      }
      const { day } = timeOfDay(clock);
      if (args.first || day !== before.day) newDay(game, before.day);
      return { day, rested: rested.length };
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
      const { phase: before, day: dayBefore } = timeOfDay(clock);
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
      if (timeOfDay(clock).day !== dayBefore) newDay(game, dayBefore);
      return null;
    },
  }),
  // The chapter (town-3fb.1, `testing:startChapter`, `endChapter` and `setChapterDay`).
  startChapter: inputHandler({
    args: {},
    handler: (game, now) => {
      startChapter(game, now);
      return null;
    },
  }),
  endChapter: inputHandler({
    args: {},
    handler: (game) => {
      endChapter(game);
      return null;
    },
  }),
  // The town writes the board up now (town-3fb.6, `testing:writeBoard`).
  writeBoard: inputHandler({
    args: {},
    handler: (game) => {
      if (game.world.chapter?.ended) throw new Error('The final standings of the chapter stay up until another starts');
      game.writeBoard('now');
      return null;
    },
  }),
  // Which day of the chapter today is. Nobody is told: the days that follow go on from it.
  setChapterDay: inputHandler({
    args: { day: v.number() },
    handler: (game, now, { day }) => {
      const { chapter, clock } = game.world;
      if (!chapter || chapter.ended || !(day >= 1 && day <= chapter.days)) throw new Error(`Can't make it day ${day}`);
      chapter.firstDay = timeOfDay(clock).day - day + 1;
      return null;
    },
  }),
};
