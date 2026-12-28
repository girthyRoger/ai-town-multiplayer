// What players are told of placing and raising what they build (epics town-p59, town-b4k, town-beo). Never what a building takes,
// nor how much more of it a site wants: that is in the books, but for rough shelter's (shelter.ts).
import { buildRow, doorstep, isFitted } from './building';
import type { NoPlace } from './homes';
import { shelterTold } from './bookOf';
import { BUILDING_SITE, LEAN_TO, STRAW_BED, footprint } from './builds';
import { cellText, keyed, whereText } from './cells';
import { CUT_SHORT, CutShort } from './farming';
import { FIRE_PIT } from './fires';
import { coinsText } from './chapter';
import { COUNTER } from './fittings';
import { Misfit, misfitText } from './ground';
import { aThing, capital, listNames } from './names';
import type { Placed } from './placed';
import type { Reader } from './bookOf';
import { TakeDownRefused, WorkRefusedAt, moreText, siteBook } from './sites';
import { told } from './stacks';
import type { Inside } from './takeDown';

const nameOf = (kind: string) => buildRow(kind)!.names[0];
type Spot = { kind: string; x: number; y: number };

/** What it would cover, and where its door would be. */
const lies = ({ kind, x, y }: Spot) => {
  const covers = `${whereText(footprint({ kind, x, y }))}, and has to keep a gap of one cell all round it that can be walked`;
  const door = doorstep({ kind, x, y });
  return door ? `${covers}. Its door would face south, at ${whereText(door.door)}, and be entered from ${cellText(door.front)}` : covers;
};
/** The answer to where a building would stand, before its ground is held. */
export const askedText = (spot: Spot) =>
  keyed(`${capital(aThing(nameOf(spot.kind)))} would fit there. It would cover ${lies(spot)}. Nothing is marked yet: town build ${nameOf(spot.kind)} ${spot.x} ${spot.y} --confirm marks the ground as your building site.`);
/** The answer once it is held. */
export const heldText = ({ kind, x, y }: Spot, reader?: Reader) =>
  keyed(`${isFitted(kind) ? `The place for ${aThing(nameOf(kind))} at ${whereText(footprint({ kind, x, y }))} is marked as your building site (${aThing(nameOf(kind))}). Anyone can bring materials (town put, next to it) and work on it (town build). If nobody does for a town day, it is gone.` : `The ground at ${whereText(footprint({ kind, x, y }))} is marked as ${buildRow(kind)!.owned ? 'your' : 'a'} building site (${aThing(nameOf(kind))}). Nothing else can be built there, and nobody can till it. Anyone can bring materials (town put, next to it) and work on it (town build). If nobody does for a town day, it is gone.`} ${siteBook({ kind }, reader)}`);
/** Begun with what was in the arms (`put`), at what they build with bare hands. */
export const begunText = ({ kind, x, y }: Spot, put: { kind: string; count: number }) =>
  `You put down ${told(put)} at ${cellText({ x, y })} and begin to build ${aThing(nameOf(kind))}.`;
export const workingText = (placed: Pick<Placed, 'kind' | 'owner'>, mine: boolean) => `You begin to work on ${mine ? 'your' : placed.owner ? `${placed.owner.name}'s` : 'the'} ${nameOf(placed.kind)}.`;
/** `refunded`: the coins that go back to whoever paid for the use of it today. */
export const takenDownText = (placed: Pick<Placed, 'kind' | 'owner' | 'site'>, refunded = 0) =>
  !placed.site
    ? `You took down ${placed.owner ? 'your' : 'the'} ${nameOf(placed.kind)}, and the ground is free again. Half of what it was built of lies there.${placed.owner ? '' : ' What was still in it is lost.'}${refunded ? ` You gave back ${coinsText(refunded)} that had been paid for its use today.` : ''}`
    : `You took down the building site (${aThing(nameOf(placed.kind))}), and the ground is free again.${placed.site!.brought.length ? ' All that was brought lies there.' : ''}`;

// ---------------------------------------------------------------------------
// Refusals
// ---------------------------------------------------------------------------

export type GroundRefused =
  | { reason: 'noKind' | 'inside' | 'outOfSight' | 'outOfReach' }
  | NoPlace
  // Someone else was just before them.
  | { reason: 'taken' }
  // Of a lean-to: there is no straw bed there. And of it, or of straw: what it would go over, or into, is another's.
  | { reason: 'noStraw' }
  | { reason: 'notTheirs'; kind: string; owner: string }
  | { reason: 'misfit'; kind: string; found: Misfit[] };

/** Why the ground can't be held for it. */
export function groundRefusal(plan: GroundRefused, { kind, x, y }: Spot): string {
  switch (plan.reason) {
    case 'noKind':
      return `Nobody can build ${aThing(kind)}.`;
    case 'inside':
      return "You can't build in here: it has to stand on open grass out in the town.";
    case 'outOfSight':
      return `You can't see ${cellText({ x, y })} from here. Go nearer, and choose a place in view.`;
    case 'outOfReach':
      return `${capital(aThing(nameOf(kind)))} is built where you are: ${cellText({ x, y })} is not next to you.`;
    case 'notInHouse':
      return `${capital(aThing(nameOf(kind)))} is built into a house of yours: go into it first.`;
    case 'notYourHouse':
      return plan.owner ? `This is ${plan.owner}'s house, and only ${plan.owner} can have ${aThing(nameOf(kind))} built into it.` : `This house is nobody's now, and nothing can be built into it.`;
    case 'noPlace':
      return `There is no place left for ${aThing(nameOf(kind))} in here: the house has ${plan.places}.`;
    case 'taken':
      return `The place for ${aThing(nameOf(kind))} is taken by now.`;
    case 'misfit':
      return misfitText(plan.kind, plan.found);
    case 'noStraw':
      return `${capital(aThing(nameOf(kind)))} goes over a straw bed, and there is none at ${cellText({ x, y })}. ${shelterTold(STRAW_BED)}`;
    case 'notTheirs':
      return `That ${plan.kind} is ${plan.owner}'s, and only ${plan.owner} can have ${aThing(nameOf(kind))} built there.`;
  }
}
/** With no cell named: none of those in reach will do. */
export const noSpotText = (kind: string) => kind === LEAN_TO ? `There's no straw bed of yours within reach for a lean-to to go over. ${shelterTold(STRAW_BED)}` : `There's no place within reach for ${aThing(nameOf(kind))}: it needs open grass, with a gap of one cell all round it that can be walked.`;

/** Why the work can't begin. */
export function workRefusal({ reason, at }: WorkRefusedAt, reader?: Reader): string {
  switch (reason) {
    case 'already':
      return 'You are working on this already.';
    case 'talking':
      return "You can't build while you're in a conversation.";
    case 'none':
      return "There's no building site within reach.";
    case 'noMaterials':
      return `There is nothing to work in here now: the building site wants more brought to it first.${at ? ` ${moreText(at, reader)}` : ''}`;
    case 'noHammer':
      return 'This is built with a hammer, and there is none on your belt. A mallet is one.';
  }
}
/** "flour and bread in a chest", "10 coins set aside at the counter" */
function insideText(left: Inside): string {
  if ('coins' in left) return `${coinsText(left.coins)} set aside at the counter for what you ask for (town want none)`;
  if ('guest' in left) return 'a bed that somebody has paid for tonight';
  return `${listNames(left.what)} ${left.at === 'floor' ? 'on the floor' : left.at === COUNTER ? 'on the counter' : `in ${aThing(left.at)}`}`;
}
/** Why nothing is taken down. */
export function takeDownRefusal(plan: TakeDownRefused): string {
  switch (plan.reason) {
    case 'none':
      return "There's nothing of yours to take down within reach.";
    case 'notYours':
      return `This is ${plan.by}'s ${plan.site ? BUILDING_SITE : nameOf(plan.kind)}, and only ${plan.by} can take it down.`;
    case 'inUse':
      return `Someone sleeps or works there: the ${nameOf(plan.kind)} can't be taken down now.`;
    case 'notEmpty':
      return `Your ${nameOf(plan.kind)} can't be taken down until it is empty. Still there: ${plan.left.map(insideText).join('; ')}.`;
  }
}

// ---------------------------------------------------------------------------
// The end of the work
// ---------------------------------------------------------------------------

/** Why someone stops: it stands, or there is nothing left to work in, or their hammer broke, or the site is gone. */
export type BuildEndReason = 'done' | 'noMaterials' | 'noHammer' | 'gone' | CutShort;
const WHY: Record<Exclude<BuildEndReason, 'done'>, string> = {
  ...CUT_SHORT,
  noMaterials: 'All that was brought is worked in, and the building site wants more.',
  noHammer: 'You have no hammer on your belt any more.',
  gone: 'The building site is gone.',
};
/** `count`: the pieces they worked in themselves; `at`: the site as it is left. A campfire has no wood in it as it stands: what it is built of is not fuel. */
export const buildOverText = (kind: string, count: number, reason: BuildEndReason, at?: WorkRefusedAt['at'], reader?: Reader) => {
  const what = nameOf(kind);
  const worked = count ? ` You worked in ${count}, and that is kept.` : '';
  if (reason === 'done') return `You are done building: the last of the work on the ${what} is done.${kind === FIRE_PIT ? ' It is not lit: put wood in it, and it burns.' : ''}`;
  return `You are no longer building the ${what}.${reason === 'gone' ? '' : worked} ${WHY[reason]}${reason === 'noMaterials' ? ` ${moreText(at ?? { kind }, reader)}` : ''}`;
};
