// What players are told of repairs (epics town-beo and town-b4k). Never how many logs or planks one takes, nor which of them,
// for that is in the books; but of the stove in the public building, which is everyone's and on whose soup newcomers live, that it
// takes logs (town-b4k, criterion 4).
import { Reader, repairTold } from './bookOf';
import type { BuildEndReason } from './buildText';
import { BUILDS } from './builds';
import { CUT_SHORT } from './farming';
import { STOVE } from './fires';
import { PUBLIC_HOUSE_ID, RUN_DOWN_HOUSE, houseWorkText } from './publicHouse';
import type { ThingState } from './things';
import type { RepairRefused } from './upkeep';

const nameOf = (kind: string) => BUILDS[kind]?.names[0] ?? kind;

const booked = (kind: string, reader?: Reader) => repairTold(kind, nameOf(kind), reader);

/** `whose`: what it is called ("your smithy", "the stove"). */
export const repairingText = (whose: string) => `You begin to repair ${whose}.`;

/** Why the repair can't begin. */
export function repairRefusal(plan: RepairRefused, reader?: Reader): string {
  switch (plan.reason) {
    case 'already':
      return 'You are repairing this already.';
    case 'talking':
      return "You can't repair anything while you're in a conversation.";
    case 'none':
      return "There's nothing within reach that can be repaired.";
    case 'notWorn':
      return `The ${nameOf(plan.kind)} is as good as new: it wants no repair.`;
    case 'noMaterials':
      if (plan.kind === RUN_DOWN_HOUSE) return 'The public house is repaired with wood, and you carry none.';
      return `${plan.kind === STOVE ? 'The stove is repaired with logs, and you carry none.' : `You carry nothing that the ${nameOf(plan.kind)} is repaired with.`} ${booked(plan.kind, reader)}`;
    case 'enough':
      return `The ${nameOf(plan.kind)} wants no more of what you carry, but something else. ${booked(plan.kind, reader)}`;
    case 'noHammer':
      return `The ${nameOf(plan.kind)} is repaired with a hammer, and there is none on your belt. A mallet is one.`;
  }
}

const WHY: Record<Exclude<BuildEndReason, 'done'>, string> = {
  ...CUT_SHORT,
  noMaterials: 'You carry nothing more to repair it with.',
  noHammer: 'You have no hammer on your belt any more.',
  gone: 'It is no longer there.',
};
/** The end of a repair. `count`: the pieces they worked in; `isWorn`: whether it wants more: with what, where that is why they stopped, is in the book. */
export function repairOverText(kind: string, count: number, reason: BuildEndReason, isWorn: boolean, reader?: Reader): string {
  const what = nameOf(kind);
  const did = count ? `You worked ${count} ${count === 1 ? 'piece' : 'pieces'} into the ${what}` : `You are no longer repairing the ${what}`;
  if (!isWorn && reason !== 'gone') return `${did}: it is as good as new.`;
  return `${did}.${reason === 'done' ? '' : ` ${WHY[reason]}`}${reason === 'gone' ? '' : ' It wants more repair.'}${reason === 'done' || reason === 'noMaterials' ? ` ${booked(kind, reader)}` : ''}`;
}
/** And of work on the public house while it is run-down, whose wood is told in full (publicHouse.ts). */
export const houseOverText = (count: number, reason: BuildEndReason, states: ReadonlyMap<string, ThingState>) =>
  `${houseWorkText(count, states)}${reason === 'done' || !states.has(PUBLIC_HOUSE_ID) ? '' : ` ${reason === 'noMaterials' ? 'You carry no more wood.' : WHY[reason]}`}`;
