// The building that is open to everyone has one name in all that players are told (town-b4k.9).
import { readFileSync, readdirSync } from 'fs';
import ts from 'typescript';
import { PUBLIC_HOUSE } from './publicHouse';

/** The words of all sentences in the server's code, by file: what is in quotes, and not its comments. */
const wordsOf = (file: string) => {
  const words: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) words.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest));
  return words;
};

test('no sentence of the server calls it anything but its name on the map', () => {
  expect(PUBLIC_HOUSE).toBe('the public house');
  const files = readdirSync('convex', { recursive: true, encoding: 'utf8' }).filter((f) => /^[^.]+\.ts$/.test(f) && !f.startsWith('_generated'));
  expect(files.length).toBeGreaterThan(100);
  const otherwise = files.flatMap((f) => wordsOf(`convex/${f}`).filter((text) => /\bpublic (?!house\b)\w+|\b(town|village) (hall|house)\b/i.test(text)).map((text) => `${f}: ${text}`));
  expect(otherwise).toEqual([]);
});
