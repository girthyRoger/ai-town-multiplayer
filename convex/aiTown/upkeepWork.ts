// The life of what stands, in the engine (epics town-beo and town-b4k): it is repaired, and what nobody used for long is given
// up. The rules on plain data are in upkeep.ts.
import { PIECE_ENERGY, PIECE_MS } from './building';
import type { BuildEndReason } from './buildText';
import { townOf } from './command';
import { thingsInReach } from './containers';
import { abandonCounter } from './counterCommands';
import type { Crafting } from './crafting';
import type { Game } from './game';
import { tellNews } from './happenings';
import { spend } from './needs';
import { fittingsOf, numberOf } from './placed';
import type { Player } from './player';
import { PUBLIC_HOUSE_ID, isRunDown } from './publicHouse';
import { isStore, openToAnyone } from './stores';
import { isPutAway } from './putAway';
import { giveBack } from './refunds';
import { UNUSED, careFor, givenUp, repairOf, repairPiece, whyNoRepair } from './upkeep';
import { repairTime } from './upkeepCommands';

type Repairing = Extract<Crafting, { doing: 'repairing' }>;

/** Someone repairs a thing for `dt` of game time, piece after piece. Returns why it is over, or undefined while it goes on. */
export function tickRepairing(game: Game, player: Player, dt: number, work: Repairing): BuildEndReason | undefined {
  const { things: states, placed } = game.world;
  for (let time = dt; ; ) {
    const thing = game.worldMap.things.find((t) => t.id === work.thingId);
    if (!thing || !repairOf(thing.kind)) return 'gone';
    if (!thingsInReach([thing], player, () => true).length) return 'moved';
    if (work.count !== undefined && work.done >= work.count) return 'done';
    // Asked before every piece, and while one is worked on: another may have worked in the last that it wanted.
    const why = whyNoRepair(states, thing, player);
    if (why) return why === 'notWorn' || why === 'enough' ? 'done' : why;
    if (time < work.left) {
      work.left -= time;
      return undefined;
    }
    time -= work.left;
    work.done += 1;
    player.practise(game, 'repairing', PIECE_MS);
    repairPiece(states, thing, player);
    careFor(placed, thing.id);
    // With its last piece the public house is no thing to repair any more (mapNow.ts). Whoever else is at work on it is done too.
    const isMended = thing.id === PUBLIC_HOUSE_ID && !isRunDown(states);
    if (repairOf(thing.kind)!.tool) player.useTool(game, 'hammering');
    if (player.energy) player.tellEnergy(game, spend(player.energy, PIECE_ENERGY));
    if (isMended) {
      for (const other of [...game.world.players.values()]) if (other !== player && other.crafting?.doing === 'repairing' && other.crafting.thingId === thing.id) other.stopWork(game, 'done');
      game.rejoin('opened');
      return 'done';
    }
    work.left = repairTime(thing.kind, player, work);
    // At 0 they fall asleep on the next tick, as ever.
    if (player.energy && player.energy.value <= 0) return undefined;
  }
}

/**
 * A character is no more: what they put up is given up at once, as if nobody had used it for too long, and what they were building is gone.
 * They are told as ever, and what is kept for them, that with it, goes after this.
 */
export function giveUpAll(game: Game, character: string) {
  const { placed } = game.world;
  for (const thing of [...placed.values()]) {
    if (thing.owner?.character !== character) continue;
    game.happened(giveBack(townOf(game, game.lastTick ?? 0), thing.id));
    if (isPutAway(thing)) {
      // What they brought into another's building is its owner's from now on.
      const { owner: _, price: __, guest: ___, ...left } = thing;
      placed.set(thing.id, left);
      continue;
    }
    placed.set(thing.id, { ...thing, idleFor: UNUSED.building.ms });
    game.lapse(thing.id);
  }
  for (const { formerly, ...rest } of [...placed.values()]) if (formerly === character) placed.set(rest.id, rest);
}

/**
 * Nobody used something of someone's for too long: it is nobody's from now on, so that anyone may take it down, and a building
 * is called abandoned, and drawn so. What is in it stays, for anyone: in its chests, on its counter, at what is worked at. The coins
 * that were set aside at the counter are theirs again who asked. Whose it was is told, at once or on their return.
 */
export function giveUp(game: Game, id: string) {
  const { placed } = game.world;
  const thing = placed.get(id)!;
  const now = givenUp(thing);
  if (!now) return;
  // Nothing is asked for a lean-to that is anyone's either.
  const { owner, nth: _, price: _asked, ...rest } = thing;
  const town = townOf(game, game.lastTick ?? 0);
  const { character } = owner!;
  const coins = fittingsOf(placed, id).reduce((sum, fitting) => sum + abandonCounter(town, fitting.id, character), 0);
  for (const fitting of fittingsOf(placed, id)) {
    // What another brought into it is still theirs, but no bed of it is let there any more.
    if (isStore(fitting.kind) && !fitting.site && !isPutAway(fitting)) openToAnyone(game.world.stores, fitting.id);
    // Nothing is asked for what is anyone's.
    const { price: _price, ...free } = fitting;
    placed.set(fitting.id, free);
  }
  const nth = numberOf(placed.values(), rest);
  placed.set(id, { ...rest, formerly: character, ...(nth === undefined ? {} : { nth }) });
  // It has another name.
  game.rejoin('opened');
  game.log({ kind: 'givenUp', character, what: thing.kind, thing: id, now });
  tellNews(game, character, { news: 'lapsed', thingId: id, what: thing.kind, now, ...(coins ? { coins } : {}) });
}
