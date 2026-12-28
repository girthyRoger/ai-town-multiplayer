// What players are told of a building site and of a building in view (town-beo; tellers.ts).
import { doorstep, wantsOf } from './building';
import { BUILDING_SITE, BUILDS } from './builds';
import { whereText } from './cells';
import { bedsToLet, toLetText } from './homes';
import { capital } from './names';
import { boardedText } from './publicHouse';
import { planTakeDown, planWork, siteTold } from './sites';
import type { LookOn, Teller } from './tellers';
import type { ThingDef } from './things';
import { planRepair, wantsPiece, wearOf } from './upkeep';
import { wearWord } from './wear';

/** `state`: how far it is built. What it says never tells what it takes. */
export const tellSite: Teller = (thing, { viewer, placed, states, inReach, hands, free }) => {
  const site = placed.get(thing.id);
  if (!site?.site) return {};
  const { carrying } = viewer;
  const canPut = hands && inReach && !!carrying && wantsOf(site, carrying.kind) > 0;
  return {
    ...siteTold({ placed, things: states }, site.id, viewer),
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
/** The public house while it is boarded up. That it is worn is not said: it is not, and what it wants is in the sentence. */
export const tellBoarded: Teller = (thing, on) => ({ text: boardedText(on.states, on.contract), actions: tellUpkeep(thing, on).actions });
const MAY_GO = 'anyone may take it down';

/** Whose a workbench is, which anyone uses. */
export const workbenchText = ({ id, kind }: ThingDef, { viewer, placed }: LookOn) => {
  const { owner } = placed.get(id) ?? {};
  return owner ? `${owner.character === viewer.human ? 'Your' : `${owner.name}'s`} ${kind}, for anyone to use.` : `A ${kind} that is nobody's: anyone may use it, and ${MAY_GO}.`;
};

/** Whose it is, or that it is nobody's any more, what beds are to let in it (town-mzt.3), and where one goes in. */
export const tellBuilding: Teller = (thing, on) => {
  const { id, kind, cells } = thing;
  const { viewer, placed, lettingOf, sleeperOf } = on;
  const { owner } = placed.get(id) ?? {};
  const [x, y] = [Math.min(...cells.map(([cx]) => cx)), Math.min(...cells.map(([, cy]) => cy))];
  const door = BUILDS[kind].room && doorstep({ kind, x, y });
  const [is] = BUILDS[kind].names;
  const whose = owner ? `${owner.character === viewer.human ? 'your' : `${owner.name}'s`} ${is}` : `an abandoned ${is}: nobody looks after it, and ${MAY_GO}`;
  const beds = bedsToLet(placed, lettingOf, sleeperOf).filter(({ house }) => house.id === id);
  return { ...(owner ? {} : { state: 'abandoned' }), text: `${capital(whose)}${beds.length ? `: ${toLetText(beds)}` : ''}.${door ? ` Its door is at ${whereText(door.door)}.` : ''}`, ...tellUpkeep(thing, on) };
};
