// Draughts (town-7lw.2): the rules, and a game through its inputs, as `town draughts` sends them.
import { Game } from './game';
import { SerializedPlayer } from './player';
import { oldTown } from './oldTown.forTests';
import { START, Side, legalMoves, moveName, otherSide, playMove } from './draughtsRules';
import { draughtsText, draughtsNewsText, draughtsView, playingText, resultText } from './draughts';
import { DAY_MS } from './clock';
import { feelingText, feelingsView, moodValue } from './mood';
import { DRAUGHTS_TABLE } from './seating';

const map = oldTown();
const table = map.things!.find((t) => t.kind === DRAUGHTS_TABLE)!;
const [left] = table.cells.map(([x, y]) => ({ x, y }));

/** A board with only these pieces: { 14: 'r', 18: 'b' }. */
const board = (pieces: Record<number, string>) => Array.from({ length: 32 }, (_, i) => pieces[i + 1] ?? '.').join('');
const names = (b: string, side: Side) => legalMoves(b, side).map(moveName).sort();

describe('the rules', () => {
  test('every line of play from the start, as deep as six moves, is the published number', () => {
    const count = (b: string, side: Side, depth: number): number =>
      depth === 0 ? 1 : legalMoves(b, side).reduce((n, m) => n + count(playMove(b, m).board, otherSide(side), depth - 1), 0);
    expect([1, 2, 3, 4, 5, 6].map((depth) => count(START, 'red', depth))).toEqual([7, 49, 302, 1469, 7361, 36768]);
  });

  test('a capture must be taken, to its end; men take forward only, and crowning ends the move', () => {
    // 9 takes 14 and 23 in one move; the man on 1 may not make a plain move meanwhile.
    expect(names(board({ 1: 'r', 9: 'r', 14: 'b', 23: 'b' }), 'red')).toEqual(['9x18x27']);
    // Behind it: only a king takes backwards.
    expect(names(board({ 18: 'r', 14: 'b' }), 'red')).toEqual(['18-22', '18-23']);
    expect(names(board({ 18: 'R', 14: 'b' }), 'red')).toEqual(['18x9']);
    // Reaching the far row by a capture: a king, and it stops though another capture is there.
    const [take] = legalMoves(board({ 22: 'r', 26: 'b', 27: 'b' }), 'red');
    expect(moveName(take)).toBe('22x31');
    expect(playMove(board({ 22: 'r', 26: 'b', 27: 'b' }), take)).toEqual({ board: board({ 31: 'R', 27: 'b' }), crowned: true, quiet: false });
  });
});

function town() {
  const player = (n: number, extra: Partial<SerializedPlayer> = {}): SerializedPlayer => ({
    id: `p:${n}`, human: `key-${n}`, lastInput: 0, position: { x: left.x + n - 1, y: left.y - 1 }, facing: { dx: 0, dy: 1 }, speed: 0,
    inside: 'east-house', hunger: { value: 100 }, social: { value: 100 }, energy: { value: 100 }, ...extra,
  });
  const game = new Game({ _id: 'engine', _creationTime: 0, generationNumber: 0, running: true, currentTime: 1000 } as any, 'world' as any, {
    world: { nextId: 100, players: [player(1), player(2), player(3)], conversations: [], agents: [] },
    playerDescriptions: [1, 2, 3].map((n) => ({ playerId: `p:${n}`, name: ['Rowan', 'Sorrel', 'Clover'][n - 1], description: '', character: 'f1' })) as any,
    agentDescriptions: [],
    worldMap: map,
  });
  const nameOf = (id: string) => game.playerDescriptions.get(id as any)?.name ?? id;
  let now = 1000;
  const input = (name: any, n: number, args: any = {}) => {
    game.beginStep(now);
    return game.handleInput(now, name, { playerId: `p:${n}`, ...args });
  };
  const pass = (ms: number, quiet = false) => {
    for (let left = ms; left > 0; left -= 1000) {
      if (!quiet) for (const id of game.world.players.keys()) game.handleInput(now, 'touch', { playerId: id });
      game.tick((now += 1000));
    }
  };
  // What each was told since the last time, by name, moves of others in view left out.
  const told = () => {
    const all = game.events.filter((e) => e.data.kind === 'draughts' || e.data.kind === 'draughtsNews');
    game.events = [];
    return all.map(({ data, to }) => {
      const d = data as any;
      return `${nameOf(to[0])}: ${d.kind === 'draughts' ? draughtsText(d, nameOf(d.other)) : draughtsNewsText(d, d.members.map(nameOf), d.winner && nameOf(d.winner), ' (here)')}`;
    });
  };
  const state = () => game.world.draughts.get(table.id);
  const ask = (n: number, to: number, saved?: any) => input('askToPlay', n, { to: `p:${to}`, sit: { thingId: table.id, chair: n - 1 }, ...(saved ? { saved } : {}) });
  const move = (n: number, name?: string) => {
    const { game: g } = state()!;
    input('draughtsMove', n, { move: name ?? moveName(legalMoves(g!.board, g!.turn)[0]), at: g!.moves });
  };
  // Rowan asks and Sorrel agrees: Sorrel is red and moves first.
  const start = (saved?: any) => {
    ask(1, 2, saved);
    ask(2, 1, saved);
  };
  const set = (pieces: Record<number, string>, turn: Side, extra = {}) => Object.assign(state()!.game!, { board: board(pieces), turn, ...extra });
  return { game, input, pass, told, state, ask, move, start, set, nameOf };
}

test('one asks, the other agrees, and each is told their colour, their turn and the last move', () => {
  const t = town();
  t.ask(1, 2);
  expect(t.told()).toEqual(['Sorrel: Rowan asks you to play draughts.']);
  t.ask(2, 1);
  expect(t.told()).toEqual([
    'Sorrel: You and Rowan start a game of draughts. You are red, and you move first.',
    'Rowan: You and Sorrel start a game of draughts. You are black, and Sorrel moves first.',
    'Clover: Sorrel and Rowan started a game of draughts (here).',
  ]);
  // Out of turn, and a move that isn't one: refused, and the turn is kept.
  expect(() => t.move(1, '22-18')).toThrow("isn't p:1's turn");
  expect(() => t.move(2, '9-18')).toThrow("can't move 9-18");
  t.move(2, '9-14');
  // Only the one whose turn it is hears of a move.
  expect(t.told()).toEqual(['Rowan: Sorrel moved 9-14. It is your turn.']);
  expect(playingText(t.state()!.game!, t.nameOf)).toBe('Sorrel (red) and Rowan (black) are playing; Rowan to move; red has 12 pieces, black 12');
  expect(draughtsView(t.game.world.draughts.values(), 'p:1', t.nameOf).draughts).toMatchObject({
    colour: 'black', yourTurn: true, last: 'Sorrel moved 9-14.', pieces: { you: 12, them: 12 },
  });
});

test('a game ends when there is nothing left to move, by resigning, by agreeing, and after 20 quiet moves each', () => {
  const ends: Array<[(t: ReturnType<typeof town>) => void, string[]]> = [
    [(t) => { t.set({ 9: 'r', 14: 'b' }, 'red'); t.move(2, '9x18'); },
      ['Sorrel: You beat Rowan at draughts: Rowan has no pieces left.', 'Rowan: Sorrel beat you at draughts: you have no pieces left.', 'Clover: Sorrel beat Rowan at draughts.']],
    [(t) => { t.set({ 1: 'r', 9: 'b', 6: 'r', 13: 'b', 5: 'b', 10: 'b', 14: 'r', 17: 'b' }, 'black'); t.input('draughtsResign', 1); },
      ['Sorrel: You beat Rowan at draughts: Rowan resigned.', 'Rowan: Sorrel beat you at draughts: you resigned.', 'Clover: Sorrel beat Rowan at draughts.']],
    [(t) => { t.input('draughtsAsk', 1, { what: 'draw' }); expect(t.told()).toEqual(['Sorrel: Rowan asks you to call the game a draw.']); t.input('draughtsAsk', 2, { what: 'draw' }); },
      ['Sorrel: Your game of draughts with Rowan is a draw: you both agreed to it.', 'Rowan: Your game of draughts with Sorrel is a draw: you both agreed to it.', 'Clover: Sorrel and Rowan drew at draughts.']],
    [(t) => { t.set({ 1: 'R', 32: 'B' }, 'red', { quiet: 39 }); t.move(2, '1-5'); },
      ['Sorrel: Your game of draughts with Rowan is a draw: 20 moves each with no capture and no man moved.', 'Rowan: Your game of draughts with Sorrel is a draw: 20 moves each with no capture and no man moved.', 'Clover: Sorrel and Rowan drew at draughts.']],
    // Blocked: black's only man can't move.
    [(t) => { t.set({ 5: 'b', 1: 'r', 2: 'R' }, 'red'); t.move(2, '2-6'); },
      ['Sorrel: You beat Rowan at draughts: Rowan has no move left to make.', 'Rowan: Sorrel beat you at draughts: you have no move left to make.', 'Clover: Sorrel beat Rowan at draughts.']],
  ];
  for (const [end, lines] of ends) {
    const t = town();
    t.start();
    t.told();
    end(t);
    expect(t.told()).toEqual(lines);
    expect(t.state()).toMatchObject({ finished: { red: { name: 'Sorrel' } } });
    expect(t.state()!.game).toBeUndefined();
    // Both keep their chairs, and can play again.
    t.start();
    expect(t.state()!.game).toBeDefined();
  }
});

test('two who agree to pause get up, and pick the game up in either chair, whoever played in between', () => {
  const t = town();
  t.start();
  t.move(2, '9-14');
  t.told();
  t.input('draughtsAsk', 1, { what: 'pause' });
  t.input('draughtsAsk', 2, { what: 'pause' });
  const saved = t.game.savedDraughts.at(-1)!;
  expect(saved).toMatchObject({ pair: 'key-1|key-2', saved: { turn: 'black', moves: 1 } });
  expect(t.told().at(-1)).toBe("Clover: Sorrel and Rowan's game of draughts ended unfinished.");
  for (const n of [1, 2]) t.input('moveTo', n, { destination: null });
  expect(t.told()).toEqual([]);
  // Rowan plays Clover in between, and Sorrel leaves the town and comes back under a new id.
  t.input('askToPlay', 1, { to: 'p:3', sit: { thingId: table.id, chair: 0 } });
  t.input('askToPlay', 3, { to: 'p:1', sit: { thingId: table.id, chair: 1 } });
  t.input('draughtsResign', 3);
  for (const n of [1, 3]) t.input('moveTo', n, { destination: null });
  const sorrel = t.game.world.players.get('p:2' as any)!;
  t.game.world.players.delete('p:2' as any);
  sorrel.id = 'p:9' as any;
  t.game.world.players.set('p:9' as any, sorrel);
  t.game.playerDescriptions.set('p:9' as any, t.game.playerDescriptions.get('p:2' as any)!);
  t.told();
  // The other way round: Sorrel asks, from the other chair.
  t.input('askToPlay', 9, { to: 'p:1', sit: { thingId: table.id, chair: 0 }, saved: saved.saved });
  expect(t.told()).toEqual(['Rowan: Sorrel asks you to pick up your saved game of draughts.']);
  t.input('askToPlay', 1, { to: 'p:9', sit: { thingId: table.id, chair: 1 }, saved: saved.saved });
  expect(t.told()).toEqual([
    'Sorrel: You and Rowan pick up your saved game of draughts. You are red, and Rowan moves next.',
    'Rowan: You and Sorrel pick up your saved game of draughts. You are black, and you move next.',
    'Clover: Sorrel and Rowan picked up their game of draughts (here).',
  ]);
  // Finished, it is no longer saved.
  t.input('draughtsResign', 1);
  expect(t.game.savedDraughts.at(-1)).toEqual({ pair: 'key-1|key-2' });
});

test('leaving the table or the town loses the game; nothing another player does can', () => {
  for (const [leave, why] of [
    [(t) => t.input('moveTo', 1, { destination: { x: left.x, y: left.y - 3 } }), 'Rowan left the table'],
    [(t) => { t.game.world.players.get('p:1' as any)!.energy = { value: 0.001, level: 2 }; t.pass(2000); }, 'Rowan left the table'],
    [(t) => t.input('leave', 1), 'Rowan left the town'],
  ] as Array<[(t: ReturnType<typeof town>) => void, string]>) {
    const t = town();
    t.start();
    t.told();
    leave(t);
    expect(t.told()).toContain(`Sorrel: You beat Rowan at draughts: ${why}.`);
  }
  // Someone beside the chair can talk with a player; an invite that needs a walk gets nobody up.
  const t = town();
  t.start();
  const clover = t.game.world.players.get('p:3' as any)!;
  const invite = () => {
    t.input('startConversation', 1, { invitee: 'p:3' });
    return [...t.game.world.conversations.values()].at(-1)!;
  };
  clover.position = { x: left.x, y: left.y - 1 };
  const beside = invite();
  t.input('acceptInvite', 3, { conversationId: beside.id });
  t.pass(5000);
  expect(beside.state()?.state).toBe('talking');
  t.input('leaveConversation', 1, { conversationId: beside.id });
  t.pass(40_000);
  clover.position = { x: left.x + 5, y: left.y - 4 };
  const far = invite();
  expect(() => t.input('acceptInvite', 3, { conversationId: far.id })).toThrow('playing draughts');
  t.pass(5000);
  expect(t.state()!.game).toBeDefined();
});

test('a reminder at 2 minutes, a loss at 5', () => {
  const t = town();
  t.start();
  t.told();
  t.pass(119_000);
  expect(t.told()).toEqual([]);
  t.pass(1000);
  expect(t.told()).toEqual(['Sorrel: It has been your turn at draughts for 2 minutes. At 5 minutes without a move you lose the game.']);
  t.move(2);
  t.told();
  t.pass(300_000);
  expect(t.told()).toEqual(expect.arrayContaining(['Rowan: Sorrel beat you at draughts: you made no move for 5 minutes.']));
  // Both gone quiet after a move: the one to move loses, not the one who waits.
  t.start();
  t.move(2);
  t.told();
  t.pass(310_000, true);
  expect(t.told()).toContain('Sorrel: You beat Rowan at draughts: Rowan made no move for 5 minutes.');
  expect(t.game.world.players.size).toBe(0);
});

test('an ask nobody answers lapses', () => {
  const t = town();
  t.ask(1, 2);
  t.pass(120_000);
  expect(t.told().at(-1)).toBe("Rowan: Sorrel hasn't answered: you are no longer asking them to play draughts.");
});

test('winning lifts mood and losing lowers it for a day, once for each opponent (town-7lw.5)', () => {
  const t = town();
  for (const n of [1, 2, 3]) t.input('startMood', n);
  const mood = (n: number) => t.game.world.players.get(`p:${n}` as any)!.mood!;
  const felt = (n: number) => feelingsView(mood(n)).map((f) => f.text);
  const news = () => t.game.events.filter((e) => e.data.kind === 'feeling').map(({ data: d, to }: any) => `${t.nameOf(to[0])}: ${feelingText(d.feeling, d.who)}`);
  // `loser` gives up a game against `winner`; both get up after it.
  const play = (winner: number, loser: number) => {
    t.game.events = [];
    t.ask(winner, loser);
    t.ask(loser, winner);
    t.input('draughtsResign', loser);
    t.pass(1000);
    for (const n of [winner, loser]) t.input('moveTo', n, { destination: null });
  };
  play(1, 2);
  expect([felt(1), felt(2)]).toEqual([['Beat Sorrel at draughts: lifts your mood a little, for about a day.'], ['Lost to Rowan at draughts: lowers your mood a little, for about a day.']]);
  expect(news().sort()).toEqual(['Rowan: You beat Sorrel at draughts: it lifts your mood a little.', 'Sorrel: You lost to Rowan at draughts: it lowers your mood a little.']);
  // The same again, half a day on: told again, and the day starts afresh instead of adding up.
  for (const n of [1, 2, 3]) t.game.world.players.get(`p:${n}` as any)!.tickFeelings(t.game, DAY_MS / 2);
  play(1, 2);
  expect(news()).toHaveLength(2);
  expect([moodValue(mood(1)), moodValue(mood(2))]).toEqual([5, -5]);
  expect(mood(1).feelings[0].left! > 0.9 * DAY_MS).toBe(true);
  // Another opponent counts beside the first; losing to the first stands beside beating them.
  play(1, 3);
  expect([moodValue(mood(1)), felt(1).length]).toEqual([10, 2]);
  play(2, 1);
  expect([moodValue(mood(1)), moodValue(mood(2)), felt(1).length]).toEqual([5, 0, 3]);
  // Neither a pause nor a draw leaves one.
  const before = JSON.stringify([1, 2].map(felt));
  for (const what of ['draw', 'pause']) {
    t.ask(1, 2);
    t.ask(2, 1);
    for (const n of [1, 2]) t.input('draughtsAsk', n, { what });
    t.pass(1000);
    for (const n of [1, 2]) t.input('moveTo', n, { destination: null });
  }
  expect(JSON.stringify([1, 2].map(felt))).toBe(before);
  // Saved with the character as it is.
  expect(t.game.world.players.get('p:1' as any)!.serialize().mood).toMatchObject({ feelings: expect.arrayContaining([expect.objectContaining({ kind: 'wonAtDraughts', who: { key: 'key-2', name: 'Sorrel' } })]) });
});

test('a spectator reads how a finished game ended', () => {
  const red = { key: 'a', name: 'Rowan' }, black = { key: 'b', name: 'Sorrel' };
  const ended = (how: string, winner?: Side) => resultText({ red, black, board: START, turn: 'red', moves: 1, quiet: 0, how, ...(winner ? { winner } : {}) });
  expect(ended('noPieces', 'red')).toEqual({ result: 'Rowan wins!', why: 'Sorrel has no pieces left.' });
  expect(ended('tooSlow', 'black')).toEqual({ result: 'Sorrel wins!', why: 'Rowan made no move for 5 minutes.' });
  expect(ended('agreed')).toEqual({ result: 'A draw', why: 'They both agreed to it.' });
});
