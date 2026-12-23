import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildCloudApp, SERVER_COOKIE, SESSION_COOKIE } from '../src/app.js';
import { loadConfig, type CloudConfig } from '../src/config.js';
import { openDatabase, type DB } from '../src/db/client.js';
import { RelayClient } from '../../backend/src/services/relay-client.js';
import type {} from '../../backend/src/app.js';

// An update of the account service: it stops and starts again while people watch through it.
let dir: string;
let config: CloudConfig;
let db: DB;
let cloud: FastifyInstance | null;
let port = 0;
let home: http.Server;
let client: RelayClient;
let asked: string[];

const listen = async (holdMs = 5000) => {
  db = openDatabase(config.dbPath);
  cloud = await buildCloudApp(config, db, { relayHoldMs: holdMs });
  await cloud.listen({ port, host: '127.0.0.1' });
  port = (cloud.server.address() as AddressInfo).port;
};
const stop = async () => {
  await cloud?.close();
  cloud = null;
  db.$client.close();
};

function get(host: string, urlPath: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, agent: false, headers: { host, ...headers } }, (res) => {
      let body = '';
      res.on('data', (c: Buffer) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

const until = async (check: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidalune-update-'));
  const frontend = path.join(dir, 'frontend');
  fs.mkdirSync(path.join(frontend, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(frontend, 'index.html'), '<!doctype html><title>Vidalune</title>');
  port = 0;
  config = loadConfig({ DATA_DIR: dir, PUBLIC_URL: 'http://relay.test', TRUST_PROXY: '1', FRONTEND_DIR: frontend });
  await listen();
  asked = [];
  home = http.createServer((req, res) => {
    asked.push(req.url ?? '');
    // One that never answers by itself: a page waiting for news.
    if (req.url === '/api/wait') return;
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"home":true}');
  });
  await new Promise<void>((r) => home.listen(0, '127.0.0.1', () => r()));
  client = new RelayClient({ cloudUrl: `http://127.0.0.1:${port}`, localPort: (home.address() as AddressInfo).port });
});
afterEach(async () => {
  client.stop();
  if (cloud) await stop();
  home.closeAllConnections();
  await new Promise<void>((r) => home.close(() => r()));
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A server linked to an account that opened it in its browser. */
async function watching() {
  const app = cloud!;
  const reg = (await app.inject({ method: 'POST', url: '/api/server/register', payload: { name: 'Thuis', version: '0.20.59' } })).json();
  const auth = `Server ${reg.id}:${reg.secret}`;
  const signUp = await app.inject({ method: 'POST', url: '/api/account', payload: { email: 'kijker@example.com', password: 'correct-horse' } });
  const session = `${SESSION_COOKIE}=${signUp.cookies.find((c) => c.name === SESSION_COOKIE)!.value}`;
  const { code } = (await app.inject({ method: 'POST', url: '/api/server/code', headers: { authorization: auth } })).json();
  await app.inject({ method: 'POST', url: '/api/link', headers: { cookie: session }, payload: { code } });
  const relay = (await app.inject({ method: 'POST', url: '/api/server/relay', headers: { authorization: auth }, payload: { enabled: true } })).json();
  client.start(auth);
  await until(() => app.relay.connected(reg.id));
  return { id: reg.id as string, auth, cookie: `${session}; ${SERVER_COOKIE}=${reg.id}`, host: new URL(relay.url).hostname };
}

describe('an update of the account service', () => {
  it('stops at once with servers connected and requests under way', async () => {
    const s = await watching();
    const waiting = get('app.relay.test', '/api/wait', { cookie: s.cookie });
    await until(() => asked.includes('/api/wait'));
    const t = Date.now();
    await stop();
    expect(Date.now() - t).toBeLessThan(1500);
    // Told that the server is away, not that they are signed out.
    expect(await waiting).toMatchObject({ status: 502, body: expect.stringContaining('"relay":"offline"') });
  });

  it('lets a request right after the restart wait until the server is back', async () => {
    const s = await watching();
    await stop();
    await listen();
    // The server has not come back yet: neither the web interface, the app nor a page gets an error.
    expect(cloud!.relay.connected(s.id)).toBe(false);
    const [web, app, page] = await Promise.all([
      get('app.relay.test', '/api/server/info', { cookie: s.cookie }),
      get(s.host, '/api/server/info'),
      get('app.relay.test', '/movies/1', { cookie: s.cookie, accept: 'text/html' }),
    ]);
    expect(web).toMatchObject({ status: 200, body: '{"home":true}' });
    expect(app).toMatchObject({ status: 200, body: '{"home":true}' });
    expect(page).toMatchObject({ status: 200, body: expect.stringContaining('<title>Vidalune</title>') });
  });

  it('says that a server stays away, never that the visitor is signed out', async () => {
    const s = await watching();
    await stop();
    client.stop();
    await listen(100);
    const web = await get('app.relay.test', '/api/auth/me', { cookie: s.cookie });
    expect(web.status).toBe(502);
    expect(JSON.parse(web.body)).toMatchObject({ relay: 'offline' });
    // Signed out for real is still that.
    expect((await get('app.relay.test', '/api/auth/me')).status).toBe(401);
    expect((await get('app.relay.test', '/api/auth/me', { cookie: s.cookie.split(';')[0]! })).status).toBe(401);
  });

  it('does not wait for a server that was turned off on purpose, or a visitor who left', async () => {
    const s = await watching();
    cloud!.relay.drop(s.id);
    const t = Date.now();
    expect(await cloud!.relay.ready(s.id)).toBe(false);
    expect(Date.now() - t).toBeLessThan(500);
    // Never heard of: nothing to wait for either.
    expect(await cloud!.relay.ready('unknown')).toBe(false);
  });

  it('answers a script of the version before as missing, not with the page', async () => {
    const s = await watching();
    expect((await get('app.relay.test', '/assets/Player-old.js', { cookie: s.cookie })).status).toBe(404);
  });
});
