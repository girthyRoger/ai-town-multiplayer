// Meals eaten at a table in a house in company (town-eno.23). What is on a table is in tableFood.ts.
import { distance } from '../util/geometry';
import { SHARED_MEAL_WITHIN } from './conversation';
import { TABLE } from './furniture';
import type { Game } from './game';
import { playerName } from './names';
import type { Player } from './player';
import { withinReach } from './reach';
import type { ThingDef } from './things';

/** The table that someone eats at: the one they sit at, or stand beside. */
function tableOf(game: Game, who: Player): ThingDef | undefined {
  const tables = game.worldMap.things.filter((t) => t.kind === TABLE && t.area === who.inside);
  if (who.seat) return tables.find((t) => t.id === who.seat!.thingId);
  return tables.filter((t) => withinReach(who.position, t)).sort((a, b) => away(a, who) - away(b, who))[0];
}
const away = ({ cells }: ThingDef, { position }: Player) => Math.min(...cells.map(([x, y]) => distance(position, { x, y })));

/**
 * Someone finished a meal. Whoever is at the same table and ate there within SHARED_MEAL_WITHIN of it shared it with them, in a
 * conversation or not: it lifts those who sit there more than those who stand beside it, for whom one of the others has to sit. They are told of it as it is with someone new.
 */
export function mealAtTable(game: Game, eater: Player) {
  const table = tableOf(game, eater);
  if (!table) return;
  const at = game.world.clock?.time ?? 0;
  const before = eater.mealAt?.thingId === table.id ? eater.mealAt.told : [];
  eater.mealAt = { thingId: table.id, at, told: before };
  const company = [...game.world.players.values()].filter((p) => p.mealAt?.thingId === table.id && at - p.mealAt.at <= SHARED_MEAL_WITHIN && tableOf(game, p)?.id === table.id);
  for (const p of company) {
    const others = company.filter((o) => o !== p);
    if (!others.length || !(p.seat || others.some((o) => o.seat))) continue;
    const { told } = p.mealAt!;
    p.mealAt = { ...p.mealAt!, told: [...new Set([...told, ...others.map((o) => o.id)])] };
    p.sharedMeal(others.map((o) => playerName(game.playerDescriptions, o.id)), others.some((o) => !told.includes(o.id)), !!p.seat);
  }
}
