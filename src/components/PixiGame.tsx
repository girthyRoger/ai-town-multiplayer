import { Container, Graphics, useApp } from '@pixi/react';
import { useCallback, useMemo } from 'react';
import { Player, SelectElement } from './Player.tsx';
import { PixiStaticMap } from './PixiStaticMap.tsx';
import { BerryBushes } from './BerryBushes.tsx';
import { DraughtsHands, DraughtsTables, draughtsTableAt } from './DraughtsTable.tsx';
import { MarketHands, MarketTops } from './Market.tsx';
import { Containers } from './Containers.tsx';
import { Fires } from './Fires.tsx';
import { LeanTos, isUnderLeanTo } from './LeanTos.tsx';
import { Firelight } from './Firelight.tsx';
import { FishingSpots } from './FishingSpots.tsx';
import { MerchantAndHorse, useWalked } from './Merchant.tsx';
import { Placed } from './Placed.tsx';
import { Stacks } from './Stacks.tsx';
import { Tables, isAtTable } from './Tables.tsx';
import { Soil } from './Farming.tsx';
import PixiViewport from './PixiViewport.tsx';
import { DebugPath } from './DebugPath.tsx';
import { DebugPlaces, SHOW_PLACES } from './DebugPlaces.tsx';
import { SHOW_DEBUG_UI } from '../debug.ts';
import { gesture } from './gesture.ts';
import { ServerGame } from '../hooks/serverGame.ts';
import { Frost, Sky } from './Sky.tsx';
import { panelAt, stairsIn } from '../panels.ts';
import { isCold } from '../../convex/aiTown/cold.ts';
import { isLit } from '../../convex/aiTown/fires.ts';
import { PUBLIC_HOUSE_ID } from '../../convex/aiTown/publicHouse.ts';
import { Region, felledTrees } from '../ground.ts';
import { DOOR, type ThingDef } from '../../convex/aiTown/things.ts';
import { plotId } from '../../convex/aiTown/soil.ts';

// A tap that selected a character this recently is not also a tap on the house behind them.
const CHARACTER_TAP_MS = 100;
// The dark around a room when the map does not say (data/map/interiors.json `void`).
const VOID = '#1c0a18';

// Spectator-only view of the town: players are controlled from the CLI.
//
// The page shows one area at a time (town-4rn.4): the town, or the room inside one building
// (`viewing`, the area's id). Only that area's cells and characters are drawn and the view is
// bounded by it, so no zoom or pan leads from one to another, and one room never shows another.
// A tap on a building with a room opens it; in a room, a tap outside the room or on its doormat
// goes back to the town, and one on the stairs shows the other floor (town-1cf.1). Taps and clicks are the same event, so phones and desktops work alike.
export const PixiGame = (props: {
  game: ServerGame;
  historicalTime: number | undefined;
  width: number;
  height: number;
  setSelectedElement: SelectElement;
  viewing: string | undefined;
  setViewing: (areaId: string | undefined) => void;
}) => {
  // PIXI setup.
  const pixiApp = useApp();

  const map = props.game.worldMap;
  const { tileDim } = map;
  const room = props.viewing ? map.areas.find((a) => a.id === props.viewing) : undefined;
  const region: Region = room
    ? { x0: room.rect[0], y0: room.rect[1], x1: room.rect[2], y1: room.rect[3] }
    : { x0: 0, y0: 0, x1: map.townWidth - 1, y1: map.height - 1 };
  // How the town looks in a hard winter (src/winterLook.ts). A room looks as it always does.
  const winter = !room && isCold(props.game.world.winter);
  const worldWidth = (region.x1 - region.x0 + 1) * tileDim;
  const worldHeight = (region.y1 - region.y0 + 1) * tileDim;
  const players = [...props.game.world.players.values()].filter((p) => p.inside === room?.id);
  const { setViewing, setSelectedElement } = props;
  const { soil, things: states, placed, merchant } = props.game.world;
  const visiting = { merchant, players, width: map.townWidth, tileDim, shown: useWalked(merchant) };
  const playerShown = (p: (typeof players)[number]) => (
    <Player key={`player-${p.id}`} game={props.game} player={p} onClick={props.setSelectedElement} historicalTime={props.historicalTime} />
  );
  // The map is put together again as a tree is felled or has grown back (serverGame.ts).
  const felled = useMemo(() => felledTrees(map, states), [map]);
  const burns = (thing: ThingDef) => isLit(props.game.world.things, thing);
  const firelight = <Firelight things={map.things} burns={burns} area={room?.id} tileDim={tileDim} />;

  const onTap = useCallback(
    (at: { x: number; y: number }) => {
      if (performance.now() - gesture.characterTapAt < CHARACTER_TAP_MS) return;
      // The view's own px to the grid's cell.
      const x = Math.floor(at.x / tileDim) + region.x0;
      const y = Math.floor(at.y / tileDim) + region.y0;
      const onMap = { x: at.x + region.x0 * tileDim, y: at.y + region.y0 * tileDim };
      // The draughts table opens its board, close up (town-7lw.3).
      const table = draughtsTableAt(map.things, room?.id, onMap, tileDim);
      if (table) {
        setSelectedElement({ kind: 'draughts', id: table.id });
        return;
      }
      // A thing with a panel opens it (town-3fb.9), and soil that of its field (town-8lk.17).
      const thing = panelAt(map.things, states, room?.id, onMap, tileDim);
      if (thing) {
        setSelectedElement({ kind: 'thing', id: thing.id });
        // A player's building that has a room is shown from inside as well, as one of the map's is.
        if (map.areas.some((a) => a.id === thing.id)) setViewing(thing.id);
        return;
      }
      const stairs = stairsIn(map.things, room?.id).find((t) => t.cells.some(([cx, cy]) => cx === x && cy === y));
      if (stairs) {
        setViewing(stairs.leads);
        return;
      }
      if (!room && soil.has(plotId(x, y))) {
        setSelectedElement({ kind: 'field', plot: plotId(x, y) });
        return;
      }
      if (!room) {
        // In the town: a building with a room (its place has the area's id) opens it.
        const building = map.areas.find((a) =>
          map.places.find((p) => p.id === a.id)?.cells.some(([cx, cy]) => cx === x && cy === y),
        );
        // The public house has a card too, with its condition: what players built has one as a thing.
        if (building?.id === PUBLIC_HOUSE_ID) setSelectedElement({ kind: 'publicHouse' });
        if (building) setViewing(building.id);
        return;
      }
      // In a room: outside it (a cell with nothing drawn, the way out included, or beyond the
      // view) or on its doormat (where its door leads in) goes back to the town.
      const inView = x >= region.x0 && x <= region.x1 && y >= region.y0 && y <= region.y1;
      const drawn = inView && map.bgTiles.some((layer) => layer[x][y] !== -1);
      const doormat = map.things.some((t) => t.kind === DOOR && t.leads === room.id && t.to?.[0] === x && t.to?.[1] === y);
      if (!drawn || doormat) setViewing(undefined);
    },
    [map, soil, states, room, region.x0, region.y0, region.x1, region.y1, tileDim, setViewing, setSelectedElement],
  );

  const drawVoid = useCallback(
    (g: { clear(): void; beginFill(c: string): void; drawRect(x: number, y: number, w: number, h: number): void; endFill(): void }) => {
      g.clear();
      g.beginFill(room?.void ?? VOID);
      // Far beyond any screen: the room sits on the dark, whatever the window's shape.
      g.drawRect(-20000, -20000, 40000, 40000);
      g.endFill();
    },
    [room?.void],
  );

  return (
    // A new viewport for each area: the zoom and position of one never carry into another.
    <PixiViewport
      key={room?.id ?? 'town'}
      app={pixiApp}
      screenWidth={props.width}
      screenHeight={props.height}
      worldWidth={worldWidth}
      worldHeight={worldHeight}
      tileDim={tileDim}
      fit={room ? 'contain' : 'fill'}
      onTap={onTap}
    >
      {room && <Graphics draw={drawVoid} />}
      {/* Everything is placed by its position on the grid; the area's corner is the view's. */}
      <Container x={-region.x0 * tileDim} y={-region.y0 * tileDim}>
        <PixiStaticMap key={winter ? 'winter' : 'mild'} winter={winter} map={map} region={region} felled={felled}>
          <Placed map={map} placed={placed} states={states} area={room?.id} winter={winter} />
        </PixiStaticMap>
        {!room && <Soil soil={soil} tileDim={tileDim} winter={winter} />}
        {!room && <BerryBushes map={map} states={states} />}
        {/* A room is always bright: the light is on its floor and wall, behind what gives it. */}
        {room && firelight}
        <Containers
          things={map.things}
          states={states}
          area={room?.id}
          tileDim={tileDim}
        />
        {/* Under the ice nothing moves. */}
        {!winter && <FishingSpots map={map} area={room?.id} />}
        <Fires layer="under" things={map.things} burns={burns} area={room?.id} tileDim={tileDim} players={players} />
        <MarketHands things={map.things} states={states} area={room?.id} tileDim={tileDim} />
        <DraughtsTables part="chairs" things={map.things} area={room?.id} tileDim={tileDim} />
        <Stacks stacks={props.game.world.stacks} area={room?.id} tileDim={tileDim} />
        {!room && (SHOW_PLACES || SHOW_DEBUG_UI) && map.places.length > 0 && (
          <DebugPlaces places={map.places} tileDim={tileDim} />
        )}
        {SHOW_DEBUG_UI &&
          players.map((p) => <DebugPath key={`path-${p.id}`} player={p} tileDim={tileDim} />)}
        {!room && <MerchantAndHorse layer="under" {...visiting} />}
        {players.filter((p) => isUnderLeanTo(p, placed)).map(playerShown)}
        <LeanTos layer="under" things={map.things} placed={placed} players={players} area={room?.id} tileDim={tileDim} />
        {players.filter(isAtTable).map(playerShown)}
        <Tables things={map.things} states={states} area={room?.id} tileDim={tileDim} />
        {/* Who is carried is over whoever carries them. */}
        {players.filter((p) => !isAtTable(p) && !isUnderLeanTo(p, placed)).sort((a, b) => Number(!!a.liftedBy) - Number(!!b.liftedBy)).map(playerShown)}
        {!room && <MerchantAndHorse layer="over" {...visiting} />}
        <DraughtsTables part="tables" things={map.things} area={room?.id} tileDim={tileDim} />
        <DraughtsHands things={map.things} area={room?.id} tileDim={tileDim} />
        <LeanTos layer="over" things={map.things} placed={placed} players={players} area={room?.id} tileDim={tileDim} />
        <Fires layer="over" things={map.things} burns={burns} area={room?.id} tileDim={tileDim} players={players} />
        <MarketTops things={map.things} area={room?.id} tileDim={tileDim} players={players} />
      </Container>
      {winter && <Frost />}
      {/* The day's light, over the town and everyone in it (town-4rn.11). A room is lit. */}
      {!room && <Sky clock={props.game.world.clock} />}
      {/* In the town a fire lights what is round it, so its light is over the night, which would put it out. The town's corner is the view's. */}
      {!room && firelight}
    </PixiViewport>
  );
};
export default PixiGame;
