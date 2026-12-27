// Player sign-in (bead town-3e9) through its entry points, against an in-memory database: the
// pairing a CLI and its human go through, renewal, and the host taking access away.
import { approve, checkCode, hostDo, pollPairing, refresh, startPairing } from './auth';
import { join } from './town';
import { SERVED_CONTRACTS } from './contract';
import { hashSecret } from './util/signIn';
import { memoryDb } from './util/memoryDb.forTests';
import { TOWN_EDITION } from './aiTown/edition';

const contract = SERVED_CONTRACTS[0];
const call = (fn: any, ctx: any, args: any) => fn._handler(ctx, args);

function town() {
  const { db, rows } = memoryDb();
  const ctx = { db, scheduler: { runAfter: async () => null } };
  return { ctx, db, rows };
}

async function setUpWorld(db: any) {
  const engineId = await db.insert('engines', { running: true, generationNumber: 0 });
  const worldId = await db.insert('worlds', { nextId: 1, players: [], conversations: [], agents: [] });
  await db.insert('worldStatus', { worldId, engineId, isDefault: true, lastViewed: Date.now(), status: 'running', edition: TOWN_EDITION });
}

// What a CLI does: start a pairing, then poll with tokens made ready in advance.
async function startLogin(ctx: any, n: number) {
  const deviceCode = `tdc_device${n}`;
  const userCode = `CDFGHJK${'MNPQ'[n]}`;
  await call(startPairing, ctx, { deviceHash: await hashSecret(deviceCode), userCode });
  const poll = async () => {
    const t = { access: `tat_access${n}`, refresh: `trt_refresh${n}` };
    const result = await call(pollPairing, ctx, {
      deviceHash: await hashSecret(deviceCode),
      accessHash: await hashSecret(t.access),
      refreshHash: await hashSecret(t.refresh),
    });
    return { ...result, ...t };
  };
  return { userCode: `${userCode.slice(0, 4)}-${userCode.slice(4)}`, poll };
}

beforeEach(() => {
  process.env.HOST_EMAILS = 'host@example.com';
});

test('a CLI signs in once its approved human picks a character, and plays as it', async () => {
  const { ctx, db, rows } = town();
  await setUpWorld(db);
  const login = await startLogin(ctx, 0);
  expect((await login.poll()).status).toBe('pending');

  // A stranger is not let in, even with the right code.
  expect(await call(checkCode, ctx, { email: 'stranger@example.com', code: login.userCode })).toMatchObject({ ok: false });

  await call(hostDo, ctx, { host: 'host@example.com', action: 'addEmail', value: 'Sam@Example.com' });
  expect(await call(checkCode, ctx, { email: 'sam@example.com', code: login.userCode.toLowerCase() })).toMatchObject({ ok: true });
  expect(
    await call(approve, ctx, { email: 'sam@example.com', code: login.userCode, create: { name: 'Sam', look: 'f3' } }),
  ).toEqual({ ok: true, name: 'Sam' });

  const signedIn = await login.poll();
  expect(signedIn).toMatchObject({ status: 'ok', character: 'Sam', owner: 'sam@example.com' });
  // The code works once.
  expect((await login.poll()).status).toBe('expired');

  await call(join, ctx, { token: signedIn.access, contract });
  expect(rows('inputs')[0].args).toMatchObject({ name: 'Sam', character: 'f3' });

  // Up to 3 characters each; names are unique.
  for (const [n, name] of [[1, 'Sam2'], [2, 'Sam3']] as const) {
    const more = await startLogin(ctx, n);
    expect(await call(approve, ctx, { email: 'sam@example.com', code: more.userCode, create: { name } })).toMatchObject({ ok: true });
  }
  const fourth = await startLogin(ctx, 3);
  expect(await call(approve, ctx, { email: 'sam@example.com', code: fourth.userCode, create: { name: 'Sam4' } })).toMatchObject({ ok: false });

  // Guessing codes is cut off after 10 wrong ones.
  for (let i = 0; i < 10; i++) await call(checkCode, ctx, { email: 'sam@example.com', code: 'XXXX-XXXX' });
  expect(await call(checkCode, ctx, { email: 'sam@example.com', code: fourth.userCode })).toMatchObject({
    ok: false,
    error: expect.stringContaining('Too many'),
  });
});

test('renewal replaces the refresh token; a replaced one used again ends the session', async () => {
  const { ctx, db } = town();
  await setUpWorld(db);
  await call(hostDo, ctx, { host: 'host@example.com', action: 'addEmail', value: 'sam@example.com' });
  const login = await startLogin(ctx, 0);
  await call(approve, ctx, { email: 'sam@example.com', code: login.userCode, create: { name: 'Sam' } });
  const first = await login.poll();
  const renew = async (from: string, to: string) =>
    call(refresh, ctx, {
      refreshHash: await hashSecret(from),
      accessHash: await hashSecret(`tat_${to}`),
      newRefreshHash: await hashSecret(to),
    });

  expect(await renew(first.refresh, 'trt_second')).toMatchObject({ status: 'ok', character: 'Sam' });
  // A second process of the same CLI renewing at the same moment is told to retry.
  expect((await renew(first.refresh, 'trt_other')).status).toBe('retry');

  // A copy used later: the whole session ends, for the copy and for the CLI.
  const later = Date.now() + 2 * 60 * 1000;
  const realNow = Date.now;
  Date.now = () => later;
  try {
    expect(await renew(first.refresh, 'trt_thief')).toMatchObject({ status: 'signed_out', reused: true });
    expect((await renew('trt_second', 'trt_third')).status).toBe('signed_out');
    await expect(call(join, ctx, { token: 'tat_trt_second', contract })).rejects.toMatchObject({
      data: { code: 'SIGNED_OUT' },
    });
  } finally {
    Date.now = realNow;
  }
});

test('removing an email signs its characters out at once', async () => {
  const { ctx, db } = town();
  await setUpWorld(db);
  await call(hostDo, ctx, { host: 'host@example.com', action: 'addEmail', value: 'sam@example.com' });
  const login = await startLogin(ctx, 0);
  await call(approve, ctx, { email: 'sam@example.com', code: login.userCode, create: { name: 'Sam' } });
  const signedIn = await login.poll();

  await call(hostDo, ctx, { host: 'host@example.com', action: 'removeEmail', value: 'sam@example.com' });
  await expect(call(join, ctx, { token: signedIn.access, contract })).rejects.toMatchObject({
    data: { code: 'SIGNED_OUT' },
  });
  expect(await call(checkCode, ctx, { email: 'sam@example.com', code: 'CDFG-HJKN' })).toMatchObject({ ok: false });
});
