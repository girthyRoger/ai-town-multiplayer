import { useApp } from '@pixi/react';
import { Player, SelectElement } from './Player.tsx';
import { PixiStaticMap } from './PixiStaticMap.tsx';
import { BerryBushes } from './BerryBushes.tsx';
import PixiViewport from './PixiViewport.tsx';
import { DebugPath } from './DebugPath.tsx';
import { DebugPlaces, SHOW_PLACES } from './DebugPlaces.tsx';
import { SHOW_DEBUG_UI } from './Game.tsx';
import { ServerGame } from '../hooks/serverGame.ts';

// Spectator-only view of the town: players are controlled from the CLI.
export const PixiGame = (props: {
  game: ServerGame;
  historicalTime: number | undefined;
  width: number;
  height: number;
  setSelectedElement: SelectElement;
}) => {
  // PIXI setup.
  const pixiApp = useApp();

  // The page shows the town. The grid goes on east of it, for the rooms inside buildings
  // (town-4rn.4): the view stops at the town's edge, and a character in a room is not drawn in
  // the town (showing a room is the page's next step).
  const { townWidth: width, height, tileDim } = props.game.worldMap;
  const players = [...props.game.world.players.values()].filter((p) => !p.inside);

  return (
    <PixiViewport
      app={pixiApp}
      screenWidth={props.width}
      screenHeight={props.height}
      worldWidth={width * tileDim}
      worldHeight={height * tileDim}
      tileDim={tileDim}
    >
      <PixiStaticMap map={props.game.worldMap} />
      <BerryBushes map={props.game.worldMap} states={props.game.world.things} />
      {(SHOW_PLACES || SHOW_DEBUG_UI) && props.game.worldMap.places.length > 0 && (
        <DebugPlaces places={props.game.worldMap.places} tileDim={tileDim} />
      )}
      {SHOW_DEBUG_UI &&
        players.map((p) => <DebugPath key={`path-${p.id}`} player={p} tileDim={tileDim} />)}
      {players.map((p) => (
        <Player
          key={`player-${p.id}`}
          game={props.game}
          player={p}
          onClick={props.setSelectedElement}
          historicalTime={props.historicalTime}
        />
      ))}
    </PixiViewport>
  );
};
export default PixiGame;
