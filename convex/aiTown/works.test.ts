// The kinds of timed work are one table (works.ts), and every list of them follows from it. What the nine of before it
// were in each list is written out here, as it was before there was a table (town-p59).
import { FARMING_CONTRACT, FIELDS_CONTRACT, FIRE_CONTRACT, FISHING_CONTRACT, FURNITURE_CONTRACT, SERVED_CONTRACTS, TOOLS_CONTRACT, WOOD_CONTRACT } from '../contract';
import { RELEASED_CONTRACT } from './busySpot.forTests';
import { SHIELDS, WORK_COMMITMENTS, commitmentValidator } from './commitment';
import { CRAFTED, doingSince } from './crafting';
import { EventData, KIND_SINCE, knowsKind, tellEvent } from './eventLog';
import { FARM_WORK } from './farming';
import { ENDS_A_WAIT, STOPS_A_JOIN } from './game';
import { baseScore, intensityOf } from './salience';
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
    expect(without(STOPS_A_JOIN)).toEqual([...commands, 'moveTo', 'eat', 'wait', 'sleep', 'sit', 'askToPlay', 'useDoor', 'useStairs'].sort());
    expect(without(ENDS_A_WAIT)).toEqual(
      [
        ...commands,
        ...['moveTo', 'eat', 'sleep', 'sit', 'useDoor', 'useStairs', 'askToPlay', 'draughtsMove', 'draughtsAsk', 'draughtsResign'],
        // Holding ground for a building, which came with that work (town-beo.3).
        'placeSite',
        ...['startConversation', 'acceptInvite', 'rejectInvite', 'leaveConversation', 'startTyping', 'finishSendingMessage'],
      ].sort(),
    );
  });

  test('hold the new kinds too, which a released CLI has no word for', () => {
    expect(NEW).toEqual(['building', 'repairing', 'toolmaking', 'mining', 'smelting', 'forging', 'sawing', 'woodworking', 'gutting']);
    for (const work of NEW) {
      const { input, commitment, ended, since } = WORKS[work];
      expect([ended, since, SHIELDS[work], WORK_COMMITMENTS[work]]).toEqual(['worked', work === 'woodworking' ? FURNITURE_CONTRACT : TOOLS_CONTRACT, 0.3, commitment]);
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

describe('what is told of building, and of tools', () => {
  const EVENTS: Array<[EventData, string]> = [
    [{ kind: 'worked', playerId: 'p:1', doing: 'mining', thing: 'copper rock', count: 4, reason: 'done', text: 'You mined 4 copper ore.' }, 'You mined 4 copper ore.'],
    [{ kind: 'built', playerId: 'p:1', thingId: 'smithy:5,5', what: 'smithy', mine: true }, 'Your smithy is finished, and stands.'],
    [{ kind: 'built', playerId: 'p:1', thingId: 'smithy:5,5', what: 'smithy', mine: false }, 'The smithy is finished, and stands.'],
    [{ kind: 'lapsed', playerId: 'p:1', thingId: 'smithy:5,5', what: 'smithy', now: 'gone' }, 'Nobody worked on your building site (a smithy) for too long, and the ground is free again. What was brought lies there.'],
    [{ kind: 'lapsed', playerId: 'p:1', thingId: 'workbench:5,5', what: 'workbench', now: 'anyones' }, 'Nobody used your workbench for too long, and anyone may take it down now.'],
    [{ kind: 'lapsed', playerId: 'p:1', thingId: 'house:5,5', what: 'house', now: 'abandoned' }, 'Nobody used your house for too long. It is abandoned: what is in it is for anyone, and anyone may take it down.'],
    [{ kind: 'toolWorn', playerId: 'p:1', tool: 'wooden axe' }, 'Your wooden axe is nearly worn out.'],
    [{ kind: 'toolBroke', playerId: 'p:1', tool: 'wooden axe' }, 'Your wooden axe is worn out, and broke.'],
    [{ kind: 'toolBroke', playerId: 'p:1', tool: 'iron hoe', scrap: { kind: 'iron scrap', count: 1 } }, 'Your iron hoe is worn out, and broke. 1 iron scrap is left of it, on the ground where you are.'],
  ];

  test.each(EVENTS)('%j', (data, text) => {
    const { playerId: _, ...what } = data as { playerId: string };
    expect(tellEvent(1, { at: 0, data } as any, 'p:1', (playerId) => ({ playerId, name: playerId }), 0, { bandsOnly: true, contract: SERVED_CONTRACTS[0] })).toMatchObject({ ...what, text });
    expect(knowsKind(RELEASED_CONTRACT, data.kind)).toBe(false);
    // News of their own, that gets through to them at work; of work that ends, always.
    const { base } = baseScore(data, { id: 'p:1', position: { x: 0, y: 0 } }, () => 0, () => undefined);
    expect(base).toBeGreaterThan(SHIELDS.building);
    if (data.kind === 'worked') expect(intensityOf(data)).toBe(1);
  });
});
