// Which card is open as the page goes from one area to another (the end-to-end run, D-1), on the page as it is drawn. The canvas
// is not: what a tap on it calls (PixiGame.tsx) is called here.
import { jest } from '@jest/globals';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BRAM, person, placedTown, standing } from '../../convex/aiTown/placedTown.forTests';
import type { SelectElement } from './Player';

Object.assign(globalThis, { __ART_VERSION__: 'test' });
jest.unstable_mockModule('../debug.ts', () => ({ SHOW_DEBUG_UI: false }));
// A page drawn on a server keeps nothing from one time to the next, so what the page shows is kept here.
let shown: unknown;
jest.unstable_mockModule('react', () => ({
  ...React,
  default: React,
  useReducer: (reduce: (state: unknown, change: unknown) => unknown, first: unknown) => [shown ?? first, (change: unknown) => void (shown = reduce(shown ?? first, change))],
}));
const { game: townNow } = placedTown([person('p:1', 5, 5)], { placed: standing({ kind: 'bakery', x: 3, y: 3, owner: BRAM }, { kind: 'fire pit', x: 12, y: 3, owner: undefined }) });
const game = { ...townNow, playerDescriptions: new Map([['p:1', { name: 'Tess' }]]) };
jest.unstable_mockModule('../hooks/serverGame.ts', () => ({ useServerGame: () => game }));
jest.unstable_mockModule('../hooks/useWorldHeartbeat.ts', () => ({ useWorldHeartbeat: () => undefined }));
jest.unstable_mockModule('../hooks/useHistoricalTime.ts', () => ({ useHistoricalTime: () => ({}) }));
jest.unstable_mockModule('usehooks-ts', () => ({ useElementSize: () => [() => undefined, { width: 800, height: 600 }], useMediaQuery: () => false }));
jest.unstable_mockModule('convex/react', () => ({ ConvexProvider: ({ children }: any) => children, useConvex: () => undefined }));
jest.unstable_mockModule('../hooks/useSteadyQuery.ts', () => ({ useSteadyQuery: (name: string) => (name === 'status' ? { worldId: 'worlds:1' } : []) }));
jest.unstable_mockModule('../../convex/_generated/api', () => ({ api: { world: { defaultWorldStatus: 'status' }, messages: {} } }));
jest.unstable_mockModule('@pixi/react', () => ({ Stage: ({ children }: any) => children }));
let tap = {} as { setSelectedElement: SelectElement; setViewing: (room: string | undefined) => void };
jest.unstable_mockModule('./PixiGame.tsx', () => ({ default: (props: typeof tap) => ((tap = props), null) }));
jest.unstable_mockModule('./DebugTimeManager.tsx', () => ({ DebugTimeManager: () => null }));
jest.unstable_mockModule('./DraughtsBoard.tsx', () => ({ default: () => null }));
jest.unstable_mockModule('./PlayerDetails.tsx', () => ({ CharacterGear: () => null, CharacterNow: () => null, CharacterTab: () => null, CharacterTop: () => null, CharacterTrade: () => null, SHEET_TABS: ['Talk'] }));
let Game: typeof import('./Game').default;
beforeAll(async () => {
  ({ default: Game } = await import('./Game'));
}, 600_000);
beforeEach(() => void (shown = undefined));

/** The title of the card that is open, and the room the page says it is in. */
const page = () => {
  const html = renderToStaticMarkup(<Game footerHeight={0} />).replaceAll('&#x27;', "'");
  return [/<h2[^>]*>([^<]+)</.exec(html)?.[1], />(?:Inside|(?:Up|Down)stairs in) ([^:]+):/.exec(html)?.[1]];
};
const BAKERY = 'bakery:3,3';
const oven = () => game.worldMap.things.find((t) => t.kind === 'oven' && t.area === BAKERY)!.id;

test('the label says which floor is shown, and the building\'s card is open on both (town-1cf.1)', () => {
  page();
  tap.setSelectedElement({ kind: 'thing', id: BAKERY });
  for (const [room, label] of [[BAKERY, 'Downstairs in'], [`${BAKERY}:upstairs`, 'Upstairs in']]) {
    tap.setViewing(room);
    expect(page()).toEqual(['Bakery', "Bram's bakery"]);
    expect(renderToStaticMarkup(<Game footerHeight={0} />)).toContain(`${label} `);
  }
});

test("a building's card is open with its room, and closed as the room is left", () => {
  expect(page()).toEqual([undefined, undefined]);
  // One tap does both.
  tap.setSelectedElement({ kind: 'thing', id: BAKERY });
  tap.setViewing(BAKERY);
  expect(page()).toEqual(['Bakery', "Bram's bakery"]);
  tap.setViewing(undefined);
  expect(page()).toEqual([undefined, undefined]);
  tap.setViewing(BAKERY);
  expect(page()).toEqual([undefined, "Bram's bakery"]);
});

test('the card of a thing in a room closes as the room is left, and one of the town as a room is entered', () => {
  page();
  tap.setViewing(BAKERY);
  tap.setSelectedElement({ kind: 'thing', id: oven() });
  expect(page()).toEqual(['Oven', "Bram's bakery"]);
  tap.setViewing(undefined);
  expect(page()).toEqual([undefined, undefined]);
  tap.setSelectedElement({ kind: 'thing', id: 'fire-pit:12,3' });
  expect(page()).toEqual(['Campfire', undefined]);
  tap.setViewing(BAKERY);
  expect(page()).toEqual([undefined, "Bram's bakery"]);
});

test("a character's sheet stays open: they go through doors themselves", () => {
  page();
  tap.setSelectedElement({ kind: 'player', id: 'p:1' as any });
  tap.setViewing(BAKERY);
  expect(page()).toEqual(['Tess', "Bram's bakery"]);
});

test('the card of the time of day says how cold it is: outside, or in the room that is open, beside its panel; mild, or in a hard winter', () => {
  const card = () => /role="status" aria-label="([^"]+)"/.exec(renderToStaticMarkup(<Game footerHeight={0} />))?.[1];
  const { world } = game;
  expect(card()).toBe('Time of day: morning, 24 °C outside');
  world.winter = { day: 1, people: 2, begun: true };
  expect(card()).toBe('Time of day: morning, 0 °C outside');
  tap.setSelectedElement({ kind: 'thing', id: BAKERY });
  tap.setViewing(BAKERY);
  expect(card()).toBe('Time of day: morning, 10 °C inside');
  world.things.set(oven(), { id: oven(), burnsFor: 60_000 });
  expect(card()).toBe('Time of day: morning, 18 °C inside');
  // With another panel open it is hidden.
  tap.setViewing(undefined);
  tap.setSelectedElement({ kind: 'thing', id: 'fire-pit:12,3' });
  expect(card()).toBeUndefined();
  world.winter = undefined;
});
