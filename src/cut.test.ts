import { expect, jest, test } from '@jest/globals';

// Pixi needs a browser: only what is asked of it is looked at.
class Rectangle {
  constructor(public x: number, public y: number, public width: number, public height: number) {}
}
jest.unstable_mockModule('pixi.js', () => ({ Rectangle, Texture: class { constructor(...asked: unknown[]) { Object.assign(this, { asked }); } } }));

test('a piece of a sheet is read from just inside its edges, and drawn at its full size', async () => {
  const { cut } = await import('./cut.ts');
  const [, read, full, drawn] = (cut({} as any, 32, 48, 16, 24) as any).asked as Rectangle[];
  expect(read.x > 32 && read.y > 48 && read.x + read.width < 48 && read.y + read.height < 72).toBe(true);
  expect([full, drawn]).toEqual([new Rectangle(0, 0, 16, 24), new Rectangle(0, 0, 16, 24)]);
});
