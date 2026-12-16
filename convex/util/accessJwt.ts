// Who is signed in on the sign-in and host pages (bead town-3e9): Cloudflare Access puts its signed
// token (a JWT, RS256) in the Cf-Access-Jwt-Assertion header of every request it lets through. The
// backend verifies it itself (signature against the team's published keys, audience, issuer, time)
// and never trusts an unsigned header, so a request that reaches the backend some other way proves
// nothing. Kept free of Convex server imports so it can be unit tested.

export type AccessConfig = {
  // https://<team>.cloudflareaccess.com (ACCESS_TEAM_DOMAIN). Plain http only for a loopback
  // address: the local stand-in for Access (tools/fake-access).
  teamDomain: string;
  // The Access application's audience tag (ACCESS_AUD).
  audience: string;
};

export function accessConfig(env: Record<string, string | undefined>): AccessConfig | null {
  const teamDomain = env.ACCESS_TEAM_DOMAIN?.trim().replace(/\/+$/, '');
  const audience = env.ACCESS_AUD?.trim();
  if (!teamDomain || !audience) return null;
  let url: URL;
  try {
    url = new URL(teamDomain);
  } catch {
    return null;
  }
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return null;
  return { teamDomain, audience };
}

type Jwk = JsonWebKey & { kid?: string };
type KeyCache = { domain: string; keys: Map<string, CryptoKey>; fetchedAt: number };
let cache: KeyCache | null = null;
const KEYS_TTL = 10 * 60 * 1000;
const REFETCH_GAP = 30 * 1000;

function b64urlBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const b64urlJson = (s: string) => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));

async function loadKeys(config: AccessConfig, fetchImpl: typeof fetch, now: number) {
  const res = await fetchImpl(`${config.teamDomain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Access keys: HTTP ${res.status}`);
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = new Map<string, CryptoKey>();
  for (const jwk of body.keys ?? []) {
    if (!jwk.kid || jwk.kty !== 'RSA') continue;
    const key = await crypto.subtle.importKey(
      'jwk',
      { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    keys.set(jwk.kid, key);
  }
  cache = { domain: config.teamDomain, keys, fetchedAt: now };
  return cache;
}

async function keyFor(kid: string, config: AccessConfig, fetchImpl: typeof fetch, now: number) {
  let c = cache && cache.domain === config.teamDomain ? cache : null;
  if (!c || now - c.fetchedAt > KEYS_TTL) c = await loadKeys(config, fetchImpl, now);
  // A key we have not seen: Access may have rotated its keys. Refetch, but not on every request.
  if (!c.keys.has(kid) && now - c.fetchedAt > REFETCH_GAP) c = await loadKeys(config, fetchImpl, now);
  return c.keys.get(kid) ?? null;
}

export type AccessIdentity = { email: string };

// The signed-in person's email, or null if the token is missing, forged, expired or for another
// application. Tokens from service tokens (no email) are refused: the pages are for people.
export async function verifyAccessJwt(
  token: string | null,
  config: AccessConfig,
  opts: { fetchImpl?: typeof fetch; now?: number } = {},
): Promise<AccessIdentity | null> {
  if (!token || token.length > 8192) return null;
  const now = opts.now ?? Date.now();
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let header: any, payload: any;
  try {
    header = b64urlJson(parts[0]);
    payload = b64urlJson(parts[1]);
  } catch {
    return null;
  }
  if (header?.alg !== 'RS256' || typeof header.kid !== 'string') return null;
  const key = await keyFor(header.kid, config, opts.fetchImpl ?? fetch, now);
  if (!key) return null;
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    b64urlBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!ok) return null;
  const seconds = now / 1000;
  const skew = 60;
  if (typeof payload.exp !== 'number' || payload.exp + skew < seconds) return null;
  if (typeof payload.nbf === 'number' && payload.nbf - skew > seconds) return null;
  if (payload.iss !== config.teamDomain) return null;
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(config.audience)) return null;
  if (typeof payload.email !== 'string' || !payload.email.includes('@')) return null;
  return { email: payload.email.trim().toLowerCase() };
}

// For tests: forget cached keys.
export function resetAccessKeyCache() {
  cache = null;
}
