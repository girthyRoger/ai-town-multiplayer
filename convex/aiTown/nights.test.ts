// A night by a fire (town-b4k.12): what counts as one, and what it leaves someone who sleeps near it. The strengths of
// the feelings, and what they come to together, are in mood.test.ts.
import { coinsTown } from './coinsTown.forTests';
import { tellEvent } from './eventLog';
import { BY_FIRE_CELLS, FIRES, litFireNear, setLogs } from './fires';
import { feelingsView, freshMood, heading, moodWord, settleWord } from './mood';
import { LOTS, person, placedTown, standing } from './placedTown.forTests';
import type { SerializedPlayer } from './player';
import { SLEEP_SPOTS } from './rest';
import type { ThingDef } from './things';
import { RELEASED_CONTRACT } from './busySpot.forTests';

const ME = { x: 10, y: 5 };
const thing = (kind: string, x: number, y: number, more: Partial<ThingDef> = {}): ThingDef => ({ id: `${kind}:1`, kind, cells: [[x, y]], ...more });
const lit = (fire: ThingDef) => {
  const states = new Map();
  setLogs(states, fire, 1);
  return states;
};

describe('a lit fire nearby', () => {
  test.each(Object.keys(FIRES))('%s: lit, and within five cells of its nearest cell', (kind) => {
    const near = thing(kind, ME.x + BY_FIRE_CELLS, ME.y, { cells: [[ME.x + BY_FIRE_CELLS + 1, ME.y], [ME.x + BY_FIRE_CELLS, ME.y]] });
    expect(BY_FIRE_CELLS).toBe(5);
    expect(litFireNear([near], lit(near), [], { position: ME })).toBe(true);
    expect(litFireNear([near], new Map(), [], { position: ME })).toBe(false);
    const further = { ...near, cells: [[ME.x + 4, ME.y + 4]] };
    expect(litFireNear([further], lit(further), [], { position: ME })).toBe(false);
  });

  test('in the same room, or out of doors together: never through a wall', () => {
    const [inside, outside] = [thing('oven', 11, 5, { area: 'house' }), thing('oven', 11, 5)];
    const by = (fire: ThingDef, room?: string) => litFireNear([fire], lit(fire), [], { position: ME, inside: room });
    expect([by(inside, 'house'), by(inside), by(inside, 'bakery'), by(outside), by(outside, 'house')]).toEqual([true, false, false, true, false]);
  });

  test('a furnace is one while somebody smelts at it, and not for the wood in it', () => {
    const furnace = thing('furnace', 11, 5);
    const near = (doing: string, thingId: string) => litFireNear([furnace], new Map([[furnace.id, { id: furnace.id, holds: [{ kind: 'wood', count: 3 }] }]]), [{}, { crafting: { doing, thingId } }], { position: ME });
    expect([near('smelting', furnace.id), near('smelting', 'furnace:2'), near('forging', furnace.id)]).toEqual([true, false, false]);
  });
});

describe('what a night leaves', () => {
  const PIT = thing('fire pit', 12, 5);
  const BED = thing('bed', 9, 5);
  /** Someone tired beside a fire of so many logs, and what they feel and were told once they slept as long as one does there. */
  const night = (logs: number, { things = [PIT], during, ...me }: { things?: ThingDef[]; during?: (t: ReturnType<typeof coinsTown>) => void } & Partial<SerializedPlayer> = {}) => {
    const t = coinsTown([{ id: 'p:1', position: ME, mood: freshMood(), social: { value: 90 }, energy: { value: 45, level: 1 }, ...me }], { things });
    if (logs) setLogs(t.game.world.things, PIT, logs);
    t.input('sleep', { playerId: 'p:1' });
    during?.(t);
    t.events();
    for (let slept = 0; t.p('p:1').sleep && slept < SLEEP_SPOTS.ground.fillMs; slept += 1000) t.pass(1000);
    const { mood } = t.p('p:1');
    const told = t.events('wokeUp', 'feeling', 'mood').map(({ data }, i) => tellEvent(i, { at: 0, data } as any, 'p:1', () => ({ playerId: 'p:1', name: 'me' }), 0, { bandsOnly: true, contract: RELEASED_CONTRACT }));
    // The word that it takes them to, in some days (town-eno.20).
    mood!.height = heading(mood!);
    settleWord(mood!);
    return { feels: feelingsView(mood!).map((f) => f.text), word: moodWord(mood!), told: told.map((e) => e.text) };
  };
  const GROUND = 'Slept on the ground: lowers your mood somewhat, for about a day.';
  const FIRE = 'Slept by a fire: lifts your mood somewhat, for about a day.';
  const BY_FIRE = 'You slept by a fire: it lifts your mood somewhat.';

  test('on the ground alone they are low; by a fire that was lit they are not, and are told of both', () => {
    expect(night(0)).toMatchObject({ feels: [GROUND], word: 'low' });
    const { feels, word, told } = night(5);
    expect([feels, word]).toEqual([[GROUND, FIRE], 'neutral']);
    expect(told).toEqual([expect.stringMatching(/^You wake up, only half rested .* You slept on the ground: it lowers your mood somewhat\.$/), BY_FIRE]);
  });

  test('a campfire that a player built is one, while it burns', () => {
    const [{ x, y }] = LOTS;
    const sleptBy = (logs: number) => {
      const placed = standing({ kind: 'fire pit', x, y, owner: undefined });
      const t = placedTown([person('p:1', x + 3, y, { mood: freshMood(), energy: { value: 45, level: 1 } })], { placed });
      const [fire] = placed.values();
      if (logs) setLogs(t.game.world.things, fire, logs);
      t.pass(1);
      t.input('sleep', { playerId: 'p:1' });
      return t.p('p:1').sleep;
    };
    expect([sleptBy(5)?.byFire, sleptBy(0)]).toEqual([true, expect.not.objectContaining({ byFire: true })]);
  });

  test('in a bed it adds to what the bed gives', () => {
    expect(night(5, { things: [PIT, BED] })).toMatchObject({ feels: ['Slept in a bed: lifts your mood somewhat, for about a day.', FIRE], word: 'content' });
    expect(night(0, { things: [PIT, BED] })).toMatchObject({ word: 'neutral' });
  });

  test('it counts as they fall asleep: one that goes out in the night has done its good, one lit later does none', () => {
    expect(night(5, { during: (t) => setLogs(t.game.world.things, PIT, 0) }).feels).toEqual([GROUND, FIRE]);
    expect(night(0, { during: (t) => setLogs(t.game.world.things, PIT, 5) }).feels).toEqual([GROUND]);
  });

  test('those who drop from exhaustion by one have it too; a sleep that hunger cuts short leaves nothing of either', () => {
    const t = coinsTown([{ id: 'p:1', position: ME, mood: freshMood(), energy: { value: 0.001, level: 2 } }], { things: [PIT] });
    setLogs(t.game.world.things, PIT, 5);
    t.pass(5000);
    expect(t.p('p:1').sleep).toMatchObject({ collapsed: true, byFire: true });
    expect(night(5, { hunger: { value: 25.1, level: 1 } }).feels).toEqual(['Malnourished: lowers your mood a lot, while you are starving.']);
  });
});
