// The kinds of timed work are one table (works.ts), and every list of them follows from it. What the nine of before it
// were in each list is written out here, as it was before there was a table (town-p59).
import { FARMING_CONTRACT, FIELDS_CONTRACT, FIRE_CONTRACT, FISHING_CONTRACT, SERVED_CONTRACTS, WOOD_CONTRACT } from '../contract';
import { RELEASED_CONTRACT } from './busySpot.forTests';
import { SHIELDS, WORK_COMMITMENTS, commitmentValidator } from './commitment';
import { CRAFTED, doingSince } from './crafting';
import { KIND_SINCE, knowsKind } from './eventLog';
import { FARM_WORK } from './farming';
import { ENDS_A_WAIT, STOPS_A_JOIN } from './game';
import { WORKS, WORK_KINDS, WorkKind } from './works';

const BEFORE = {
  tilling: ['till', 'tilled', FARMING_CONTRACT],
  planting: ['plant', 'planted', FARMING_CONTRACT],
  harvesting: ['harvest', 'harvested', FARMING_CONTRACT],
  watering: ['water', 'watered', FIELDS_CONTRACT],
  milling: ['mill', 'milled', FARMING_CONTRACT],
  baking: ['bake', 'baked', FARMING_CONTRACT],
  fishing: ['fish', 'fished', FISHING_CONTRACT],
  chopping: ['chop', 'chopped', WOOD_CONTRACT],
  cooking: ['cook', 'cooked', FIRE_CONTRACT],
};
const OLD = Object.keys(BEFORE) as Array<keyof typeof BEFORE>;
const NEW = WORK_KINDS.filter((work) => !(work in BEFORE));
const inputs = (works: WorkKind[]): string[] => works.map((work) => WORKS[work].input);

describe('the lists of the kinds of work', () => {
  test('are for those of before the table what they were', () => {
    for (const work of OLD) {
      const [command, ended, since] = BEFORE[work];
      expect([WORK_COMMITMENTS[work], SHIELDS[work], doingSince(work), KIND_SINCE[ended]]).toEqual([command, 0.3, since, since]);
    }
    expect(CRAFTED).toMatchObject({ milling: 'milled', baking: 'baked', fishing: 'fished', chopping: 'chopped', cooking: 'cooked' });
    expect([...FARM_WORK]).toEqual(['tilling', 'planting', 'harvesting', 'watering']);
    expect([doingSince('eating bread'), doingSince('walking')]).toEqual([FARMING_CONTRACT, undefined]);
    const without = (all: ReadonlySet<string>) => [...all].filter((name) => !inputs(NEW).includes(name)).sort();
    const commands = Object.values(BEFORE).map(([command]) => command);
    expect(without(STOPS_A_JOIN)).toEqual([...commands, 'moveTo', 'eat', 'wait', 'sleep', 'sit', 'askToPlay', 'useDoor'].sort());
    expect(without(ENDS_A_WAIT)).toEqual(
      [
        ...commands,
        ...['moveTo', 'eat', 'sleep', 'sit', 'useDoor', 'askToPlay', 'draughtsMove', 'draughtsAsk', 'draughtsResign'],
        ...['startConversation', 'acceptInvite', 'rejectInvite', 'leaveConversation', 'startTyping', 'finishSendingMessage'],
      ].sort(),
    );
  });

  test('hold the new kinds too, which a released CLI has no word for', () => {
    expect(NEW).toEqual(['building', 'repairing', 'toolmaking', 'mining', 'smelting', 'forging', 'sawing', 'gutting']);
    for (const work of NEW) {
      const { input, commitment, ended, since } = WORKS[work];
      expect([ended, since, SHIELDS[work], WORK_COMMITMENTS[work]]).toEqual(['worked', SERVED_CONTRACTS[0], 0.3, commitment]);
      expect([STOPS_A_JOIN.has(input), ENDS_A_WAIT.has(input), doingSince(work)]).toEqual([true, true, since]);
    }
    expect([knowsKind(RELEASED_CONTRACT, 'worked'), knowsKind(SERVED_CONTRACTS[0], 'worked')]).toEqual([false, true]);
  });

  // What someone set out to do is told by its command alone, before the engine has begun it.
  test('no two share a command or a commitment, and every commitment can be saved', () => {
    const works = Object.values(WORKS);
    const commitments = works.map((w) => w.commitment);
    expect([new Set(works.map((w) => w.input)).size, new Set(commitments).size]).toEqual([works.length, works.length]);
    expect(JSON.stringify(commitmentValidator)).toEqual(expect.stringContaining('"walk"'));
    for (const commitment of commitments) expect(JSON.stringify(commitmentValidator)).toContain(`"${commitment}"`);
  });
});
