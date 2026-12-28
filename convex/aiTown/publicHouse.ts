// What every sentence calls the building in the town that is open to everyone: by its name on the map, as `look` tells it
// (town-b4k.9).
import { PLACES } from '../../data/places';

export const PUBLIC_HOUSE = PLACES.find((p) => p.id === 'public-house')!.name;
