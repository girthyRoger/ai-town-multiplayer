// A building goes up, and what nobody cared for is gone, in the engine (epics town-b4k, town-p59, town-beo). The rules on
// plain data are in building.ts and placed.ts.
import type { Actor } from './actor';
import { wearTool } from './belt';
import { PIECE_ENERGY, whyNoWork, workPiece } from './building';
import { pieceTime } from './buildCommands';
import type { BuildEndReason } from './buildText';
import { BUILDS } from './builds';
import { townOf } from './command';
import type { Crafting } from './crafting';
import { playerFor } from './debts';
import type { Game } from './game';
import { spend } from './needs';
import { finishPlaced } from './placed';
import type { Player } from './player';
import { layDown } from './putBy';
import { sitesInReach } from './sites';
import { takeDown } from './takeDown';

type Building = Extract<Crafting, { doing: 'building' }>;

/** Someone works on a site for `dt` of game time, piece after piece. Returns why it is over, or undefined while it goes on, or was ended here. */
export function tickRaising(game: Game, player: Player, dt: number, work: Building): BuildEndReason | undefined {
  const { placed } = game.world;
  const { thingId: id, what: kind } = work;
  for (let time = dt; ; ) {
    const site = placed.get(id);
    if (!site?.site) return 'gone';
    if (!sitesInReach(game.worldMap.things, player).some((t) => t.id === id)) return 'moved';
    // Asked before every piece, and while one is worked on: another may have worked in the last that was brought.
    const why = whyNoWork(site, player);
    if (why) return why;
    if (time < work.left) {
      work.left -= time;
      return undefined;
    }
    time -= work.left;
    work.done += 1;
    const isLast = workPiece(placed, id);
    if (BUILDS[kind].tool) wearHammer(game, player);
    if (player.energy) player.tellEnergy(game, spend(player.energy, PIECE_ENERGY));
    if (isLast) {
      raise(game, id);
      return undefined;
    }
    work.left = pieceTime(kind, player, work);
    // At 0 they fall asleep on the next tick, as ever.
    if (player.energy && player.energy.value <= 0) return undefined;
  }
}

/** A piece wears their hammer. Broken, what is left of it lies where they are. */
function wearHammer(game: Game, player: Player) {
  const worn = wearTool(player, 'hammering');
  if (!worn) return;
  const { what, tool, scrap } = worn;
  if (scrap) layDown(game.world, scrap, player.position, player.inside, game.canLie(player), (count) => [{ ...(player.human ? { character: player.human } : {}), count }]);
  game.recordEvent(what === 'worn' ? { kind: 'toolWorn', playerId: player.id, tool } : { kind: 'toolBroke', playerId: player.id, tool, ...(scrap ? { scrap } : {}) }, [player.id]);
}

/**
 * The last piece is in, and it stands: whoever and whatever is on its ground is moved aside (`rejoin`). Those at work on it are done
 * first, so that they are not told that they were moved from their work.
 */
function raise(game: Game, id: string) {
  const { world } = game;
  const { kind: what, owner } = world.placed.get(id)!;
  const workers = [...world.players.values()].filter(({ crafting }) => crafting?.doing === 'building' && crafting.thingId === id);
  for (const worker of workers) worker.stopWork(game, 'done');
  finishPlaced(world, id);
  game.rejoin('putUp');
  const theirs = owner && ownerIn(game, owner.character);
  for (const player of new Set([...(theirs ? [theirs] : []), ...workers])) {
    game.recordEvent({ kind: 'built', playerId: player.id, thingId: id, what, mine: player === theirs }, [player.id]);
  }
}

const ownerIn = ({ world }: Game, character: string) => playerFor({ players: () => world.players.values() as Iterable<Actor & { id: string }> }, character) as Player | undefined;

/** Nobody cared for it for too long: it is gone, and what was brought to a site lies there, for anyone. Whose it was is told, if they are in the town. */
export function lapse(game: Game, id: string) {
  const thing = game.world.placed.get(id);
  if (!thing) return;
  game.happened(takeDown(townOf(game, game.lastTick ?? 0), id));
  const owner = thing.owner && ownerIn(game, thing.owner.character);
  if (owner) game.recordEvent({ kind: 'lapsed', playerId: owner.id, thingId: id, what: thing.kind, now: 'gone' }, [owner.id]);
}
