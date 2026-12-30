// Host and development only (`npx convex run testing:setClock`): no player function sends these.
import { v } from 'convex/values';
import { inputHandler } from './inputHandler';
import { NO_CHAPTER, makeToday } from './chapter';
import { dayComes } from './debts';
import { DAY_MS, PHASES, PhaseId, newClock, phaseStart, timeOfDay } from './clock';
import { freshEnergy } from './energy';
import { townOf } from './command';
import { permissionsOver } from './permissions';
import { newDay } from './morning';
import { announced } from './winter';
import { endWinter } from './winterWork';
import { isCold } from './cold';
import type { NewDay } from './world';

export const clockInputs = {
  // A host starts a new day for everyone (town-4rn.12, `testing:startDay`): the clock moves on to
  // the next daybreak and everyone in the town with energy is rested, so the whole town gets tired
  // together as night comes. A sleeper wakes at the next tick, rested, as after a night's sleep.
  // `first` (`testing:startOver`): the town's time starts again, at the first morning of all.
  startDay: inputHandler({
    args: { first: v.optional(v.boolean()) },
    handler: (game, now, args) => {
      const { clock } = game.world;
      const morning = PHASES[0].id;
      const before = timeOfDay(clock);
      let newDayCome: NewDay | undefined;
      if (args.first) {
        game.world.clock = newClock();
        // The first day again, on which nothing has been bought (town-3fb.3), nor any fee paid (town-0jt.3).
        delete game.world.bought;
        delete game.world.rents;
        // Nothing in anyone's store (town-3fb.4) or on a counter (town-beo.21), and no chapter yet (town-3fb.1), nor anything owed (town-g8u.1).
        game.world.stores.clear();
        game.world.debts = [];
        game.world.jobs = [];
        game.world.posts = [];
        permissionsOver(game.world);
        game.world.kept.clear();
        game.world.counters.clear();
        game.world.chapterNow = NO_CHAPTER;
        // Nor is the merchant there.
        delete game.world.merchant;
        delete game.world.winter;
        delete game.world.winterSet;
        game.rejoin('opened');
        newDayCome = { ended: before.day, chapter: [] };
      } else if (before.dayProgress > 0) {
        // Else it is already the first moment of a day: the clock stays.
        newDayCome = game.world.moveClock((Math.floor(clock.time / DAY_MS) + 1) * DAY_MS - clock.time).newDay;
      }
      const rested = [...game.world.players.values()].filter((p) => p.energy);
      for (const p of rested) p.energy = freshEnergy();
      if (before.phase !== morning) game.tellTimeOfDay(morning, !!newDayCome);
      if (newDayCome) newDay(game, newDayCome, now);
      return { day: timeOfDay(game.world.clock).day, rested: rested.length };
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
      const day = Math.floor(clock.time / DAY_MS) * DAY_MS;
      let time = day + phaseStart(args.phase as PhaseId);
      if (time <= clock.time) time += DAY_MS;
      const { phase, newDay: dayCome } = game.world.moveClock(time - clock.time);
      if (phase) game.tellTimeOfDay(phase, !!dayCome);
      if (dayCome) newDay(game, dayCome, now);
      return null;
    },
  }),
  // The town writes the board up now (town-3fb.6, `testing:writeBoard`).
  writeBoard: inputHandler({
    args: {},
    handler: (game) => {
      if (game.world.chapterNow.state === 'ended') throw new Error('The final standings of the chapter stay up until another starts');
      game.writeBoard('now');
      return null;
    },
  }),
  // A hard winter is announced on the board for a day of the chapter running, or no more (winter.ts, `testing:announceWinter`,
  // `testing:callOffWinter`). The board is written up at once, so that it says what the town has.
  announceWinter: inputHandler({
    args: { day: v.number(), people: v.number() },
    handler: (game, _now, winter) => {
      const before = game.world.winter;
      game.world.winter = announced(winter, before);
      if (!game.world.winterComing) {
        game.world.winter = before;
        throw new Error(`No winter can come on day ${winter.day}`);
      }
      // One that is on is over for now.
      const coming = game.world.winter;
      game.world.winter = before;
      endWinter(game, winter.day);
      game.world.winter = coming;
      delete game.world.winterSet;
      game.writeBoard('now');
      return null;
    },
  }),
  callOffWinter: inputHandler({
    args: {},
    handler: (game) => {
      delete game.world.winterSet;
      if (isCold(game.world.winter)) endWinter(game);
      else if (!game.world.winter?.dead) delete game.world.winter;
      else game.world.winter.over = true;
      return null;
    },
  }),
  // Which day of the chapter today is (`testing:setChapterDay`); starting and ending it are in chapter.ts. Nobody is told of the day: the days that follow go on from it. What was due before it is overdue (town-g8u.4).
  setChapterDay: inputHandler({
    args: { day: v.number() },
    handler: (game, now, { day }) => {
      if (!makeToday(townOf(game, now), day)) throw new Error(`Can't make it day ${day}`);
      game.happened(dayComes(game.world, day));
      return null;
    },
  }),
};
