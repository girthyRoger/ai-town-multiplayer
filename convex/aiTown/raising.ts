// A building goes up, and what nobody cared for is gone, in the engine (epics town-b4k, town-p59, town-beo). The rules on
// plain data are in building.ts and placed.ts.
import { PIECE_ENERGY, PIECE_MS, buildRow, whyNoWork, workPiece } from './building';
import { pieceTime } from './buildCommands';
import type { BuildEndReason } from './buildText';
import { townOf } from './command';
import type { Crafting } from './crafting';
import type { Game } from './game';
import { ownerOf } from './homes';
import { spend } from './needs';
import { LEAN_TO } from './builds';
import { Placed, finishPlaced, removePlaced } from './placed';
import { isSpent, strawOf } from './shelter';
import type { Player } from './player';
import { sitesInReach } from './sites';
import { takeDown } from './takeDown';
import { givenUp } from './upkeep';
import { tellNews } from './happenings';
import { giveUp } from './upkeepWork';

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
    player.practise(game, 'building', PIECE_MS);
    const isLast = workPiece(placed, id);
    if (buildRow(kind)!.tool) player.useTool(game, 'hammering');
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

/**
 * The last piece is in, and it stands: whoever and whatever is on its ground is moved aside (`rejoin`). Those at work on it are done
 * first, so that they are not told that they were moved from their work.
 */
function raise(game: Game, id: string) {
  const { world } = game;
  const { kind: what } = world.placed.get(id)!;
  const owner = ownerOf(world.placed, world.placed.get(id)!);
  const workers = [...world.players.values()].filter(({ crafting }) => crafting?.doing === 'building' && crafting.thingId === id);
  for (const worker of workers) worker.stopWork(game, 'done');
  finishPlaced(world, id);
  sleepUnderRoof(game, id);
  game.rejoin('putUp');
  game.log({ kind: 'builtUp', ...(owner ? { character: owner.character } : {}), what, thing: id, by: workers.flatMap(({ human }) => human ?? []) });
  if (owner) tellNews(game, owner.character, { news: 'built', thingId: id, what });
  for (const player of workers) {
    if (!owner || player.human !== owner.character) game.recordEvent({ kind: 'built', playerId: player.id, thingId: id, what, mine: false }, [player.id]);
  }
}

/** A lean-to stands over straw that someone may be asleep on: from now on they are asleep in the lean-to. */
export function sleepUnderRoof({ world }: Pick<Game, 'world'>, leanTo: string) {
  const straw = strawOf(world.placed, leanTo);
  if (!straw?.area) return;
  for (const { sleep, collapsed } of world.players.values()) for (const lies of [sleep, collapsed?.bed]) if (lies?.thingId === straw.id) Object.assign(lies, { thingId: straw.area, on: LEAN_TO });
}

/** Nobody sleeps on straw that is worn out any more: nothing is left of it. Whose it was, or the lean-to it lay in, is told. */
function strawIsGone(game: Game, straw: Placed) {
  const { world } = game;
  const character = ownerOf(world.placed, straw)?.character;
  const now = straw.area === undefined ? 'wornOut' : 'strawGone';
  removePlaced(world, straw.id);
  game.rejoin('opened');
  game.log({ kind: 'givenUp', ...(character ? { character } : {}), what: straw.kind, thing: straw.id, now });
  if (character) tellNews(game, character, { news: 'lapsed', thingId: straw.id, what: straw.kind, now });
}

/** Nobody cared for it for too long: a site, or a campfire, is gone, and what was brought lies there, for anyone; what stands is given up. Whose it was is told, at once or on their return. */
export function lapse(game: Game, id: string) {
  const thing = game.world.placed.get(id);
  if (!thing) return;
  if (isSpent(game.world, thing)) return strawIsGone(game, thing);
  if (givenUp(thing)) return giveUp(game, id);
  const character = ownerOf(game.world.placed, thing)?.character;
  game.happened(takeDown(townOf(game, game.lastTick ?? 0), id));
  game.log({ kind: 'givenUp', ...(character ? { character } : {}), what: thing.kind, thing: id, now: 'gone' });
  if (character) tellNews(game, character, { news: 'lapsed', thingId: id, what: thing.kind, now: 'gone' });
}
