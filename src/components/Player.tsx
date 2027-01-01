import { Character } from './Character.tsx';
import { orientationDegrees } from '../../convex/util/geometry.ts';
import { characters } from '../../data/characters.ts';
import { toast } from 'react-toastify';
import { Player as ServerPlayer } from '../../convex/aiTown/player.ts';
import { GameId } from '../../convex/aiTown/ids.ts';
import { Id } from '../../convex/_generated/dataModel';
import { Location, locationFields, playerLocation } from '../../convex/aiTown/location.ts';
import { useHistoricalValue } from '../hooks/useHistoricalValue.ts';
import { PlayerDescription } from '../../convex/aiTown/playerDescription.ts';
import { WorldMap } from '../../convex/aiTown/worldMap.ts';
import { ServerGame } from '../hooks/serverGame.ts';
import { hungerState } from '../../convex/aiTown/hunger.ts';
import { workOf } from '../../convex/aiTown/crafting.ts';
import { LEAN_TO } from '../../convex/aiTown/builds.ts';
import { isShelter } from '../../convex/aiTown/shelter.ts';
import { chairAt } from '../../convex/aiTown/seating.ts';
import { Rectangle } from 'pixi.js';
import { useRef } from 'react';
import { gesture } from './gesture.ts';
import { STRAW_IN_LEAN_TO } from '../pictures.ts';

/** What the page has a panel open for: a character, a thing by its id, or the field that a cell of soil is in (ThingPanels.tsx). */
export type Selected = { kind: 'player'; id: GameId<'players'> } | { kind: 'thing'; id: string } | { kind: 'field'; plot: string } | { kind: 'publicHouse' } | { kind: 'draughts'; id: string };
export type SelectElement = (element?: Selected) => void;

// Where someone is placed, px from the first cell of the straw they sleep on, so that the lying body is across the middle of it.
const ON_STRAW = { x: 10, y: 3 };
// In a lean-to a tap on someone is one on the straw, what shows of it (town-8xx): their whole frame would cover most of the roof, and a tap
// on that opens the lean-to's panel.
const IN_LEAN_TO = new Rectangle(STRAW_IN_LEAN_TO.x - ON_STRAW.x, STRAW_IN_LEAN_TO.y - ON_STRAW.y, STRAW_IN_LEAN_TO.w, STRAW_IN_LEAN_TO.h);

const logged = new Set<string>();

// How long the speech bubble stays up after a player sends a message.
const SPEECH_BUBBLE_MS = 4000;

// When `value` last changed (page time): which of two things appeared last.
function useSince(value: string | undefined) {
  const ref = useRef<{ value?: string; since: number }>({ since: 0 });
  if (ref.current.value !== value) {
    ref.current = { value, since: performance.now() };
  }
  return ref.current.since;
}

export const Player = ({
  game,
  player,
  onClick,
  historicalTime,
}: {
  game: ServerGame;
  player: ServerPlayer;

  onClick: SelectElement;
  historicalTime?: number;
}) => {
  const playerCharacter = game.playerDescriptions.get(player.id)?.character;
  const character = characters.find((c) => c.name === playerCharacter);

  // Hunger (town-3xm.1): the cloud from hungry (cream) and starving (red); none while fainted, when
  // the character lies down, so it pops in afresh when they wake. A speech or thought bubble and
  // the cloud never show together: the one that appeared last shows, and the cloud comes back when
  // a bubble ends.
  const hunger = player.hunger && hungerState(player.hunger);
  const cloud = hunger === 'hungry' || hunger === 'starving' ? hunger : undefined;
  const cloudSince = useSince(cloud);
  const bubbleSince = useRef<{ kind?: string; since: number }>({ since: 0 });

  // Who is carried is drawn over whoever carries them, all along their way (convex/aiTown/lifting.ts).
  const carrier = player.liftedBy === undefined ? undefined : game.world.players.get(player.liftedBy as GameId<'players'>);
  const goer = carrier ?? player;
  const locationBuffer = game.world.historicalLocations?.get(goer.id);
  const historicalLocation = useHistoricalValue<Location>(
    locationFields,
    historicalTime,
    playerLocation(goer),
    locationBuffer,
  );
  // Someone who has just come in, whose looks the server has not sent yet: they are drawn as soon as it has.
  if (!playerCharacter) return null;
  if (!character) {
    if (!logged.has(playerCharacter)) {
      logged.add(playerCharacter);
      toast.error(`Unknown character ${playerCharacter}`);
    }
    return null;
  }

  if (!historicalLocation) {
    return null;
  }

  // The speech bubble shows while an agent composes a message (isTyping) and for a few seconds after
  // anyone, human or agent, sends one: the CLI's `say` stores the message at once, with no typing
  // phase. Both come with the world state the client already has (each conversation's isTyping and
  // lastMessage), so this needs no query of its own.
  const now = historicalTime ?? Date.now();
  const isSpeaking = [...game.world.conversations.values()].some(
    (c) =>
      c.isTyping?.playerId === player.id ||
      (c.lastMessage?.author === player.id && now >= c.lastMessage.timestamp && now < c.lastMessage.timestamp + SPEECH_BUBBLE_MS),
  );
  const isThinking =
    !isSpeaking &&
    !![...game.world.agents.values()].find(
      (a) => a.playerId === player.id && !!a.inProgressOperation,
    );
  const bubble = isSpeaking ? 'speech' : isThinking ? 'thought' : undefined;
  if (bubbleSince.current.kind !== bubble) {
    bubbleSince.current = { kind: bubble, since: performance.now() };
  }
  // Someone eating, at a berry bush or a food, has no hunger cloud. That they eat is told on their sheet.
  const eating = !!player.eating;
  // Asleep (town-4rn.3): no cloud and no bubble; z's above the head (Character).
  // They lie down, sit and work once their walk there has been played: `player` is as they are at the end of the step being played.
  const { x, y } = player.position;
  const arrived = historicalLocation.speed === 0 && Math.hypot(historicalLocation.x - x, historicalLocation.y - y) < 0.5;
  const sleep = arrived ? player.sleep : undefined;
  // Laid in a bed after they collapsed (convex/aiTown/lifting.ts): they lie in it as a sleeper does, with no z's.
  const laidIn = player.collapsed?.bed;
  const liesIn = sleep?.thingId ?? laidIn?.thingId;
  const seat = arrived ? player.seat : undefined;
  const asleep = !!sleep;
  const showCloud = !asleep && !player.collapsed && !eating && !!cloud && (!bubble || cloudSince > bubbleSince.current.since);
  const tileDim = game.worldMap.tileDim;
  // Asleep in a bed (town-4rn.4): the pack's sleep pose, placed from the bed's top cell (its
  // pillow end), whatever cell of the bed the server keeps the sleeper on.
  const bed = liesIn ? game.worldMap.things.find((t) => t.id === liesIn) : undefined;
  // On straw, in a lean-to or none (town-4rn.19): lying across it, over both of its cells.
  const straw = bed && isShelter(bed.kind) ? bed.cells[0] : undefined;
  const bedAt = bed
    ? { x: Math.min(...bed.cells.map(([x]) => x)), y: Math.min(...bed.cells.map(([, y]) => y)) }
    : undefined;
  // On a chair (town-7lw.1): placed and turned by the chair itself.
  const table = seat && game.worldMap.things.find((t) => t.id === seat.thingId);
  const chair = table && chairAt(table, seat.chair);
  const at = bedAt ?? chair?.position ?? historicalLocation;
  // Work is shown turned the way they stand at the end of the step, or the first moments of it (a line thrown out, town-8lk.1)
  // would face the wrong way.
  const working = arrived ? workOf(player) : undefined;
  // Someone carried lies across the arms: seen from the front, their head alone would show.
  const facing = straw || carrier ? { dx: 1, dy: 0 } : chair?.facing ?? (working ? player.facing : { dx: historicalLocation.dx, dy: historicalLocation.dy });
  return (
    <>
      <Character
        x={straw ? straw[0] * tileDim + ON_STRAW.x : at.x * tileDim + tileDim / 2}
        y={straw ? straw[1] * tileDim + ON_STRAW.y : at.y * tileDim + tileDim / 2}
        orientation={orientationDegrees(facing)}
        isMoving={!chair && historicalLocation.speed > 0}
        seated={!!chair}
        isThinking={isThinking && !showCloud && !asleep}
        isSpeaking={isSpeaking && !showCloud && !asleep}
        hunger={showCloud ? cloud : undefined}
        lies={hunger === 'fainted' || (!!player.collapsed && !(bed && !straw))}
        carried={!!carrier}
        lifting={player.lifting !== undefined}
        asleep={bed && !straw ? 'bed' : asleep ? 'ground' : undefined}
        hidesZs={bed?.kind === LEAN_TO || !!laidIn}
        tapOn={bed?.kind === LEAN_TO ? IN_LEAN_TO : undefined}
        carrying={player.carrying}
        working={working}
        emoji={
          player.activity && player.activity.until > (historicalTime ?? Date.now())
            ? player.activity?.emoji
            : undefined
        }
        textureUrl={character.textureUrl}
        spritesheetData={character.spritesheetData}
        speed={character.speed}
        onClick={() => {
          // A tap, not the end of a pan or pinch that began on this character (town-f51).
          if (gesture.moved) return;
          gesture.characterTapAt = performance.now();
          onClick({ kind: 'player', id: player.id });
        }}
      />
    </>
  );
};
