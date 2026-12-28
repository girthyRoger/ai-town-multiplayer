// What a character is drawn with, as the page works it out from the world: here, at work in a conversation. The sprite itself is on
// the canvas, so what it is given is read here.
import { jest } from '@jest/globals';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { bubbleLift } from './bubbleLift';
import { WORK_KINDS, goesOnTalking } from '../../convex/aiTown/works';

let drawn: any;
jest.unstable_mockModule('./Character.tsx', () => ({ Character: (props: unknown) => ((drawn = props), null) }));
jest.unstable_mockModule('../hooks/useHistoricalValue.ts', () => ({ useHistoricalValue: (_: unknown, __: unknown, value: unknown) => value }));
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

test('who speaks as they eat has the bubble of each (town-eno.25)', () => {
  const player: any = { id: 'p:1', position: { x: 5, y: 5 }, facing: { dx: 0, dy: 1 }, speed: 0, eating: { breadLeft: 9 }, hunger: { value: 20, level: 1 } };
  const talk = { lastMessage: { author: 'p:1', timestamp: Date.now() }, participants: new Map() };
  const game: any = { playerDescriptions: new Map([['p:1', { character: 'f1' }]]), world: { conversations: new Map([['c:1', talk]]), agents: new Map() }, worldMap: { tileDim: 16, things: [] } };
  renderToStaticMarkup(<Player game={game} player={player} onClick={() => undefined} />);
  expect(drawn).toMatchObject({ eating: true, isSpeaking: true });
  // Speech over eating, and an emoji over whatever there is.
  const lift = (talks: boolean, eats: boolean, hungry = false) => Object.values(bubbleLift({ talks, eats, hungry }));
  expect([lift(true, true), lift(true, false), lift(false, true), lift(false, false), lift(false, false, true)]).toEqual([[15, 32], [0, 17], [15, 17], [0, 1], [0, 31]]);
});
