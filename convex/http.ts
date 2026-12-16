import { httpRouter } from 'convex/server';
import { ConvexError } from 'convex/values';
import { ActionCtx, httpAction } from './_generated/server';
import { internal } from './_generated/api';
import { handleReplicateWebhook } from './music';
import { assertContract } from './contract';
import { accessConfig, verifyAccessJwt } from './util/accessJwt';
import {
  ACCESS_PREFIX,
  DEVICE_PREFIX,
  PAIRING_TTL,
  POLL_INTERVAL_SECONDS,
  REFRESH_PREFIX,
  displayUserCode,
  hashSecret,
  randomSecret,
  randomUserCode,
} from './util/signIn';
import {
  PAGE_HEADERS,
  approvePage,
  approvedPage,
  deniedPage,
  enterCodePage,
  hostPage,
  messagePage,
  notInvitedPage,
} from './signInPages';

const http = httpRouter();
http.route({
  path: '/replicate_webhook',
  method: 'POST',
  handler: handleReplicateWebhook,
});

// ---------------------------------------------------------------------------
// Player sign-in (convex/auth.ts, bead town-3e9). On the public hostname, /auth/* is reachable by
// anyone (the CLI, before it has a sign-in); /login and /host sit behind Cloudflare Access's email
// PIN, and their handlers verify Access's signed token themselves.
// ---------------------------------------------------------------------------

// Where people and CLIs reach these routes: TOWN_SITE_URL if set (a local stand-in for Access sits
// in front, tools/fake-access), else the deployment's site URL.
const siteUrl = () => (process.env.TOWN_SITE_URL || process.env.CONVEX_SITE_URL || '').replace(/\/+$/, '');

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

const MAX_BODY = 4096;

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try {
    const body = JSON.parse(text);
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

const str = (v: unknown, max = 512) => (typeof v === 'string' && v.length <= max ? v : null);

// The contract the CLI needs, checked as on every player call; the refusal has the same shape.
function contractRefusal(body: Record<string, unknown>) {
  try {
    assertContract(str(body.contract, 32) ?? undefined);
    return null;
  } catch (e) {
    if (e instanceof ConvexError) return json({ error: e.data }, 400);
    throw e;
  }
}

const badRequest = () => json({ error: { code: 'BAD_REQUEST', message: 'Bad request' } }, 400);

const tokens = async () => {
  const accessToken = randomSecret(ACCESS_PREFIX);
  const refreshToken = randomSecret(REFRESH_PREFIX);
  return {
    accessToken,
    refreshToken,
    accessHash: await hashSecret(accessToken),
    refreshHash: await hashSecret(refreshToken),
  };
};

http.route({
  path: '/auth/start',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const body = await readJson(request);
    if (!body) return badRequest();
    const refusal = contractRefusal(body);
    if (refusal) return refusal;
    const site = siteUrl();
    if (!site) return json({ error: { code: 'NOT_SET_UP', message: 'Sign-in is not set up on this town.' } }, 503);
    for (let attempt = 0; attempt < 5; attempt++) {
      const deviceCode = randomSecret(DEVICE_PREFIX);
      const userCode = randomUserCode();
      const result = await ctx.runMutation(internal.auth.startPairing, {
        deviceHash: await hashSecret(deviceCode),
        userCode,
      });
      if (result.status === 'busy') {
        return json({ error: { code: 'BUSY', message: 'Too many sign-ins at once. Try again in a few minutes.' } }, 503);
      }
      if (result.status === 'ok') {
        return json({
          deviceCode,
          userCode: displayUserCode(userCode),
          verificationUri: `${site}/login`,
          expiresIn: PAIRING_TTL / 1000,
          interval: POLL_INTERVAL_SECONDS,
        });
      }
    }
    return json({ error: { code: 'BUSY', message: 'Try again.' } }, 503);
  }),
});

http.route({
  path: '/auth/poll',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const body = await readJson(request);
    const deviceCode = body && str(body.deviceCode, 128);
    if (!body || !deviceCode?.startsWith(DEVICE_PREFIX)) return badRequest();
    const refusal = contractRefusal(body);
    if (refusal) return refusal;
    const t = await tokens();
    const result = await ctx.runMutation(internal.auth.pollPairing, {
      deviceHash: await hashSecret(deviceCode),
      accessHash: t.accessHash,
      refreshHash: t.refreshHash,
    });
    if (result.status !== 'ok') return json({ status: result.status });
    return json({
      status: 'ok',
      accessToken: t.accessToken,
      refreshToken: t.refreshToken,
      accessExpires: result.accessExpires,
      character: result.character,
      owner: result.owner,
    });
  }),
});

http.route({
  path: '/auth/refresh',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const body = await readJson(request);
    const refreshToken = body && str(body.refreshToken, 128);
    if (!body || !refreshToken?.startsWith(REFRESH_PREFIX)) return badRequest();
    const refusal = contractRefusal(body);
    if (refusal) return refusal;
    const t = await tokens();
    const result = await ctx.runMutation(internal.auth.refresh, {
      refreshHash: await hashSecret(refreshToken),
      accessHash: t.accessHash,
      newRefreshHash: t.refreshHash,
    });
    if (result.status !== 'ok') return json(result);
    return json({
      status: 'ok',
      accessToken: t.accessToken,
      refreshToken: t.refreshToken,
      accessExpires: result.accessExpires,
      character: result.character,
      owner: result.owner,
    });
  }),
});

http.route({
  path: '/auth/logout',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const body = await readJson(request);
    const refreshToken = body && str(body.refreshToken, 128);
    if (!body || !refreshToken?.startsWith(REFRESH_PREFIX)) return badRequest();
    await ctx.runMutation(internal.auth.logout, { refreshHash: await hashSecret(refreshToken) });
    return json({ status: 'ok' });
  }),
});

// ---------------------------------------------------------------------------
// Pages behind Cloudflare Access
// ---------------------------------------------------------------------------

const html = (body: string, status = 200) => new Response(body, { status, headers: PAGE_HEADERS });

type Visitor = { email: string; csrf: string; csrfAccepted: string[] };

// Form tokens: HMAC of the person's email and a 12-hour window under a key only the backend knows,
// so another site cannot make one. The previous window's token is accepted too.
const FORM_WINDOW = 12 * 60 * 60 * 1000;
async function formTokens(ctx: ActionCtx, email: string) {
  let key = await ctx.runQuery(internal.auth.formKey, {});
  if (!key) key = await ctx.runMutation(internal.auth.storeFormKey, { key: randomSecret('tfk_') });
  const hmac = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const window = Math.floor(Date.now() / FORM_WINDOW);
  const token = async (w: number) => {
    const sig = await crypto.subtle.sign('HMAC', hmac, new TextEncoder().encode(`town-form:${email}:${w}`));
    return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
  };
  return [await token(window), await token(window - 1)];
}

// The person Cloudflare Access signed in, or the page to show instead.
async function visitor(ctx: ActionCtx, request: Request): Promise<Visitor | Response> {
  const config = accessConfig(process.env);
  if (!config) return html(messagePage('Sign-in is not set up', 'This town has no Cloudflare Access settings yet.'), 503);
  const jwt = request.headers.get('Cf-Access-Jwt-Assertion');
  const identity = await verifyAccessJwt(jwt, config);
  if (!identity || !jwt) {
    return html(messagePage('Not signed in', 'Open this page through the town\'s address to sign in with your email.'), 403);
  }
  const csrfAccepted = await formTokens(ctx, identity.email);
  return { email: identity.email, csrf: csrfAccepted[0], csrfAccepted };
}

// A form post must come from these pages: same origin (when the browser says) and our form token.
async function formFrom(request: Request, who: Visitor): Promise<URLSearchParams | null> {
  const origin = request.headers.get('Origin');
  if (origin && origin !== 'null' && origin !== siteUrl()) return null;
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  const form = new URLSearchParams(text);
  return who.csrfAccepted.includes(form.get('csrf') ?? '') ? form : null;
}

const refused = () => html(messagePage('Refused', 'This form was not sent from this page. Reload the page and try again.'), 403);

http.route({
  path: '/login',
  method: 'GET',
  handler: httpAction(async (ctx, request) => {
    const who = await visitor(ctx, request);
    if (who instanceof Response) return who;
    const info = await ctx.runQuery(internal.auth.loginPageInfo, { email: who.email });
    if (!info.approved) return html(notInvitedPage(who.email), 403);
    return html(enterCodePage({ email: who.email, csrf: who.csrf, host: info.host }));
  }),
});

http.route({
  path: '/login',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const who = await visitor(ctx, request);
    if (who instanceof Response) return who;
    const form = await formFrom(request, who);
    if (!form) return refused();
    const info = await ctx.runQuery(internal.auth.loginPageInfo, { email: who.email });
    if (!info.approved) return html(notInvitedPage(who.email), 403);
    const code = (form.get('code') ?? '').slice(0, 16);
    const step = form.get('step');
    const showApprove = async (userCode: string, error?: string) => {
      const fresh = await ctx.runQuery(internal.auth.loginPageInfo, { email: who.email });
      return html(
        approvePage({
          email: who.email,
          csrf: who.csrf,
          code: displayUserCode(userCode),
          characters: fresh.characters,
          maxCharacters: fresh.maxCharacters,
          looks: fresh.looks,
          error,
        }),
      );
    };
    if (step === 'code') {
      const checked = await ctx.runMutation(internal.auth.checkCode, { email: who.email, code });
      if (checked.ok) return showApprove(checked.userCode);
      return html(enterCodePage({ email: who.email, csrf: who.csrf, host: info.host, error: checked.error }));
    }
    if (step === 'deny') {
      await ctx.runMutation(internal.auth.deny, { email: who.email, code });
      return html(deniedPage(who.email));
    }
    if (step === 'approve') {
      const choice = form.get('characterId') ?? '';
      const result = await ctx.runMutation(internal.auth.approve, {
        email: who.email,
        code,
        ...(choice === 'new'
          ? { create: { name: (form.get('newName') ?? '').slice(0, 64), look: form.get('look') ?? undefined } }
          : { characterId: choice.slice(0, 64) }),
      });
      if (result.ok) return html(approvedPage(who.email, result.name));
      if (result.userCode) return showApprove(result.userCode, result.error);
      return html(enterCodePage({ email: who.email, csrf: who.csrf, host: info.host, error: result.error }));
    }
    return refused();
  }),
});

http.route({
  path: '/host',
  method: 'GET',
  handler: httpAction(async (ctx, request) => {
    const who = await visitor(ctx, request);
    if (who instanceof Response) return who;
    const info = await ctx.runQuery(internal.auth.hostPageInfo, { email: who.email });
    if (!info) return html(messagePage('Hosts only', 'This page is for the town\'s hosts.', who.email), 403);
    return html(hostPage({ email: who.email, csrf: who.csrf, info }));
  }),
});

http.route({
  path: '/host',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const who = await visitor(ctx, request);
    if (who instanceof Response) return who;
    const before = await ctx.runQuery(internal.auth.hostPageInfo, { email: who.email });
    if (!before) return html(messagePage('Hosts only', 'This page is for the town\'s hosts.', who.email), 403);
    const form = await formFrom(request, who);
    if (!form) return refused();
    const action = form.get('action');
    if (action !== 'addEmail' && action !== 'removeEmail' && action !== 'signOut' && action !== 'deleteCharacter') {
      return refused();
    }
    const result = await ctx.runMutation(internal.auth.hostDo, {
      host: who.email,
      action,
      value: (form.get('value') ?? '').slice(0, 254),
    });
    const info = await ctx.runQuery(internal.auth.hostPageInfo, { email: who.email });
    return html(hostPage({ email: who.email, csrf: who.csrf, info: info!, message: { ok: result.ok, text: result.message } }));
  }),
});

export default http;
