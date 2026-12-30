// What players are told of a building site and of a building in view (town-beo; tellers.ts).
import { doorstep, wantsOf } from './building';
import { HOMES_CONTRACT, SHELTER_CONTRACT, knows } from '../contract';
import { BUILDING_SITE, BUILDS, LEAN_TO, STRAW_BED } from './builds';
import { whereText } from './cells';
import { homeWordOf } from './comfort';
import { bedsToLet, toLetText } from './homes';
import { aThing, capital } from './names';
import { runDownText } from './publicHouse';
import { withinReach } from './reach';
import { maySleepBy } from './rents';
import { bareLeanToAt, canBeRoofed, strawOf } from './shelter';
import { planTakeDown, planWork, siteTold } from './sites';
import type { LookOn, Teller } from './tellers';
import type { ThingDef } from './things';
import { planRepair, wantsPiece, wearOf } from './upkeep';
import { wearWord } from './wear';

/** `state`: how far it is built. What it says never tells what it takes. */
export const tellSite: Teller = (thing, { viewer, placed, inReach, hands, free }) => {
  const site = placed.get(thing.id);
  if (!site?.site) return {};
  const { carrying } = viewer;
  const canPut = hands && inReach && !!carrying && wantsOf(site, carrying.kind) > 0;
  return {
    ...siteTold(placed, site.id, viewer),
    actions: [
      ...(canPut ? [`put ${BUILDING_SITE}`] : []),
      ...(free && planWork([thing], placed, viewer).ok ? ['build'] : []),
      ...(hands && planTakeDown([thing], placed, viewer).ok ? ['take down'] : []),
    ],
  };
};

/** What can be done about what stands, a building or a workbench, and how it has worn: to repair it is offered once none of a piece would be wasted. */
export const tellUpkeep = (thing: ThingDef, { viewer, states, placed, hands, free }: LookOn) => {
  const wear = wearWord(wearOf(states, thing.id));
  return {
    ...(wear ? { wear } : {}),
    actions: [
      ...(free && wantsPiece(states, thing, viewer.carrying?.kind) && planRepair([thing], states, viewer).ok ? ['repair'] : []),
      ...(hands && planTakeDown([thing], placed, viewer).ok ? ['take down'] : []),
    ],
  };
};
/** The public house while it is run-down: what it wants is in the sentence. */
export const tellRunDown: Teller = (thing, on) => ({ text: runDownText(on.states), actions: tellUpkeep(thing, on).actions });
const MAY_GO = 'anyone may take it down';

/**
 * A straw bed, and a lean-to (town-4rn.19): whether someone could sleep there, whose it is, how its straw has worn, and what could be
 * built over the one or laid in the other. Of a lean-to that is somebody's, whose it is and what a night costs is told as of a bed (rents.ts).
 */
export const tellShelter: Teller = (thing, { viewer, states, placed, lettingOf, sleeperOf, contract, hands, who }) => {
  const { id, kind } = thing;
  const { owner } = placed.get(id) ?? {};
  const [[x, y]] = thing.cells;
  const isMine = !!owner && owner.character === viewer.human;
  const straw = strawOf(placed, id);
  const sleeper = sleeperOf?.(id);
  const letting = lettingOf(thing);
  const isTheirs = kind === LEAN_TO ? maySleepBy(letting) : !owner || isMine;
  // One from before houses is not told whose it is: what is no use to them, slept in or paid for, is taken to it (as of a bed, things.ts).
  const isShut = !knows(contract, HOMES_CONTRACT) && !isTheirs && (letting?.price === undefined || !!letting.taken);
  const isNew = knows(contract, SHELTER_CONTRACT);
  const nobodys = `${capital(aThing(kind))} that is nobody's: anyone may sleep ${kind === LEAN_TO ? 'in' : 'on'} it, and ${MAY_GO}.`;
  const whose = !owner ? nobodys : kind === LEAN_TO ? undefined : isMine ? `Your ${kind}.` : `${capital(owner.name)}'s ${kind}: only ${owner.name} sleeps on it.`;
  const how = !straw ? 'There is no straw in it: whoever sleeps there sleeps on the ground.' : wearWord(wearOf(states, straw.id)) ? 'The straw is nearly worn out.' : undefined;
  // What can be built there without naming a cell, in its place.
  const canRoof = kind === STRAW_BED && canBeRoofed(placed, x, y);
  const canLay = kind === LEAN_TO && !!bareLeanToAt(placed, x, y);
  const builds = isNew && hands && (!owner || isMine) ? [...(canRoof ? [`build ${LEAN_TO}`] : []), ...(canLay ? [`build ${STRAW_BED}`] : [])] : [];
  return {
    // An older one knows a bed only as free or taken.
    state: sleeper || isShut ? 'taken' : straw ? 'free' : isNew ? 'no straw' : 'taken',
    ...(sleeper ? { sleeper: who(sleeper) } : {}),
    ...(whose || how ? { text: [whose, how].filter(Boolean).join(' ') } : {}),
    actions: [
      ...(straw && !sleeper && isTheirs ? ['sleep'] : []),
      ...(withinReach(viewer.position, thing) ? builds : []),
      ...(hands && planTakeDown([thing], placed, viewer).ok ? ['take down'] : []),
    ],
  };
};

/** Whose a workbench is, which anyone uses. */
export const workbenchText = ({ id, kind }: ThingDef, { viewer, placed }: LookOn) => {
  const { owner } = placed.get(id) ?? {};
  return owner ? `${owner.character === viewer.human ? 'Your' : `${owner.name}'s`} ${kind}, for anyone to use.` : `A ${kind} that is nobody's: anyone may use it, and ${MAY_GO}.`;
};

/** Whose it is, or that it is nobody's any more, what beds are to let in it (town-mzt.3), and where one goes in. */
export const tellBuilding: Teller = (thing, on) => {
  const { id, kind, cells } = thing;
  const { viewer, states, placed, lettingOf, sleeperOf } = on;
  const { owner } = placed.get(id) ?? {};
  const [x, y] = [Math.min(...cells.map(([cx]) => cx)), Math.min(...cells.map(([, cy]) => cy))];
  const door = BUILDS[kind].room && doorstep({ kind, x, y });
  const [is] = BUILDS[kind].names;
  const whose = owner ? `${owner.character === viewer.human ? 'your' : `${owner.name}'s`} ${is}` : `an abandoned ${is}: nobody looks after it, and ${MAY_GO}`;
  const beds = bedsToLet(placed, lettingOf, sleeperOf).filter(({ house }) => house.id === id);
  return { ...(owner ? {} : { state: 'abandoned' }), text: `${capital(whose)}${beds.length ? `: ${toLetText(beds, homeWordOf(placed, states, id))}` : ''}.${door ? ` Its door is at ${whereText(door.door)}.` : ''}`, ...tellUpkeep(thing, on) };
};
