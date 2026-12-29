// What a character is drawn with, as the page works it out from the world: here, at work in a conversation. The sprite itself is on
// the canvas, so what it is given is read here.
import { jest } from '@jest/globals';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WORK_KINDS, goesOnTalking } from '../../convex/aiTown/works';

let drawn: any;
// Where the walk being played has them, if not where they are at the end of the step.
let replayed: object | undefined;
afterEach(() => void (replayed = undefined));
jest.unstable_mockModule('./Character.tsx', () => ({ Character: (props: unknown) => ((drawn = props), null) }));
jest.unstable_mockModule('../hooks/useHistoricalValue.ts', () => ({ useHistoricalValue: (_: unknown, __: unknown, value: object) => ({ ...value, ...replayed }) }));
jest.unstable_mockModule('react-toastify', () => ({ toast: { error: () => undefined } }));
let Player: typeof import('./Player').Player;
beforeAll(async () => {
  ({ Player } = await import('./Player'));
}, 600_000);

test('who speaks at work keeps the pose of it, turned to it, with the speech bubble', () => {
  for (const doing of WORK_KINDS.filter(goesOnTalking)) {
    const player: any = { id: 'p:1', position: { x: 5, y: 5 }, facing: { dx: 0, dy: -1 }, speed: 0, crafting: { doing } };
    const talk = { lastMessage: { author: 'p:1', timestamp: Date.now() }, participants: new Map() };
    const game: any = { playerDescriptions: new Map([['p:1', { character: 'f1' }]]), world: { conversations: new Map([['c:1', talk]]), agents: new Map() }, worldMap: { tileDim: 16, things: [] } };
    renderToStaticMarkup(<Player game={game} player={player} onClick={() => undefined} />);
    expect(drawn).toMatchObject({ working: doing, isSpeaking: true, isMoving: false, seated: false, orientation: 270 });
  }
});

test('who eats has no hunger cloud, and speaks with the bubble of speech as ever', () => {
  const draw = (eating?: object) => {
    const player: any = { id: 'p:1', position: { x: 5, y: 5 }, facing: { dx: 0, dy: 1 }, speed: 0, eating, hunger: { value: 20, level: 1 } };
    const talk = { lastMessage: { author: 'p:1', timestamp: Date.now() - (eating ? 0 : 3_600_000) }, participants: new Map() };
    const game: any = { playerDescriptions: new Map([['p:1', { character: 'f1' }]]), world: { conversations: new Map([['c:1', talk]]), agents: new Map() }, worldMap: { tileDim: 16, things: [] } };
    renderToStaticMarkup(<Player game={game} player={player} onClick={() => undefined} />);
    return [drawn.hunger, drawn.isSpeaking];
  };
  expect([draw(), draw({ breadLeft: 9 })]).toEqual([['hungry', false], [undefined, true]]);
});

test('someone asleep in a lean-to is tapped on its straw, not on its roof, and anyone else on all that is drawn of them (town-8xx)', () => {
  const draw = (kind: string) => {
    const player: any = { id: 'p:1', position: { x: 5, y: 5 }, facing: { dx: 0, dy: 1 }, speed: 0, sleep: { thingId: 't' } };
    const things = [{ id: 't', kind, cells: [[5, 5], [6, 5]] }];
    const game: any = { playerDescriptions: new Map([['p:1', { character: 'f1' }]]), world: { conversations: new Map(), agents: new Map() }, worldMap: { tileDim: 16, things } };
    renderToStaticMarkup(<Player game={game} player={player} onClick={() => undefined} />);
    return drawn;
  };
  const { x, y, tapOn } = draw('lean-to');
  // Px from the lean-to's first cell: between its posts, below the roof.
  expect([x + tapOn.x - 5 * 16, y + tapOn.y - 5 * 16, tapOn.width, tapOn.height]).toEqual([2, 1, 28, 14]);
  expect(draw('straw bed').tapOn).toBeUndefined();
});

test('who walks to a bed, a chair or their work is drawn there only once the walk has been played', () => {
  const things = [{ id: 'bed', kind: 'bed', cells: [[5, 5], [5, 6]] }, { id: 'table', kind: 'draughts table', cells: [[5, 5], [6, 5], [7, 5]] }];
  const game: any = { playerDescriptions: new Map([['p:1', { character: 'f1' }]]), world: { conversations: new Map(), agents: new Map() }, worldMap: { tileDim: 16, things } };
  const draw = (does: object, walk?: object) => {
    replayed = walk;
    const player: any = { id: 'p:1', position: { x: 5, y: 5 }, facing: { dx: 0, dy: 1 }, speed: 0, ...does };
    renderToStaticMarkup(<Player game={game} player={player} onClick={() => undefined} />);
    return [drawn.x, !!drawn.asleep, drawn.seated, !!drawn.working];
  };
  const [there, onTheWay] = [5.5 * 16, 2.5 * 16];
  for (const [does, shown] of [
    [{ sleep: { thingId: 'bed' } }, [there, true, false, false]],
    [{ seat: { thingId: 'table', chair: 0 } }, [there, false, true, false]],
    [{ crafting: { doing: 'milling' } }, [there, false, false, true]],
  ] as const) {
    expect(draw(does)).toEqual(shown);
    expect(draw(does, { x: 2, speed: 1 })).toEqual([onTheWay, false, false, false]);
    // Not yet set out.
    expect(draw(does, { x: 2, speed: 0 })).toEqual([onTheWay, false, false, false]);
  }
});

test('someone whose looks have not been sent yet is not drawn, and stops nothing (town-h8t)', () => {
  const player: any = { id: 'p:2', position: { x: 5, y: 5 }, facing: { dx: 0, dy: 1 }, speed: 0 };
  const game: any = { playerDescriptions: new Map(), world: { conversations: new Map(), agents: new Map() }, worldMap: { tileDim: 16, things: [] } };
  expect(renderToStaticMarkup(<Player game={game} player={player} onClick={() => undefined} />)).toBe('');
});
