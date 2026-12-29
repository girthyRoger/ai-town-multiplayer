// All about one thing, as `look <thing>` tells it (town-zy8.10): what it is, which a character is told once and may ask for
// again; every cell of it; and how it stands, if they see it. They can ask about what is in view, and wherever it is about
// property of their own and any place in the town.
import { SERVED_CONTRACTS } from '../contract';
import { cellText, keyed, whereText } from './cells';
import { MAY_WORK, fieldName, unnamedFieldText } from './fields';
import type { GroundLook } from './groundView';
import { capital } from './names';
import { Property, placedName, propertyOf, propertyWhere } from './property';
import { TREE } from './reach';
import { Carrying, WATER, some } from './stacks';
import { kindName } from './telling';
import { CAN_BE_MINED } from './mining';
import { toolGot } from './toolWords';
import { wearWord } from './wear';
import { SOIL, STAIRS, ThingInView, kindsOf } from './things';
import { placeAbout } from './townMap';
import { PlayerInView, matchName } from './vision';
import type { Place } from './worldMap';

/** `where`: all its cells, however far they reach. `text`: whole sentences, which repeat neither. */
export type About = { name: string; where: string; text: string };
/** What can be asked about: by any of its `names`, the first of which it is told by, and a thing by its `kind` too. */
type Subject = { names: string[]; kind?: string; where: string; text: string };

const sentences = (...parts: Array<string | undefined>) =>
  parts.flatMap((p) => (p ? [`${capital(p)}${/[.!?]$/.test(p) ? '' : '.'}`] : [])).join(' ');

// Who is at a thing, and what they do there.
const AT_IT = { eatenBy: 'eating there', sleeper: 'asleep in it', fisher: 'fishing there', chopper: 'cutting it down' } as const;
// Said first: how it is there now, they do not know.
const OUT_OF_VIEW = 'this is from memory, as it is out of your view';
// The states that are no word for how it is.
const STATES: Record<string, string | undefined> = { berries: 'it has berries', bare: 'it is bare, its berries still growing', standing: undefined, [CAN_BE_MINED]: `it ${CAN_BE_MINED}` };

/** How a thing in view stands. */
function standsText(t: ThingInView): string {
  const { state, fire, count, freshness, leadsTo, text, holds, wear } = t;
  const burns = t.burns ? `, and burns for ${t.burns}` : '';
  const word = state && (Object.hasOwn(STATES, state) ? STATES[state] : `it is ${state}${fire ? '' : burns}`);
  return sentences(
    count !== undefined
      ? `${t.told ?? `${count} ${some(t.kind)}`} on the ground${freshness ? `, ${freshness}` : ''}`
      : t.kind === STAIRS ? `they lead ${state}stairs`
      : leadsTo ? `it leads ${state === 'in' ? 'into' : 'out to'} ${leadsTo}` : text ?? word,
    fire && `it is ${fire === 'lit' ? 'lit' : 'not lit'}${burns}`,
    holds?.length ? `it holds ${holds.join(', ')}` : undefined,
    ...(Object.keys(AT_IT) as Array<keyof typeof AT_IT>).map((as) => t[as] && `${t[as]} ${t[as] === 'you' ? 'are' : 'is'} ${AT_IT[as]}`),
    wear && `it is ${wear}`,
    t.rent?.text,
    t.detail,
  );
}

export type Asked = GroundLook & {
  /** What they have with them of tools, on the belt or in the arms: they can ask about those too. */
  tools?: Array<{ tool: Carrying; at: 'belt' | 'arms' }>;
  things: ThingInView[];
  players: PlayerInView[];
  /** The places in view, and on the roads in view: a name is of one of these before it is of any other in the town. */
  known: Place[];
  /** Where the water and the trees round them are (`surroundings`). */
  water?: string;
  trees?: string;
  /** That crops of theirs have withered, if they were not told so yet (withered.ts). */
  withered?: string;
  /** What a kind of thing is, and what can be done with it. */
  effect: (kind: string) => string | undefined;
};

/** One's own come first, and then what is nearest. */
function subjects(asked: Asked): Subject[] {
  const { me, tools = [], map, soil, placed, things, players, known, water, trees, withered, effect } = asked;
  const places = map.places ?? [];
  const thing = (t: ThingInView): Subject => {
    const where = whereText(t.cells);
    const field = soil.fieldOf(t.id);
    if (field) return { names: [fieldName(field, me)], kind: t.kind, where, text: sentences(effect(t.kind), `${unnamedFieldText(field, me)}${t.allowed ? MAY_WORK : ''}`, t.mine ? withered : undefined) };
    if (t.kind === WATER) return { names: ['open water'], kind: WATER, where: water ?? where, text: sentences(effect(WATER)) };
    // The windmill is a place too, on the same cells, and has its name.
    const place = known.find((p) => whereText(p.cells) === where);
    const built = placed.get(t.id);
    const name = built?.owner ? placedName(built, me, places) : place?.name ?? `the ${kindName(SERVED_CONTRACTS[0], t.kind)}`;
    // A building of one's own is found by the name that all know it by, too.
    const called = built && places.find(({ id }) => id === t.id)?.name;
    return { names: [name, ...(called ? [called] : [])], kind: t.kind, where, text: sentences(place?.description || effect(t.kind), standsText(t)) };
  };
  const own = (p: Property): Subject => {
    const place = places.find(({ id }) => id === p.id);
    const seen = known.some(({ id }) => id === p.id);
    return { names: [p.what, ...(place ? [place.name] : [])], kind: p.kind, where: propertyWhere(p), text: sentences(seen ? undefined : OUT_OF_VIEW, place?.description || effect(p.kind), p.kind === SOIL ? withered : undefined) };
  };
  const inView = new Set(things.map((t) => t.id));
  const property = propertyOf(asked, me, places).filter((p) => !inView.has(p.id));
  const [mine, others] = [things.filter((t) => t.mine), things.filter((t) => !t.mine && t.kind !== TREE)];
  const wears = (tool: Carrying) => wearWord(tool.wear);
  return [
    ...tools.map(({ tool, at }) => ({ names: [`your ${tool.kind}`, tool.kind], kind: tool.kind, where: cellText(me.position), text: sentences(`it is ${at === 'belt' ? 'on your belt' : 'in your arms'}${wears(tool) ? `, and ${wears(tool)}` : ''}`, toolGot(tool.kind, at)) })),
    ...mine.map(thing),
    ...property.map(own),
    ...others.map(thing),
    ...(trees ? [{ names: ['the trees'], kind: TREE, where: trees, text: sentences(effect(TREE)) }] : []),
    ...players.map((p) => ({ names: [p.name], where: cellText(p.position), text: sentences(p.description) })),
    ...known.filter((p) => !inView.has(p.id) && !property.some(({ id }) => id === p.id)).map((p) => ({ names: [p.name], where: whereText(p.cells), text: sentences(p.description) })),
  ];
}

/** What a name is of, a kind of thing ("campfire", "my field") or a name in view, matched as every name is (vision.ts); or why it is of nothing. */
export function aboutOf(query: string, asked: Asked): About | { error: string } {
  const near = subjects(asked);
  const q = query.trim().replace(/^my\s+/i, 'your ');
  const kinds = kindsOf(q.replace(/^your\s+/i, ''));
  const ofKind = kinds.map((kind) => near.find((s) => s.kind === kind && (!/^your\s/i.test(q) || s.names[0].startsWith('your ')))).find(Boolean);
  const found = ofKind ? [ofKind] : matchName(near.flatMap((subject) => subject.names.map((name) => ({ name, subject }))), q).map(({ subject }) => subject);
  // Of several that are called alike, the nearest.
  const told = new Map(found.map(({ names: [name], where, text }) => [name, { name, where, text }] as const).reverse());
  const all = told.size ? [...told.values()].reverse() : placeAbout(q, asked.map).map((p) => ({ ...p, text: sentences(OUT_OF_VIEW, p.text) }));
  if (all.length > 1) return { error: `"${query.trim()}" could be ${all.map((a) => a.name).join(', ')}.` };
  if (!all.length) return { error: `There's no "${query.trim()}" in view or of yours, and no place of that name in the town.${kinds.includes(SOIL) && asked.withered ? ` ${asked.withered}` : ''}` };
  const [{ name, where, text }] = all;
  // How a shape is read is said once, with the first of them.
  return keyed(where) === where ? { name, where, text: keyed(text) } : { name, where: keyed(where), text };
}
