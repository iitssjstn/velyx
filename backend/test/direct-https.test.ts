import fs from 'node:fs';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import * as acme from 'acme-client';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { DirectHttpsService, servesDirect } from '../src/services/direct-https.js';
import type { CloudService } from '../src/services/cloud.js';

let dir: string;
let service: DirectHttpsService | undefined;
afterEach(() => {
  service?.stop();
  service = undefined;
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

describe('direct HTTPS certificate request', () => {
  it('keeps its key and asks again for the same key while the certificate is pending', async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidalune-direct-https-'));
    const requests: string[] = [];
    const cloud = {
      status: () => ({ directAccess: { dnsReady: true, hostname: 'server.media.example.com' } }),
      directCertificate: vi.fn(async (_csr: string, keyId: string) => {
        requests.push(keyId);
        return { pending: true as const };
      }),
      setDirectTlsReady: vi.fn(),
    } as unknown as CloudService;
    service = new DirectHttpsService({ app: {} as FastifyInstance, cloud, dataDir: dir, port: 0, host: '127.0.0.1' });

    await service.refresh();
    await service.refresh();

    expect(requests).toHaveLength(2);
    expect(requests[0]).toMatch(/^[a-f0-9]{64}$/);
    expect(requests[1]).toBe(requests[0]);
    expect(fs.existsSync(path.join(dir, 'direct-access', 'tls.key'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'direct-access', 'tls.crt'))).toBe(false);
  });
});

describe('what the direct port answers', () => {
  it('serves what a cast opens, also the poster the TV shows, and nothing else', () => {
    expect(servesDirect('/api/media/3/hls/index.m3u8')).toBe(true);
    expect(servesDirect('/api/subtitles/4.vtt')).toBe(true);
    expect(servesDirect('/api/images/w342/abc.jpg')).toBe(true);
    expect(servesDirect('/api/cast/progress')).toBe(true);
    expect(servesDirect('/api/movies/3')).toBe(false);
    expect(servesDirect('/api/auth/login')).toBe(false);
  });
});

describe('the home name in the direct certificate', () => {
  const primary = 'server.media.example.com';
  const home = 'server-home.media.example.com';
  /** Signs a request like vidalune.com would (with a throwaway authority), keeping its names. */
  const sign = (csr: string) => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'vidalune-ca-'));
    try {
      fs.writeFileSync(path.join(work, 'req.csr'), csr);
      execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', path.join(work, 'ca.key'), '-out', path.join(work, 'ca.crt'), '-subj', '/CN=Test CA', '-days', '2'], { stdio: 'ignore' });
      execFileSync('openssl', ['x509', '-req', '-in', path.join(work, 'req.csr'), '-CA', path.join(work, 'ca.crt'), '-CAkey', path.join(work, 'ca.key'), '-CAcreateserial', '-days', '90', '-copy_extensions', 'copy', '-out', path.join(work, 'out.crt')], { stdio: 'ignore' });
      return fs.readFileSync(path.join(work, 'out.crt'), 'utf8');
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  };
  const ask = (port: number, host: string) => new Promise<number>((resolve, reject) => {
    const request = https.request({ host: '127.0.0.1', port, path: '/api/server/direct/health', method: 'HEAD', servername: host, headers: { host }, rejectUnauthorized: false }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    request.on('error', reject);
    request.end();
  });

  it('adds the home name once vidalune.com has one, keeps serving meanwhile, and answers to both names', async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidalune-direct-https-'));
    let homeName: string | null = null;
    let refuse = false;
    const names: string[][] = [];
    const homeReady: boolean[] = [];
    const cloud = {
      status: () => ({ directAccess: { dnsReady: true, hostname: primary, home: homeName ? { hostname: homeName } : null } }),
      directCertificate: vi.fn(async (csr: string) => {
        names.push(acme.crypto.readCsrDomains(csr).altNames);
        if (refuse) throw new Error('refused');
        return { hostname: primary, certificate: sign(csr) };
      }),
      setDirectTlsReady: vi.fn(),
      setHomeTlsReady: vi.fn((ready: boolean) => homeReady.push(ready)),
    } as unknown as CloudService;
    let now = 1_000_000;
    service = new DirectHttpsService({ app: {} as FastifyInstance, cloud, dataDir: dir, port: 0, host: '127.0.0.1', now: () => now });

    await service.refresh();
    expect(names).toEqual([[primary]]);
    const { port } = (service as unknown as { listener: https.Server }).listener.address() as { port: number };
    expect(await ask(port, primary)).toBe(204);
    expect(await ask(port, home)).toBe(421);
    expect(homeReady.at(-1)).toBe(false);

    // vidalune.com reports a home name; the request for it is refused: the listener keeps going, and
    // the next minute does not ask again.
    homeName = home;
    refuse = true;
    await service.refresh();
    expect(names.at(-1)).toEqual([primary, home]);
    expect(await ask(port, primary)).toBe(204);
    now += 60_000;
    await service.refresh();
    expect(names).toHaveLength(2);

    // Hours later it gets one with both names, and answers to the home name too.
    refuse = false;
    now += 7 * 60 * 60_000;
    await service.refresh();
    expect(names).toHaveLength(3);
    expect(homeReady.at(-1)).toBe(true);
    expect(await ask(port, home)).toBe(204);
    expect(await ask(port, 'other.example.com')).toBe(421);

    // A certificate that has it is not asked for again.
    now += 60_000;
    await service.refresh();
    expect(names).toHaveLength(3);
  });
});
