// What one character lets another do with what is theirs: work their fields, as they do themselves (town-g8u.20), and place furniture of
// their own in their buildings (town-eno.31), which stays whose it is (furnishing.ts).
// Given by hand with `allow`, it stays until it is taken back with `disallow`, whoever is in the town. A job can
// come with it too (town-g8u.22), from when it is taken until it is over; one does not change the other.
//
// It is of the chapter, as what is owed is: the next starts with none. The rules here work on plain data, so the engine and the
// player API decide in the same way.

import { Infer, v } from 'convex/values';
import type { Actor } from './actor';
import { answeredAtOnce, handsOf } from './command';
import type { Town } from './command';
import { isOwn } from './fields';
import { isOpenJob } from './job';
import type { News } from './kept';
import { capital } from './names';
import type { Placed } from './placed';
import type { Owner } from './soil';

// What can be allowed. Another is a literal here, a row in ALLOWED, and its check where the thing is used.
export const allowedWhatValidator = v.union(v.literal('fields'), v.literal('furniture'));
export type AllowedWhat = Infer<typeof allowedWhatValidator>;
/**
 * How each is named by a player, and what whoever is allowed it may do: "work", said before whose it is, and `of`, what of theirs.
 * `given` and `ended`: what else they are told of it; `after`: what its owner is, as they take it back.
 */
export const ALLOWED: Record<AllowedWhat, { names: string[]; may: string; of: string; given: string; ended?: string; after?: string }> = {
  fields: { names: ['fields', 'field'], may: 'work', of: 'fields', given: 'You can plant and harvest there, and what you harvest is in your arms.' },
  furniture: {
    names: ['furniture'],
    may: 'place furniture in',
    of: 'buildings',
    given: 'What you place there stays yours: only you can take it up, or let a bed of it.',
    ended: 'What you have placed there is still yours. They may take it out now, and it is then kept for you at the board.',
    after: 'What they have placed there is still theirs. Next to a piece, town grab takes it out, and it is kept for them at the board.',
  },
};
export const allowedWhatOf = (given: string) => (Object.keys(ALLOWED) as AllowedWhat[]).find((what) => ALLOWED[what].names.includes(given.trim().toLowerCase()));

const partyFields = v.object({ character: v.string(), name: v.string() });
/** `owner`: who gave it; `who`: to whom. Both by character, with their name as it was then. */
export const permissionValidator = v.object({ owner: partyFields, who: partyFields, what: allowedWhatValidator });
export type Permission = Infer<typeof permissionValidator>;

/** That someone was allowed something, or no longer is, as whoever it is about is told (the event `allowed`); `with`: whose it is. */
export const allowedToldValidator = v.object({ news: v.union(v.literal('allowed'), v.literal('disallowed')), with: v.string(), what: allowedWhatValidator });
export type AllowedTold = Infer<typeof allowedToldValidator>;

export const isAllowedNews = (told: News): told is AllowedTold => told.news === 'allowed' || told.news === 'disallowed';

export type Allowing = Pick<Town['world'], 'allowed' | 'jobs'>;
/** All that stands now: what was given by hand, and what goes with a job while it is open (jobs.ts), with its number. */
const standing = ({ allowed, jobs }: Allowing): Array<Permission & { job?: number }> => [
  ...allowed,
  ...jobs.filter((j) => j.access && isOpenJob(j)).map(({ hirer, worker, number }) => ({ owner: hirer, who: worker, what: 'fields' as const, job: number })),
];
const isOf = (p: Permission, owner: string, who: string, what: AllowedWhat) => p.owner.character === owner && p.who.character === who && p.what === what;

/** Whether someone may use what is another's, or their own. */
export const isAllowed = (world: Allowing, owner: string, who: string | undefined, what: AllowedWhat) =>
  who !== undefined && (owner === who || standing(world).some((p) => isOf(p, owner, who, what)));

/** The job that lets someone do so, by their name: that is over with the job, and not with `disallow`. */
export const jobAllowing = (world: Allowing, owner: string, name: string, what: AllowedWhat) =>
  standing(world).find((p) => p.job !== undefined && p.owner.character === owner && p.what === what && p.who.name.toLowerCase() === name.toLowerCase());

/** Which soil someone may work as its owner does. */
export type MayWork = (soil: { owner?: Owner }) => boolean;
export const mayWork = (world: Allowing, who: Pick<Actor, 'human'>): MayWork => (soil) => isOwn(soil, who) || (!!soil.owner && isAllowed(world, soil.owner.character, who.human, 'fields'));

type Furnished = Allowing & { placed: Map<string, Placed> };
/** Whether a piece that is placed is one that someone brought into a building that is not theirs. */
export const isBrought = ({ owner, area }: Pick<Placed, 'owner' | 'area'>) => owner !== undefined && area !== undefined;
/** Whether whose building it is lets whoever brought a piece have it there. */
export const isBroughtByLeave = (world: Allowing & { placed: ReadonlyMap<string, Placed> }, { owner, area }: Pick<Placed, 'owner' | 'area'>) => {
  const host = world.placed.get(area ?? '')?.owner;
  return !!host && !!owner && isAllowed(world, host.character, owner.character, 'furniture');
};
/** Nobody lets a bed in a building whose owner does not let them have it there any more. To be called once a permission is over. */
function lettingOver(world: Furnished) {
  for (const { price, ...piece } of [...world.placed.values()]) if (price !== undefined && isBrought(piece) && !isBroughtByLeave(world, piece)) world.placed.set(piece.id, piece);
}

/** Those that stay, of all that were given by hand. */
function keepOnly(world: Furnished, stays: (p: Permission) => boolean) {
  world.allowed = world.allowed.filter(stays);
  lettingOver(world);
}
/** The chapter is over: nobody lets anyone do anything. */
export const permissionsOver = (world: Furnished) => keepOnly(world, () => false);
/** A character has been deleted: nothing they gave, or were given, is left. */
export const permissionsGone = (world: Furnished, character: string) => keepOnly(world, (p) => p.owner.character !== character && p.who.character !== character);

export type AllowedHappened = { what: 'allowed' | 'disallowed'; permission: Permission };

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** "Rowan may work your fields." */
export const allowedText = (name: string, what: AllowedWhat) => `${name} may ${ALLOWED[what].may} your ${ALLOWED[what].of}.`;
/** To whom it was given: "You may work Edda's fields." */
export const mayText = (owner: string, what: AllowedWhat) => `You may ${ALLOWED[what].may} ${owner}'s ${ALLOWED[what].of}.`;
export const allowedToldText = ({ news, with: owner, what }: AllowedTold) =>
  news === 'allowed'
    ? `${owner} lets you ${ALLOWED[what].may} their ${ALLOWED[what].of}. ${ALLOWED[what].given}`
    : `${owner} no longer lets you ${ALLOWED[what].may} their ${ALLOWED[what].of}.${ALLOWED[what].ended ? ` ${ALLOWED[what].ended}` : ''}`;
/** To whoever took it back. */
export const disallowedText = (name: string, what: AllowedWhat) => `${name} may no longer ${ALLOWED[what].may} your ${ALLOWED[what].of}.${ALLOWED[what].after ? ` ${ALLOWED[what].after}` : ''}`;

/** What someone has allowed others, and what others have allowed them, for their own `look`. */
export function permissionsView(world: Allowing, character: string | undefined) {
  return standing(world).flatMap(({ owner, who, what, job }) => {
    const mine = owner.character === character;
    if (!mine && who.character !== character) return [];
    const text = mine ? allowedText(who.name, what) : mayText(owner.name, what);
    return [{ mine, with: { name: (mine ? who : owner).name }, what, ...(job === undefined ? {} : { job }), text: job === undefined ? text : `${text.slice(0, -1)} while job ${job} is open.` }];
  });
}

export const forJobText = ({ who, job }: { who: Permission['who']; job?: number }, what: AllowedWhat) => `${allowedText(who.name, what).slice(0, -1)} for job ${job}, until you accept it or it is called off.`;

const already = (name: string, what: AllowedWhat) => `${capital(allowedText(name, what).slice(0, -1))} already.`;

// ---------------------------------------------------------------------------
// The commands. Whom it is about is said by their character: they may be out of the town, or leave it, before the engine comes to it.
// ---------------------------------------------------------------------------

const args = { playerId: v.string(), who: partyFields, permits: allowedWhatValidator };
export const permissionCommands = {
  allow: answeredAtOnce({
    args,
    plan: (town, { playerId, who, permits }) => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      const owner = hands.who.human!;
      if (town.world.allowed.some((p) => isOf(p, owner, who.character, permits))) return { ok: false, reason: 'already' } as const;
      return { ok: true, permission: { owner: { character: owner, name: town.nameOf(playerId) }, who, what: permits } } as const;
    },
    apply: ({ world }, _, { permission }): AllowedHappened[] => {
      world.allowed = [...world.allowed, permission];
      return [{ what: 'allowed', permission }];
    },
    refusal: ({ who, permits }) => already(who.name, permits),
  }),
  disallow: answeredAtOnce({
    args,
    plan: (town, { playerId, who, permits }) => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      const permission = town.world.allowed.find((p) => isOf(p, hands.who.human!, who.character, permits));
      return permission ? ({ ok: true, permission } as const) : ({ ok: false, reason: 'notAllowed' } as const);
    },
    apply: ({ world }, _, { permission }): AllowedHappened[] => {
      keepOnly(world, (p) => p !== permission);
      return [{ what: 'disallowed', permission }];
    },
    refusal: ({ who, permits }) => notAllowedText(who.name, permits),
  }),
};
export const notAllowedText = (name: string, what: AllowedWhat) => `You have not allowed ${name} to ${ALLOWED[what].may} your ${ALLOWED[what].of}.`;

/** What waits to be told to someone, with one more: given and taken back before they heard of it, it is no news. */
export function withAllowed(news: News[], told: AllowedTold): News[] {
  const other = news.find((n) => isAllowedNews(n) && n.news !== told.news && n.with === told.with && n.what === told.what);
  return other ? news.filter((n) => n !== other) : [...news, told];
}
