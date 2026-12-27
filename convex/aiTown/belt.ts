// The belt (epic town-p59): where a character's tools are at hand. A tool there does its job faster, and wears with every
// use, until it breaks. One in the arms does nothing.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API decide in the same way.
import { Carrying, told } from './stacks';
import { Job, TIERS, TOOLS, isTool } from './tools';
import { NEARLY_WORN_OUT, WORN_OUT } from './wear';

/** How many tools hang on it. */
export const BELT = 2;

type Belted = { belt?: Carrying[] };
const speedOf = ({ kind }: Carrying) => TIERS[TOOLS[kind].tier].speed;

/** The tool that someone does a job with: the fastest for it on their belt; undefined: their bare hands. */
export const toolFor = ({ belt = [] }: Belted, job: Job): Carrying | undefined =>
  belt.filter(({ kind }) => isTool(kind) && TOOLS[kind].job === job).reduce<Carrying | undefined>((best, tool) => (best && speedOf(best) >= speedOf(tool) ? best : tool), undefined);

/** How many times as fast as bare hands they do it. */
export function toolSpeed(who: Belted, job: Job): number {
  const tool = toolFor(who, job);
  return tool ? speedOf(tool) : 1;
}

/** What came of using a tool: it is nearly worn out from now on, or it broke and is gone, and what is left of it, for whoever calls to lay down. */
export type ToolWorn = { what: 'worn' | 'broke'; tool: string; scrap?: { kind: string; count: number } };

/** They have used their tool for a job so many times. Undefined: there is nothing to tell, or they did it with bare hands. */
export function wearTool(who: Belted, job: Job, times = 1): ToolWorn | undefined {
  const tool = toolFor(who, job);
  if (!tool) return undefined;
  const { wears, scrap } = TOOLS[tool.kind];
  const before = tool.wear ?? 0;
  const wear = before + wears * times;
  const others = who.belt!.filter((t) => t !== tool);
  if (wear < WORN_OUT) {
    who.belt = who.belt!.map((t) => (t === tool ? { ...tool, wear } : t));
    return before < NEARLY_WORN_OUT && wear >= NEARLY_WORN_OUT ? { what: 'worn', tool: tool.kind } : undefined;
  }
  if (others.length) who.belt = others;
  else delete who.belt;
  return { what: 'broke', tool: tool.kind, ...(scrap ? { scrap } : {}) };
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

export const toolWornText = (tool: string) => `Your ${tool} is nearly worn out.`;
/** `scrap`: what is left of it, at their feet. */
export const toolBrokeText = (tool: string, scrap?: { kind: string; count: number }) =>
  `Your ${tool} is worn out, and broke.${scrap ? ` ${told(scrap)} is left of it, on the ground where you are.` : ''}`;
