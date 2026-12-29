// What a tool does, in words (town-p59): told of every one that is seen, carried or on the belt, and for nothing, as the user
// decided on 29 Dec 2026. The books tell what it is made of and how long it lasts. Every number is read from the game's tables.
import { BELT } from './belt';
import { ROCKS } from './rocks';
import { aThing, capital, listNames } from './names';
import { BUCKET_WATERS, Job, TIERS, TOOLS } from './tools';

/** Of each job, as it is said of the tool, or of whoever has it; and for one that can't be done with bare hands, what it is measured against, the slowest tool there is. */
const DOES: Record<Job, { it: string; you: string; against?: string }> = {
  felling: { it: 'cuts down trees', you: 'cut down trees' },
  tilling: { it: 'tills soil', you: 'till soil' },
  fishing: { it: 'catches fish', you: 'catch fish' },
  watering: { it: 'waters fields', you: 'water fields' },
  mining: { it: 'mines', you: 'mine', against: 'wooden pickaxe' },
  hammering: { it: 'does most building, makes furniture and forges metal', you: 'can do most building, make furniture and forge metal', against: 'mallet' },
  gutting: { it: 'guts raw fish, so that it keeps longer', you: 'can gut raw fish, so that it keeps longer', against: 'copper knife' },
};
const speedOf = (kind: string) => TIERS[TOOLS[kind].tier].speed;
const faster = (times: number, than: string) => (times === 2 ? `twice as fast as ${than}` : `${Math.round((times - 1) * 100)}% faster than ${than}`);

function does(kind: string, who: 'it' | 'you'): string {
  const { job, holds } = TOOLS[kind];
  const { [who]: work, against } = DOES[job];
  const to = who === 'it' ? '' : 'with ';
  if (!against) return `${work} ${faster(speedOf(kind), `${to}bare hands`)}${holds ? `, and one bucket waters ${holds} cells instead of ${BUCKET_WATERS}` : ''}`;
  const pace = kind === against ? '' : `, ${faster(speedOf(kind) / speedOf(against), `${to}${aThing(against)}`)}`;
  if (job === 'mining') {
    const [can, cannot] = [true, false].map((hard) => Object.keys(ROCKS).filter((rock) => speedOf(kind) >= TIERS[ROCKS[rock].tier].speed === hard).map((rock) => `${rock}s`));
    return `${work} ${listNames(can)}${pace || ', which takes a pickaxe'}${cannot.length ? `, and is too soft for ${listNames(cannot)}` : ''}`;
  }
  return `${work}${pace || (job === 'hammering' ? ', which all take a hammer' : '')}`;
}

/** In a few words, beside its name: "cuts down trees 50% faster than bare hands". */
export const toolDoes = (kind: string) => does(kind, 'it');

const WEARS = 'It wears with use.';
/** To someone who has just got one, after where it is now. */
export const toolGot = (kind: string, where: 'belt' | 'arms' | 'ground') =>
  where === 'belt' ? `With it you ${does(kind, 'you')}. ${WEARS}` : `${where === 'arms' ? 'It does nothing there. ' : ''}On your belt it ${toolDoes(kind)}. ${WEARS}`;
/** Of one, or of several of a kind, wherever they are. */
export const toolIs = (kind: string) => `On your belt ${aThing(kind)} ${toolDoes(kind)}. ${WEARS}`;
/** Of a kind that is in view, as it is told once it comes there, and to whoever asks about it (EFFECTS in convex/town.ts). */
export const toolEffect = (kind: string) => `${capital(aThing(kind))} ${toolDoes(kind)}. It does so only on your belt, which holds ${BELT}: next to one, town grab hangs it there. ${WEARS}`;
