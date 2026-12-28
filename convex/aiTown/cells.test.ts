// How cells are told and read (town-zy8): a point and a box say x first, a shape is told row by row.
import { defaultWorldMap } from '../map';
import { Cells, boxCells, boxText, cellText, keyed, parseBox, parseShape, shapeText, whereText } from './cells';
import { chance } from './chance';

const rowByRow = (cells: Cells) => [...cells].sort(([ax, ay], [bx, by]) => ay - by || ax - bx);

test('a reply that tells shapes says once how they are read, after the first; one that tells none is as it was (the end-to-end run, F-1)', () => {
  expect(keyed('It is at 16-17: 30-32, 35; 18: 30. Its door is at 18: 31-32.')).toBe('It is at 16-17: 30-32, 35; 18: 30 (rows y: columns x). Its door is at 18: 31-32.');
  expect(keyed(keyed('at 16: 30-31.'))).toBe('at 16: 30-31 (rows y: columns x).');
  for (const none of ['It is at (30, 16).', '12 cells: 8 growing; 4 waiting for water.', 'Not tilled: (42, 22) is a stack of 3 bread.', '']) expect(keyed(none)).toBe(none);
});

describe('telling cells', () => {
  test('one cell is a point, x first, rounded as where a player stands is', () => {
    expect(cellText({ x: 30, y: 16 })).toBe('(30, 16)');
    expect(cellText({ x: 29.6, y: 16.4 })).toBe('(30, 16)');
    expect(whereText([[30, 16]])).toBe('(30, 16)');
    expect(whereText([[30, 16], [30, 16]])).toBe('(30, 16)');
    expect(whereText([[30, 16], [31, 16]])).toBe('16: 30-31');
  });

  test.each<[string, Cells, string]>([
    ['nothing', [], ''],
    ['a run of one, and of two', [[38, 20], [40, 20], [41, 20]], '20: 38, 40-41'],
    ['rows from north to south, whatever the order, a cell given twice told once', [[39, 21], [38, 20], [38, 21], [39, 21]], '20: 38; 21: 38-39'],
    ['touching rows alike are one', boxCells({ x0: 37, y0: 15, x1: 41, y1: 19 }), '15-19: 37-41'],
    ['touching rows alike, gaps and all', [[1, 4], [3, 4], [1, 5], [3, 5]], '4-5: 1, 3'],
    ['rows alike with a row between them stay apart', [[1, 4], [1, 6]], '4: 1; 6: 1'],
    ['rows with another between them that differs', [[1, 4], [1, 5], [2, 5], [1, 6]], '4: 1; 5: 1-2; 6: 1'],
    ['numbers in their order, not that of their digits', [[10, 10], [9, 10], [2, 9]], '9: 2; 10: 9-10'],
  ])('a shape: %s', (_, cells, text) => {
    expect(shapeText(cells)).toBe(text);
  });
});

describe('a shape read back is the cells it was told of', () => {
  const back = (cells: Cells) => parseShape(shapeText(cells));

  test('every place of the town', () => {
    const { places } = defaultWorldMap();
    expect(places!.length).toBeGreaterThan(0);
    for (const { id, cells } of places!) expect([id, back(cells)]).toEqual([id, rowByRow(cells)]);
  });

  test('any set of cells', () => {
    let seed = 1;
    const below = (n: number) => {
      const drawn = chance(seed);
      seed = drawn.seed;
      return Math.floor(drawn.value * n);
    };
    for (let i = 0; i < 300; i++) {
      // From scattered cells to nearly full blocks, across the step from one digit to two.
      const [width, height] = [1 + below(14), 1 + below(14)];
      const cells = Array.from({ length: below(2 * width * height) }, () => [below(width), below(height)]);
      const once = [...new Map(cells.map((c) => [String(c), c])).values()];
      expect(back(cells)).toEqual(rowByRow(once));
    }
  });

  test.each(['20', '20:', '20: a', '20: 38-', '20: 38,', '20: 41-38', '21-20: 38', '20: 38; 20: 39', '20: 38-39, 39', '21: 38; 20: 38', '20: 38; 21: 38', '20:38', '(38, 20)'])(
    '"%s" is not how a shape is told',
    (text) => expect(parseShape(text)).toBeUndefined(),
  );
});

describe('a box as a player types it, x first', () => {
  test.each([
    ['38-42 20-22', { x0: 38, y0: 20, x1: 42, y1: 22 }],
    ['38 20', { x0: 38, y0: 20, x1: 38, y1: 20 }],
    ['38-42 20', { x0: 38, y0: 20, x1: 42, y1: 20 }],
    ['0 20-22', { x0: 0, y0: 20, x1: 0, y1: 22 }],
    ['  38-42   20-22 ', { x0: 38, y0: 20, x1: 42, y1: 22 }],
    // As look tells a shape that is a box, y first.
    ['20: 38-42', { x0: 38, y0: 20, x1: 42, y1: 20 }],
    ['20-22: 38-42', { x0: 38, y0: 20, x1: 42, y1: 22 }],
    ['20: 38', { x0: 38, y0: 20, x1: 38, y1: 20 }],
  ])('"%s"', (text, box) => expect(parseBox(text)).toEqual(box));

  test.each(['', '38', '38-42', '38 20 5', '42-38 20-22', '38-42 22-20', '-3 20', '38.5 20', '38- 20', '38 - 42 20', '38-40-42 20', '38,20', '(38, 20)', 'x y', '1e3 20', '20: 38, 41-42', '20: 38; 21: 38', '20:', '22-20: 38'])(
    '"%s" is no box',
    (text) => expect(parseBox(text)).toBeUndefined(),
  );

  test.each(['38-42 20-22', '38 20', '38-42 20', '0 20-22'])('"%s" is told as it is typed', (text) => expect(boxText(parseBox(text)!)).toBe(text));

  test('its cells, row by row, both ends in it', () => {
    expect(boxCells({ x0: 38, y0: 20, x1: 39, y1: 21 })).toEqual([[38, 20], [39, 20], [38, 21], [39, 21]]);
    expect(boxCells(parseBox('38 20')!)).toEqual([[38, 20]]);
  });
});
