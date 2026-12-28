// For tests only (not deployed, as its name has more than one dot): Bram and Rosa on open grass with a board, out of its view until
// they are put near it, and what each is told of it as the step is saved (town-7wv).
import { DAY_MS } from './aiTown/clock';
import { readEvents } from './aiTown/eventLog';
import { NEWEST, NOW, homesTown } from './aiTown/homesTown.forTests';
import { notice, read } from './town';

/** An hour of a town day of 24. */
export const HOUR = DAY_MS / 24;
const [FAR, NEAR, BESIDE] = [{ x: 1, y: 12 }, { x: 10, y: 5 }, { x: 17, y: 2 }];

export async function boardTown() {
  const t = await homesTown({ bram: { outside: true, at: FAR }, rosa: { outside: true, at: FAR }, things: [{ id: 'board:1', kind: 'board', cells: [[18, 1]] }] });
  const { db, rows, characters } = t;
  type Name = 'Bram' | 'Rosa';
  const idOf = (name: string) => ({ Bram: 'p:1', Rosa: 'p:2' })[name]!;
  const onContract = (name: Name, contract: string) => db.patch(characters[name], { contract });
  for (const name of ['Bram', 'Rosa'] as const) await onContract(name, NEWEST);
  const eventsOf = (kind: string) => rows('gameEvents').filter((e) => e.kind === kind);
  /** The step in which someone comes from out of sight of the board to where they see it. */
  const passed = async (name: Name) => {
    await t.change(name, { position: FAR });
    const before = eventsOf('seen').length;
    await t.engine(0, (game) => void (game.world.players.get(idOf(name) as any)!.position = { ...NEAR }));
    const [event] = eventsOf('seen').slice(before).filter((e) => e.data.thingId === 'board:1');
    return { data: event.data, base: rows('playerEvents').find((r) => r.event === event._id)!.score.base as number };
  };
  const { worldId } = t;
  const all = (name: Name) => readEvents(db as any, worldId, characters[name], 0, 100, { bandsOnly: true, contract: NEWEST });
  let endings = 0;
  const atBoard = async (name: Name, act: () => Promise<any>): Promise<any> => {
    await t.change(name, { position: BESIDE });
    const done = await act();
    await t.change(name, { position: FAR });
    return done;
  };
  return {
    ...t, onContract, passed,
    pass: async (name: Name) => {
      const { base } = await passed(name);
      const { events } = await all(name);
      return { base, told: events.filter((e: any) => e.kind === 'seen' && e.thingId === 'board:1').pop() as any };
    },
    put: (name: Name, title: string, text?: string) => atBoard(name, () => t.as(name, notice, { title, ...(text ? { text } : {}) })),
    renew: (name: Name) => atBoard(name, () => t.as(name, notice, { renew: true })),
    readBoard: (name: Name) => atBoard(name, () => t.as(name, read)),
    /** What someone has for sale at a counter of theirs. */
    shelve: async (name: Name, goods: Record<string, number>, price = 2) => {
      const id = `counter:12,14|${characters[name]}`;
      for (const row of rows('counters')) await db.delete(row._id);
      const map = rows('maps')[0];
      if (!map.things.some((thing: any) => thing.kind === 'counter')) await db.patch(map._id, { things: [...map.things, { id: 'counter:12,14', kind: 'counter', cells: [[12, 14]] }] });
      await db.insert('counters', { worldId, id, counter: 'counter:12,14', who: { character: characters[name], name }, wares: Object.entries(goods).map(([kind, count]) => ({ kind, price, items: [{ kind, count }] })), orders: [], waiting: [], asOf: 0 });
    },
    /** Game time goes by, and a step is saved. */
    later: async (ms: number) => {
      await db.patch(worldId, { clock: { time: (await db.get(worldId)).clock.time + ms } });
      await t.engine();
    },
    /** Who was told since last asked that their notice comes down. */
    ending: async () => {
      const events = eventsOf('noticeEnding').slice(endings);
      endings += events.length;
      const told = (['Bram', 'Rosa'] as const).map(async (name) => {
        const mine = events.filter((e) => e.data.playerId === idOf(name)).length;
        return mine ? (await all(name)).events.filter((e: any) => e.kind === 'noticeEnding').slice(-mine).map((e: any) => ({ player: name, text: e.text })) : [];
      });
      return (await Promise.all(told)).flat();
    },
    up: async () => (await atBoard('Rosa', () => t.as('Rosa', read))).sections.find((s: any) => s.kind === 'notices').notices.map((n: any) => n.title),
    /** Someone leaves; what it returns brings them back. */
    leave: async (name: Name) => {
      const { players } = await db.get(worldId);
      const theirs = players.find((p: any) => p.human === characters[name]);
      await db.patch(worldId, { players: players.filter((p: any) => p !== theirs) });
      return () => t.engine(0, (game) => void game.world.players.set(theirs.id, Object.assign(Object.create(Object.getPrototypeOf([...game.world.players.values()][0])), [...game.world.players.values()][0], theirs, { lastInput: NOW })));
    },
  };
}
