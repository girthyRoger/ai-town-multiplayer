import { useRef, useState } from 'react';
import PixiGame from './PixiGame.tsx';

import { useElementSize, useMediaQuery } from 'usehooks-ts';
import { Stage } from '@pixi/react';
import { ConvexProvider, useConvex, useQuery } from 'convex/react';
import { CharacterBody, CharacterTop } from './PlayerDetails.tsx';
import BottomSheet from './BottomSheet.tsx';
import { api } from '../../convex/_generated/api';
import { useWorldHeartbeat } from '../hooks/useWorldHeartbeat.ts';
import { useHistoricalTime } from '../hooks/useHistoricalTime.ts';
import { DebugTimeManager } from './DebugTimeManager.tsx';
import { GameId } from '../../convex/aiTown/ids.ts';
import { useServerGame } from '../hooks/serverGame.ts';

export const SHOW_DEBUG_UI = !!import.meta.env.VITE_SHOW_DEBUG_UI;

// Phones get the bottom sheet; wider screens the panel at the top right (town-f51).
export const PHONE_QUERY = '(max-width: 767px)';

// The town fills the window (town-f51). A character, once tapped or clicked, gets a panel at the
// top right on desktop, or a bottom sheet on a phone; nothing shows while none is selected.
export default function Game({ footerHeight }: { footerHeight: number }) {
  const convex = useConvex();
  const [selectedElement, setSelectedElement] = useState<{
    kind: 'player';
    id: GameId<'players'>;
  }>();
  const [gameWrapperRef, { width, height }] = useElementSize();
  const phone = useMediaQuery(PHONE_QUERY);

  const worldStatus = useQuery(api.world.defaultWorldStatus);
  const worldId = worldStatus?.worldId;

  const game = useServerGame(worldId);

  // Send a periodic heartbeat to our world to keep it alive.
  useWorldHeartbeat();

  const worldState = useQuery(api.world.worldState, worldId ? { worldId } : 'skip');
  const { historicalTime, timeManager } = useHistoricalTime(worldState?.engine);

  const scrollViewRef = useRef<HTMLDivElement>(null);

  if (!worldId || !game) {
    return null;
  }
  // A character who has left the town has no sheet.
  const selectedId =
    selectedElement && game.world.players.has(selectedElement.id) ? selectedElement.id : undefined;
  const close = () => setSelectedElement(undefined);
  return (
    <>
      {SHOW_DEBUG_UI && <DebugTimeManager timeManager={timeManager} width={200} height={100} />}
      <div className="absolute inset-0 overflow-hidden bg-brown-900" ref={gameWrapperRef}>
        <Stage width={width} height={height} options={{ backgroundColor: 0x7ab5ff }}>
          {/* Re-propagate context because contexts are not shared between renderers.
https://github.com/michalochman/react-pixi-fiber/issues/145#issuecomment-531549215 */}
          <ConvexProvider client={convex}>
            <PixiGame
              game={game}
              width={width}
              height={height}
              historicalTime={historicalTime}
              setSelectedElement={setSelectedElement}
            />
          </ConvexProvider>
        </Stage>
      </div>
      {selectedId && !phone && (
        <div
          className="town-panel absolute right-4 top-4 z-10 w-96 flex flex-col text-brown-100"
          style={{ maxHeight: `calc(100% - ${footerHeight + 32}px)` }}
        >
          <div className="shrink-0 p-4 pb-2">
            <CharacterTop game={game} playerId={selectedId} onClose={close} />
          </div>
          <div className="flex flex-col overflow-y-auto px-4 pb-4 min-h-0" ref={scrollViewRef}>
            <CharacterBody
              worldId={worldId}
              game={game}
              playerId={selectedId}
              scrollViewRef={scrollViewRef}
            />
          </div>
        </div>
      )}
      {selectedId && phone && (
        <BottomSheet
          key={selectedId}
          top={<CharacterTop game={game} playerId={selectedId} onClose={close} compact />}
          onClose={close}
          scrollRef={scrollViewRef}
        >
          <CharacterBody
            worldId={worldId}
            game={game}
            playerId={selectedId}
            scrollViewRef={scrollViewRef}
          />
        </BottomSheet>
      )}
    </>
  );
}
