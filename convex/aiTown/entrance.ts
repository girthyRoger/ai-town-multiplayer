// Where someone is put who comes into the town: as they join, and as they are back after dying (town-0jt.1).
import type { Point } from '../util/types';
import type { Game } from './game';
import { inMainArea, nearestWalkable } from './mapRefresh';
import { blocked } from './movement';

/** An open spot out in the town, nobody on it, from which the rest of it can be walked to; null: the map has none. */
export function arrivalSpot(game: Game, now: number): Point | null {
  const { townWidth: width, height } = game.worldMap;
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = { x: Math.floor(Math.random() * width), y: Math.floor(Math.random() * height) };
    // Never somewhere that can't be walked out of, like a bare forest cell walled in by trees (town-mim).
    if (!blocked(game, now, candidate) && inMainArea(game.worldMap, candidate)) return candidate;
  }
  // About a third of the town map is open ground, so ten tries all miss one time in a hundred: then the open cell
  // nearest its middle.
  const others = [...game.world.players.values()].map((p) => p.position);
  return nearestWalkable(game.worldMap, { x: Math.floor(width / 2), y: Math.floor(height / 2) }, others);
}
