import { Doc, Id } from '../../convex/_generated/dataModel';
import { useSteadyQuery } from '../hooks/useSteadyQuery.ts';
import { api } from '../../convex/_generated/api';
import { Conversation } from '../../convex/aiTown/conversation';
import { GameId } from '../../convex/aiTown/ids';
import { COINS, type Side } from '../../convex/aiTown/trades';
import { ReactNode, useEffect, useRef } from 'react';
import { Coins, Slot } from './Panel.tsx';

/** Who was in a conversation that goes on without them. */
export const goneFrom = ({ participants, formerMembers, leaving }: Conversation) =>
  [...new Set([...formerMembers, ...(leaving ? [leaving.leaver] : [])])].filter((id) => !participants.has(id));

export function Messages({
  worldId,
  conversation,
  scrollViewRef,
}: {
  worldId: Id<'worlds'>;
  conversation:
    | { kind: 'active'; doc: Conversation }
    | { kind: 'archived'; doc: Doc<'archivedConversations'> };
  scrollViewRef: React.RefObject<HTMLDivElement>;
}) {
  const descriptions = useSteadyQuery(api.world.gameDescriptions, { worldId });
  const messages = useSteadyQuery(api.messages.listMessages, {
    worldId,
    conversationId: conversation.doc.id,
  });
  // Offers to trade made in it, each in its place (town-3fb.5).
  const trades = useSteadyQuery(api.messages.listTrades, { worldId, of: { conversationId: conversation.doc.id } });
  let currentlyTyping = conversation.kind === 'active' ? conversation.doc.isTyping : undefined;
  if (messages !== undefined && currentlyTyping) {
    if (messages.find((m) => m.messageUuid === currentlyTyping!.messageUuid)) {
      currentlyTyping = undefined;
    }
  }
  const currentlyTypingName =
    currentlyTyping &&
    descriptions?.playerDescriptions.find((p) => p.playerId === currentlyTyping?.playerId)?.name;

  const scrollView = scrollViewRef.current;
  const isScrolledToBottom = useRef(false);
  useEffect(() => {
    if (!scrollView) return undefined;

    const onScroll = () => {
      isScrolledToBottom.current = !!(
        scrollView && scrollView.scrollHeight - scrollView.scrollTop - 50 <= scrollView.clientHeight
      );
    };
    scrollView.addEventListener('scroll', onScroll);
    return () => scrollView.removeEventListener('scroll', onScroll);
  }, [scrollView]);
  useEffect(() => {
    if (isScrolledToBottom.current) {
      scrollViewRef.current?.scrollTo({
        top: scrollViewRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
  }, [messages, trades, currentlyTyping]);

  if (messages === undefined || trades === undefined) {
    return null;
  }
  if (messages.length === 0 && trades.length === 0) {
    return null;
  }
  const messageNodes: { time: number; node: React.ReactNode }[] = messages.map((m) => {
    const node = (
      <Said key={`text-${m._id}`} said name={m.authorName} at={m._creationTime}>
        {m.text}
      </Said>
    );
    return { node, time: m._creationTime };
  });
  const tradeNodes: typeof messageNodes = trades.map((t) => ({ node: <Aside key={`trade-${t.id}`}>{t.text}</Aside>, time: t.at }));
  const lastMessageTs = [...messageNodes, ...tradeNodes].map((n) => n.time).reduce((a, b) => Math.max(a, b), 0);

  const membershipNodes: typeof messageNodes = [];
  if (conversation.kind === 'active') {
    for (const [playerId, m] of conversation.doc.participants) {
      const playerName = descriptions?.playerDescriptions.find(
        (p) => p.playerId === playerId,
      )?.name;
      let started;
      if (m.status.kind === 'participating') {
        started = m.status.started;
      }
      if (started) {
        membershipNodes.push({
          node: (
            <Aside key={`joined-${playerId}`}>{playerName} joined the conversation.</Aside>
          ),
          time: started,
        });
      }
    }
    for (const playerId of goneFrom(conversation.doc)) {
      const playerName = descriptions?.playerDescriptions.find((p) => p.playerId === playerId)?.name;
      const { created, leaving } = conversation.doc;
      membershipNodes.push({ node: <Aside key={`joined-${playerId}`}>{playerName} joined the conversation.</Aside>, time: created });
      // When someone left is kept only of the last to leave: for the others it is after the last they said.
      const said = messages.filter((m) => m.author === playerId).map((m) => m._creationTime);
      const left = Math.max(created, leaving?.leaver === playerId ? leaving.since : 0, ...said);
      membershipNodes.push({ node: <Aside key={`left-${playerId}`}>{playerName} left the conversation.</Aside>, time: left });
    }
  } else {
    for (const playerId of conversation.doc.participants) {
      const playerName = descriptions?.playerDescriptions.find(
        (p) => p.playerId === playerId,
      )?.name;
      const started = conversation.doc.created;
      membershipNodes.push({
        node: (
          <Aside key={`joined-${playerId}`}>{playerName} joined the conversation.</Aside>
        ),
        time: started,
      });
      const ended = conversation.doc.ended;
      membershipNodes.push({
        node: (
          <Aside key={`left-${playerId}`}>{playerName} left the conversation.</Aside>
        ),
        // Always sort all "left" messages after the last message.
        // TODO: We can remove this once we want to support more than two participants per conversation.
        time: Math.max(lastMessageTs + 1, ended),
      });
    }
  }
  const nodes = [...messageNodes, ...tradeNodes, ...membershipNodes];
  nodes.sort((a, b) => a.time - b.time);
  return (
    <div>
      {nodes.map((n) => n.node)}
      {currentlyTyping && (
        <Said key="typing" name={currentlyTypingName} at={currentlyTyping.since}>
          <i>typing...</i>
        </Said>
      )}
    </div>
  );
}

/** The time alone today, with the day otherwise. */
function timeText(at: number): string {
  const time = new Date(at);
  const today = time.toDateString() === new Date().toDateString();
  return time.toLocaleString([], { ...(today ? {} : { day: 'numeric', month: 'short' }), hour: '2-digit', minute: '2-digit' });
}

/** What someone said, and when. */
function Said({ name, at, said, children }: { name?: string; at: number; said?: boolean; children: ReactNode }) {
  return (
    // `data-said`: a message, and not that they type one, for who counts them (NewestLast.tsx).
    <div className="mb-3" data-said={said}>
      <div className="flex justify-between gap-4 text-sm text-brown-200">
        <span className="uppercase truncate">{name}</span>
        <time className="shrink-0" dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>
          {timeText(at)}
        </time>
      </div>
      <p className="ui-speech mt-1 break-words">{children}</p>
    </div>
  );
}

/** What happened in a conversation besides what was said: comings, goings, offers to trade and how they ended. */
const Aside = ({ children }: { children: ReactNode }) => <p className="mb-3 text-center text-sm leading-tight text-brown-300">{children}</p>;

/** What one of the two gives in a trade; by when is in its text. */
const TradeSide = ({ side }: { side: Side }) => (
  <>
    {side.length === 0 && 'nothing'}
    {side.map(({ what, count, freshness }, i) => (what === COINS ? <Coins key={i} count={count} /> : <Slot key={i} kind={what} count={count} stale={freshness === 'stale'} />))}
  </>
);

/** A character's offers to trade and how they ended, the latest first. */
export function Trades({ trades }: { trades: Array<{ id: string; text: string; give: Side; want: Side; job?: object }> }) {
  return (
    <ul className="flex flex-col gap-2">
      {[...trades].reverse().map((t) => (
        <li key={t.id}>
          {/* Of a job, its words say it all. */}
          {!t.job && (
            <div className="flex flex-wrap gap-2 items-center">
              <TradeSide side={t.give} />
              <span className="text-brown-200">for</span>
              <TradeSide side={t.want} />
            </div>
          )}
          {t.text}
        </li>
      ))}
    </ul>
  );
}
