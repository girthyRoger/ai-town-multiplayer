import { useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { Id } from '../../convex/_generated/dataModel';
import closeImg from '../../assets/close.svg';
import { Messages } from './Messages';
import { GameId } from '../../convex/aiTown/ids';
import { ServerGame } from '../hooks/serverGame';
import HungerMeter from './HungerMeter';

// A character's sheet (town-f51): the top (portrait, name, hunger) and the body (what they are
// doing, their description, their conversations: the current one first, then the last one).
// Desktop shows both in the panel at the top right; a phone shows the top in the bottom sheet's
// peek and the body when the sheet is dragged up.

const UI = '/ai-town/assets/tiny/ui';

export function CharacterTop({
  game,
  playerId,
  onClose,
  compact,
}: {
  game: ServerGame;
  playerId: GameId<'players'>;
  onClose: () => void;
  // The phone's peek: a smaller portrait beside the name and meter.
  compact?: boolean;
}) {
  const player = game.world.players.get(playerId);
  const description = game.playerDescriptions.get(playerId);
  if (!player) return null;
  const look = description?.character;
  const portrait = (
    <div
      className={
        'portrait-box shrink-0 flex items-end justify-center overflow-hidden ' +
        (compact ? 'w-[104px] h-[104px]' : 'w-full h-[208px]')
      }
    >
      {look && (
        <img
          src={`${UI}/portrait-${look}.png`}
          alt=""
          style={{ imageRendering: 'pixelated', width: compact ? 96 : 192, height: compact ? 96 : 192 }}
        />
      )}
    </div>
  );
  const name = (
    <h2
      className={
        'font-display tracking-wider shadow-solid truncate ' +
        (compact ? 'text-3xl' : 'box bg-brown-700 p-2 text-4xl text-center flex-grow')
      }
    >
      {description?.name}
    </h2>
  );
  const close = (
    <button
      className="button text-white shadow-solid text-2xl cursor-pointer pointer-events-auto shrink-0"
      onClick={onClose}
      aria-label="Close"
    >
      <span className="block h-full bg-clay-700">
        <img className="w-5 h-5" src={closeImg} alt="" />
      </span>
    </button>
  );
  const hunger = player.hunger && (
    <div className="flex items-center gap-4">
      {!compact && <span className="text-lg">HUNGER</span>}
      <HungerMeter value={player.hunger.value} scale={compact ? 3 : 6} />
    </div>
  );
  if (compact) {
    return (
      <div className="flex gap-4 items-start">
        {portrait}
        <div className="flex flex-col gap-3 min-w-0 flex-grow pt-1">
          <div className="flex items-start gap-2">
            <div className="flex-grow min-w-0">{name}</div>
            {close}
          </div>
          {hunger && (
            <div className="flex flex-col gap-1">
              <span className="text-sm">HUNGER</span>
              {hunger}
            </div>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-4 items-stretch">
        {name}
        {close}
      </div>
      {portrait}
      {hunger && <div className="flex justify-between items-center">{hunger}</div>}
    </div>
  );
}

export function CharacterBody({
  worldId,
  game,
  playerId,
  scrollViewRef,
}: {
  worldId: Id<'worlds'>;
  game: ServerGame;
  playerId: GameId<'players'>;
  scrollViewRef: React.RefObject<HTMLDivElement>;
}) {
  const player = game.world.players.get(playerId);
  const playerConversation = player && game.world.playerConversation(player);
  const previousConversation = useQuery(api.world.previousConversation, { worldId, playerId });
  const playerDescription = game.playerDescriptions.get(playerId);
  if (!player) return null;
  const playerStatus = playerConversation && playerConversation.participants.get(playerId)?.status;
  const current = playerConversation && playerStatus?.kind === 'participating';
  return (
    <>
      {!playerConversation && player.activity && player.activity.until > Date.now() && (
        <div className="box flex-grow mt-2">
          <h2 className="bg-brown-700 text-base sm:text-lg text-center">
            {player.activity.description}
          </h2>
        </div>
      )}
      <div className="desc my-6">
        <p className="leading-tight -m-4 bg-brown-700 text-base sm:text-sm">
          {playerDescription?.description}
        </p>
      </div>
      {current && (
        <Messages
          worldId={worldId}
          conversation={{ kind: 'active', doc: playerConversation }}
          scrollViewRef={scrollViewRef}
        />
      )}
      {previousConversation && (
        <>
          <div className={'box flex-grow' + (current ? ' mt-6' : '')}>
            <h2 className="bg-brown-700 text-lg text-center">Previous conversation</h2>
          </div>
          <Messages
            worldId={worldId}
            conversation={{ kind: 'archived', doc: previousConversation }}
            scrollViewRef={scrollViewRef}
          />
        </>
      )}
    </>
  );
}
