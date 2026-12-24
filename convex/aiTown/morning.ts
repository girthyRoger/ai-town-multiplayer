// What a new town day brings, however it comes: the clock running on (Game.tick), or a host moving it
// (clockInputs.ts). What follows from the chapter ending with it is in happenings.ts. `ended`: the day before it.
import { heldNow } from './board';
import { chapterMorning } from './chapter';
import { timeOfDay } from './clock';
import { makeEvent } from './eventLog';
import type { Game } from './game';

export function newDay(game: Game, ended: number) {
  // For the town's own log (town-3fb.10). The coins of those away are added as the step is saved.
  const { day: next } = timeOfDay(game.world.clock);
  game.events.push(makeEvent({ kind: 'dayEnded', day: ended, next, coins: heldNow(game.world.players.values()) }, []));
  game.happened(chapterMorning({ world: game.world, players: () => game.world.players.values() }));
  // The final standings of a chapter stay up until another starts (town-3fb.6).
  if (!game.world.chapter?.ended) game.writeBoard('morning');
}
