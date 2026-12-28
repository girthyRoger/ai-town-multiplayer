// What makes the page put its map together again (town-beo): what is on it, and not the soil, which changes at every step of a hoe.
import { jest } from '@jest/globals';
import { placedTown } from '../../convex/aiTown/placedTown.forTests';

// The two hooks that it uses: an answer for each query, and what was worked out kept while what it is of is the same.
const answers: Record<string, unknown> = {};
let kept: Array<{ of: unknown[]; value: unknown }> = [];
let next = 0;
jest.unstable_mockModule('react', () => ({
  useMemo: (work: () => unknown, of: unknown[]) => {
    const i = next++;
    if (!kept[i] || of.some((x, n) => !Object.is(x, kept[i].of[n]))) kept[i] = { of, value: work() };
    return kept[i].value;
  },
}));
jest.unstable_mockModule('convex/react', () => ({ useQuery: (name: string) => answers[name] }));
jest.unstable_mockModule('../../convex/_generated/api', () => ({ api: { world: { worldState: 'state', gameDescriptions: 'descriptions', placedNow: 'placed', soilNow: 'soil' } } }));

test('the map is joined again as something is put up or a tree is felled, and not as soil is worked or time goes by', async () => {
  const { useServerGame } = await import('./serverGame.ts');
  const shown = () => {
    next = 0;
    return useServerGame('worlds:1' as any);
  };
  const { game } = placedTown([]);
  const world = { ...game.world.serialize(), things: [{ id: 'barrel:1', water: 1 }] };
  Object.assign(answers, { state: { world }, descriptions: { worldMap: game.worldMap.serialize(), agentDescriptions: [], playerDescriptions: [] }, placed: [] });
  expect(shown()).toBeUndefined();
  answers.soil = [];
  const first = shown()!;
  answers.soil = [{ block: '0,0', asOf: 0, plots: [] }];
  expect(shown()!.worldMap).toBe(first.worldMap);
  answers.state = { world: { ...world, things: [{ id: 'barrel:1', water: 2 }] } };
  expect(shown()!.worldMap).toBe(first.worldMap);
  answers.placed = [{ id: 'smithy:3,3', kind: 'smithy', x: 3, y: 3, idleFor: 0, asOf: 0 }];
  const built = shown()!;
  expect(built.worldMap).not.toBe(first.worldMap);
  expect(built.worldMap.things.at(-1)).toMatchObject({ id: 'smithy:3,3' });
  answers.state = { world: { ...world, things: [{ id: game.worldMap.things.find((t) => t.kind === 'tree')!.id, felledFor: 5 }] } };
  expect(shown()!.worldMap).not.toBe(built.worldMap);
  // And as the public house is boarded up, or open, but not with each piece of wood.
  const boarded = (wear: number) => ((answers.state = { world: { ...world, things: [{ id: 'public-house', wear }] } }), shown()!.worldMap);
  const shut = boarded(100);
  expect(shut.things.some((t) => t.kind === 'public house')).toBe(true);
  expect(boarded(40)).toBe(shut);
  answers.state = { world };
  expect(shown()!.worldMap.things.some((t) => t.kind === 'public house')).toBe(false);
});
