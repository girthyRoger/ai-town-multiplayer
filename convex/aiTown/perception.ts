// Perception (town-a4x.7): what a player notices of others beyond what `look` shows, by zone.
//
// Hearing is its own channel: within the social zone (d < 5 cells) a player overhears every
// line of a conversation they are not in; within the public zone (5 <= d < 9) only that its
// members are talking. Sight brings changes in view: someone starting or stopping walking,
// eating or talking, or fainting, with the way they are heading and what lies ahead of them (seen,
// never intended); something of use coming into view (town-ntj); a bush in view getting its berries
// back, a crop in view ripening. Told only to CLI players.
//
// Changes in view are found by comparing the world at the start of an engine step with the world
// at its end (Game.beginStep, Game.takeDiff); lines are overheard as they are said (messageEvents).

import { distance } from '../util/geometry';
import { Point } from '../util/types';
import { VISION } from '../constants';
import { helpless, outCold } from './rest';
import { isTree } from './trees';
import { GROUND_CONTRACT, HEALTH_CONTRACT, knows } from '../contract';
import { sinceThing } from './toldKinds';
import { BOARD } from './board';
import { DOOR, berriesOf, isCoinsThing, isFarmThing, isNotable, isThingKind, placeBy, theThing, thingDistance, thingRange, ThingDef, ThingState } from './things';
import { Craft, Work, eatingSeen, goesOnWith, seenAt } from './crafting';
import type { EatingFood } from './foods';
import { Farming } from './farming';
import { Soil, fieldsInView } from './fields';
import { isBare } from './soil';
import { canSeePlace, canSeePlayer, compassDirection, nearestCell, pointAhead, sameArea, seenFrom } from './vision';
import type { AreaDef, Place } from './worldMap';
import type { DatabaseWriter } from '../_generated/server';
import type { Doc } from '../_generated/dataModel';
import { appendEvents, listKey, makeEvent, messageEvent, RecordedEvent } from './eventLog';
import { scorer } from './salience';

/** Every word is heard below this distance (the personal and social zones). */
export const HEAR_WORDS_BELOW = 5;
/** That people are talking is heard below this distance (the public zone). */
export const HEAR_TALKING_BELOW = 9;
/** Something lies ahead of a walker within this angle of their heading. */
export const TOWARDS_DEGREES = 22.5;

export type Activity = 'standing' | 'walking' | 'eating' | EatingFood | Work | 'talking' | 'fainted' | 'asleep' | 'collapsed';

type PlayerLike = {
  id: string;
  position: Point;
  human?: string;
  hunger?: { faintedFor?: number };
  sleep?: unknown;
  collapsed?: unknown;
  inside?: string;
  pathfinding?: { state: { kind: string; path?: number[][] } };
  eating?: { thingId?: string; breadLeft?: number; food?: string };
  tilling?: unknown;
  farming?: { doing: Farming['doing'] };
  crafting?: { doing: Craft };
};
type ConversationLike = {
  id: string;
  participants: Array<{ playerId: string; status: { kind: string } }>;
  // Newcomers on their way into a group (town-a4x.8).
  arrivals?: Array<{ playerId: string; status: string }>;
};

// What others can see someone doing. Waiting looks like standing: it is not perceivable.
type Outward = { activity: Activity; thingId?: string; with?: string[] };

/** Ids of everyone in a conversation that is under way (every member talking), by conversation. */
function talkingConversations(conversations: Iterable<ConversationLike>) {
  const out = new Map<string, string[]>();
  for (const c of conversations) {
    const members = c.participants;
    if (members.length >= 2 && members.every((m) => m.status.kind === 'participating')) {
      out.set(
        c.id,
        members.map((m) => m.playerId),
      );
    }
  }
  return out;
}

function outwardOf(p: PlayerLike, talking: Map<string, string[]>): Outward {
  const out = helpless(p);
  if (out) return { activity: out };
  for (const members of talking.values()) {
    if (members.includes(p.id)) return { activity: 'talking', with: members.filter((m) => m !== p.id) };
  }
  if (p.eating?.thingId) return { activity: 'eating', thingId: p.eating.thingId };
  const at = seenAt(p);
  if (at) return { activity: at };
  if (p.pathfinding) return { activity: 'walking' };
  return { activity: 'standing' };
}

/** The world as perception compares it: positions, what each player is seen doing, bushes, crops. */
export type Snapshot = {
  players: Map<string, { position: Point; inside?: string; outward: Outward; eats?: string }>;
  talking: Map<string, string[]>;
  berries: Map<string, boolean>;
  eaters: Map<string, string>;
  // The tiles whose crop is not ripe yet, and the crop on those where it is (town-ryd.3).
  unripe: Set<string>;
  ripe: Map<string, string>;
};

export function snapshot(
  players: Iterable<PlayerLike>,
  conversations: Iterable<ConversationLike>,
  things: ThingDef[],
  states: Map<string, ThingState>,
  soil: Soil = new Soil(),
): Snapshot {
  const talking = talkingConversations(conversations);
  const out: Snapshot = { players: new Map(), talking, berries: new Map(), eaters: new Map(), unripe: new Set(), ripe: new Map() };
  for (const p of players) {
    out.players.set(p.id, { position: { ...p.position }, inside: p.inside, outward: outwardOf(p, talking), eats: eatingSeen(p) });
    if (p.eating?.thingId) out.eaters.set(p.eating.thingId, p.id);
  }
  for (const t of things) if (!isTree(t)) out.berries.set(t.id, berriesOf(states, t.id) > 0);
  for (const p of soil.values()) {
    if (p.cell.is === 'ripe') out.ripe.set(p.id, p.cell.crop);
    else if (!isBare(p.cell)) out.unripe.add(p.id);
  }
  return out;
}

/** "the berry bush by the copse" */
export function thingLabel(thing: Pick<ThingDef, 'kind' | 'cells' | 'near' | 'area'> & { id?: string }, places: Place[]): string {
  const near = placeBy(thing, places);
  // A building is a place of its own.
  if (near && near.id === thing.id) return near.name;
  return `the ${thing.kind}${near ? ` by ${near.name}` : ''}`;
}

// What lies ahead of a walker, of what the viewer can see: the nearest named thing, place or
// person within TOWARDS_DEGREES of their heading. Seen, never their destination.
type Towards = { name: string } | { playerId: string };
function aheadOf(opts: {
  walker: PlayerLike;
  viewer: PlayerLike;
  players: PlayerLike[];
  places: Place[];
  things: ThingDef[];
}): { heading: string | null; towards?: Towards } {
  const { walker, viewer } = opts;
  const path = walker.pathfinding?.state.kind === 'moving' ? walker.pathfinding.state.path : undefined;
  if (!path || path.length < 2) return { heading: null };
  const ahead = pointAhead(path, walker.position, VISION.headingLookahead);
  const heading = compassDirection(walker.position, ahead);
  const hx = ahead.x - walker.position.x;
  const hy = ahead.y - walker.position.y;
  const hl = Math.hypot(hx, hy);
  if (!heading || hl < 1e-6) return { heading: null };
  const cos = Math.cos((TOWARDS_DEGREES * Math.PI) / 180);
  let best: { d: number; towards: Towards } | null = null;
  const consider = (at: Point, towards: Towards) => {
    const dx = at.x - walker.position.x;
    const dy = at.y - walker.position.y;
    const d = Math.hypot(dx, dy);
    if (d < 1) return;
    if ((dx * hx + dy * hy) / (d * hl) < cos) return;
    if (!best || d < best.d) best = { d, towards };
  };
  for (const q of opts.players) {
    if (q.id === walker.id) continue;
    if (q.id === viewer.id || (sameArea(viewer, q) && canSeePlayer(viewer.position, q.position))) consider(q.position, { playerId: q.id });
  }
  for (const t of opts.things) {
    // One line for every CLI, so no farm thing in it, nor the stand, a tree and the like; a windmill is named as a place, below.
    if (!isThingKind(t.kind) || isFarmThing(t) || isCoinsThing(t)) continue;
    if (t.area === viewer.inside && thingDistance(t, viewer.position).distance <= thingRange(t)) {
      consider(thingDistance(t, walker.position).cell, { name: thingLabel(t, opts.places) });
    }
  }
  for (const place of viewer.inside ? [] : opts.places) {
    if (canSeePlace(viewer.position, place)) consider(nearestCell(place, walker.position).cell, { name: place.name });
  }
  return { heading, ...(best ? { towards: (best as { towards: Towards }).towards } : {}) };
}

/**
 * The things of use that came into view as the viewer moved (town-ntj): the nearest of each kind by each place, so that
 * a room with three beds is one bed. A door is told only to someone passing it outside, not to whoever just came through.
 */
function cameIntoView(was: { position: Point; inside?: string }, viewer: PlayerLike, things: ThingDef[], places: Place[]) {
  const inViewOf = (t: ThingDef, from: { position: Point; inside?: string }) => t.area === from.inside && thingDistance(t, from.position).distance <= thingRange(t);
  const nearest = new Map<string, { thing: ThingDef; cell: Point; distance: number; label: string; named: string }>();
  if (was.inside === viewer.inside && distance(was.position, viewer.position) === 0) return [];
  for (const thing of things) {
    if (!isNotable(thing) || !inViewOf(thing, viewer) || inViewOf(thing, was)) continue;
    if (thing.kind === DOOR && (viewer.inside || was.inside)) continue;
    const at = thingDistance(thing, viewer.position);
    const near = placeBy(thing, places);
    const label = theThing({ kind: thing.kind, near });
    const known = nearest.get(label);
    if (!known || at.distance < known.distance) nearest.set(label, { thing, ...at, label, named: theThing({ id: thing.id, kind: thing.kind, near }, GROUND_CONTRACT) });
  }
  return [...nearest.values()];
}

/** The contract that is told of a kind of thing, if a CLI that is told of what comes into view may not know it. */
const sinceOf = ({ kind }: ThingDef) => {
  const since = sinceThing(kind);
  return since && !knows(HEALTH_CONTRACT, since) ? { since } : {};
};

// Fainted or asleep, a player notices nothing (town-3xm.1, town-4rn.3).
const perceives = (p: PlayerLike) => !!p.human && !outCold(p);

/**
 * What each CLI player noticed between `before` (the start of an engine step) and the world now:
 * someone in view changing what they are doing, or someone they talk with starting to eat (activityChanged), a conversation coming within
 * earshot (talkingNearby), something of use coming into view as they move (seen), and a bush in view getting its berries back, someone they can't see
 * starting or stopping eating at it, or a crop in view ripening (thingChanged).
 */
export function perceptionEvents(
  before: Snapshot,
  world: {
    players: PlayerLike[];
    conversations: Iterable<ConversationLike>;
    things: ThingDef[];
    states: Map<string, ThingState>;
    soil?: Soil;
    places: Place[];
    areas?: AreaDef[];
  },
): RecordedEvent[] {
  const after = snapshot(world.players, world.conversations, world.things, world.states);
  const soil = world.soil ?? new Soil();
  // The cells ripe now that were not, and the crop on each.
  const ripened = new Map([...before.unripe].flatMap((id) => {
    const cell = soil.get(id)?.cell;
    return cell?.is === 'ripe' ? [[id, cell.crop] as const] : [];
  }));
  const events: RecordedEvent[] = [];
  for (const viewer of world.players) {
    const was = before.players.get(viewer.id);
    if (!was || !perceives(viewer)) continue;
    const mine = (s: Snapshot) => [...s.talking.values()].find((m) => m.includes(viewer.id)) ?? [];
    const partners = new Set([...mine(before), ...mine(after)]);
    // Someone walking over to the viewer's own conversation (after an accept, or joining in) is
    // told by the conversation itself ("Cy is joining"), not as a walk towards whatever lies
    // ahead of them (town-hld.11).
    const comingToMe = new Set<string>();
    for (const c of world.conversations) {
      if (!c.participants.some((m) => m.playerId === viewer.id && m.status.kind !== 'invited')) continue;
      for (const m of c.participants) if (m.status.kind === 'walkingOver') comingToMe.add(m.playerId);
      for (const a of c.arrivals ?? []) if (a.status !== 'invited') comingToMe.add(a.playerId);
    }

    // Someone in view (before and after) changing what they are doing. A conversation starting or
    // ending is told once, by its first member in view, with the others.
    const toldTalk = new Set<string>();
    for (const other of world.players) {
      if (other.id === viewer.id) continue;
      if (partners.has(other.id)) {
        // Of those they talk with, that one starts to eat (town-eno.25): the talk hides it from who looks on.
        const { eats } = after.players.get(other.id)!;
        if (!eats || eats === before.players.get(other.id)?.eats || !mine(before).includes(other.id) || !mine(after).includes(other.id)) continue;
        const bush = other.eating?.thingId && world.things.find((t) => t.id === other.eating!.thingId);
        events.push(
          makeEvent(
            {
              kind: 'activityChanged',
              viewer: viewer.id,
              other: other.id,
              activity: bush ? 'eating' : eats,
              was: 'talking',
              ...seenFrom(viewer.position, other.position),
              ...(bush ? { thing: thingLabel(bush, world.places) } : {}),
            },
            [viewer.id],
          ),
        );
        continue;
      }
      const then = before.players.get(other.id);
      const now = after.players.get(other.id)!;
      if (!then || !sameArea(viewer, other)) continue;
      if (!canSeePlayer(was.position, then.position) || !canSeePlayer(viewer.position, other.position)) continue;
      const a = then.outward;
      // Someone who worked or ate on through a talk is told of as having stopped talking, not as having begun that.
      const b: Outward = a.activity === 'talking' && goesOnWith(other) && now.outward.activity !== 'talking' ? { activity: 'standing' } : now.outward;
      if (a.activity === b.activity && a.thingId === b.thingId) continue;
      // That someone collapsed, or is on their feet again, is told by itself (Player.tickBody).
      if (a.activity === 'collapsed' || b.activity === 'collapsed') continue;
      if (b.activity === 'walking' && comingToMe.has(other.id)) continue;
      // Joining a conversation with the viewer is told by the conversation itself.
      if (b.with?.includes(viewer.id) || a.with?.includes(viewer.id)) continue;
      const talk = b.activity === 'talking' ? b.with : a.activity === 'talking' && b.activity === 'standing' ? a.with : undefined;
      if (talk) {
        const key = `${b.activity}:${[other.id, ...talk].sort().join(',')}`;
        if (toldTalk.has(key)) continue;
        toldTalk.add(key);
      }
      const thing = b.thingId ? world.things.find((t) => t.id === b.thingId) : undefined;
      const way = b.activity === 'walking' ? aheadOf({ walker: other, viewer, ...world }) : null;
      const towards = way?.towards;
      events.push(
        makeEvent(
          {
            kind: 'activityChanged',
            viewer: viewer.id,
            other: other.id,
            activity: b.activity,
            was: a.activity,
            ...seenFrom(viewer.position, other.position),
            ...(way?.heading ? { heading: way.heading } : {}),
            ...(towards && 'name' in towards ? { towards: towards.name } : {}),
            ...(towards && 'playerId' in towards ? { towardsPlayer: towards.playerId } : {}),
            ...(thing ? { thing: thingLabel(thing, world.places) } : {}),
            ...(talk ? { members: talk } : {}),
          },
          [viewer.id],
        ),
      );
    }

    // A conversation coming within earshot: in the public zone now, out of earshot before.
    const nearest = (members: string[], s: Snapshot, from: Point) =>
      Math.min(...members.map((m) => (s.players.get(m) ? distance(from, s.players.get(m)!.position) : Infinity)));
    for (const [id, members] of after.talking) {
      if (members.includes(viewer.id)) continue;
      const d = nearest(members, after, viewer.position);
      if (!(d >= HEAR_WORDS_BELOW && d < HEAR_TALKING_BELOW)) continue;
      const earlier = before.talking.get(id);
      if (earlier && nearest(earlier, before, was.position) < HEAR_TALKING_BELOW) continue;
      const closest = members
        .map((m) => after.players.get(m)!.position)
        .sort((p, q) => distance(viewer.position, p) - distance(viewer.position, q))[0];
      events.push(
        makeEvent(
          {
            kind: 'talkingNearby',
            viewer: viewer.id,
            conversationId: id,
            members,
            ...seenFrom(viewer.position, closest),
          },
          [viewer.id],
        ),
      );
    }

    // In a room, which has no cells that the map of the town has, it is told by the building.
    const room = viewer.inside && world.areas?.find((a) => a.id === viewer.inside)?.name;
    for (const { thing, cell, label, named } of cameIntoView(was, viewer, world.things, world.places)) {
      const where = seenFrom(viewer.position, cell);
      events.push(makeEvent({ kind: 'seen', viewer: viewer.id, thingId: thing.id, ...sinceOf(thing), thing: label, named, ...(thing.kind === BOARD ? { isBoard: true as const } : {}), ...(room ? { room } : {}), ...where }, [viewer.id]));
    }

    // Bushes in view. A tree has nothing to tell here (town-8lk.2), and there are many.
    for (const thing of world.things) {
      if (isTree(thing)) continue;
      if (thing.area !== viewer.inside) continue;
      const { cell, distance: d } = thingDistance(thing, viewer.position);
      if (!(d <= thingRange(thing))) continue;
      const label = thingLabel(thing, world.places);
      const where = seenFrom(viewer.position, cell);
      if (before.berries.get(thing.id) === false && after.berries.get(thing.id)) {
        events.push(makeEvent({ kind: 'thingChanged', viewer: viewer.id, thingId: thing.id, thing: label, change: 'berries', ...where }, [viewer.id]));
      }
      // Someone eating there whom the viewer can see is told as their activity, above.
      const eaterThen = before.eaters.get(thing.id);
      const eaterNow = after.eaters.get(thing.id);
      if (eaterThen === eaterNow) continue;
      const unseen = (id: string | undefined) => {
        const p = id && after.players.get(id);
        return !!id && id !== viewer.id && (!p || !canSeePlayer(viewer.position, p.position));
      };
      if (eaterNow && unseen(eaterNow)) {
        events.push(makeEvent({ kind: 'thingChanged', viewer: viewer.id, thingId: thing.id, thing: label, change: 'eating', ...where }, [viewer.id]));
      } else if (eaterThen && !eaterNow && unseen(eaterThen)) {
        events.push(makeEvent({ kind: 'thingChanged', viewer: viewer.id, thingId: thing.id, thing: label, change: 'stoppedEating', ...where }, [viewer.id]));
      }
    }

    // Crops ripening in view: once for each field and crop, however many of its tiles did. Tiles
    // ripen as far apart as they were sown, so while the viewer sees one ripe in the field already,
    // the next is no news (town-ryd.3).
    for (const field of ripened.size ? fieldsInView(soil, viewer) : []) {
      const ripe = field.plots.filter((p) => ripened.has(p.id));
      for (const crop of new Set(ripe.map((p) => ripened.get(p.id)!))) {
        if (field.plots.some((p) => before.ripe.get(p.id) === crop)) continue;
        const { cell } = nearestCell(
          { cells: ripe.filter((p) => ripened.get(p.id) === crop).map((p) => [p.x, p.y]) },
          viewer.position,
        );
        const label = thingLabel({ kind: crop, cells: field.plots.map((p) => [p.x, p.y]) }, world.places);
        const where = seenFrom(viewer.position, cell);
        events.push(makeEvent({ kind: 'thingChanged', viewer: viewer.id, thingId: field.id, thing: label, change: 'ripe', crop, ...where }, [viewer.id]));
      }
    }
  }
  return events;
}

/**
 * A line said in a conversation: told to its members (messageEvent), and overheard by every CLI
 * player outside it within HEAR_WORDS_BELOW of the speaker. Every path that records a message
 * goes through here (town:say, a built-in agent, a goodbye with a leave).
 */
export function messageEvents(
  conversation: { id: string; participants: string[]; leaver?: string },
  author: string,
  text: string,
  players: Iterable<PlayerLike>,
): RecordedEvent[] {
  const events = [messageEvent(conversation, author, text)];
  const all = [...players];
  const speaker = all.find((p) => p.id === author);
  if (!speaker) return events;
  for (const p of all) {
    if (p.id === author || conversation.participants.includes(p.id) || p.id === conversation.leaver) continue;
    if (!perceives(p) || !sameArea(p, speaker)) continue;
    const d = distance(p.position, speaker.position);
    if (d >= HEAR_WORDS_BELOW) continue;
    events.push(
      makeEvent(
        {
          kind: 'overheard',
          viewer: p.id,
          author,
          conversationId: conversation.id,
          members: conversation.participants,
          text,
          ...seenFrom(p.position, speaker.position),
        },
        [p.id],
      ),
    );
  }
  return events;
}

/** A message stored by a mutation (`town:say`, a built-in agent): told to the others, overheard. */
export async function recordMessage(
  db: DatabaseWriter,
  world: Doc<'worlds'>,
  conversation: Doc<'worlds'>['conversations'][number],
  author: string,
  text: string,
) {
  const events = messageEvents(
    {
      id: conversation.id,
      participants: conversation.participants.map((m) => m.playerId),
      leaver: conversation.leaving?.leaver,
    },
    author,
    text,
    world.players,
  );
  await appendEvents(
    db,
    world._id,
    events,
    (playerId) => {
      const player = world.players.find((p) => p.id === playerId);
      return player && listKey(player);
    },
    scorer(db, world._id, world, Date.now()),
  );
}
