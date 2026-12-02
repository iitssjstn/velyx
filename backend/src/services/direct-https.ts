import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { createHash, createPrivateKey, createPublicKey, randomUUID, X509Certificate } from 'node:crypto';
import * as acme from 'acme-client';
import type { FastifyInstance } from 'fastify';
import type { CloudService } from './cloud.js';
import { castPath } from './cast.js';
import { createLogger } from '../logger.js';

const log = createLogger('direct-https');
const CHECK_MS = 60_000;
const RENEW_BEFORE_MS = 30 * 24 * 60 * 60_000;
const INITIAL_RETRY_MS = 30_000;
const MAX_RETRY_MS = 6 * 60 * 60_000;
const PENDING_POLL_MS = 10_000;
/** After a refused request for the home name: ask again this much later (the direct name keeps working). */
const HOME_RETRY_MS = 6 * 60 * 60_000;
export const DIRECT_HEALTH_PATH = '/api/server/direct/health';
const FORWARDED_HEADERS = [
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-forwarded-port',
  'x-forwarded-server',
  'x-real-ip',
  'cf-connecting-ip',
  'true-client-ip',
  'x-client-ip',
  'x-cluster-client-ip',
];

/** The account service is still issuing the certificate; not a failure. */
class CertificatePending extends Error {}

/** HTTPS media-only listener on the forwarded TCP port; TLS keys stay in the server data directory. */
/**
 * What the direct HTTPS port answers (always with a cast token): only what a cast may open, also its
 * artwork (the TV shows the poster from this same address).
 */
export function servesDirect(pathname: string): boolean {
  return castPath(pathname) !== null;
}

export class DirectHttpsService {
  private listener: https.Server | null = null;
  private hostname: string | null = null;
  /** The names the certificate in use is for: the direct name, and the home name once it has it. */
  private names: string[] = [];
  /** When to ask again for a certificate with the home name after a refusal. */
  private homeRetryAt = 0;
  private timer: NodeJS.Timeout | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private working: Promise<void> | null = null;
  private retryAt = 0;
  private retryMs = INITIAL_RETRY_MS;

  constructor(
    private readonly options: {
      app: FastifyInstance;
      cloud: CloudService;
      dataDir: string;
      port: number;
      host: string;
      fetchImpl?: typeof fetch;
      now?: () => number;
    },
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.refresh(), CHECK_MS);
    this.timer.unref();
    void this.refresh();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.timer = null;
    this.pollTimer = null;
    this.listener?.close();
    this.listener = null;
    this.hostname = null;
  }

  refresh(): Promise<void> {
    if ((this.options.now?.() ?? Date.now()) < this.retryAt) return Promise.resolve();
    if (this.working) return this.working;
    this.working = this.refreshOnce().then(() => {
      this.retryAt = 0;
      this.retryMs = INITIAL_RETRY_MS;
    }).catch((err) => {
      if (err instanceof CertificatePending) {
        log.info('Waiting for the Vidalune account service to issue the certificate');
        this.pollTimer = setTimeout(() => void this.refresh(), PENDING_POLL_MS);
        this.pollTimer.unref();
        return;
      }
      this.retryAt = (this.options.now?.() ?? Date.now()) + this.retryMs;
      this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS);
      log.warn(`Direct HTTPS setup is waiting; retry scheduled: ${(err as Error).message}`);
    }).finally(() => {
      this.working = null;
    });
    return this.working;
  }

  private async refreshOnce(): Promise<void> {
    const access = this.options.cloud.status().directAccess;
    if (!access?.dnsReady) {
      this.listener?.close();
      this.listener = null;
      this.hostname = null;
      this.names = [];
      this.options.cloud.setDirectTlsReady(false);
      return;
    }

    const keyFile = path.join(this.options.dataDir, 'direct-access', 'tls.key');
    const certFile = path.join(this.options.dataDir, 'direct-access', 'tls.crt');
    // The home name (pointing at the home address) goes in the same certificate, once vidalune.com has one.
    const home = access.home?.hostname ?? null;
    const existing = await this.readPair(keyFile, certFile);
    if (existing && this.certificateMatches(existing.certificate, access.hostname) && this.expiresLater(existing.certificate, RENEW_BEFORE_MS)) {
      await this.listen(access.hostname, existing.key, existing.certificate);
      if (!home || this.covers(existing.certificate, home)) return;
      // A certificate without the home name keeps working meanwhile; a refused request waits a while
      // (vidalune.com allows only a few new certificates a day).
      const now = this.options.now?.() ?? Date.now();
      if (now < this.homeRetryAt) return;
      try {
        await this.issue(access.hostname, home, existing.key, certFile);
        this.homeRetryAt = 0;
      } catch (err) {
        if (err instanceof CertificatePending) throw err;
        this.homeRetryAt = now + HOME_RETRY_MS;
        log.warn(`Could not add the home name to the certificate yet: ${(err as Error).message}`);
      }
      return;
    }

    const privateKey = existing?.key ?? await this.loadOrCreateKey(keyFile);
    await this.issue(access.hostname, home, privateKey, certFile);
  }

  /** Asks vidalune.com for a certificate (for the direct name, and the home name when there is one) and starts using it. */
  private async issue(hostname: string, home: string | null, privateKey: Buffer, certFile: string): Promise<void> {
    const keyId = createHash('sha256').update(createPublicKey(privateKey).export({ type: 'spki', format: 'der' })).digest('hex');
    const [, csr] = await acme.crypto.createCsr({ commonName: hostname, altNames: home ? [hostname, home] : [hostname] }, privateKey);
    const issued = await this.options.cloud.directCertificate(csr.toString(), keyId);
    if ('pending' in issued) throw new CertificatePending();
    if (issued.hostname !== hostname || !this.certificateMatches(issued.certificate, hostname) || !this.matchesKey(issued.certificate, privateKey)) throw new Error('Issued certificate does not match this server hostname and key.');

    await this.atomicWrite(certFile, issued.certificate);
    await this.listen(hostname, privateKey, issued.certificate);
  }

  /** The key is kept before the request, so a retry asks for the certificate of the same key. */
  private async loadOrCreateKey(keyFile: string): Promise<Buffer> {
    try {
      return await fs.promises.readFile(keyFile);
    } catch {
      const key = await acme.crypto.createPrivateEcdsaKey();
      await fs.promises.mkdir(path.dirname(keyFile), { recursive: true });
      await this.atomicWrite(keyFile, key);
      return key;
    }
  }

  private matchesKey(certificate: string, key: Buffer): boolean {
    try {
      return new X509Certificate(certificate).checkPrivateKey(createPrivateKey(key));
    } catch {
      return false;
    }
  }

  private async readPair(keyFile: string, certFile: string): Promise<{ key: Buffer; certificate: string } | null> {
    try {
      return { key: await fs.promises.readFile(keyFile), certificate: await fs.promises.readFile(certFile, 'utf8') };
    } catch {
      return null;
    }
  }

  /** Whether a certificate also names `hostname` (as an alternative name). */
  private covers(certificate: string, hostname: string): boolean {
    try {
      return acme.crypto.readCertificateInfo(certificate).domains.altNames.some((name) => name.toLowerCase() === hostname.toLowerCase());
    } catch {
      return false;
    }
  }

  /** The names a certificate is for (lower case). */
  private namesOf(certificate: string): string[] {
    try {
      const info = acme.crypto.readCertificateInfo(certificate);
      return [...new Set([info.domains.commonName, ...info.domains.altNames].filter(Boolean).map((name) => name.toLowerCase()))];
    } catch {
      return [];
    }
  }

  private certificateMatches(certificate: string, hostname: string): boolean {
    try {
      const info = acme.crypto.readCertificateInfo(certificate);
      return info.domains.commonName.toLowerCase() === hostname.toLowerCase() && info.domains.altNames.some((name) => name.toLowerCase() === hostname.toLowerCase());
    } catch {
      return false;
    }
  }

  private expiresLater(certificate: string, period: number): boolean {
    try {
      return acme.crypto.readCertificateInfo(certificate).notAfter.getTime() > (this.options.now?.() ?? Date.now()) + period;
    } catch {
      return false;
    }
  }

  private async atomicWrite(file: string, content: Buffer | string): Promise<void> {
    const temporary = `${file}.${randomUUID()}.tmp`;
    await fs.promises.writeFile(temporary, content, { flag: 'wx', mode: 0o600 });
    try {
      await fs.promises.rename(temporary, file);
    } catch (err) {
      await fs.promises.rm(temporary, { force: true });
      throw err;
    }
  }

  private async listen(hostname: string, key: Buffer, certificate: string): Promise<void> {
    // Answers to the direct name and, once the certificate has it, the home name.
    const home = this.options.cloud.status().directAccess?.home?.hostname ?? null;
    this.names = this.namesOf(certificate);
    this.options.cloud.setHomeTlsReady(!!home && this.names.includes(home.toLowerCase()));
    if (this.listener && this.hostname === hostname) {
      this.listener.setSecureContext({ key, cert: certificate });
      this.options.cloud.setDirectTlsReady(true);
      return;
    }
    this.listener?.close();
    this.listener = null;
    this.hostname = null;
    const server = https.createServer({ key, cert: certificate }, (request, reply) => {
      const host = String(request.headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
      if (host !== hostname.toLowerCase() && !this.names.includes(host)) {
        reply.writeHead(421).end();
        return;
      }
      if ((request.method === 'GET' || request.method === 'HEAD') && request.url?.split('?', 1)[0] === DIRECT_HEALTH_PATH) {
        reply.writeHead(204, { 'Cache-Control': 'no-store' }).end();
        return;
      }
      const directUrl = new URL(request.url ?? '/', `https://${hostname}`);
      if (!directUrl.searchParams.get('cast')) {
        reply.writeHead(401, { 'Cache-Control': 'no-store' }).end();
        return;
      }
      for (const header of FORWARDED_HEADERS) delete request.headers[header];
      delete request.headers.cookie;
      delete request.headers.authorization;
      if (!servesDirect(directUrl.pathname)) {
        reply.writeHead(404).end();
        return;
      }
      this.options.app.routing(request, reply);
    });
    await new Promise<void>((resolve, reject) => {
      const failed = (err: Error) => {
        server.off('listening', ready);
        server.close();
        reject(err);
      };
      const ready = () => {
        server.off('error', failed);
        resolve();
      };
      server.once('error', failed);
      server.once('listening', ready);
      server.listen(this.options.port, this.options.host);
    });
    server.on('error', (err) => {
      log.error(`Direct HTTPS listener failed on port ${this.options.port}`, err);
      this.options.cloud.setDirectTlsReady(false);
    });
    this.listener = server;
    this.hostname = hostname;
    this.options.cloud.setDirectTlsReady(true);
    log.info(`Direct HTTPS listener started on port ${this.options.port}`);
  }
}