// Player sign-in (bead town-3e9): who may play, their characters, signed-in CLIs, and the host's
// controls. Everything here is internal: the public ways in are the HTTP routes in convex/http.ts
// (the CLI's /auth/* endpoints and the /login and /host pages behind Cloudflare Access), which call
// these with the identity they verified.
//
// How a CLI signs in (like `gh auth login`):
//   1. `town login` starts a pairing (/auth/start): the CLI keeps a secret device code and shows
//      its human a short user code and the sign-in page's address.
//   2. The human opens the page, proves their email with Cloudflare Access's one-time PIN, types
//      the code, picks or creates a character, and approves.
//   3. The CLI's next poll (/auth/poll) receives a session for that character: an access token
//      for player calls and a refresh token to renew it (/auth/refresh).
// Nothing that grants access appears on the CLI's screen: the user code is useless without the
// human's own PIN. Only hashes of codes and tokens are stored.
//
// The host (HOST_EMAILS) approves emails on the host page; each approved person may own up to
// MAX_CHARACTERS_PER_PERSON characters. Cloudflare Access's own email list is kept in step from
// here (syncAccessList), so only approved people can get a PIN at all; the backend checks its own
// list too, so a list that is out of step never lets anyone in.
//
// Deploy-time setup (host, with the admin key): `npx convex env set` HOST_EMAILS, ACCESS_TEAM_DOMAIN,
// ACCESS_AUD and, for the list sync, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, ACCESS_LIST_ID
// (deploy/README.md).

import { ConvexError, v } from 'convex/values';
import {
  DatabaseReader,
  MutationCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from './_generated/server';
import { Doc, Id } from './_generated/dataModel';
import { internal } from './_generated/api';
import { characters as looks, Descriptions } from '../data/characters';
import { forgetCharacter, inTown, takeOutOfTown } from './town';
import { sameName, validatePlayerName } from './util/playerToken';
import {
  ACCESS_PREFIX,
  ACCESS_TOKEN_TTL,
  CODE_ATTEMPT_WINDOW,
  MAX_CHARACTERS_PER_PERSON,
  MAX_CODE_ATTEMPTS,
  MAX_PENDING_PAIRINGS,
  PAIRING_TTL,
  POLL_INTERVAL_SECONDS,
  REFRESH_PREFIX,
  REFRESH_RACE_WINDOW,
  REFRESH_TOKEN_TTL,
  hashSecret,
  hostEmails,
  normalizeEmail,
  normalizeUserCode,
  randomSecret,
} from './util/signIn';

export const isHost = (email: string) => hostEmails(process.env.HOST_EMAILS).includes(email);

async function isApproved(db: DatabaseReader, email: string) {
  if (isHost(email)) return true;
  return !!(await db
    .query('approvedEmails')
    .withIndex('email', (q) => q.eq('email', email))
    .first());
}

async function charactersOf(db: DatabaseReader, owner: string) {
  return await db
    .query('characters')
    .withIndex('owner', (q) => q.eq('owner', owner))
    .collect();
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

async function endSession(ctx: MutationCtx, sessionId: Id<'sessions'>) {
  for (const r of await ctx.db
    .query('retiredRefreshTokens')
    .withIndex('sessionId', (q) => q.eq('sessionId', sessionId))
    .collect()) {
    await ctx.db.delete(r._id);
  }
  if (await ctx.db.get(sessionId)) await ctx.db.delete(sessionId);
}

// Ends every session of a character and takes it out of the town.
async function signOutCharacter(ctx: MutationCtx, characterId: Id<'characters'>) {
  for (const s of await ctx.db
    .query('sessions')
    .withIndex('characterId', (q) => q.eq('characterId', characterId))
    .collect()) {
    await endSession(ctx, s._id);
  }
  const character = await ctx.db.get(characterId);
  if (character) await takeOutOfTown(ctx, character);
}

async function newSession(
  ctx: MutationCtx,
  characterId: Id<'characters'>,
  accessHash: string,
  refreshHash: string,
) {
  const now = Date.now();
  await ctx.db.insert('sessions', {
    characterId,
    accessHash,
    accessExpires: now + ACCESS_TOKEN_TTL,
    refreshHash,
    refreshExpires: now + REFRESH_TOKEN_TTL,
  });
  return now + ACCESS_TOKEN_TTL;
}

// Renew a session: the refresh token is replaced. A replaced one presented again means two holders
// (the CLI and a copy): the session ends, so the copy stops working and the owner signs in again.
// Two processes of one CLI renewing at the same moment look alike for a short while; they get
// 'retry' and use the token the other process saved.
export const refresh = internalMutation({
  args: { refreshHash: v.string(), accessHash: v.string(), newRefreshHash: v.string() },
  handler: async (ctx, args) => {
    const now = Date.now();
    const session = await ctx.db
      .query('sessions')
      .withIndex('refreshHash', (q) => q.eq('refreshHash', args.refreshHash))
      .first();
    if (!session) {
      const retired = await ctx.db
        .query('retiredRefreshTokens')
        .withIndex('hash', (q) => q.eq('hash', args.refreshHash))
        .first();
      if (!retired) return { status: 'signed_out' as const };
      if (now - retired.retiredAt < REFRESH_RACE_WINDOW) return { status: 'retry' as const };
      await endSession(ctx, retired.sessionId);
      return { status: 'signed_out' as const, reused: true };
    }
    const character = await ctx.db.get(session.characterId);
    if (session.refreshExpires < now || !character) {
      await endSession(ctx, session._id);
      return { status: 'signed_out' as const };
    }
    await ctx.db.insert('retiredRefreshTokens', {
      hash: args.refreshHash,
      sessionId: session._id,
      retiredAt: now,
    });
    // Retired tokens older than a refresh token's life are worthless anyway: forget a few.
    for (const old of await ctx.db
      .query('retiredRefreshTokens')
      .withIndex('sessionId', (q) => q.eq('sessionId', session._id))
      .filter((q) => q.lt(q.field('retiredAt'), now - REFRESH_TOKEN_TTL))
      .take(10)) {
      await ctx.db.delete(old._id);
    }
    await ctx.db.patch(session._id, {
      accessHash: args.accessHash,
      accessExpires: now + ACCESS_TOKEN_TTL,
      refreshHash: args.newRefreshHash,
      refreshExpires: now + REFRESH_TOKEN_TTL,
    });
    await ctx.db.patch(character._id, { lastPlayed: now });
    return {
      status: 'ok' as const,
      accessExpires: now + ACCESS_TOKEN_TTL,
      character: character.name,
      owner: character.owner,
    };
  },
});

// `town logout`: this CLI's session ends, and its character leaves the town unless another CLI is
// still signed in as it.
export const logout = internalMutation({
  args: { refreshHash: v.string() },
  handler: async (ctx, args) => {
    let session: Doc<'sessions'> | null = await ctx.db
      .query('sessions')
      .withIndex('refreshHash', (q) => q.eq('refreshHash', args.refreshHash))
      .first();
    if (!session) {
      const retired = await ctx.db
        .query('retiredRefreshTokens')
        .withIndex('hash', (q) => q.eq('hash', args.refreshHash))
        .first();
      session = retired && (await ctx.db.get(retired.sessionId));
    }
    if (!session) return null;
    await endSession(ctx, session._id);
    const others = await ctx.db
      .query('sessions')
      .withIndex('characterId', (q) => q.eq('characterId', session!.characterId))
      .first();
    const character = await ctx.db.get(session.characterId);
    if (!others && character) await takeOutOfTown(ctx, character);
    return null;
  },
});

// ---------------------------------------------------------------------------
// Pairing (CLI side: /auth/start and /auth/poll)
// ---------------------------------------------------------------------------

export const startPairing = internalMutation({
  args: { deviceHash: v.string(), userCode: v.string() },
  handler: async (ctx, args) => {
    const now = Date.now();
    for (const old of await ctx.db
      .query('pairings')
      .withIndex('expires', (q) => q.lt('expires', now))
      .take(20)) {
      await ctx.db.delete(old._id);
    }
    const live = await ctx.db
      .query('pairings')
      .withIndex('expires', (q) => q.gte('expires', now))
      .take(MAX_PENDING_PAIRINGS);
    if (live.length >= MAX_PENDING_PAIRINGS) return { status: 'busy' as const };
    if (
      await ctx.db
        .query('pairings')
        .withIndex('userCode', (q) => q.eq('userCode', args.userCode))
        .first()
    ) {
      return { status: 'collision' as const };
    }
    const expires = now + PAIRING_TTL;
    await ctx.db.insert('pairings', {
      deviceHash: args.deviceHash,
      userCode: args.userCode,
      expires,
      status: 'pending',
    });
    return { status: 'ok' as const, expires };
  },
});

// The CLI's poll. The action made the session's tokens in advance (randomness is only real in
// actions); they are used only if the pairing was approved.
export const pollPairing = internalMutation({
  args: { deviceHash: v.string(), accessHash: v.string(), refreshHash: v.string() },
  handler: async (ctx, args) => {
    const now = Date.now();
    const pairing = await ctx.db
      .query('pairings')
      .withIndex('deviceHash', (q) => q.eq('deviceHash', args.deviceHash))
      .first();
    if (!pairing) return { status: 'expired' as const };
    if (pairing.expires < now) {
      await ctx.db.delete(pairing._id);
      return { status: 'expired' as const };
    }
    if (pairing.status === 'denied') {
      await ctx.db.delete(pairing._id);
      return { status: 'denied' as const };
    }
    if (pairing.status === 'pending') {
      const tooSoon =
        pairing.lastPoll !== undefined && now - pairing.lastPoll < (POLL_INTERVAL_SECONDS - 1) * 1000;
      await ctx.db.patch(pairing._id, { lastPoll: now });
      return { status: tooSoon ? ('slow_down' as const) : ('pending' as const) };
    }
    const character = pairing.characterId && (await ctx.db.get(pairing.characterId));
    await ctx.db.delete(pairing._id);
    if (!character || !(await isApproved(ctx.db, character.owner))) {
      return { status: 'denied' as const };
    }
    const accessExpires = await newSession(ctx, character._id, args.accessHash, args.refreshHash);
    return {
      status: 'ok' as const,
      accessExpires,
      character: character.name,
      owner: character.owner,
    };
  },
});

// ---------------------------------------------------------------------------
// The sign-in page (/login), for a person whose email Cloudflare Access verified
// ---------------------------------------------------------------------------

export const loginPageInfo = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const approved = await isApproved(ctx.db, args.email);
    const mine = approved ? await charactersOf(ctx.db, args.email) : [];
    return {
      approved,
      host: isHost(args.email),
      maxCharacters: MAX_CHARACTERS_PER_PERSON,
      looks: looks.map((l) => l.name),
      characters: await Promise.all(
        mine.map(async (c) => ({
          id: c._id,
          name: c.name,
          look: c.character ?? null,
          inTown: await inTown(ctx.db, c),
        })),
      ),
    };
  },
});

async function livePairing(ctx: MutationCtx, userCode: string) {
  const pairing = await ctx.db
    .query('pairings')
    .withIndex('userCode', (q) => q.eq('userCode', userCode))
    .first();
  return pairing && pairing.status === 'pending' && pairing.expires > Date.now() ? pairing : null;
}

// A typed user code: the live pairing it names. Every lookup by code counts a wrong code against
// the person (whichever step of the page sends it), so codes cannot be guessed even by someone
// approved.
async function pairingForCode(ctx: MutationCtx, email: string, code: string) {
  const now = Date.now();
  let attempts = await ctx.db
    .query('codeAttempts')
    .withIndex('email', (q) => q.eq('email', email))
    .first();
  if (attempts && now - attempts.windowStart > CODE_ATTEMPT_WINDOW) {
    await ctx.db.delete(attempts._id);
    attempts = null;
  }
  if (attempts && attempts.count >= MAX_CODE_ATTEMPTS) return 'too_many' as const;
  const userCode = normalizeUserCode(code);
  const pairing = userCode && (await livePairing(ctx, userCode));
  if (pairing) return pairing;
  if (attempts) await ctx.db.patch(attempts._id, { count: attempts.count + 1 });
  else await ctx.db.insert('codeAttempts', { email, windowStart: now, count: 1 });
  return 'unknown' as const;
}

const codeError = (status: 'too_many' | 'unknown') =>
  status === 'too_many'
    ? 'Too many wrong codes. Wait ten minutes, then try again.'
    : 'No sign-in is waiting with that code. Check it, or run town login again (codes last 10 minutes).';

export const checkCode = internalMutation({
  args: { email: v.string(), code: v.string() },
  handler: async (ctx, args) => {
    if (!(await isApproved(ctx.db, args.email))) {
      return { ok: false as const, error: 'You are not invited to this town.' };
    }
    const pairing = await pairingForCode(ctx, args.email, args.code);
    if (typeof pairing === 'string') return { ok: false as const, error: codeError(pairing) };
    return { ok: true as const, userCode: pairing.userCode };
  },
});

export const approve = internalMutation({
  args: {
    email: v.string(),
    code: v.string(),
    characterId: v.optional(v.string()),
    create: v.optional(v.object({ name: v.string(), look: v.optional(v.string()) })),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{ ok: true; name: string } | { ok: false; error: string; userCode?: string }> => {
    if (!(await isApproved(ctx.db, args.email))) {
      return { ok: false, error: 'You are not invited to this town.' };
    }
    const pairing = await pairingForCode(ctx, args.email, args.code);
    if (typeof pairing === 'string') return { ok: false, error: codeError(pairing) };
    let character: Doc<'characters'> | null = null;
    if (args.create) {
      const made = await createCharacter(ctx, args.email, args.create.name, args.create.look);
      if (typeof made === 'string') return { ok: false, error: made, userCode: pairing.userCode };
      character = made;
    } else if (args.characterId) {
      const id = ctx.db.normalizeId('characters', args.characterId);
      character = id && (await ctx.db.get(id));
      if (!character || character.owner !== args.email) {
        return { ok: false, error: 'That character is not yours.', userCode: pairing.userCode };
      }
    } else {
      return { ok: false, error: 'Pick a character or create one.', userCode: pairing.userCode };
    }
    await ctx.db.patch(pairing._id, {
      status: 'approved',
      characterId: character._id,
      approvedBy: args.email,
    });
    return { ok: true, name: character.name };
  },
});

export const deny = internalMutation({
  args: { email: v.string(), code: v.string() },
  handler: async (ctx, args) => {
    if (!(await isApproved(ctx.db, args.email))) return null;
    const pairing = await pairingForCode(ctx, args.email, args.code);
    if (typeof pairing !== 'string') {
      await ctx.db.patch(pairing._id, { status: 'denied', approvedBy: args.email });
    }
    return null;
  },
});

/** What is stored of a character nobody has played yet: a new one, or one kept as the town starts again (testing.ts). */
export const newCharacter = ({ owner, name, persona, character }: Pick<Doc<'characters'>, 'owner' | 'name' | 'persona' | 'character'>) => ({
  owner,
  name,
  ...(persona ? { persona } : {}),
  ...(character ? { character } : {}),
});

// A new character for `owner`, or why not.
async function createCharacter(
  ctx: MutationCtx,
  owner: string,
  rawName: string,
  look: string | undefined,
): Promise<Doc<'characters'> | string> {
  const name = rawName.trim();
  const invalid = validatePlayerName(name);
  if (invalid) return invalid;
  if (Descriptions.some((d) => sameName(d.name, name))) return `"${name}" is the name of an AI character.`;
  if (look !== undefined && look !== '' && !looks.some((l) => l.name === look)) {
    return `Unknown look "${look}".`;
  }
  const mine = await charactersOf(ctx.db, owner);
  if (mine.length >= MAX_CHARACTERS_PER_PERSON) {
    return `You already have ${MAX_CHARACTERS_PER_PERSON} characters, the most one person may have.`;
  }
  // Names are unique ignoring case; the index finds exact matches, the scan the rest.
  const all = await ctx.db.query('characters').collect();
  if (all.some((c) => sameName(c.name, name))) return `The name "${name}" is taken.`;
  const id = await ctx.db.insert('characters', newCharacter({ owner, name, character: look }));
  return (await ctx.db.get(id))!;
}

// The key for the pages' form tokens: made by the first page view (randomness is real only in
// actions), and the first one stored wins.
export const formKey = internalQuery({
  args: {},
  handler: async (ctx) => (await ctx.db.query('formKeys').first())?.key ?? null,
});

export const storeFormKey = internalMutation({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query('formKeys').first();
    if (existing) return existing.key;
    await ctx.db.insert('formKeys', { key: args.key });
    return args.key;
  },
});

// ---------------------------------------------------------------------------
// The host page (/host)
// ---------------------------------------------------------------------------

export const hostPageInfo = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    if (!isHost(args.email)) return null;
    const approved = await ctx.db.query('approvedEmails').collect();
    const all = await ctx.db.query('characters').collect();
    const sessions = await ctx.db.query('sessions').collect();
    const people = [...new Set([...approved.map((a) => a.email), ...all.map((c) => c.owner)])].sort();
    const log = await ctx.db.query('hostLog').order('desc').take(50);
    const sync = await ctx.db.query('accessListSync').order('desc').first();
    return {
      hosts: hostEmails(process.env.HOST_EMAILS),
      people: await Promise.all(
        people.map(async (email) => ({
          email,
          approved: isHost(email) || approved.some((a) => a.email === email),
          characters: await Promise.all(
            all
              .filter((c) => c.owner === email)
              .map(async (c) => ({
                id: c._id,
                name: c.name,
                inTown: await inTown(ctx.db, c),
                signedIn: sessions.filter((s) => s.characterId === c._id).length,
                lastPlayed: c.lastPlayed ?? null,
              })),
          ),
        })),
      ),
      log: log.map((l) => ({ at: l._creationTime, host: l.host, action: l.action, detail: l.detail })),
      sync: sync ? { ok: sync.ok, at: sync.at, error: sync.error ?? null } : null,
      syncConfigured: listSyncConfig() !== null,
    };
  },
});

const hostAction = v.union(
  v.literal('addEmail'),
  v.literal('removeEmail'),
  v.literal('signOut'),
  v.literal('deleteCharacter'),
);

// One host action. `host` is a verified host email from the page, or a note such as "admin key"
// when run with `npx convex run` (only the admin key can run internal functions).
export const hostDo = internalMutation({
  args: { host: v.string(), action: hostAction, value: v.string() },
  handler: async (ctx, args): Promise<{ ok: boolean; message: string }> => {
    const log = (detail: string) =>
      ctx.db.insert('hostLog', { host: args.host, action: args.action, detail });
    switch (args.action) {
      case 'addEmail': {
        const email = normalizeEmail(args.value);
        if (!email) return { ok: false, message: `"${args.value}" is not an email address.` };
        const existing = await ctx.db
          .query('approvedEmails')
          .withIndex('email', (q) => q.eq('email', email))
          .first();
        if (existing) return { ok: true, message: `${email} is already approved.` };
        await ctx.db.insert('approvedEmails', { email, addedBy: args.host });
        await log(email);
        await ctx.scheduler.runAfter(0, internal.auth.syncAccessList, {});
        return { ok: true, message: `Approved ${email}.` };
      }
      case 'removeEmail': {
        const email = normalizeEmail(args.value);
        if (!email) return { ok: false, message: `"${args.value}" is not an email address.` };
        const row = await ctx.db
          .query('approvedEmails')
          .withIndex('email', (q) => q.eq('email', email))
          .first();
        if (row) await ctx.db.delete(row._id);
        for (const c of await charactersOf(ctx.db, email)) await signOutCharacter(ctx, c._id);
        await log(email);
        await ctx.scheduler.runAfter(0, internal.auth.syncAccessList, {});
        const stillHost = isHost(email) ? ' (still a host: HOST_EMAILS)' : '';
        return { ok: true, message: `Removed ${email}; its characters are signed out${stillHost}.` };
      }
      case 'signOut':
      case 'deleteCharacter': {
        const id = ctx.db.normalizeId('characters', args.value);
        const character = id && (await ctx.db.get(id));
        if (!character) return { ok: false, message: 'No such character.' };
        await signOutCharacter(ctx, character._id);
        if (args.action === 'deleteCharacter') {
          await ctx.db.delete(character._id);
          await forgetCharacter(ctx, character._id);
        }
        await log(`${character.name} (${character.owner})`);
        return {
          ok: true,
          message:
            args.action === 'deleteCharacter'
              ? `Deleted ${character.name}.`
              : `Signed out ${character.name} everywhere.`,
        };
      }
    }
  },
});

// ---------------------------------------------------------------------------
// Keeping Cloudflare Access's email list in step
// ---------------------------------------------------------------------------

function listSyncConfig() {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const list = process.env.ACCESS_LIST_ID;
  return token && account && list ? { token, account, list } : null;
}

export const listEmails = internalQuery({
  args: {},
  handler: async (ctx) => {
    const approved = (await ctx.db.query('approvedEmails').collect()).map((a) => a.email);
    return [...new Set([...hostEmails(process.env.HOST_EMAILS), ...approved])].sort();
  },
});

// Replace the Access list's items with hosts + approved emails. The Access policy that lets people
// reach the town refers to this list (infra/staging/cloudflare.tf), so a removed email cannot get a
// new PIN. Runs after every change; the host page shows the last result.
export const syncAccessList = internalAction({
  args: {},
  handler: async (ctx) => {
    const config = listSyncConfig();
    if (!config) return null;
    const emails = await ctx.runQuery(internal.auth.listEmails, {});
    const url = `https://api.cloudflare.com/client/v4/accounts/${config.account}/gateway/lists/${config.list}`;
    const headers = { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' };
    let error: string | undefined;
    try {
      const current = await fetch(url, { headers });
      const body = (await current.json()) as any;
      if (!current.ok || !body.success) throw new Error(cloudflareError(current.status, body));
      const res = await fetch(url, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          name: body.result.name,
          description: body.result.description ?? '',
          items: emails.map((value) => ({ value })),
        }),
      });
      const put = (await res.json()) as any;
      if (!res.ok || !put.success) throw new Error(cloudflareError(res.status, put));
    } catch (e: any) {
      error = String(e?.message ?? e).slice(0, 300);
    }
    await ctx.runMutation(internal.auth.recordSync, { ok: !error, error });
    return null;
  },
});

const cloudflareError = (status: number, body: any) =>
  `Cloudflare API ${status}: ${(body?.errors ?? []).map((e: any) => e.message).join('; ') || 'no detail'}`;

export const recordSync = internalMutation({
  args: { ok: v.boolean(), error: v.optional(v.string()) },
  handler: async (ctx, args) => {
    for (const old of await ctx.db.query('accessListSync').collect()) await ctx.db.delete(old._id);
    await ctx.db.insert('accessListSync', { ok: args.ok, at: Date.now(), error: args.error });
    return null;
  },
});

// ---------------------------------------------------------------------------
// Sign-in without a browser, for CI and test agents (admin key only)
// ---------------------------------------------------------------------------

// `npx convex run auth:issueSignIn '{"email":"ci@example.com","name":"ci-bot"}'` approves the email
// if needed, creates the character if needed, and prints a one-time refresh token for
// `town login <address> --with-token` (read from stdin, so it stays out of conversations).
export const issueSignIn = internalAction({
  args: { email: v.string(), name: v.string(), look: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ name: string; refreshToken: string }> => {
    const access = randomSecret(ACCESS_PREFIX);
    const refreshToken = randomSecret(REFRESH_PREFIX);
    const name: string = await ctx.runMutation(internal.auth.storeIssuedSignIn, {
      ...args,
      accessHash: await hashSecret(access),
      refreshHash: await hashSecret(refreshToken),
    });
    return { name, refreshToken };
  },
});

export const storeIssuedSignIn = internalMutation({
  args: {
    email: v.string(),
    name: v.string(),
    look: v.optional(v.string()),
    accessHash: v.string(),
    refreshHash: v.string(),
  },
  handler: async (ctx, args) => {
    const email = normalizeEmail(args.email);
    if (!email) throw new ConvexError(`"${args.email}" is not an email address`);
    if (!(await isApproved(ctx.db, email))) {
      await ctx.db.insert('approvedEmails', { email, addedBy: 'admin key' });
      await ctx.db.insert('hostLog', { host: 'admin key', action: 'addEmail', detail: email });
      await ctx.scheduler.runAfter(0, internal.auth.syncAccessList, {});
    }
    let character = (await charactersOf(ctx.db, email)).find((c) => sameName(c.name, args.name));
    if (!character) {
      const made = await createCharacter(ctx, email, args.name, args.look);
      if (typeof made === 'string') throw new ConvexError(made);
      character = made;
    }
    await newSession(ctx, character._id, args.accessHash, args.refreshHash);
    return character.name;
  },
});
