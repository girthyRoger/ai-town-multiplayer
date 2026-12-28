// Crops that withered while their owner did not see it (the end-to-end run, F-4). The field may be grass by the time they come
// back, with nothing left to tell of it. So what withered waits with their other news (kept.ts), all of it in one line, until
// they come in, until its ground comes into their view (`Player.noticeWithered`), or they ask about their field (about.ts).
import { Infer, v } from 'convex/values';
import { Cells, keyed, parseShape, shapeText, whereText } from './cells';
import type { Plot } from './soil';
import { cropOf } from './soil';
import { told } from './stacks';

const witheredFields = {
  crops: v.array(v.object({ kind: v.string(), count: v.number() })),
  // The cells, as `shapeText` has them.
  shape: v.string(),
};
export const witheredToldValidator = v.object({ news: v.literal('withered'), ...witheredFields });
export type WitheredTold = Infer<typeof witheredToldValidator>;
export type Withered = Omit<WitheredTold, 'news'>;
export type WitheredHappened = { what: 'withered'; character: string; plots: Plot[] };

export const witheredCells = ({ shape }: Pick<Withered, 'shape'>): Cells => parseShape(shape) ?? [];

/** What had withered before, and these cells, each as it was with its crop in it. */
export function withWithered(before: WitheredTold | undefined, plots: Plot[]): WitheredTold {
  const crops = [...(before?.crops ?? [])];
  for (const { cell } of plots) {
    const kind = cropOf(cell)!;
    const at = crops.findIndex((c) => c.kind === kind);
    if (at < 0) crops.push({ kind, count: 1 });
    else crops[at] = { kind, count: crops[at].count + 1 };
  }
  return { news: 'withered', crops, shape: shapeText([...(before ? witheredCells(before) : []), ...plots.map(({ x, y }) => [x, y])]) };
}

/** What is still to be told of it, among the news that wait for someone. */
export const witheredAmong = (news: Array<{ news: string }> = []) => news.find((n): n is WitheredTold => n.news === 'withered');
/** The same, in words, for a reply that leaves it waiting. */
export function waitingWithered(news: Array<{ news: string }> | undefined): string | undefined {
  const waits = witheredAmong(news);
  return waits && witheredText(waits);
}

export const witheredText = (withered: Withered) =>
  keyed(`Crops of yours have withered for want of water: ${withered.crops.map((c) => told(c)).join(', ')}, at ${whereText(witheredCells(withered))}.`);
