// What the engine does as a hard winter comes, lasts and goes (winter.ts, cold.ts). `settleWinter` runs at every tick, and brings
// the town to what the clock and the winter announced say, whichever way that came about: the day itself, a host who moves the
// clock or the winter, or the chapter's end. It is `winter.begun` and `over`, once set here, that all rules go by.
import { insideText } from './areas';
import { dayOf } from './chapter';
import { Cause, freezesBush, isCold, litFires } from './cold';
import type { Game } from './game';
import { playerName } from './names';
import { meterAt } from './needs';
import type { Player } from './player';
import { BERRY_BUSH } from './things';
import { unusedOf } from './upkeep';
import type { WinterNews } from './winter';

/** Told to everyone in the town, or to those `to` picks. */
function tellWinter(game: Game, news: WinterNews, to: (p: Player) => boolean = () => true) {
  const told = [...game.world.players.values()].filter((p) => p.human && to(p)).map((p) => p.id);
  if (told.length) game.recordEvent({ kind: 'winterNews', ...news }, told);
}

export function settleWinter(game: Game) {
  const { winter, winterDay } = game.world;
  if (!winter || winter.over) return;
  if (winterDay !== undefined && !winter.begun) {
    winter.begun = true;
    freeze(game);
    tellWinter(game, { what: 'came' });
  } else if (winterDay === undefined && winter.begun) endWinter(game);
}

/** What the frost ends at once: the work on the ground and at the lake, but for the harvest; and the berries. */
function freeze(game: Game) {
  for (const player of game.world.players.values()) {
    if (player.tilling || player.crafting?.doing === 'fishing' || (player.farming && player.farming.doing !== 'harvesting')) player.stopWork(game, 'stopped');
  }
  for (const { id, kind } of game.worldMap.things) if (kind === BERRY_BUSH) freezesBush(game.world.things, id);
}

/** It is over, or a host calls it off or moves it, to the day `next`: the frost goes with it (`World.tickThings`), and so does the cold. */
export function endWinter(game: Game, next?: number) {
  const { winter } = game.world;
  if (!isCold(winter)) return;
  winter!.over = true;
  tellWinter(game, { what: 'over', ...(next === undefined ? {} : { next }) });
}

/** How often each one's warmth is worked out, in game time. */
const EVERY_MS = 1000;
/** `dt` of game time passes for everyone's warmth. */
export function tickCold(game: Game, dt: number) {
  const { players, winter } = game.world;
  if (!isCold(winter)) {
    for (const player of players.values()) {
      delete player.warmth;
      player.chill = 'falls';
    }
    game.coldFor = 0;
    return;
  }
  // Who comes to have it is warm at first.
  for (const player of players.values()) if (player.body) player.warmth ??= meterAt(100);
  game.coldFor += dt;
  if (game.coldFor < EVERY_MS) return;
  const lit = litFires([...game.worldMap.things.values()], game.world.things);
  for (const player of players.values()) player.tickWarmth(game, lit, game.coldFor);
  game.coldFor = 0;
}

const whereIs = (game: Game, { inside, position }: Pick<Player, 'inside' | 'position'>) => (inside ? insideText(game.worldMap.areas, inside) : `at (${Math.round(position.x)}, ${Math.round(position.y)})`);

/** Everyone awake is told of someone who is dying in the winter. */
export function tellDying(game: Game, player: Player, of: Cause) {
  tellWinter(game, { what: 'dying', name: playerName(game.playerDescriptions, player.id), where: whereIs(game, player), of }, (p) => p !== player && !p.outCold);
}

/**
 * Someone has died in the winter: they are out of the town until the next chapter (`Player.leave`), everyone is told, and what they
 * built is given up at once, as if nobody had used it for long.
 */
export function goneInWinter(game: Game, now: number, player: Player, { of, from }: { of: Cause; from: Pick<Player, 'inside' | 'position'> }) {
  const { world } = game;
  const [character, name] = [player.human!, playerName(game.playerDescriptions, player.id)];
  const day = world.chapterNow.state === 'running' ? dayOf(world.chapterNow, world.clock).day : world.winter!.day;
  (world.winter!.dead ??= []).push({ character, name, day, of });
  tellWinter(game, { what: 'died', name, where: whereIs(game, from), of }, (p) => p !== player);
  for (const [id, thing] of world.placed) {
    const unused = thing.owner?.character === character ? unusedOf(thing.kind) : undefined;
    if (unused) world.placed.set(id, { ...thing, idleFor: Math.max(thing.idleFor, unused.ms) });
  }
  player.leave(game, now, { day, of });
}
