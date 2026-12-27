// docs/DESIGN.md names what there is to name: each row that a feature adds to one of these tables is told of there, and
// what it tells hosts to run is there to be run. It holds names alone; whether what is said of them is true is for the reader.
import { readFileSync } from 'fs';
import { BUILDS } from '../convex/aiTown/builds';
import { STARTING_AGAIN } from '../convex/aiTown/edition';
import { FITTINGS } from '../convex/aiTown/fittings';
import { STACK_KINDS } from '../convex/aiTown/stacks';
import { THING_KINDS } from '../convex/aiTown/things';
import { TOOLS } from '../convex/aiTown/tools';
import { WORKS } from '../convex/aiTown/works';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const design = read('./DESIGN.md');
const named = (name: string) => design.includes(`\`${name}\``);
const missing = (names: string[]) => names.filter((name) => !named(name));

test('every public function is named', () => {
  const approved = [...read('../convex/publicFunctions.test.ts').matchAll(/^\s*'([^' ]+:[^' ]+)':/gm)].map(([, name]) => name);
  expect(approved.length).toBeGreaterThan(50);
  expect(missing(approved)).toEqual([]);
});

test('every table is named, with whether it is cleared as the town starts again', () => {
  expect(missing(Object.keys(STARTING_AGAIN))).toEqual([]);
});

test('every kind of thing that players use, and every kind of work, is named', () => {
  expect(missing([...Object.keys(THING_KINDS).filter((kind) => !(kind in STACK_KINDS)), ...Object.keys(BUILDS), ...Object.keys(FITTINGS), ...Object.keys(WORKS)])).toEqual([]);
});

test('all goods are named, and a tool by what it is for', () => {
  expect(Object.keys(STACK_KINDS).filter((kind) => !(kind in TOOLS) && !design.includes(kind))).toEqual([]);
  expect(missing(Object.values(TOOLS).map(({ job }) => job))).toEqual([]);
});

test('each host command it tells of exists', () => {
  const testing = read('../convex/testing.ts');
  const told = [...new Set([...design.matchAll(/\btesting:(\w+)/g)].map(([, name]) => name))];
  expect(told.length).toBeGreaterThan(5);
  expect(told.filter((name) => !testing.includes(`export const ${name} = `))).toEqual([]);
});

test('each section that another points to is there', () => {
  const headings = [...design.matchAll(/^#+ (?:\d+\. )?(.+?)\r?$/gm)].map(([, heading]) => heading.toLowerCase());
  const leads = new Set([...design.matchAll(/\*\*([^*]+?)[.:]?\*\*/g)].map(([, lead]) => lead.toLowerCase()));
  const pointed = [...design.matchAll(/\(see ([A-Z][^().;:]*?)\)/g)].map(([, title]) => title.replace(/\s+/g, ' ').toLowerCase());
  expect(pointed.length).toBeGreaterThan(20);
  // Several at once: "see Fires and Oven and bread", "see Fields to Oven and bread". The first of them is looked for.
  expect(pointed.filter((p) => !leads.has(p) && !headings.some((heading) => p.startsWith(heading) || heading.startsWith(p)))).toEqual([]);
});
