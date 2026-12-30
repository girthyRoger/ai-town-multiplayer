// What a new town day brings, however it comes: the clock running on (Game.tick), or a host moving it
// (clockInputs.ts). `ended`: the day before it. `chapter`: what it brought to the chapter, done as the clock
// moved (`World.moveClock`); what follows from that is in happenings.ts. `overdue`: the debts that were so as the day ended.
import { heldNow } from './board';
import { timeOfDay } from './clock';
import { townOf } from './command';
import { makeEvent } from './eventLog';
import type { Game } from './game';
import { merchantMorning } from './merchantVisit';
import { settleWinter } from './winterWork';
import type { NewDay } from './world';
import { worthNow } from './worth';

export function newDay(game: Game, { ended, chapter, overdue }: NewDay, now: number) {
  // For the town's own log (town-3fb.10). The coins of those away are added as the step is saved.
  const { day: next } = timeOfDay(game.world.clock);
  // Each day's own share of how long someone was weak, or dying.
  for (const player of game.world.players.values()) player.logUnwell(game, undefined, ended);
  game.events.push(makeEvent({ kind: 'dayEnded', day: ended, next, coins: heldNow(game.world.players.values()), ...game.coinsWaiting(), ...(overdue ? { overdue } : {}) }, []));
  game.events.push(makeEvent({ kind: 'netWorth', day: ended, now: worthNow(game.world) }, []));
  for (const player of game.world.players.values()) player.settleTrade(game);
  game.happened(chapter);
  // The merchant comes, or leaves (town-3fb.18).
  game.happened(merchantMorning(townOf(game, now)));
  // Before the board is written up, which says what there is for a winter.
  settleWinter(game);
  // The final standings of a chapter stay up until another starts (town-3fb.6).
  if (game.world.chapterNow.state !== 'ended') game.writeBoard('morning');
}
