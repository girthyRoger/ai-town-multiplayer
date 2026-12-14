// deploy/access-proxy.mjs, run as CI runs it: a child process in front of a local target server.
import { ChildProcess, spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';

const ID = 'test-client-id.access';
const SECRET = 'test-client-secret-do-not-log';

let target: http.Server;
let proxy: ChildProcess;
let proxyPort = 0;
let proxyOutput = '';

// The target answers with what it received, and accepts WebSocket-style upgrades by echoing.
function startTarget(): Promise<number> {
  target = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ method: req.method, url: req.url, headers: req.headers, body }));
    });
  });
  target.on('upgrade', (req, socket) => {
    const ok = req.headers['cf-access-client-secret'] === SECRET;
    if (!ok) {
      socket.end('HTTP/1.1 403 Forbidden\r\ncontent-length: 0\r\n\r\n');
      return;
    }
    socket.write('HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\n\r\n');
    socket.on('data', (d) => socket.write(`echo:${d}`));
  });
  return new Promise((resolve) =>
    target.listen(0, '127.0.0.1', () => resolve((target.address() as net.AddressInfo).port)),
  );
}

function startProxy(targetPort: number): Promise<number> {
  proxy = spawn(process.execPath, [path.resolve('deploy/access-proxy.mjs')], {
    env: {
      ...process.env,
      CF_ACCESS_CLIENT_ID: ID,
      CF_ACCESS_CLIENT_SECRET: SECRET,
      ACCESS_PROXY_TARGET: `http://127.0.0.1:${targetPort}`,
      ACCESS_PROXY_PORT: '0',
    },
  });
  proxy.stderr!.on('data', (d) => (proxyOutput += d));
  return new Promise((resolve, reject) => {
    proxy.on('exit', (code) => reject(new Error(`proxy exited ${code}: ${proxyOutput}`)));
    proxy.stdout!.on('data', (d) => {
      proxyOutput += d;
      const m = /127\.0\.0\.1:(\d+)/.exec(proxyOutput);
      if (m) resolve(Number(m[1]));
    });
  });
}

function request(method: string, url: string, body?: string): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: proxyPort, method, path: url, headers: { 'content-type': 'application/json' } },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode!, json: JSON.parse(text) }));
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

beforeAll(async () => {
  const targetPort = await startTarget();
  proxyPort = await startProxy(targetPort);
});

afterAll(() => {
  proxy?.removeAllListeners('exit');
  proxy?.kill();
  target?.close();
});

test('forwards requests with the Access service token added, and never logs it', async () => {
  const { status, json } = await request('POST', '/api/mutation?x=1', '{"path":"town:look"}');
  expect(status).toBe(200);
  expect(json.method).toBe('POST');
  expect(json.url).toBe('/api/mutation?x=1');
  expect(json.body).toBe('{"path":"town:look"}');
  expect(json.headers['cf-access-client-id']).toBe(ID);
  expect(json.headers['cf-access-client-secret']).toBe(SECRET);
  expect(json.headers.host).toMatch(/^127\.0\.0\.1:\d+$/);
  expect(proxyOutput).not.toContain(SECRET);
});

test('forwards WebSocket upgrades with the token and relays both ways', async () => {
  const socket = net.connect(proxyPort, '127.0.0.1');
  socket.write(
    'GET /api/1.0/sync HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
  );
  let received = '';
  await new Promise<void>((resolve, reject) => {
    socket.on('error', reject);
    socket.on('data', (d) => {
      received += d;
      if (received.includes('\r\n\r\n') && !received.includes('echo:')) socket.write('ping');
      if (received.includes('echo:ping')) resolve();
    });
  });
  socket.destroy();
  expect(received).toMatch(/^HTTP\/1\.1 101/);
});
