import { Fragment } from 'react';
import { useSteadyQuery } from '../hooks/useSteadyQuery.ts';
import { api } from '../../convex/_generated/api';
import { Id } from '../../convex/_generated/dataModel';
import { Messages, Trades, goneFrom } from './Messages';
import type { Player } from '../../convex/aiTown/player.ts';
import { GameId } from '../../convex/aiTown/ids';
import { ServerGame } from '../hooks/serverGame';
import NeedMeter, { NEED_METERS } from './NeedMeter';
import { Bar, Coins, Label, Pixels, Socket, Under } from './Panel.tsx';
import { doingLine } from '../doing.ts';
import { BELT } from '../../convex/aiTown/belt.ts';
import { feelingsView, moodWord, usedTo, usedToOfThem } from '../../convex/aiTown/mood.ts';
import { FUNCTIONS, bodyOf, conditionsTold, functionsOf } from '../../convex/aiTown/body.ts';
import { amountText } from '../../convex/aiTown/debtWords.ts';
import { FEELING_LABELS, feelingAboutThem, feelingMark } from '../feelings.ts';

// A character's sheet (town-f51; redesigned in town-3fb.11): what is seen at a glance (portrait, needs, what their body suffers from, coins,
// what is in their arms and on their belt, mood, what they are doing), under their name the trade they have, then three tabs: Talk (the conversation they are in, and the last one), Deals
// (what they owe and are owed, and their trades) and About (what their body can still do, and their description). Desktop shows it in a panel at
// the top right; a phone shows the top in the bottom sheet's peek and the rest when the sheet is dragged up.

export const SHEET_TABS = ['Talk', 'Deals', 'About'] as const;
export type SheetTab = (typeof SHEET_TABS)[number];

type SheetProps = { game: ServerGame; playerId: GameId<'players'> };

const nameIn = (game: ServerGame, id: string) => game.playerDescriptions.get(id as GameId<'players'>)?.name;

/** The word for their mood. */
function Mood({ mood }: { mood: NonNullable<Player['mood']> }) {
  const word = moodWord(mood);
  return (
    <span className="flex items-center gap-2 font-display text-2xl leading-none capitalize">
      <Pixels name={`mood-${word}`} w={10} h={9} />
      {word}
    </span>
  );
}

/** The trade they have, under their name (town-3fb.21); nothing while they have none. */
export function CharacterTrade({ game, playerId }: SheetProps) {
  const trade = game.world.players.get(playerId)?.practice?.trade;
  return trade ? <Under>{trade}</Under> : null;
}

/** What their body suffers from, the worst first, each with how bad it is; nothing for one without a body. */
function Conditions({ player }: { player: Player }) {
  const body = bodyOf(player);
  if (!body) return null;
  const told = conditionsTold(body);
  if (!told.length) return <span className="text-brown-200">Healthy</span>;
  return (
    <ul aria-label="Conditions" className="leading-tight">
      {told.map(({ name, stage }) => (
        <li key={name}>
          {name.charAt(0).toUpperCase() + name.slice(1)}, <span className="text-brown-200">{stage}</span>
        </li>
      ))}
    </ul>
  );
}

/** What their body can still do, each a bar that is full in someone healthy. */
function BodyFunctions({ player }: { player: Player }) {
  if (!bodyOf(player)) return null;
  const left = functionsOf(player);
  return (
    <div className="mb-4">
      <Label>Body</Label>
      <div className="grid grid-cols-[auto_1fr] gap-x-3 items-center">
        {FUNCTIONS.map((name) => (
          <Fragment key={name}>
            <span className="capitalize">{name}</span>
            <Bar part={left[name]} whole={100} />
          </Fragment>
        ))}
      </div>
    </div>
  );
}

/** `compact`: the phone's peek, which has the word for their mood too. */
export function CharacterTop({ game, playerId, compact }: SheetProps & { compact?: boolean }) {
  const player = game.world.players.get(playerId);
  if (!player) return null;
  const look = game.playerDescriptions.get(playerId)?.character;
  const meters = NEED_METERS.flatMap((need) => need.value(player) ?? []).length;
  return (
    <div className="flex gap-3 items-stretch">
      <div className="portrait-box shrink-0 flex items-end justify-center overflow-hidden w-[134px] min-h-[134px]">
        {look && <Pixels name={`portrait-${look}`} w={64} h={64} />}
      </div>
      <div className="ui-inset flex-grow min-w-0 flex flex-col justify-evenly items-start">
        {/* Energy for players who rest (town-4rn.8), hunger, and warmth in a hard winter: with three they are a size smaller, so that the top is no taller. */}
        {NEED_METERS.map((need) => {
          const value = need.value(player);
          return value === undefined ? null : <NeedMeter key={need.id} need={need} player={player} value={value} scale={compact || meters > 2 ? 3 : 4} />;
        })}
        {compact && player.mood && <Mood mood={player.mood} />}
        <Conditions player={player} />
        {/* Those they hold now; the board has them as they were written up. */}
        {player.human && <Coins count={player.coins ?? 0} />}
      </div>
    </div>
  );
}

/** What is in their arms, and the tools on their belt in the order they were hung there, in sockets (town-p59.10). */
export function CharacterGear({ game, playerId }: SheetProps) {
  const player = game.world.players.get(playerId);
  if (!player) return null;
  return (
    <div className="ui-inset shrink-0 flex gap-8">
      <div>
        <Label>Arms</Label>
        <Socket item={player.carrying} />
      </div>
      <div>
        <Label>Belt</Label>
        <div className="flex gap-2">
          {Array.from({ length: BELT }, (_, i) => (
            <Socket key={i} item={player.belt?.[i]} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** Their mood (on a phone it is in the peek), what life they are used to (town-eno.20), what the mood is made of (town-eno.6, in the server's order), and what they are doing (town-4rn.10). */
export function CharacterNow({ game, playerId, compact }: SheetProps & { compact?: boolean }) {
  const player = game.world.players.get(playerId);
  if (!player) return null;
  // A built-in character's own activity ("reading a book"), while it lasts; otherwise the town's list.
  const own = !game.world.playerConversation(player) && player.activity && player.activity.until > Date.now();
  const doing = own
    ? player.activity!.description
    : doingLine(
        { conversations: [...game.world.conversations.values()].map((c) => c.serialize()), draughts: [...game.world.draughts.values()] },
        player,
        (id) => nameIn(game, id) ?? 'someone',
        (id) => game.worldMap.areas.find((a) => a.id === id)?.name,
      );
  const feelings = player.mood ? feelingsView(player.mood) : [];
  return (
    <div className="ui-inset shrink-0">
      {!compact && player.mood && <Mood mood={player.mood} />}
      {player.mood && <p className={'text-brown-200' + (compact ? '' : ' mt-2')}>{usedToOfThem(usedTo(player.mood))}</p>}
      {feelings.length > 0 && (
        <ul className={'grid grid-cols-2 gap-x-2 gap-y-1' + (player.mood ? ' mt-2' : '')} aria-label="Feelings">
          {feelings.map((feeling) => {
            const { sign, times } = feelingMark(feeling.id);
            return (
              <li key={feeling.text} className="flex items-center gap-1 whitespace-nowrap" title={feelingAboutThem(feeling)}>
                <span className="flex w-[34px] shrink-0 justify-center" role="img" aria-label={sign === 'plus' ? 'lifts' : 'lowers'}>
                  {Array.from({ length: times }, (_, i) => (
                    <Pixels key={i} name={sign} w={11} h={sign === 'plus' ? 12 : 6} scale={1.5} />
                  ))}
                </span>
                {FEELING_LABELS[feeling.id]}
              </li>
            );
          })}
        </ul>
      )}
      <p className={'text-brown-200' + (player.mood ? ' mt-2 pt-2 border-t-2 border-[#4a2123]' : '')}>{doing}</p>
    </div>
  );
}

/** What is under the open tab. */
export function CharacterTab({ tab, ...props }: SheetProps & { tab: SheetTab; worldId: Id<'worlds'>; scrollViewRef: React.RefObject<HTMLDivElement>; newestLast?: boolean }) {
  if (tab === 'Talk') return <Talk {...props} />;
  if (tab === 'Deals') return <Deals {...props} />;
  const player = props.game.world.players.get(props.playerId);
  return (
    <>
      {player && <BodyFunctions player={player} />}
      <p>{props.game.playerDescriptions.get(props.playerId)?.description}</p>
    </>
  );
}

/** `newestLast`: the conversation before this one is above it, not under it. */
function Talk({ worldId, game, playerId, scrollViewRef, newestLast }: SheetProps & { worldId: Id<'worlds'>; scrollViewRef: React.RefObject<HTMLDivElement>; newestLast?: boolean }) {
  const player = game.world.players.get(playerId);
  const conversation = player && game.world.playerConversation(player);
  const previous = useSteadyQuery(api.world.previousConversation, { worldId, playerId });
  const talking = conversation?.participants.get(playerId)?.status.kind === 'participating' ? conversation : undefined;
  // One they have left stays until it is over for everyone, and is then the last they talked in (`previous`).
  const current = talking ?? [...game.world.conversations.values()].reverse().find((c) => goneFrom(c).includes(playerId));
  // Of one they are in, those in it, and who has just left it, whom they may still answer; of one they have left, everyone who was.
  const others = current && [...current.participants.keys(), ...(talking ? (talking.leaving ? [talking.leaving.leaver] : []) : goneFrom(current))];
  const withWhom = (ids: Iterable<string>) => {
    const names = [...ids].filter((id) => id !== playerId).flatMap((id) => nameIn(game, id) ?? []);
    return names.length ? ` with ${names.join(' and ')}` : '';
  };
  if (!current && previous === null) return <p className="text-brown-200" data-none>No conversations yet.</p>;
  const parts = [
    current && (
      <div key="current">
        <Label>
          {talking ? 'Talking' : 'Last talked'}
          {withWhom(others!)}
        </Label>
        <Messages worldId={worldId} conversation={{ kind: 'active', doc: current }} scrollViewRef={scrollViewRef} />
      </div>
    ),
    previous && (
      <div key="previous">
        <Label>
          {!current ? 'Last talked' : newestLast ? 'Earlier' : 'Before that'}
          {withWhom(previous.participants)}
        </Label>
        <Messages worldId={worldId} conversation={{ kind: 'archived', doc: previous }} scrollViewRef={scrollViewRef} />
      </div>
    ),
  ];
  return <div className="flex flex-col gap-4">{newestLast ? parts.reverse() : parts}</div>;
}

function Deals({ worldId, playerId }: SheetProps & { worldId: Id<'worlds'> }) {
  const market = useSteadyQuery(api.world.market, { worldId });
  const trades = useSteadyQuery(api.messages.listTrades, { worldId, of: { playerId, all: true } });
  if (!market || !trades) return null;
  const sides = [
    { label: 'Owes', debts: market.debts.filter((d) => d.owes.playerId === playerId), side: 'owed' as const },
    { label: 'Is owed', debts: market.debts.filter((d) => d.owed.playerId === playerId), side: 'owes' as const },
  ].filter(({ debts }) => debts.length > 0);
  if (!sides.length && !trades.length) return <p className="text-brown-200">No deals yet.</p>;
  const when = { outstanding: (by?: number) => (by === undefined ? '' : ` by day ${by}`), overdue: (by?: number) => `, due day ${by}, overdue`, unpaid: () => ", unpaid at the chapter's end", paid: () => '', paidLate: () => '', letGo: () => '' };
  return (
    <div className="flex flex-col gap-4">
      {sides.map(({ label, debts, side }) => (
        <div key={label}>
          <Label>{label}</Label>
          {debts.map((d) => (
            <p key={d.number} className={d.state === 'outstanding' ? undefined : 'ui-late'}>
              {d[side].name}: {amountText(d.what, d.left)}
              {when[d.state](d.by)}
            </p>
          ))}
        </div>
      ))}
      {trades.length > 0 && (
        <div>
          <Label>Trades</Label>
          <Trades trades={trades} />
        </div>
      )}
    </div>
  );
}
