// The sign-in and host pages trust only a Cloudflare Access token they can verify themselves.
import { resetAccessKeyCache, verifyAccessJwt } from './accessJwt';

const config = { teamDomain: 'https://team.cloudflareaccess.com', audience: 'aud-tag' };
const b64url = (data: Uint8Array | string) =>
  Buffer.from(typeof data === 'string' ? Buffer.from(data) : data).toString('base64url');

// A small key: looking for the primes of one of 2048 bits, as Access has, takes ten times as long, and by chance several seconds.
async function keyPair() {
  return crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 1024, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
}

async function sign(key: CryptoKey, payload: object, kid = 'k1') {
  const head = b64url(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(new Uint8Array(sig))}`;
}

test('only a token signed by the team, for this application and still valid, names a person', async () => {
  resetAccessKeyCache();
  const team = await keyPair();
  const other = await keyPair();
  const jwk = { ...(await crypto.subtle.exportKey('jwk', team.publicKey)), kid: 'k1' };
  const fetchImpl = (async () => new Response(JSON.stringify({ keys: [jwk] }))) as typeof fetch;
  const now = Date.now();
  const claims = { aud: ['aud-tag'], email: 'Sam@Example.com', iss: config.teamDomain, exp: now / 1000 + 600, iat: now / 1000 };
  const verify = (token: string | null) => verifyAccessJwt(token, config, { fetchImpl, now });

  expect(await verify(await sign(team.privateKey, claims))).toEqual({ email: 'sam@example.com' });
  expect(await verify(await sign(other.privateKey, claims))).toBeNull();
  expect(await verify(await sign(team.privateKey, { ...claims, aud: ['another-app'] }))).toBeNull();
  expect(await verify(await sign(team.privateKey, { ...claims, iss: 'https://evil.cloudflareaccess.com' }))).toBeNull();
  expect(await verify(await sign(team.privateKey, { ...claims, exp: now / 1000 - 3600 }))).toBeNull();
  expect(await verify(await sign(team.privateKey, { ...claims, email: undefined, common_name: 'svc' }))).toBeNull();
  expect(await verify(null)).toBeNull();
});
