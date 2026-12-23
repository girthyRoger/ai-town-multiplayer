import { useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { Id } from '../../convex/_generated/dataModel';
import closeImg from '../../assets/close.svg';
import { Messages, TradesOutside } from './Messages';
import { GameId } from '../../convex/aiTown/ids';
import { ServerGame } from '../hooks/serverGame';
import NeedMeter, { NEED_METERS } from './NeedMeter';
import { doingLine } from '../doing.ts';
import { artUrl } from '../art.ts';
import { feelingsView, lowers, moodWord } from '../../convex/aiTown/mood.ts';
import { feelingAboutThem } from '../feelings.ts';

// A character's sheet (town-f51): the top (portrait, name, needs, mood) and the body (their feelings,
// right under the word for their mood; what they are doing, their description, their conversations: the current one first, then the last one).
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
          src={artUrl(`${UI}/portrait-${look}.png`)}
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
  // One meter per need the character has (hunger; energy for players who rest, town-4rn.8).
  const needs = NEED_METERS.flatMap((need) => {
    const value = need.value(player);
    return value === undefined ? [] : [{ need, value }];
  });
  // Mood (town-eno.1), for players who have one: its word, as they are told it.
  const mood = player.mood && moodWord(player.mood);
  if (compact) {
    return (
      <div className="flex gap-4 items-start">
        {portrait}
        <div className="flex flex-col gap-3 min-w-0 flex-grow pt-1">
          <div className="flex items-start gap-2">
            <div className="flex-grow min-w-0">{name}</div>
            {close}
          </div>
          {needs.map(({ need, value }) => (
            <div key={need.id} className="flex items-center gap-2">
              <NeedMeter need={need} value={value} scale={3} />
              <span className="text-sm uppercase">{need.label}</span>
            </div>
          ))}
          {mood && (
            <div className="flex items-center gap-2 text-sm uppercase">
              <span>Mood</span>
              <span>{mood}</span>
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
      {needs.map(({ need, value }) => (
        <div key={need.id} className="flex justify-between items-center">
          <span className="text-lg uppercase">{need.label}</span>
          <NeedMeter need={need} value={value} scale={6} />
        </div>
      ))}
      {mood && (
        <div className="flex justify-between items-center text-lg uppercase">
          <span>Mood</span>
          <span>{mood}</span>
        </div>
      )}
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
  // A built-in character's own activity ("reading a book"), while it lasts; otherwise the town's list.
  const own = !playerConversation && player.activity && player.activity.until > Date.now();
  const doing = own
    ? player.activity!.description
    : doingLine(
        { conversations: [...game.world.conversations.values()].map((c) => c.serialize()), draughts: [...game.world.draughts.values()] },
        player,
        (id) => game.playerDescriptions.get(id as GameId<'players'>)?.name ?? 'someone',
        (id) => game.worldMap.areas.find((a) => a.id === id)?.name,
      );
  // What their mood is made of (town-eno.6), in the server's order, said about them. Here, not in the top, so
  // that a long list scrolls with the body and leaves the phone's peek its height.
  const feelings = player.mood ? feelingsView(player.mood) : [];
  return (
    <>
      {feelings.length > 0 && (
        <ul className="flex flex-col gap-1 mb-2 text-sm leading-tight" aria-label="Feelings">
          {feelings.map((feeling) => (
            <li key={feeling.id} className={lowers(feeling.id) ? 'text-brown-300' : 'text-brown-200'}>
              {feelingAboutThem(feeling)}
            </li>
          ))}
        </ul>
      )}
      {/* What they are doing (town-4rn.10): always one line. */}
      <div className="box flex-grow mt-2">
        <h2 className="bg-brown-700 text-base sm:text-lg text-center">{doing}</h2>
      </div>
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
      <TradesOutside worldId={worldId} playerId={playerId} spaced={current} />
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
