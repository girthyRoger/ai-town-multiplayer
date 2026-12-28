// What a character has out in the town: their fields, and what they built (town-zy8.1). It is told to them wherever they
// are, with where it is, and never with how it stands: that is for who sees it.
import type { Actor } from './actor';
import { BUILDING_SITE, BUILDS, footprint } from './builds';
import { Cells, whereText } from './cells';
import { FITTINGS } from './fittings';
import { Soil, fieldName, isOwn } from './fields';
import { aThing } from './names';
import type { Placed } from './placed';
import { SOIL } from './things';
import type { Place } from './worldMap';

type Who = Pick<Actor, 'human'>;

/**
 * What something that was put up is called: "your workbench", "Bram's second smithy", "a campfire". A building is a place too,
 * which has its name from the map (mapNow.ts).
 */
export function placedName({ id, kind, owner, site }: Pick<Placed, 'id' | 'kind' | 'owner' | 'site'>, who: Who, places: Place[]): string {
  const [is] = (BUILDS[kind] ?? FITTINGS[kind]).names;
  const what = site ? `${BUILDING_SITE} (${aThing(is)})` : is;
  const named = places.find((p) => p.id === id)?.name;
  if (!owner) return named ?? aThing(what);
  const theirs = `${owner.name}'s `;
  return isOwn({ owner }, who) ? `your ${named ? named.slice(theirs.length) : what}` : named ?? `${theirs}${what}`;
}

/** `kind`: as a thing. `cells`: where it is, out in the town; or `inside`, the name of the building whose room it is in. */
export type Property = { id: string; kind: string; what: string } & ({ cells: Cells } | { inside: string });

/** All that is theirs: their fields, the northernmost first, and what they put up. */
export function propertyOf({ soil, placed }: { soil: Soil; placed: ReadonlyMap<string, Placed> }, who: Who, places: Place[]): Property[] {
  const fields = soil.fields().filter((f) => isOwn(f, who));
  const built = [...placed.values()].filter((p) => isOwn(p, who));
  return [
    ...fields.map((f) => ({ id: f.id, kind: SOIL, what: fieldName(f, who), cells: f.plots.map(({ x, y }) => [x, y]) })),
    ...built.map((p) => {
      const building = p.area === undefined ? undefined : places.find(({ id }) => id === p.area);
      return { id: p.id, kind: p.site ? BUILDING_SITE : p.kind, what: placedName(p, who, places), ...(building ? { inside: building.name } : { cells: footprint(p) }) };
    }),
  ];
}

/** Where it is, as `look` tells it: "20: 38, 41-42; 21: 38-42", "inside Bram's house". */
export const propertyWhere = (property: Property) => ('cells' in property ? whereText(property.cells) : `inside ${property.inside}`);
