// The public hostname's backend path allowlist (local.public_backend_paths in cloudflare.tf), read
// from the Terraform file itself: the paths the town CLI and the spectator page use reach the
// backend, and Convex's admin endpoints do not. Its sources are listed in deploy/README.md.
import fs from 'node:fs';
import path from 'node:path';

const tf = fs.readFileSync(path.resolve('infra/modules/town/cloudflare.tf'), 'utf8');
const match = /public_backend_paths\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(tf);
const allowlist = new RegExp(JSON.parse(`"${match![1]}"`));
const siteMatch = /public_site_paths\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(tf);
const siteAllowlist = new RegExp(JSON.parse(`"${siteMatch![1]}"`));
const clientVersion = JSON.parse(
  fs.readFileSync(path.resolve('node_modules/convex/package.json'), 'utf8'),
).version;

test.each([
  ['/api/run/town/look', 'town CLI: a town function'],
  ['/api/run/town/version', 'town CLI: town:version'],
  [`/api/${clientVersion}/sync`, "spectator page's WebSocket (installed convex client)"],
  ['/api/1.52.0-alpha.1/sync', 'a newer client version'],
  ['/api/storage/0f8fad5b-d9cb-469f-a165-70867728950e', 'a stored file (music)'],
])('reaches the backend: %s (%s)', (p) => {
  expect(allowlist.test(p)).toBe(true);
});

test.each([
  '/api/action',
  '/api/function',
  '/api/query_ts',
  '/api/query_at_ts',
  '/api/run_test_function',
  '/api/push_config',
  '/api/deploy2/start_push',
  '/api/check_admin_key',
  '/api/export/request/zip',
  '/api/streaming_import/import_start',
  '/api/v1/openapi.json',
  '/api/storage/upload',
  '/api/sync',
  '/api/1.51.1/sync/extra',
  '/api/query/extra',
  '/api/query',
  '/api/mutation',
  '/api/run/world/worldState',
  '/api/run/messages/listMessages',
  '/api/run/town/../world/worldState',
  '/api/run/town/%2e%2e/world/worldState',
  '/api/run/town//world/worldState',
  '/api/run/town/sub/look',
  '/api/run/town/',
  '/api/run/town:look',
  '/version',
  '/instance_name',
  '/http/replicate_webhook',
  '/.well-known/jwks.json',
  '/ai-town/',
])('does not reach the backend: %s', (p) => {
  expect(allowlist.test(p)).toBe(false);
});

// Sign-in routes go to the backend's site port (HTTP actions); nothing else there does.
test.each(['/auth/start', '/auth/poll', '/auth/refresh', '/auth/logout', '/login', '/host'])(
  'reaches the sign-in routes: %s',
  (p) => {
    expect(siteAllowlist.test(p)).toBe(true);
  },
);

test.each(['/replicate_webhook', '/auth/other', '/login/extra', '/hosts', '/http/login', '/'])(
  'does not reach the site port: %s',
  (p) => {
    expect(siteAllowlist.test(p)).toBe(false);
  },
);
