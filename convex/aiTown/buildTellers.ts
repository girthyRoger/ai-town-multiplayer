// What players are told of a building site and of a building in view (town-beo; tellers.ts).
import { doorstep, wantsOf } from './building';
import { BUILDING_SITE, BUILDS } from './builds';
import { whereText } from './cells';
import { bedsToLet, toLetText } from './homes';
import { capital } from './names';
import { planTakeDown, planWork, siteTold } from './sites';
import type { Teller } from './tellers';

/** `state`: how far it is built. What it says never tells what it takes. */
export const tellSite: Teller = (thing, { viewer, placed, inReach, hands, free }) => {
  const site = placed.get(thing.id);
  if (!site?.site) return {};
  const { carrying } = viewer;
  const canPut = hands && inReach && !!carrying && wantsOf(site, carrying.kind) > 0;
  return {
    ...siteTold(placed, site.id, viewer.human),
    actions: [
      ...(canPut ? [`put ${BUILDING_SITE}`] : []),
      ...(free && planWork([thing], placed, viewer).ok ? ['build'] : []),
      ...(hands && planTakeDown([thing], placed, viewer).ok ? ['take down'] : []),
    ],
  };
};

/** Whose it is, what beds are to let in it (town-mzt.3), and where one goes in. */
export const tellBuilding: Teller = ({ id, kind, cells }, { viewer, placed, lettingOf, sleeperOf }) => {
  const { owner } = placed.get(id) ?? {};
  const [x, y] = [Math.min(...cells.map(([cx]) => cx)), Math.min(...cells.map(([, cy]) => cy))];
  const door = BUILDS[kind].room && doorstep({ kind, x, y });
  const whose = owner ? `${owner.character === viewer.human ? 'your' : `${owner.name}'s`} ${BUILDS[kind].names[0]}` : `a ${BUILDS[kind].names[0]} that is nobody's`;
  const beds = bedsToLet(placed, lettingOf, sleeperOf).filter(({ house }) => house.id === id);
  return { text: `${capital(whose)}${beds.length ? `: ${toLetText(beds)}` : ''}.${door ? ` Its door is at ${whereText(door.door)}.` : ''}`, actions: [] };
};
