// What a new town day brings, however it comes: the clock running on (Game.tick), or a host moving it
// (clockInputs.ts).
import { chapterMorning } from './chapter';
import type { Game } from './game';

export function newDay(game: Game) {
  chapterMorning(game);
  // The final standings of a chapter stay up until another starts (town-3fb.6).
  if (!game.world.chapter?.ended) game.writeBoard('morning');
}
