// Ore comes out of a rock, in the engine (town-beo.6). The rules on plain data are in mining.ts.
import { CraftEndReason, Crafting, workerAt } from './crafting';
import type { Game } from './game';
import { isMined, isRock, mineOut, pickaxeProblem, planMine, rocksInReach } from './mining';
import { ROCKS } from './rocks';
import type { Player } from './player';
import { handSpeed } from './practice';
import { nearestCell } from './vision';
import { facingTo } from './work';
import { workTime } from './workSpeed';

/** Someone mines on for `dt` of game time, rock after rock. Returns why it is over, or undefined while it goes on. */
export function tickMining(game: Game, player: Player, dt: number, work: Extract<Crafting, { doing: 'mining' }>): CraftEndReason | undefined {
  const { world, worldMap } = game;
  for (let time = dt; ; ) {
    const rock = worldMap.things.find((t) => t.id === work.thingId && isRock(t.kind));
    if (!rock || isMined(world.things, rock.id)) return 'gone';
    // Put somewhere else, by a new map.
    if (!rocksInReach([rock], player).length) return 'moved';
    if (pickaxeProblem(player, rock.kind)) return 'noTool';
    if (time < work.left) {
      work.left -= time;
      return undefined;
    }
    time -= work.left;
    const { ore, gives, ms } = ROCKS[rock.kind];
    mineOut(world.things, rock);
    player.layBeside(game, { kind: ore, count: gives });
    work.done += 1;
    player.practise(game, 'mining', ms);
    player.useTool(game, 'mining');
    if (work.done >= work.count) return 'done';
    const others = [...world.players.values()].filter((p) => p !== player);
    const next = planMine(worldMap.things.filter((t) => t.kind === rock.kind), world.things, player, (id) => workerAt(others, 'mining', id)?.id);
    if (!next.ok) return next.reason === 'noPickaxe' || next.reason === 'tooSoft' ? 'noTool' : 'ranOut';
    work.thingId = next.thing.id;
    work.left = workTime(ms, { ...work, speed: handSpeed(player, 'mining', 'mining') });
    player.facing = facingTo(player, nearestCell(next.thing, player.position).cell) ?? player.facing;
  }
}
