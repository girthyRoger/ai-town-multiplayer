// The life of what stands, in the engine (epics town-beo and town-b4k): it is repaired, and what nobody used for long is given
// up. The rules on plain data are in upkeep.ts.
import { PIECE_ENERGY } from './building';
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
import { PUBLIC_HOUSE_ID, isBoarded } from './publicHouse';
import { isStore, openToAnyone } from './stores';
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
    repairPiece(states, thing, player);
    // The last piece of the public house. As in `raise` (raising.ts), whoever is at work on it has been told by then.
    const isOpened = thing.id === PUBLIC_HOUSE_ID && !isBoarded(states);
    careFor(placed, thing.id);
    if (repairOf(thing.kind)!.tool) player.useTool(game, 'hammering');
    if (player.energy) player.tellEnergy(game, spend(player.energy, PIECE_ENERGY));
    if (isOpened) {
      openHouse(game);
      return undefined;
    }
    work.left = repairTime(thing.kind, player, work);
    // At 0 they fall asleep on the next tick, as ever.
    if (player.energy && player.energy.value <= 0) return undefined;
  }
}

/** The public house is mended, for good. Those at work on it are told as their work ends; everyone else in the town at once, and those away as they come back (`awaitOpening`). */
function openHouse(game: Game) {
  const { players } = game.world;
  const workers = [...players.values()].filter(({ crafting }) => crafting?.doing === 'repairing' && crafting.thingId === PUBLIC_HOUSE_ID);
  for (const worker of workers) worker.stopWork(game, 'done');
  game.rejoin('opened');
  game.log({ kind: 'houseOpened', by: workers.flatMap(({ human }) => human ?? []) });
  for (const player of players.values()) if (player.human && !workers.includes(player)) game.recordEvent({ kind: 'opened', playerId: player.id }, [player.id]);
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
  const { owner, nth: _, ...rest } = thing;
  const town = townOf(game, game.lastTick ?? 0);
  const { character } = owner!;
  const coins = fittingsOf(placed, id).reduce((sum, fitting) => sum + abandonCounter(town, fitting.id, character), 0);
  for (const fitting of fittingsOf(placed, id)) {
    if (isStore(fitting.kind) && !fitting.site) openToAnyone(game.world.stores, fitting.id);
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
