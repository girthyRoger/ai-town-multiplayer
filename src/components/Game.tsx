import { useCallback, useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import PixiGame from './PixiGame.tsx';

import { useElementSize, useMediaQuery } from 'usehooks-ts';
import { Stage } from '@pixi/react';
import { ConvexProvider, useConvex } from 'convex/react';
import { useSteadyQuery } from '../hooks/useSteadyQuery.ts';
import { CharacterGear, CharacterNow, CharacterTab, CharacterTop, CharacterTrade, SHEET_TABS, SheetTab } from './PlayerDetails.tsx';
import { FieldOwner, FieldPanel, ThingPanel, PublicHousePanel } from './ThingPanels.tsx';
import { SHOW_DEBUG_UI } from '../debug.ts';
import { followed, opensPanel, showing, titleOf } from '../panels.ts';
import DraughtsBoard from './DraughtsBoard.tsx';
import NewestLast from './NewestLast.tsx';
import { PANEL_ART, Tabs, Title } from './Panel.tsx';
import { areaName, buildingOf, floorOf } from '../../convex/aiTown/areas.ts';
import { capital } from '../../convex/aiTown/names.ts';
import type { Selected } from './Player.tsx';
import { Boundary } from './Boundary.tsx';
import BottomSheet from './BottomSheet.tsx';
import { api } from '../../convex/_generated/api';
import { useWorldHeartbeat } from '../hooks/useWorldHeartbeat.ts';
import { useHistoricalTime } from '../hooks/useHistoricalTime.ts';
import { DebugTimeManager } from './DebugTimeManager.tsx';
import { useServerGame, type ServerGame } from '../hooks/serverGame.ts';
import { useTownPicture } from '../hooks/useTownPicture.ts';
import { useReplay } from '../hooks/useReplay.ts';
import TownClock, { Temperature } from './TownClock.tsx';
import { COMES_BACK_ABOVE, degreesAt, isCold, shelterIn } from '../../convex/aiTown/cold.ts';
import { SCROLL_BAR } from '../scrollBar.ts';

// Phones get the bottom sheet; wider screens the panel at the right (town-f51).
export const PHONE_QUERY = '(max-width: 767px)';

/** How cold it is (cold.ts) in the room that is open, or else out in the town. */
function temperatureShown({ world, worldMap }: ServerGame, room: string | undefined): Temperature {
  const degrees = degreesAt(room === undefined ? 'open' : shelterIn(room, worldMap.things, world.things), world.clock, isCold(world.winter));
  return { degrees, where: room === undefined ? 'outside' : 'inside', state: degrees > COMES_BACK_ABOVE ? 'warm' : degrees >= 0 ? 'cold' : 'freezing' };
}

// The town fills the window (town-f51). A character, once tapped or clicked, gets a panel at the
// right on desktop, or a bottom sheet on a phone; so do the things of panels.ts
// (town-3fb.9) and the fields. One is open at a time; nothing shows while none is selected.
export default function Game({ footerHeight }: { footerHeight: number }) {
  const convex = useConvex();
  // Which area the page shows (town-4rn.4), and the card that is open there (`showing`).
  const [{ card: selectedElement, room: viewing }, show] = useReducer(showing, {});
  const setSelectedElement = useCallback((card?: Selected) => show({ card }), []);
  const setViewing = useCallback((room: string | undefined) => show({ room }), []);
  // The sheet's open tab stays open from one character to the next.
  const [tab, setTab] = useState<SheetTab>('Talk');
  const [gameWrapperRef, { width, height }] = useElementSize();
  const phone = useMediaQuery(PHONE_QUERY);

  const worldStatus = useSteadyQuery(api.world.defaultWorldStatus);
  const worldId = worldStatus?.worldId;

  const latest = useServerGame(worldId);

  // Send a periodic heartbeat to our world to keep it alive.
  useWorldHeartbeat();

  const worldState = useSteadyQuery(api.world.worldState, worldId ? { worldId } : 'skip');
  const { historicalTime, timeManager } = useHistoricalTime(worldState?.engine);
  // All of the page is of the time that the walks are played at, panels too: a tap opens what is seen.
  const game = useReplay(latest, worldState?.engine?.currentTime, historicalTime);

  const picture = useTownPicture();
  // Pixi draws the town as a tree of its own, whose errors don't reach the page's.
  const [townError, setTownError] = useState<Error>();
  if (townError) throw townError;

  const scrollViewRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  // On desktop: a tab opened from further down starts at its top, right under the tabs.
  const openTab = (to: SheetTab) => {
    setTab(to);
    const [view, tabs] = [scrollViewRef.current, tabsRef.current];
    if (view && tabs) view.scrollTop = Math.min(view.scrollTop, view.scrollTop + tabs.getBoundingClientRect().top - view.getBoundingClientRect().top);
  };

  // The stairs that the character whose sheet is open takes, the page takes with them (town-1cf.1).
  const watched = selectedElement?.kind === 'player' ? selectedElement.id : undefined;
  const inside = watched && game?.world.players.get(watched)?.inside;
  const before = useRef({ watched, inside });
  useEffect(() => {
    const were = before.current;
    before.current = { watched, inside };
    const floor = were.watched === watched ? followed(viewing, were.inside, inside) : undefined;
    if (floor) setViewing(floor);
  }, [watched, inside, viewing, setViewing]);

  if (!worldId || !game) {
    return null;
  }
  // A character who has left the town has no sheet.
  const selectedId =
    selectedElement?.kind === 'player' && game.world.players.has(selectedElement.id) ? selectedElement.id : undefined;
  // The thing as it is now: a building site may stand by now, by the same id, or be gone, and what is gone has no panel, nor a rock whose ore is back.
  const selectedThing = selectedElement?.kind === 'thing' ? game.worldMap.things.find((t) => t.id === selectedElement.id && opensPanel(t, game.world.things)) : undefined;
  // The field as it is now, whatever has joined it since the tap; soil that is grass again has none.
  const selectedField = selectedElement?.kind === 'field' ? game.world.soil.fieldOf(selectedElement.plot) : undefined;
  const title = selectedId
    ? game.playerDescriptions.get(selectedId)?.name ?? 'Someone'
    : selectedThing
      ? titleOf(selectedThing, game.world.placed, game.worldMap.places)
      : selectedElement?.kind === 'publicHouse'
        ? 'Public house'
        : selectedField && 'Field';
  const close = () => setSelectedElement(undefined);
  const panel = selectedThing ? <ThingPanel thing={selectedThing} worldId={worldId} game={game} /> : selectedElement?.kind === 'publicHouse' ? <PublicHousePanel game={game} /> : selectedField && <FieldPanel field={selectedField} />;
  // What a panel shows is of one thing or tab, and so is an error in it.
  const guarded = (of: string, shown: ReactNode) => (
    <Boundary key={of} of={`A panel, ${of}`} instead={<p className="ui-inset">This can't be shown just now. It is tried again in a few seconds.</p>}>
      {shown}
    </Boundary>
  );
  const openId = selectedId ?? selectedThing?.id ?? selectedElement?.kind ?? 'field';
  const tabShown = (newestLast?: boolean) =>
    selectedId && guarded(tab, <CharacterTab tab={tab} worldId={worldId} game={game} playerId={selectedId} scrollViewRef={scrollViewRef} newestLast={newestLast} />);
  const room = game.worldMap.areas.find((a) => a.id === viewing);
  const floor = room && floorOf(game.worldMap.areas, room.id);
  return (
    <>
      {SHOW_DEBUG_UI && <DebugTimeManager timeManager={timeManager} width={200} height={100} />}
      <div className="absolute inset-0 overflow-hidden bg-brown-900" ref={gameWrapperRef}>
        <Stage key={picture.key} onMount={picture.onMount} onUnmount={picture.onUnmount} width={width} height={height} options={{ backgroundColor: 0x7ab5ff }}>
          {/* Re-propagate context because contexts are not shared between renderers.
https://github.com/michalochman/react-pixi-fiber/issues/145#issuecomment-531549215 */}
          <ConvexProvider client={convex}>
            <Boundary of="The town" onError={setTownError}>
              <PixiGame
                game={game}
                width={width}
                height={height}
                historicalTime={historicalTime}
                setSelectedElement={setSelectedElement}
                viewing={room?.id}
                setViewing={setViewing}
              />
            </Boundary>
          </ConvexProvider>
        </Stage>
      </div>
      {/* At the top right, where a panel goes: hidden while one is open, but for a building, which opens with its panel: then it goes beside that. */}
      {(!title || room) && <TownClock clock={game.world.clock} temperature={temperatureShown(game, room?.id)} beside={!!title && !phone} />}
      {room && (
        // Says where the page is; like a tap outside the room, it goes back to the town.
        <button
          type="button"
          className="town-panel absolute left-1/2 z-10 -translate-x-1/2 whitespace-nowrap px-3 py-2 text-sm text-brown-100"
          style={{ bottom: footerHeight + 16 }}
          onClick={() => setViewing(undefined)}
        >
          {floor ? `${capital(floor)} in` : 'Inside'} {areaName(game.worldMap.areas, buildingOf(room.id))}: tap outside to leave
        </button>
      )}
      {selectedElement?.kind === 'draughts' && (
        <Boundary of="The draughts board">
          <DraughtsBoard table={game.world.draughts.get(selectedElement.id)} onClose={close} />
        </Boundary>
      )}
      {title && !phone && (
        <div
          className={`ui-window absolute right-4 top-4 z-10 flex flex-col gap-3 p-1.5 text-brown-100 ${selectedId ? 'w-[412px]' : 'w-[400px]'}`}
          // Every panel is as tall as what is in it, and at most reaches the footer: what is longer scrolls. A character's sheet is wider, for the scroll bar beside its insets.
          style={{ ...PANEL_ART, maxHeight: `calc(100% - ${footerHeight + 32}px)` }}
        >
          <Title onClose={close}>{title}</Title>
          {guarded(
            openId,
            <>
              {selectedId && <CharacterTrade game={game} playerId={selectedId} />}
              {selectedField && <FieldOwner field={selectedField} game={game} />}
              {selectedId && tab === 'Talk' ? (
                <NewestLast
                  key={selectedId}
                  details={
                    <>
                      <CharacterTop game={game} playerId={selectedId} />
                      <CharacterGear game={game} playerId={selectedId} />
                      <CharacterNow game={game} playerId={selectedId} />
                    </>
                  }
                  tabs={<Tabs tabs={SHEET_TABS} open={tab} onOpen={openTab} />}
                >
                  {tabShown(true)}
                </NewestLast>
              ) : selectedId ? (
                // All under the title scrolls as one, so that a long list of deals can have the whole window (town-vub); the tabs stop at the top.
                <div className="town-scroll flex flex-col gap-3 min-h-0 flex-grow overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable]" style={SCROLL_BAR} ref={scrollViewRef} key={selectedId}>
                  <CharacterTop game={game} playerId={selectedId} />
                  <CharacterGear game={game} playerId={selectedId} />
                  <CharacterNow game={game} playerId={selectedId} />
                  <div className="flex flex-col flex-grow shrink-0" ref={tabsRef}>
                    <div className="ui-tabs-stuck">
                      <Tabs tabs={SHEET_TABS} open={tab} onOpen={openTab} />
                    </div>
                    <div className="ui-inset flex-grow">
                      {tabShown()}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="town-scroll flex flex-col gap-3 min-h-0 flex-grow overflow-y-auto" style={SCROLL_BAR}>
                  {panel}
                </div>
              )}
            </>,
          )}
        </div>
      )}
      {title && phone && (
        <BottomSheet
          key={openId}
          fit={!selectedId}
          top={
            <div className="flex flex-col gap-3">
              <Title onClose={close}>{title}</Title>
              {guarded(
                openId,
                <>
                  {selectedId && <CharacterTrade game={game} playerId={selectedId} />}
                  {selectedId && <CharacterTop game={game} playerId={selectedId} compact />}
                  {selectedField && <FieldOwner field={selectedField} game={game} />}
                </>,
              )}
            </div>
          }
          onClose={close}
          scrollRef={scrollViewRef}
        >
          {guarded(openId, selectedId ? (
            <div className="flex flex-col gap-3">
              <CharacterGear game={game} playerId={selectedId} />
              <CharacterNow game={game} playerId={selectedId} compact />
              <div>
                <Tabs tabs={SHEET_TABS} open={tab} onOpen={setTab} />
                <div className="ui-inset min-h-[200px]">
                  {tabShown()}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {panel}
            </div>
          ))}
        </BottomSheet>
      )}
    </>
  );
}
