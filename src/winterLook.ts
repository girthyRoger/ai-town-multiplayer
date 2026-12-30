// How the town looks while a hard winter is on (convex/aiTown/cold.ts, `isCold`): the same map, with the pack's winter pieces in the
// places of the others. `npm run art` writes each picture that has one a second time, as `<name>-winter.png` (data/art/manifest.json,
// `winter`); what has none looks as it always does. winterLook.test.ts holds these lists to the manifest.

/** The sheets of the map's sprites that have a winter's: the mill's sails look the same in it. */
export const WINTER_SHEETS: ReadonlySet<string> = new Set(['tiny-trees.json', 'tiny-waterfall.json']);

const BUILDINGS = ['public-house', 'house', 'smithy', 'bakery', 'mill', 'sawmill'];
/** The page's pictures (`ui.images`) that have a winter's: buildings with snow on the roof, stumps, and frozen soil. */
export const WINTER_PICTURES: ReadonlySet<string> = new Set([...BUILDINGS, 'public-house-run-down', ...BUILDINGS.slice(1).map((name) => `${name}-overgrown`), 'stump-maple', 'stump-pine', 'soil']);

/** The picture to draw, which in a winter is that of the winter, if it has one. */
export const winterPicture = (name: string, winter: boolean) => (winter && WINTER_PICTURES.has(name) ? `${name}-winter` : name);

/** The winter's image of a sheet or an atlas, by the other's address. */
export const inWinter = (url: string) => url.replace(/\.png$/, '-winter.png');
