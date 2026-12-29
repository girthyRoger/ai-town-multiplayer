// The characters with their spritesheets, for the page. The server imports data/characterList.ts, which has all but those.
import { data as f1SpritesheetData } from './spritesheets/f1';
import { data as f2SpritesheetData } from './spritesheets/f2';
import { data as f3SpritesheetData } from './spritesheets/f3';
import { data as f4SpritesheetData } from './spritesheets/f4';
import { data as f5SpritesheetData } from './spritesheets/f5';
import { data as f6SpritesheetData } from './spritesheets/f6';
import { data as f7SpritesheetData } from './spritesheets/f7';
import { data as f8SpritesheetData } from './spritesheets/f8';
import { characters as list } from './characterList';

export { Descriptions, movementSpeed, ROAD_SPEED } from './characterList';

const sheets = {
  f1: f1SpritesheetData,
  f2: f2SpritesheetData,
  f3: f3SpritesheetData,
  f4: f4SpritesheetData,
  f5: f5SpritesheetData,
  f6: f6SpritesheetData,
  f7: f7SpritesheetData,
  f8: f8SpritesheetData,
};

export const characters = list.map((c) => ({ ...c, spritesheetData: sheets[c.name as keyof typeof sheets] }));
