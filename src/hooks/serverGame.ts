import { GameId } from '../../convex/aiTown/ids.ts';
import { AgentDescription } from '../../convex/aiTown/agentDescription.ts';
import { PlayerDescription } from '../../convex/aiTown/playerDescription.ts';
import { showsOnMap } from '../../convex/aiTown/mapNow.ts';
import { World } from '../../convex/aiTown/world.ts';
import { WorldMap } from '../../convex/aiTown/worldMap.ts';
import { unpack } from '../../convex/aiTown/placed.ts';
import { Id } from '../../convex/_generated/dataModel';
import { useMemo } from 'react';
import { useSteadyQuery } from './useSteadyQuery.ts';
import { api } from '../../convex/_generated/api';
import { standsAt } from '../../convex/aiTown/merchant.ts';
import { parseMap } from '../../convex/util/object.ts';

export type ServerGame = {
  world: World;
  playerDescriptions: Map<GameId<'players'>, PlayerDescription>;
  agentDescriptions: Map<GameId<'agents'>, AgentDescription>;
  worldMap: WorldMap;
};

// TODO: This hook reparses the game state (even if we're not rerunning the query)
// when used in multiple components. Move this to a context to only parse it once.
export function useServerGame(worldId: Id<'worlds'> | undefined): ServerGame | undefined {
  const worldState = useSteadyQuery(api.world.worldState, worldId ? { worldId } : 'skip');
  const descriptions = useSteadyQuery(api.world.gameDescriptions, worldId ? { worldId } : 'skip');
  const placed = useSteadyQuery(api.world.placedNow, worldId ? { worldId } : 'skip');
  const soil = useSteadyQuery(api.world.soilNow, worldId ? { worldId } : 'skip');
  // The map as it is now (aiTown/mapNow.ts) is put together again only as one of what it is made of has changed.
  const saved = descriptions?.worldMap;
  // Of the states of things, which are sent every second, only these are seen on it.
  const seen = worldState?.world.things?.filter(showsOnMap);
  const which = seen?.map((t) => t.id).join(' ');
  // While the visiting merchant stands, the map has them.
  const visitor = worldState && standsAt(worldState.world);
  const worldMap = useMemo(() => {
    if (!saved || !placed) {
      return undefined;
    }
    const map = new WorldMap(saved);
    map.rejoin(unpack(placed).placed, new Map(seen?.map((t) => [t.id, t])), visitor);
    return map;
  }, [saved, placed, which, visitor?.x, visitor?.y]);
  const game = useMemo(() => {
    if (!worldState || !descriptions || !placed || !soil || !worldMap) {
      return undefined;
    }
    return {
      world: new World(worldState.world, { placed, soil }),
      agentDescriptions: parseMap(
        descriptions.agentDescriptions,
        AgentDescription,
        (p) => p.agentId,
      ),
      playerDescriptions: parseMap(
        descriptions.playerDescriptions,
        PlayerDescription,
        (p) => p.playerId,
      ),
      worldMap,
    };
  }, [worldState, descriptions, placed, soil, worldMap]);
  return game;
}
