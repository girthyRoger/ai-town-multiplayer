// What is told of the board as a step is saved (town-7wv), since the engine never reads the notices: to those it came into view
// of, what is on it (boardNews.ts), and to the writer of a notice that it is about to come down (notices.ts).
import type { Doc, Id } from '../_generated/dataModel';
import type { DatabaseReader, DatabaseWriter } from '../_generated/server';
import { NOTICES_CONTRACT, PLANS_CONTRACT, POSTS_CONTRACT, knows } from '../contract';
import { boardNews, onBoard } from './boardNews';
import type { CounterAt } from './counterWords';
import { countersNow } from './countersNow';
import { RecordedEvent, makeEvent } from './eventLog';
import { plansUp } from './plans';
import { NOT_AGAIN, isUp, noticesUp, tellAtFor, titleOf } from './notices';

const seenBy = (db: DatabaseReader, worldId: Id<'worlds'>, character: string) =>
  db
    .query('boardSeen')
    .withIndex('character', (q) => q.eq('worldId', worldId).eq('character', character))
    .unique();

async function saveSeen(db: DatabaseWriter, was: Doc<'boardSeen'> | null, row: Pick<Doc<'boardSeen'>, 'worldId' | 'character' | 'read' | 'told'>) {
  if (was) await db.replace(was._id, row);
  else await db.insert('boardSeen', row);
}

const allOnBoard = async (db: DatabaseReader, world: Doc<'worlds'>, counters?: CounterAt[]) =>
  onBoard(await noticesUp(db, world._id, world.clock?.time ?? 0), counters ?? (await countersNow(db, world)), world.posts, await plansUp(db, world._id));

/** They read the board: nothing that is on it now is new to them. */
export async function noteBoardRead(db: DatabaseWriter, world: Doc<'worlds'>, character: string, counters: CounterAt[]) {
  const read = (await allOnBoard(db, world, counters)).map((o) => o.key);
  await saveSeen(db, await seenBy(db, world._id, character), { worldId: world._id, character, read, told: [] });
}

/** Adds what is on the board to the events that it came into view, for those whose CLI knows of notices. The world is saved by now. */
export async function tellOnBoard(db: DatabaseWriter, worldId: Id<'worlds'>, events: RecordedEvent[], characterOf: (playerId: string) => string | undefined) {
  let all: ReturnType<typeof onBoard> | undefined;
  for (const { data } of events) {
    if (data.kind !== 'seen' || !data.isBoard) continue;
    delete data.isBoard;
    const id = db.normalizeId('characters', characterOf(data.viewer) ?? '');
    const character = id && (await db.get(id));
    if (!character || !knows(character.contract, NOTICES_CONTRACT)) continue;
    all ??= await allOnBoard(db, (await db.get(worldId))!);
    const was = await seenBy(db, worldId, character._id);
    // An older CLI can't take a job here, or a step of a plan.
    const known = all.filter((o) => (o.of !== 'job' || knows(character.contract, POSTS_CONTRACT)) && (o.of !== 'plan' || knows(character.contract, PLANS_CONTRACT)));
    const news = boardNews(known, was ?? { read: [], told: [] }, character._id);
    if (!news) continue;
    data.board = news;
    if (!news.fresh.length) continue;
    // What is no longer up is forgotten: put up again, it is new.
    const still = (keys: string[]) => keys.filter((key) => all!.some((o) => o.key === key));
    await saveSeen(db, was, { worldId, character: character._id, read: still(was?.read ?? []), told: [...still(was?.told ?? []), ...news.fresh] });
  }
}

type Players = { players: Array<{ id: string; human?: string }>; clock?: { time: number } };

/** That their notice is about to come down, to each writer whose time it is, once: now, or as they come back. */
export async function noticesEnding(db: DatabaseWriter, worldId: Id<'worlds'>, before: Players, after: Players): Promise<RecordedEvent[]> {
  const now = after.clock?.time ?? 0;
  const events: RecordedEvent[] = [];
  const tell = async (notice: Doc<'notices'>, playerId: string) => {
    events.push(makeEvent({ kind: 'noticeEnding', playerId, title: titleOf(notice), gone: !isUp(notice, now) }, [playerId]));
    await db.patch(notice._id, { tellAt: NOT_AGAIN, waits: undefined });
  };
  // With those put up before `tellAt` was kept, which have none.
  const due = await db
    .query('notices')
    .withIndex('tellAt', (q) => q.eq('worldId', worldId).lte('tellAt', now))
    .collect();
  for (const notice of due) {
    const writer = after.players.find((p) => p.human === notice.character);
    if (tellAtFor(notice) > now) await db.patch(notice._id, { tellAt: tellAtFor(notice) });
    else if (writer) await tell(notice, writer.id);
    else await db.patch(notice._id, { tellAt: NOT_AGAIN, waits: true });
  }
  for (const { id, human } of after.players) {
    const character = human && !before.players.some((p) => p.human === human) && db.normalizeId('characters', human);
    if (!character) continue;
    const theirs = await db
      .query('notices')
      .withIndex('character', (q) => q.eq('worldId', worldId).eq('character', character))
      .collect();
    for (const notice of theirs) if (notice.waits) await tell(notice, id);
  }
  return events;
}
