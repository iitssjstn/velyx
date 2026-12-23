import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyHelmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import { and, desc, eq, gt, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { z, ZodError } from 'zod';
import { DEFAULT_DIRECT_PORT, type CloudConfig, type MailConfig } from './config.js';
import type { DB } from './db/client.js';
import { serviceSettings, accountActivity, accountSessions, accounts, ceoEvents, emailTokens, invites, linkCodes, memberCodes, memberships, servers, tickets } from './db/schema.js';
import { dummyVerify, hashPassword, newLinkCode, newToken, normalizeLinkCode, sha256, verifyPassword } from './crypto.js';
import { isMediaBytesPath, isRelayedMediaBytes, newSlug, rejectRelayedMedia, Relay, relayMessage, type Rewrite } from './relay.js';
import { composeFile, installPage, debInstallScript, installScript } from './install.js';
import { homePage, pickLanguage, privacyPage } from './site.js';
import { Billing, billingRoutes } from './billing.js';
import { Community, communityRoutes } from './community.js';
import { DetectionError, detectionCeoRoutes, detectionRoutes } from './detection.js';
import { SubtitleError, SubtitleProxy, subtitleRoutes } from './subtitles.js';
import { tvdbLogin, tvdbSeries } from './tvdb.js';
import { TmdbProxy, TmdbProxyError, questionKey, tmdbRoutes } from './tmdb.js';
import { CeoError, ceoRoutes } from './ceo.js';
import { CloudflareDns, dnsProblem, publicAddress, type DnsProblem } from './cloudflare-dns.js';
import { DirectCertificateIssuer } from './direct-certificate.js';
import { HOME_SUFFIX, sweepDirectDns } from './direct-dns-cleanup.js';
import { Mailer, MailSettings, MailSettingsError, mailRoutes, mailTemplates, smtpTransport, smtpVerify, type MailMessage, type MailTransport } from './mail.js';

const DAY = 86_400_000;

interface LanEndpoint {
  type: 'lan';
  address: string;
  port: number;
  protocol: 'https';
}

function isPrivateEndpointAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const [first, second] = address.split('.').map(Number);
    return first === 10 || (first === 172 && second! >= 16 && second! <= 31) || (first === 192 && second === 168) || (first === 100 && second! >= 64 && second! <= 127);
  }
  return version === 6 && /^(?:fc|fd)/i.test(address);
}

const localEndpointSchema = z.object({
  type: z.literal('lan'),
  address: z.string().max(45).refine(isPrivateEndpointAddress, 'LAN endpoints must use a private address.'),
  port: z.number().int().min(1).max(65535),
  protocol: z.literal('https'),
});

/** A server's address on its home network: a private IPv4 address (10/8, 172.16/12, 192.168/16) only. */
export function isHomeLanAddress(address: string): boolean {
  if (isIP(address) !== 4) return false;
  const [first, second] = address.split('.').map(Number);
  return first === 10 || (first === 172 && second! >= 16 && second! <= 31) || (first === 192 && second === 168);
}

/** What a server reports about its home network: its address there and the direct listener's port. */
const homeSchema = z.object({
  address: z.string().max(15).refine(isHomeLanAddress, 'The home address must be a private IPv4 address.'),
  port: z.number().int().min(1).max(65535),
}).strict();

function storedLocalEndpoints(value: string): LanEndpoint[] {
  try {
    const parsed = z.array(localEndpointSchema).max(16).safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export const SESSION_COOKIE = 'vl_session';
/**
 * Over https the session cookie is "__Host-": only vidalune.com itself can set it, never another
 * address under it (a relay address, a server's page), so nobody can slip their own session into a
 * visitor's browser. Over plain http (local tests) the browser does not allow that prefix.
 */
export const sessionCookieName = (secure: boolean) => (secure ? `__Host-${SESSION_COOKIE}` : SESSION_COOKIE);
/** app.vidalune.com: the server this browser chose (its pages and API are passed through to it). */
export const SERVER_COOKIE = 'vl_server';
/** app.vidalune.com's own account pages live under this path; everything else is the chosen server. */
export const APP_PREFIX = '/_vl';
/** The web interface on app.vidalune.com gets the same policy as on a Vidalune server itself. */
const appCsp = (directDomain: string, serverUrl?: string | null) => {
  const mediaOrigins = [`https://*.${directDomain}:*`];
  try {
    const serverOrigin = serverUrl ? new URL(serverUrl) : null;
    if (serverOrigin?.protocol === 'https:' && !mediaOrigins.includes(serverOrigin.origin)) mediaOrigins.push(serverOrigin.origin);
  } catch {
    // Ignore invalid server URLs; the automatic direct hostname remains available.
  }
  const mediaSources = mediaOrigins.join(' ');
  return `default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob: ${mediaSources}; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self' https://www.gstatic.com; connect-src 'self' ${mediaSources}; object-src 'none'; frame-src https://www.youtube-nocookie.com; frame-ancestors 'self'; base-uri 'self'; form-action 'self'`;
};
const SESSION_DAYS = 30;
/** The Vidalune app stays signed in longer than a browser. */
const APP_SESSION_DAYS = 180;
const CODE_MINUTES = 10;
/** A ticket to open a server is used within a minute (the browser goes there right away). */
const TICKET_MS = 60_000;
/** How long a code for signing in on a TV works, and how often the TV asks. */
const TV_CODE_MS = 10 * 60_000;
const TV_POLL_SECONDS = 5;
/** Wrong check codes before a code for a TV stops working. */
const TV_CHECK_TRIES = 3;

/**
 * Whether two visitors come from the same network as vidalune.com sees it: the same IPv4 address
 * (one router at home), or the same IPv6 /64.
 */
export function sameNetwork(a: string, b: string): boolean {
  const v4 = (ip: string) => ip.replace(/^::ffff:/i, '');
  if (isIP(v4(a)) === 4 || isIP(v4(b)) === 4) return v4(a) === v4(b);
  const prefix = (ip: string) => expandIpv6(ip)?.slice(0, 4).join(':');
  return isIP(a) === 6 && isIP(b) === 6 && prefix(a) === prefix(b);
}

/** The eight groups of an IPv6 address, written out ("2001:db8::1" → 2001, db8, 0, …, 1). */
function expandIpv6(ip: string): string[] | null {
  const [head, tail] = ip.split('%')[0]!.split('::') as [string, string?];
  const left = head ? head.split(':') : [];
  const right = tail !== undefined && tail !== '' ? tail.split(':') : [];
  const fill = tail === undefined ? 0 : 8 - left.length - right.length;
  const groups = [...left, ...Array<string>(Math.max(0, fill)).fill('0'), ...right].map((g) => g.toLowerCase().replace(/^0+(?=.)/, ''));
  return groups.length === 8 ? groups : null;
}
/** A server's own id for one of its users. */
const userRef = z.string().trim().min(1).max(64);
/** A server's own id for an invitation; accepted, it stands in for the user until the server makes one. */
const inviteRef = z.string().regex(/^[\w-]{6,40}$/);
/** How long an invitation can be accepted. */
const INVITE_MS = 7 * DAY;
/** The member placeholder for an accepted invitation. */
const invitedRef = (ref: string) => `invite:${ref}`;
/** A server that has not reported for this long is shown as offline. */
export const ONLINE_WINDOW = 2 * 60 * 60 * 1000;

export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

const MAX_LIMITER_KEYS = 50_000;

/**
 * Who is asking, for counting attempts: an IPv4 address, or the /64 network of an IPv6 address (one
 * connection usually has a whole /64, so counting single addresses would count nothing).
 */
export function clientKey(ip: string): string {
  const v4 = ip.replace(/^::ffff:/i, '');
  if (isIP(v4) === 4) return v4;
  const groups = isIP(ip) === 6 ? expandIpv6(ip) : null;
  return groups ? `${groups.slice(0, 4).join(':')}::/64` : ip;
}

/** A few attempts per minute per address, for sign-up, sign-in, registering and codes. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  private prunedAt = 0;
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}
  check(key: string, now: number): void {
    const known = this.hits.get(key);
    if (!known && this.hits.size >= MAX_LIMITER_KEYS) {
      this.prune(now);
      // Still full: someone is asking from very many addresses. New ones wait; what is counted stays.
      if (this.hits.size >= MAX_LIMITER_KEYS) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
    }
    const recent = (known ?? []).filter((t) => t > now - this.windowMs);
    if (recent.length >= this.limit) throw new HttpError(429, 'Too many attempts. Wait a minute and try again.');
    recent.push(now);
    this.hits.set(key, recent);
  }

  /** Forgets only what is over: many addresses must never wipe the count for one account. */
  private prune(now: number): void {
    // At most once a second: going through every key on each request would itself be slow.
    if (now - this.prunedAt < 1000) return;
    this.prunedAt = now;
    for (const [k, times] of this.hits) if (times.every((t) => t <= now - this.windowMs)) this.hits.delete(k);
  }
}

const email = z.string().trim().toLowerCase().max(254).email('Enter a valid email address.');
const password = z.string().min(8, 'Passwords are at least 8 characters.').max(256);
const serverName = z.string().trim().min(1).max(60);
/** This service is built with every Vidalune release, so its version is the latest one. */
const releaseVersion = String((JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')) as { version: string }).version);
const version = z.string().trim().min(1).max(32);
/** Who signs in: a browser (cookie) or the Vidalune app (token). */
const client = z.enum(['web', 'app']).default('web');
/** The address a server can be opened at, if its administrator set one. */
const serverUrl = z
  .string()
  .trim()
  .max(300)
  .refine((u) => /^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(u), 'Not a web address.')
  .nullable()
  .optional();

export interface CloudAppOptions {
  now?: () => number;
  /** Outgoing requests (health checks of other relays); tests pass their own. */
  fetchImpl?: typeof fetch;
  /** Tests can replace ACME calls without contacting a certificate authority. */
  directCertificateIssuer?: Pick<DirectCertificateIssuer, 'issue'>;
  /** How long a certificate request waits for the issuance before answering "pending" (tests: 0). */
  directCertificateWaitMs?: number;
  /** For tests: how long a request waits for a server that is on its way back (see Relay). */
  relayHoldMs?: number;
  /** How long a heartbeat answer waits for DNS and the port check (tests shorten it). */
  heartbeatWaitMs?: number;
  /** Where mail goes instead of the SMTP service (tests). */
  mailTransport?: MailTransport;
  /** Waits between attempts to send a message (tests: [0]). */
  mailDelays?: number[];
  /** Checks SMTP settings from the Control Center before they are saved (tests: their own). */
  mailVerify?: (config: MailConfig) => Promise<void>;
}

/** A finished certificate stays available for the server's next request, in case the answer was lost. */
const CERTIFICATE_KEEP_MS = 10 * 60_000;
interface CertificateJob {
  keyId: string;
  promise: Promise<void>;
  result?: { certificate: string } | { failed: true };
  finishedAt?: number;
}

/** Why a server's direct address is not ready: Cloudflare refused the token, Cloudflare failed, no public address seen, port closed. */
type DirectProblem = DnsProblem | 'no-public-ip' | 'port' | null;
/** How long a heartbeat answer waits for DNS and the port check (the server gives up after 10 s). */
const HEARTBEAT_WAIT_MS = 4000;

/** Waits for `job`, but no longer than `ms` (it carries on after that). */
async function settleWithin(job: Promise<unknown>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([job, new Promise<void>((resolve) => { timer = setTimeout(resolve, ms); timer.unref?.(); })]);
  clearTimeout(timer);
}

export async function buildCloudApp(config: CloudConfig, db: DB, opts: CloudAppOptions = {}): Promise<FastifyInstance> {
  const now = opts.now ?? Date.now;
  const directDns = config.cloudflareApiToken
    ? new CloudflareDns({ token: config.cloudflareApiToken, zoneName: config.cloudflareZoneName, fetchImpl: opts.fetchImpl })
    : null;
  const directHostname = (serverId: string) => `${serverId}.${config.directDomain}`;
  /** The server's name on its home network: points at its private address, in the same certificate. */
  const homeHostname = (serverId: string) => `${serverId}${HOME_SUFFIX}.${config.directDomain}`;
  /** Whether the server's direct listener answers from outside its network. */
  const probeDirect = async (hostname: string, port: number): Promise<boolean> => {
    try {
      const res = await (opts.fetchImpl ?? fetch)(`https://${hostname}${port === 443 ? '' : `:${port}`}/api/server/direct/health`, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(5000) });
      return res.status === 204;
    } catch {
      return false;
    }
  };
  /** Whether Cloudflare took the last DNS update (null: none yet since the start). */
  let dnsHealth: { ok: boolean; problem: DnsProblem | null; at: number } | null = null;
  /** What the last clean-up found: records in use against what the Cloudflare plan allows. */
  let dnsUsage: { used: number; limit: number; checkedAt: number } | null = null;
  const runDnsSweep = async (): Promise<void> => {
    if (!directDns) return;
    try {
      const result = await sweepDirectDns({ db, dns: directDns, directDomain: config.directDomain, now, probe: probeDirect, log: (message) => console.info(message) });
      dnsUsage = { used: result.used, limit: config.dnsRecordLimit, checkedAt: result.checkedAt };
      dnsHealth = { ok: true, problem: null, at: now() };
      if (result.used >= config.dnsRecordLimit * 0.8) console.warn(`DNS records: ${result.used} of ${config.dnsRecordLimit} in use; free up space or raise the limit.`);
    } catch (err) {
      dnsHealth = { ok: false, problem: dnsProblem(err), at: now() };
      console.warn(`DNS clean-up failed: ${(err as Error).message}`);
    }
  };
  const directCertificates = opts.directCertificateIssuer ?? (directDns
    ? new DirectCertificateIssuer({
        dataDir: config.dataDir,
        directDomain: config.directDomain,
        directoryUrl: config.directAcmeDirectoryUrl,
        email: config.directAcmeEmail || undefined,
        dns: directDns,
      })
    : null);
  const hops = config.trustProxy;
  const publicUrl = new URL(config.publicUrl);
  /** The service's own addresses: vidalune.com, and app.vidalune.com / www.vidalune.com that serve the same pages. */
  const ownOrigins = new Set([config.publicUrl, ...['app', 'www'].map((n) => `${publicUrl.protocol}//${n}.${config.relayDomain}${publicUrl.port ? `:${publicUrl.port}` : ''}`)]);
  /** Outgoing mail; null when no SMTP service is set up (nothing is sent then). */
  const mailSettings = new MailSettings(db, config.mail, now);
  /** One SMTP connection setup per set of settings (a change in the Control Center makes a new one). */
  let transport: { key: string; send: MailTransport } | null = null;
  const transportFor = (c: MailConfig): MailTransport => {
    if (opts.mailTransport) return opts.mailTransport;
    const key = JSON.stringify(c);
    if (transport?.key !== key) transport = { key, send: smtpTransport(c) };
    return transport.send;
  };
  const mailer = new Mailer(() => {
    const current = mailSettings.current();
    return current ? { config: current.config, transport: transportFor(current.config) } : null;
  }, opts.mailDelays);
  /**
   * Rights that come with an address (ADMIN_EMAILS, CEO_EMAILS) only for whoever proved it is theirs:
   * once mail has ever been set up, the address must be confirmed, also when mail is turned off
   * again (else turning it off would hand the rights to whoever signed up with such an address).
   * Before mail was ever set up nobody can confirm one.
   */
  const confirmed = (a: { emailVerifiedAt?: number | null }) => (a.emailVerifiedAt ?? null) !== null || (!mailer.enabled && !mailSettings.everSetUp());
  const admins = new Set(config.adminEmails);
  const isAdmin = (a: { email: string; emailVerifiedAt?: number | null }) => admins.has(a.email) && confirmed(a);
  const ceos = new Set(config.ceoEmails);
  /** The Control Center (/admin): CEO_EMAILS, and the administrators of ADMIN_EMAILS. */
  const isCeo = (a: { email: string; emailVerifiedAt?: number | null }) => (ceos.has(a.email) || admins.has(a.email)) && confirmed(a);
  /** Whether an account's servers may be reached through Vidalune: an active plan (administrators always). */
  const hasRemote = (a: typeof accounts.$inferSelect | undefined): boolean => !!a && a.suspendedAt === null && (isAdmin(a) || (a.plan === 'remote' && (a.planUntil === null || a.planUntil > now())));
  const ownerHasRemote = (accountId: number | null): boolean => accountId !== null && hasRemote(db.select().from(accounts).where(eq(accounts.id, accountId)).get());
  /** Remote access for this account itself: its own plan for its servers, or a viewer plan. */
  const hasPersonal = (a: typeof accounts.$inferSelect | undefined): boolean =>
    !!a && a.suspendedAt === null && (hasRemote(a) || (a.plan === 'viewer' && (a.planUntil === null || a.planUntil > now())));
  /** The server's users whose own Vidalune account has remote access (their server user ids). */
  const remoteUsers = (serverId: string): string[] =>
    db
      .select({ userRef: memberships.userRef, account: accounts })
      .from(memberships)
      .innerJoin(accounts, eq(memberships.accountId, accounts.id))
      .where(eq(memberships.serverId, serverId))
      .all()
      .filter((m) => hasPersonal(m.account))
      .map((m) => m.userRef);
  /** A server may use the relay when its owner has remote access, or someone who uses it has it for themselves. */
  const relayUsable = (serverId: string, accountId: number | null): boolean => accountId !== null && (ownerHasRemote(accountId) || remoteUsers(serverId).length > 0);
  const controlAllowed = (_serverId: string, accountId: number | null): boolean => accountId !== null && db.select({ suspendedAt: accounts.suspendedAt }).from(accounts).where(eq(accounts.id, accountId)).get()?.suspendedAt === null;
  const relay = new Relay({ db, domain: config.relayDomain, scheme: publicUrl.protocol, port: publicUrl.port, trustProxy: hops, allowed: relayUsable, controlAllowed, appUrl: config.frontendDir ? `${publicUrl.protocol}//app.${config.relayDomain}${publicUrl.port ? `:${publicUrl.port}` : ''}` : null, maxMbps: config.relayMaxMbps, limitMbps: (id) => db.select({ limit: servers.relayLimitMbps }).from(servers).where(eq(servers.id, id)).get()?.limit ?? config.relayServerMbps, now, holdMs: opts.relayHoldMs });
  /** app.vidalune.com: the Vidalune web interface for whichever server its visitor chose. */
  const appHost = `app.${config.relayDomain}`;
  /** Where app.vidalune.com is (null: this service does not serve the web interface there). */
  const appOrigin = config.frontendDir ? `${publicUrl.protocol}//${appHost}${publicUrl.port ? `:${publicUrl.port}` : ''}` : null;
  /** discord.<domain>: the Vidalune community (see communityRoutes). */
  const community = new Community({ db, now });
  /** Whether new accounts pay; while not, they get remote access for life (see Billing). */
  const billing = new Billing({ db, now });
  const isDiscordHost = (req: http.IncomingMessage) => String(req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '') === `discord.${config.relayDomain}`;
  const isAppHost = (req: http.IncomingMessage) => String(req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '') === appHost;
  /** cast.<domain>: Vidalune's own cast player, the page a Chromecast opens (Google Cast app id 920BF057). */
  const isCastHost = (req: http.IncomingMessage) => String(req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '') === `cast.${config.relayDomain}`;
  const castDir = config.webDir ? path.join(config.webDir, 'cast') : null;
  const CAST_TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml' };
  /**
   * The cast player's files, and nothing else of this service, on cast.<domain>; only for a Chromecast
   * or a TV with Chromecast built in (their browser says "CrKey"). Others get "Not found": there is
   * nothing secret here, but nobody needs to open it in a browser.
   */
  const serveCast = (req: http.IncomingMessage, res: http.ServerResponse, requestPath: string) => {
    if (requestPath === '/robots.txt') return denyRobots(res);
    if (!/\bCrKey\//.test(String(req.headers['user-agent'] ?? ''))) return res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex' }).end('Not found.');
    const name = requestPath === '/' ? 'index.html' : requestPath.slice(1);
    const type = /^[a-z]+\.([a-z]+)$/.exec(name)?.[1];
    const file = castDir && type && CAST_TYPES[type] ? path.join(castDir, name) : null;
    if (!file || !fs.existsSync(file) || !['GET', 'HEAD'].includes(req.method ?? '')) return res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found.');
    const body = fs.readFileSync(file);
    res.writeHead(200, {
      'Content-Type': CAST_TYPES[type!],
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      // Only a Chromecast shows it; it is never framed.
      'Content-Security-Policy': "frame-ancestors 'none'",
      'X-Robots-Tag': 'noindex',
    });
    return res.end(req.method === 'HEAD' ? undefined : body);
  };
  const denyRobots = (res: http.ServerResponse) =>
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }).end('User-agent: *\nDisallow: /\n');
  const sitemapEntries = ['/', '/install', '/privacy'].flatMap((route) => {
    const localized = (lang: 'en' | 'nl') => {
      const url = new URL(route, config.publicUrl);
      url.searchParams.set('lang', lang);
      return url.toString();
    };
    const en = localized('en');
    const nl = localized('nl');
    return [{ loc: en, en, nl }, { loc: nl, en, nl }];
  });
  const escapeXml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!);
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${sitemapEntries
    .map(({ loc, en, nl }) => `  <url><loc>${escapeXml(loc)}</loc><xhtml:link rel="alternate" hreflang="en" href="${escapeXml(en)}"/><xhtml:link rel="alternate" hreflang="nl" href="${escapeXml(nl)}"/><xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(en)}"/></url>`)
    .join('\n')}\n</urlset>\n`;
  const app = Fastify({
    trustProxy: (_addr: string, hop: number) => hop < hops,
    bodyLimit: 64 * 1024,
    logger: false,
    // Requests for <slug>.<domain> go to the relay before anything else; the rest is this service.
    serverFactory: (handler) => {
      const server = http.createServer((req, res) => {
        if (isDiscordHost(req)) req.url = '/discord';
        const requestPath = (req.url ?? '/').split('?', 1)[0];
        if (isCastHost(req)) return serveCast(req, res, requestPath);
        if (requestPath === '/robots.txt' && isAppHost(req)) return denyRobots(res);
        if (requestPath === '/sitemap.xml' && isAppHost(req)) return res.writeHead(404, { 'X-Robots-Tag': 'noindex' }).end();
        const slug = relay.slugOf(req);
        if (slug) {
          if (requestPath === '/robots.txt') return denyRobots(res);
          void relay.handleRequest(req, res, slug).catch(() => res.destroy());
          return;
        }
        if (isAppHost(req) && config.frontendDir) {
          const url = req.url ?? '/';
          if (isRelayedMediaBytes(req.method ?? '', url)) return rejectRelayedMedia(res, req.headers['accept-language']);
          if (url === APP_PREFIX || url.startsWith(`${APP_PREFIX}?`)) {
            res.writeHead(302, { Location: `${APP_PREFIX}/${url.slice(APP_PREFIX.length)}` }).end();
            return;
          }
          // The account pages (sign in, choose a server) are this service itself…
          if (url.startsWith(`${APP_PREFIX}/`)) req.url = url.slice(APP_PREFIX.length);
          // …the chosen server's API goes through its tunnel…
          else if (/^\/(api\/|sso(\?|$))/.test(url)) {
            void proxyToChosen(req, res).catch(() => res.destroy());
            return;
          }
          // …and the rest is the Vidalune web interface, from here (never a server's own files).
          else req.url = `/_app${url}`;
        }
        handler(req, res);
      });
      server.on('upgrade', (req, socket, head) => relay.handleUpgrade(req, socket, head));
      return server;
    },
  });
  const founded = billing.foundExisting();
  if (founded) app.log.info(`Billing: ${founded} existing account(s) got remote access for life (founders).`);
  app.decorate('relay', relay);

  /** The account signed in with a session token (null: none, or expired). */
  const accountByToken = (token: string | undefined) => {
    if (!token) return null;
    const session = db.select().from(accountSessions).where(and(eq(accountSessions.tokenHash, sha256(token)), gt(accountSessions.expiresAt, now()))).get();
    const a = session ? db.select().from(accounts).where(eq(accounts.id, session.accountId)).get() : undefined;
    // A suspended account is signed out everywhere.
    return a && a.suspendedAt === null ? a : null;
  };

  /** Cookies of a request not (yet) parsed by Fastify: those passed through app.vidalune.com. */
  const cookiesOf = (req: http.IncomingMessage): Array<[string, string]> =>
    String(req.headers.cookie ?? '')
      .split(';')
      .map((c) => c.trim())
      .filter(Boolean)
      .map((c) => {
        const i = c.indexOf('=');
        return i < 0 ? [c, ''] : [c.slice(0, i), c.slice(i + 1)];
      });

  /** Cookies a server sets on app.vidalune.com are kept apart per server under this prefix. */
  const cookiePrefix = (serverId: string) => `s${serverId.replace(/[^a-z0-9]/gi, '').slice(0, 12)}_`;

  /** app.vidalune.com: who is visiting, and the server they chose there, if they may open it (its tunnel may be away). */
  const chosenServer = (token: string | undefined, serverId: string | undefined) => {
    const me = accountByToken(token);
    if (!me || !serverId) return { me, server: null };
    return { me, server: accessible(me.id).find((s) => s.id === serverId) ?? null };
  };

  /** Passes /api and /sso on app.vidalune.com to the chosen server, through its tunnel. */
  async function proxyToChosen(req: http.IncomingMessage, res: http.ServerResponse) {
    const requestPath = (req.url ?? '/').split('?', 1)[0]!;
    if ((req.method === 'GET' || req.method === 'HEAD') && isMediaBytesPath(requestPath)) {
      res.writeHead(409, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Vidalune-Direct-Playback': 'required' })
        .end(JSON.stringify({ error: 'Connect to the server direct address for media playback.', directPlayback: 'required' }));
      return;
    }
    const cookies = cookiesOf(req);
    const get = (name: string) => cookies.find(([n]) => n === name)?.[1];
    const { me, server } = chosenServer(get(sessionCookie), get(SERVER_COOKIE));
    const online = server ? await relay.ready(server.id, res) : false;
    if (res.destroyed) return;
    if (!server || (!online && (req.url ?? '').startsWith('/sso'))) {
      if ((req.url ?? '').startsWith('/sso')) {
        res.writeHead(302, { Location: `${APP_PREFIX}/servers${me ? '?choose' : ''}` }).end();
      } else {
        res.writeHead(401, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ error: 'Choose a server on app.vidalune.com first.' }));
      }
      return;
    }
    const prefix = cookiePrefix(server.id);
    const rewrite: Rewrite = {
      // Only this server's own cookies, under their own names; never the account service's.
      request: (headers) => {
        const own = cookies.filter(([n]) => n.startsWith(prefix)).map(([n, v]) => `${n.slice(prefix.length)}=${v}`);
        if (own.length) headers.cookie = own.join('; ');
        else delete headers.cookie;
      },
      response: (headers) => {
        const set = headers['set-cookie'];
        if (set) {
          headers['set-cookie'] = (Array.isArray(set) ? set : [set]).map((c) =>
            `${prefix}${c.trim()}`
              .split(';')
              // Kept to app.vidalune.com itself; "Secure" only where visitors come over https.
              .filter((part) => !/^\s*domain=/i.test(part) && (secureCookie || !/^\s*secure\s*$/i.test(part)))
              .join(';'),
          );
        }
        // What a server answers is data for the web interface, never a page of its own here.
        headers['content-security-policy'] = "default-src 'none'; sandbox";
        headers['x-content-type-options'] = 'nosniff';
      },
    };
    // The server is away for a moment: said as such (502), never as "sign in" (401), which would end
    // what the visitor is watching.
    if (!relay.forwardTo(server.id, req, res, rewrite)) {
      relay.recordError(server.id);
      res.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Vidalune-Relay': 'offline' }).end(JSON.stringify({ error: relayMessage('offline', req.headers['accept-language']), relay: 'offline' }));
    }
  }
  // Before the web server closes: it waits for every open connection, the tunnels included.
  app.addHook('preClose', async () => relay.close());
  const limiter = new RateLimiter(10, 60_000);
  /** Mail to one address or account: a few messages per ten minutes, so nobody can flood someone's inbox. */
  const mailLimiter = new RateLimiter(3, 10 * 60_000);
  /** Passwords for one account from many addresses: at most this many tries an hour, whoever asks. */
  const loginHourly = new RateLimiter(30, 60 * 60_000);
  /** New certificates: a few per server a day, and at most 40 a week for all servers together (Let's Encrypt allows 50). */
  const certificatesPerServer = new RateLimiter(3, DAY);
  const certificatesAll = new RateLimiter(40, 7 * DAY);
  const secureCookie = config.publicUrl.startsWith('https://');
  const sessionCookie = sessionCookieName(secureCookie);

  await app.register(fastifyCookie);
  await app.register(fastifyHelmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:'], styleSrc: ["'self'"], scriptSrc: ["'self'"], connectSrc: ["'self'", 'https:', 'http:'], formAction: ["'self'"], frameAncestors: ["'none'"], upgradeInsecureRequests: secureCookie ? [] : null } },
  });

  // Browsers only: state-changing requests must come from our own pages (no form posts from elsewhere).
  app.addHook('onRequest', async (request) => {
    if (request.method === 'GET' || request.method === 'HEAD') return;
    // Servers and the app send a secret header: other sites cannot (no CORS), so nothing to check.
    if (request.headers.authorization) return;
    const origin = request.headers.origin;
    if (origin && !ownOrigins.has(origin)) throw new HttpError(403, 'Requests from other sites are not accepted.');
  });
  app.addHook('preHandler', async (request) => {
    if (request.body === undefined) return;
    if (!String(request.headers['content-type'] ?? '').startsWith('application/json')) throw new HttpError(415, 'Send JSON.');
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) return reply.code(400).send({ error: error.issues[0]?.message ?? 'Invalid input.' });
    if (error instanceof HttpError || error instanceof CeoError || error instanceof SubtitleError || error instanceof TmdbProxyError || error instanceof MailSettingsError || error instanceof DetectionError) return reply.code(error.statusCode).send({ error: error.message });
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return reply.code(status).send({ error: 'Invalid request.' });
    app.log.error(error);
    return reply.code(500).send({ error: 'Something went wrong.' });
  });

  // ---- accounts

  /** Browsers get a cookie; the Vidalune app (client "app") gets the token in the answer. */
  function startSession(reply: FastifyReply, accountId: number, client: 'web' | 'app' = 'web'): string | undefined {
    const token = newToken();
    const t = now();
    const days = client === 'app' ? APP_SESSION_DAYS : SESSION_DAYS;
    // Signing up or in counts as using Vidalune that day (the CEO panel's "active").
    db.insert(accountActivity).values({ accountId, day: new Date(t).toISOString().slice(0, 10) }).onConflictDoNothing().run();
    db.insert(accountSessions).values({ tokenHash: sha256(token), accountId, createdAt: t, expiresAt: t + days * DAY }).run();
    if (client === 'app') return token;
    reply.setCookie(sessionCookie, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: secureCookie, maxAge: days * 86_400 });
    return undefined;
  }

  /** The session token: the cookie of a browser, or "Authorization: Bearer …" from the app. */
  const sessionToken = (request: FastifyRequest) => {
    const bearer = /^Bearer ([\w-]{20,200})$/.exec(request.headers.authorization ?? '')?.[1];
    return bearer ?? request.cookies[sessionCookie];
  };

  /** Days an account was seen (at most one write per account and day): "active" for the CEO panel. */
  const seen = new Map<number, string>();
  function account(request: FastifyRequest) {
    const me = accountByToken(sessionToken(request));
    if (!me) throw new HttpError(401, 'Sign in first.');
    const day = new Date(now()).toISOString().slice(0, 10);
    if (seen.get(me.id) !== day) {
      seen.set(me.id, day);
      if (seen.size > 100_000) seen.clear();
      db.insert(accountActivity).values({ accountId: me.id, day }).onConflictDoNothing().run();
    }
    return me;
  }

  // ---- mail: confirming an address, choosing a password, moving to another address

  /** How long a link from an email works. */
  const LINK_MS = { verify: 2 * DAY, reset: 60 * 60_000, email: DAY } as const;
  type LinkPurpose = keyof typeof LINK_MS;
  const lang = z.enum(['en', 'nl']).optional();
  const mailLanguage = (request: FastifyRequest) => pickLanguage(request.body, request.headers['accept-language']);
  /** A one-time link for an account (a new one replaces the one before it for the same purpose). */
  function issueLink(accountId: number, purpose: LinkPurpose, newEmail: string | null = null): string {
    const token = newToken();
    const t = now();
    db.delete(emailTokens).where(lt(emailTokens.expiresAt, t)).run();
    db.delete(emailTokens).where(and(eq(emailTokens.accountId, accountId), eq(emailTokens.purpose, purpose))).run();
    db.insert(emailTokens).values({ tokenHash: sha256(token), accountId, purpose, newEmail, createdAt: t, expiresAt: t + LINK_MS[purpose] }).run();
    // The token after "#": it never reaches a server log or another site.
    const page = purpose === 'verify' ? 'verify' : purpose === 'reset' ? 'reset' : 'email';
    return `${config.publicUrl}/${page}#${token}`;
  }
  /** The link's account (used once: gone afterwards), or an error that says it does not work. */
  function useLink(token: string, purposes: LinkPurpose[]) {
    const row = db.select().from(emailTokens).where(eq(emailTokens.tokenHash, sha256(token))).get();
    if (!row || !purposes.includes(row.purpose) || row.expiresAt < now()) throw new HttpError(400, 'This link does not work (any more). Ask for a new one.');
    db.delete(emailTokens).where(eq(emailTokens.tokenHash, row.tokenHash)).run();
    const a = db.select().from(accounts).where(eq(accounts.id, row.accountId)).get();
    if (!a) throw new HttpError(400, 'This link does not work (any more). Ask for a new one.');
    if (a.suspendedAt !== null) throw new HttpError(403, 'This Vidalune account is suspended. Contact Vidalune.');
    return { row, account: a };
  }
  const sendMail = (to: string, message: Omit<MailMessage, 'to'>) => mailer.send({ ...message, to });
  const needMail = () => {
    if (!mailer.enabled) throw new HttpError(503, 'Vidalune cannot send email right now. Contact Vidalune.');
  };
  const linkToken = z.object({ token: z.string().min(20).max(200) });
  const accountPage = `${config.publicUrl}/account`;

  app.post('/api/account', async (request, reply) => {
    limiter.check(`signup:${clientKey(request.ip)}`, now());
    const body = z.object({ email, password, client, lang }).parse(request.body);
    const existing = db.select().from(accounts).where(eq(accounts.email, body.email)).get();
    // Added by the CEO (no password yet): signing up with that address takes it over, with its access.
    if (existing && (existing.passwordHash !== '' || existing.suspendedAt !== null)) throw new HttpError(409, 'There is already an account with this email address. Sign in instead.');
    if (existing && mailer.enabled) {
      // Only whoever reads that address may take it over: the password is chosen through a link sent there.
      mailLimiter.check(`to:${existing.email}`, now());
      sendMail(existing.email, mailTemplates.claim(mailLanguage(request), issueLink(existing.id, 'reset')));
      return reply.code(202).send({ email: existing.email, pending: 'email' });
    }
    const row = existing
      ? db.update(accounts).set({ passwordHash: await hashPassword(body.password) }).where(eq(accounts.id, existing.id)).returning().get()
      : db.insert(accounts).values({ email: body.email, passwordHash: await hashPassword(body.password), createdAt: now() }).returning().get();
    // While nobody pays yet, every new account gets remote access for life (an account the CEO gave access keeps it).
    billing.welcome(row.id);
    if (!existing) sendMail(row.email, mailTemplates.verify(mailLanguage(request), issueLink(row.id, 'verify')));
    const token = startSession(reply, row.id, body.client);
    return { email: row.email, ...(token ? { token } : {}) };
  });

  /** Another confirmation link for the signed-in account's address. */
  app.post('/api/account/verify', async (request) => {
    const me = account(request);
    if (me.emailVerifiedAt !== null) return { ok: true };
    needMail();
    mailLimiter.check(`to:${me.email}`, now());
    z.object({ lang }).parse(request.body ?? {});
    sendMail(me.email, mailTemplates.verify(mailLanguage(request), issueLink(me.id, 'verify')));
    return { ok: true };
  });

  /** A link from an email: the address is confirmed, or the account moves to the new address. Works on any device. */
  app.post('/api/email/confirm', async (request) => {
    limiter.check(`confirm:${clientKey(request.ip)}`, now());
    const { row, account: a } = useLink(linkToken.parse(request.body).token, ['verify', 'email']);
    if (row.purpose === 'verify') {
      if (a.emailVerifiedAt === null) db.update(accounts).set({ emailVerifiedAt: now() }).where(eq(accounts.id, a.id)).run();
      return { purpose: 'verify', email: a.email };
    }
    const newEmail = email.parse(row.newEmail);
    if (db.select({ id: accounts.id }).from(accounts).where(eq(accounts.email, newEmail)).get()) throw new HttpError(409, 'There is already an account with this email address.');
    db.update(accounts).set({ email: newEmail, emailVerifiedAt: now() }).where(eq(accounts.id, a.id)).run();
    db.delete(emailTokens).where(and(eq(emailTokens.accountId, a.id), eq(emailTokens.purpose, 'email'))).run();
    // The old address hears about it, in case someone else did this.
    sendMail(a.email, mailTemplates.emailChanged(mailLanguage(request), newEmail, accountPage));
    return { purpose: 'email', email: newEmail };
  });

  /** "Forgot password?": a link to choose a new one, sent to the address if it has an account (the answer is the same either way). */
  app.post('/api/password/forgot', async (request) => {
    const body = z.object({ email, lang }).parse(request.body);
    needMail();
    limiter.check(`forgot:${clientKey(request.ip)}`, now());
    limiter.check(`forgot:${body.email}`, now());
    mailLimiter.check(`to:${body.email}`, now());
    const a = db.select().from(accounts).where(eq(accounts.email, body.email)).get();
    if (a && a.suspendedAt === null) {
      const link = issueLink(a.id, 'reset');
      sendMail(a.email, a.passwordHash === '' ? mailTemplates.claim(mailLanguage(request), link) : mailTemplates.reset(mailLanguage(request), link));
    }
    return { ok: true };
  });

  /** Choosing a new password with the link: signed out everywhere, then signed in here. The address counts as confirmed. */
  app.post('/api/password/reset', async (request, reply) => {
    limiter.check(`reset:${clientKey(request.ip)}`, now());
    const body = z.object({ token: linkToken.shape.token, password, client }).parse(request.body);
    const { account: a } = useLink(body.token, ['reset']);
    db.update(accounts).set({ passwordHash: await hashPassword(body.password), emailVerifiedAt: a.emailVerifiedAt ?? now() }).where(eq(accounts.id, a.id)).run();
    db.delete(accountSessions).where(eq(accountSessions.accountId, a.id)).run();
    const token = startSession(reply, a.id, body.client);
    return { email: a.email, ...(token ? { token } : {}) };
  });

  /** Changing the password while signed in: other browsers and apps are signed out. */
  app.post('/api/account/password', async (request) => {
    const me = account(request);
    limiter.check(`password:${me.id}`, now());
    const body = z.object({ current: z.string().max(256), password, lang }).parse(request.body);
    if (!(await verifyPassword(me.passwordHash, body.current))) throw new HttpError(401, 'Wrong password.');
    db.update(accounts).set({ passwordHash: await hashPassword(body.password) }).where(eq(accounts.id, me.id)).run();
    const mine = sha256(sessionToken(request) ?? '');
    for (const s of db.select({ tokenHash: accountSessions.tokenHash }).from(accountSessions).where(eq(accountSessions.accountId, me.id)).all()) {
      if (s.tokenHash !== mine) db.delete(accountSessions).where(eq(accountSessions.tokenHash, s.tokenHash)).run();
    }
    sendMail(me.email, mailTemplates.passwordChanged(mailLanguage(request), accountPage));
    return { ok: true };
  });

  /** Moving the account to another address: it changes once the link sent there is opened. */
  app.post('/api/account/email', async (request) => {
    const me = account(request);
    needMail();
    limiter.check(`email:${me.id}`, now());
    const body = z.object({ email, password: z.string().max(256), lang }).parse(request.body);
    if (!(await verifyPassword(me.passwordHash, body.password))) throw new HttpError(401, 'Wrong password.');
    if (body.email === me.email) throw new HttpError(400, 'This is already your email address.');
    if (db.select({ id: accounts.id }).from(accounts).where(eq(accounts.email, body.email)).get()) throw new HttpError(409, 'There is already an account with this email address.');
    mailLimiter.check(`to:${body.email}`, now());
    sendMail(body.email, mailTemplates.changeEmail(mailLanguage(request), issueLink(me.id, 'email', body.email), me.email));
    return { pending: body.email };
  });

  app.post('/api/login', async (request, reply) => {
    const body = z.object({ email, password: z.string().max(256), client }).parse(request.body);
    limiter.check(`login:${clientKey(request.ip)}`, now());
    limiter.check(`login:${body.email}`, now());
    loginHourly.check(`login:${body.email}`, now());
    const row = db.select().from(accounts).where(eq(accounts.email, body.email)).get();
    const ok = row ? await verifyPassword(row.passwordHash, body.password) : await dummyVerify(body.password);
    if (!row || !ok) throw new HttpError(401, 'Wrong email address or password.');
    if (row.suspendedAt !== null) throw new HttpError(403, 'This Vidalune account is suspended. Contact Vidalune.');
    const token = startSession(reply, row.id, body.client);
    return { email: row.email, ...(token ? { token } : {}) };
  });

  app.post('/api/logout', async (request, reply) => {
    const token = sessionToken(request);
    if (token) db.delete(accountSessions).where(eq(accountSessions.tokenHash, sha256(token))).run();
    reply.clearCookie(sessionCookie, { path: '/', secure: secureCookie });
    return { ok: true };
  });

  const planView = (a: typeof accounts.$inferSelect) => ({
    active: hasPersonal(a),
    /** "remote": everyone on this account's servers; "viewer": this account only. */
    kind: hasRemote(a) ? ('remote' as const) : hasPersonal(a) ? ('viewer' as const) : null,
    until: isAdmin(a) ? null : a.planUntil,
    /** Remote access for free and for life (signed up before paying started). */
    ...(billing.isFounder(a.id) ? { founder: true } : {}),
  });

  app.get('/api/account', async (request) => {
    const me = account(request);
    // The CEO also sees which version of vidalune.com is running (shown in the Control Center).
    return { email: me.email, emailVerified: me.emailVerifiedAt !== null, mail: mailer.enabled, remote: planView(me), appUrl: appOrigin, ...(isAdmin(me) ? { admin: true } : {}), ...(isCeo(me) ? { ceo: true, version: releaseVersion } : {}) };
  });

  /**
   * Opening a server from vidalune.com on app.vidalune.com: a one-time handoff (a minute, used once)
   * signs this browser in there too, and that server is chosen. The session cookie itself never
   * leaves vidalune.com, so relay addresses on *.vidalune.com never see it.
   */
  const handoffs = new Map<string, { accountId: number; serverId: string; expiresAt: number }>();
  app.post('/api/handoff', async (request) => {
    const me = account(request);
    if (!appOrigin) throw new HttpError(404, 'Not found.');
    const { server: id } = z.object({ server: z.string().max(64) }).parse(request.body);
    const s = accessible(me.id).find((x) => x.id === id);
    if (!s || !relay.connected(s.id)) throw new HttpError(404, 'Not found.');
    const token = newToken();
    const t = now();
    for (const [k, v] of handoffs) if (v.expiresAt < t) handoffs.delete(k);
    handoffs.set(sha256(token), { accountId: me.id, serverId: s.id, expiresAt: t + TICKET_MS });
    return { url: `${appOrigin}${APP_PREFIX}/handoff?t=${encodeURIComponent(token)}` };
  });

  /** app.vidalune.com: a ticket for the server chosen there (to connect the user signed in there). */
  app.post('/api/app/ticket', async (request) => {
    if (!isAppHost(request.raw)) throw new HttpError(404, 'Not found.');
    const me = account(request);
    const s = accessible(me.id).find((x) => x.id === request.cookies[SERVER_COOKIE]);
    if (!s) throw new HttpError(404, 'Not found.');
    return { ticket: newTicket(s.id, me.id) };
  });

  app.get('/handoff', async (request, reply) => {
    if (!isAppHost(request.raw) || !appOrigin) throw new HttpError(404, 'Not found.');
    const { t: token } = z.object({ t: z.string().min(20).max(200) }).parse(request.query);
    const key = sha256(token);
    const h = handoffs.get(key);
    handoffs.delete(key);
    if (!h || h.expiresAt < now()) return reply.redirect(`${APP_PREFIX}/`);
    startSession(reply, h.accountId, 'web');
    return reply.redirect(`${APP_PREFIX}/open?server=${encodeURIComponent(h.serverId)}`);
  });

  /**
   * Signing in the app on a TV (Android TV / Google TV) with a code, without typing a password with
   * the remote: the TV asks for a code and shows it (with a QR code of vidalune.com/tv#CODE), someone
   * signed in on vidalune.com enters it on /tv, and the TV, asking every few seconds with its own
   * secret, then gets a session of that account. Kept in memory for ten minutes (a restart only means
   * a new code).
   *
   * Anyone can ask for a code, so a code from a link or QR code someone else sent must not sign their
   * device in with one click ("device code phishing"): the page warns and asks to confirm, and from
   * another network than the TV's it also asks for the check code that only the TV shows (not in the
   * QR code). Three wrong check codes end the code. The account gets an email when a TV signed in.
   */
  const tvCodes = new Map<string, { deviceHash: string; accountId: number | null; expiresAt: number; ip: string; check: string; wrongChecks: number }>();
  const tvPollLimiter = new RateLimiter(30, 60_000);
  const tvCodeFor = (deviceHash: string) => [...tvCodes].find(([, v]) => v.deviceHash === deviceHash);
  /** A code entered on /tv that can still be confirmed, else an error that says it does not work. */
  const openTvCode = (request: FastifyRequest, accountId: number, input: string) => {
    limiter.check(`tv-confirm:${accountId}`, now());
    limiter.check(`tv-confirm:${clientKey(request.ip)}`, now());
    const code = normalizeLinkCode(input);
    const entry = code ? tvCodes.get(code) : undefined;
    if (!entry || entry.expiresAt < now() || entry.accountId !== null) throw new HttpError(400, 'This code does not work (any more). Check the code on the TV.');
    return { code, entry, sameNetwork: sameNetwork(entry.ip, request.ip) };
  };
  const tvCodeInput = z.object({ code: z.string().max(32) });

  app.post('/api/tv/code', async (request) => {
    limiter.check(`tv-code:${clientKey(request.ip)}`, now());
    z.object({ lang }).parse(request.body ?? {});
    const t = now();
    for (const [k, v] of tvCodes) if (v.expiresAt < t) tvCodes.delete(k);
    if (tvCodes.size > 10_000) throw new HttpError(503, 'Too many codes right now. Try again in a minute.');
    let code = newLinkCode();
    while (tvCodes.has(code)) code = newLinkCode();
    const device = newToken();
    const check = String(crypto.randomInt(10_000)).padStart(4, '0');
    tvCodes.set(code, { deviceHash: sha256(device), accountId: null, expiresAt: t + TV_CODE_MS, ip: request.ip, check, wrongChecks: 0 });
    return { code, check, device, url: `${config.publicUrl}/tv`, expiresIn: TV_CODE_MS / 1000, interval: TV_POLL_SECONDS };
  });

  /** On vidalune.com, signed in: whether the code works, and whether the check code from the TV is needed too. */
  app.post('/api/tv/lookup', async (request) => {
    const me = account(request);
    const { sameNetwork: same } = openTvCode(request, me.id, tvCodeInput.parse(request.body).code);
    return { sameNetwork: same };
  });

  /** On vidalune.com, signed in: the code shown on the TV (and from another network its check code). That TV gets this account. */
  app.post('/api/tv/confirm', async (request) => {
    const me = account(request);
    const body = tvCodeInput.extend({ check: z.string().max(8).optional(), lang }).parse(request.body);
    const { code, entry, sameNetwork: same } = openTvCode(request, me.id, body.code);
    if (!same && body.check?.trim() !== entry.check) {
      entry.wrongChecks += 1;
      if (entry.wrongChecks >= TV_CHECK_TRIES) tvCodes.delete(code);
      throw new HttpError(403, 'Enter the check code shown on the TV, under the code.');
    }
    entry.accountId = me.id;
    sendMail(me.email, mailTemplates.tvSignedIn(mailLanguage(request), accountPage));
    return { ok: true };
  });

  /** The TV, every few seconds with its secret: still waiting, or signed in (once). */
  app.post('/api/tv/poll', async (request, reply) => {
    tvPollLimiter.check(`tv-poll:${clientKey(request.ip)}`, now());
    const { device } = z.object({ device: z.string().min(20).max(200) }).parse(request.body);
    const found = tvCodeFor(sha256(device));
    if (!found || found[1].expiresAt < now()) {
      if (found) tvCodes.delete(found[0]);
      return reply.code(410).send({ error: 'This code has expired. Ask for a new one.' });
    }
    const [code, entry] = found;
    if (entry.accountId === null) return { pending: true };
    tvCodes.delete(code);
    const a = db.select().from(accounts).where(eq(accounts.id, entry.accountId)).get();
    if (!a || a.suspendedAt !== null) return reply.code(410).send({ error: 'This code has expired. Ask for a new one.' });
    const token = startSession(reply, a.id, 'app');
    return { email: a.email, token };
  });

  /** Deleting an account signs out everywhere and unlinks its servers. */
  app.delete('/api/account', async (request, reply) => {
    const me = account(request);
    const body = z.object({ password: z.string().max(256) }).parse(request.body);
    if (!(await verifyPassword(me.passwordHash, body.password))) throw new HttpError(401, 'Wrong password.');
    for (const s of db.select({ id: servers.id }).from(servers).where(eq(servers.accountId, me.id)).all()) relay.drop(s.id);
    // Nothing personal stays behind: the servers' addresses go (a server that still reports gives
    // only its own again), and the CEO's activity log names the account by number instead of address.
    db.update(servers).set({ relayEnabled: false, publicIp: null, localEndpoints: '[]', homeAddress: null, homePort: null }).where(eq(servers.accountId, me.id)).run();
    const gone = `deleted account #${me.id}`;
    db.update(ceoEvents)
      .set({ target: sql`replace(${ceoEvents.target}, ${me.email}, ${gone})`, detail: sql`replace(${ceoEvents.detail}, ${me.email}, ${gone})` })
      .where(sql`instr(${ceoEvents.target}, ${me.email}) > 0 or instr(coalesce(${ceoEvents.detail}, ''), ${me.email}) > 0`)
      .run();
    db.delete(accounts).where(eq(accounts.id, me.id)).run();
    reply.clearCookie(sessionCookie, { path: '/', secure: secureCookie });
    return { ok: true };
  });

  // ---- servers, as seen by their owner

  /** A server's relay address while its relay is on and its owner has remote access (null: not reachable that way). */
  const relayUrl = (s: typeof servers.$inferSelect) => (s.relayEnabled && s.relaySlug && relayUsable(s.id, s.accountId) ? relay.url(s.relaySlug) : null);
  const serverView = (s: typeof servers.$inferSelect) => ({
    id: s.id,
    name: s.name,
    version: s.version,
    url: s.url,
    directAccess: directAccessView(s),
    endpoints: serverEndpoints(s),
    /** Its relay address while the relay is on (null: off). */
    relayUrl: relayUrl(s),
    /** The server's tunnel is open right now. */
    relayConnected: s.relayEnabled && relay.connected(s.id),
    lastSeenAt: s.lastSeenAt,
    online: s.lastSeenAt > now() - ONLINE_WINDOW || relay.connected(s.id),
  });

  /** The servers this account owns, and the ones where one of its users is this account. */
  const accessible = (accountId: number) => {
    const owned = db.select().from(servers).where(eq(servers.accountId, accountId)).all();
    const memberOf = db
      .select({ server: servers })
      .from(memberships)
      .innerJoin(servers, eq(memberships.serverId, servers.id))
      .where(and(eq(memberships.accountId, accountId), isNotNull(servers.accountId)))
      .all()
      .map((r) => r.server)
      .filter((s) => !owned.some((o) => o.id === s.id));
    return [...owned.map((s) => ({ ...serverView(s), role: 'owner' as const })), ...memberOf.map((s) => ({ ...serverView(s), role: 'member' as const }))];
  };

  app.get('/api/servers', async (request) => accessible(account(request).id));

  /**
   * Opening a server: a one-time ticket the server exchanges (with its own secret) for who this is,
   * so the browser or app is signed in there without a password.
   */
  app.post('/api/servers/:id/open', async (request) => {
    const me = account(request);
    limiter.check(`server-open:${me.id}`, now());
    const { id } = z.object({ id: z.string().max(64) }).parse(request.params);
    const s = accessible(me.id).find((x) => x.id === id);
    if (!s) throw new HttpError(404, 'Not found.');
    const lanAddresses = s.endpoints.filter((endpoint) => endpoint.type === 'lan').map((endpoint) => endpoint.url);
    return { ticket: newTicket(id, me.id), addresses: [...lanAddresses, s.directAccess.url, s.url, s.relayUrl].filter((address): address is string => !!address), endpoints: s.endpoints };
  });

  function newTicket(serverId: string, accountId: number): string {
    const ticket = newToken();
    const t = now();
    db.delete(tickets).where(lt(tickets.expiresAt, t)).run();
    db.insert(tickets).values({ ticketHash: sha256(ticket), serverId, accountId, expiresAt: t + TICKET_MS }).run();
    return ticket;
  }

  /**
   * app.vidalune.com/_vl/open?server=…: this browser uses that server from now on (remembered), and
   * is signed in there with a ticket. Without a server: the one chosen before.
   */
  app.get('/open', async (request, reply) => {
    if (!isAppHost(request.raw) || !config.frontendDir) throw new HttpError(404, 'Not found.');
    const { server: wanted } = z.object({ server: z.string().max(64).optional() }).parse(request.query);
    const me = accountByToken(sessionToken(request));
    if (!me) return reply.redirect(`${APP_PREFIX}/`);
    const id = wanted ?? request.cookies[SERVER_COOKIE];
    const s = id ? accessible(me.id).find((x) => x.id === id) : undefined;
    // Not (any more) theirs, or not reachable through the relay: choose again.
    if (!s || !(await relay.ready(s.id, reply.raw))) return reply.redirect(`${APP_PREFIX}/servers?choose${s ? `&offline=${encodeURIComponent(s.id)}` : ''}`);
    reply.setCookie(SERVER_COOKIE, s.id, { path: '/', httpOnly: true, sameSite: 'lax', secure: secureCookie, maxAge: 365 * 86_400 });
    return reply.header('Cache-Control', 'no-store').redirect(`/sso?ticket=${encodeURIComponent(newTicket(s.id, me.id))}`);
  });

  /** Someone who uses a server connects their Vidalune account with the code it showed them. */
  app.post('/api/join', async (request) => {
    const me = account(request);
    limiter.check(`join:${me.id}`, now());
    const { code } = z.object({ code: z.string().max(20) }).parse(request.body);
    const normalized = normalizeLinkCode(code);
    const row = normalized ? db.select().from(memberCodes).where(and(eq(memberCodes.codeHash, sha256(normalized)), gt(memberCodes.expiresAt, now()))).get() : undefined;
    if (!row) throw new HttpError(400, 'This code is not valid (any more). Ask the server for a new one.');
    db.insert(memberships).values({ serverId: row.serverId, userRef: row.userRef, accountId: me.id, createdAt: now() }).onConflictDoUpdate({ target: [memberships.serverId, memberships.userRef], set: { accountId: me.id, createdAt: now() } }).run();
    db.delete(memberCodes).where(eq(memberCodes.codeHash, row.codeHash)).run();
    return serverView(db.select().from(servers).where(eq(servers.id, row.serverId)).get()!);
  });

  /** An invitation, before signing in: which server it is for (nothing else). */
  const openInvite = (token: string) => {
    const row = db.select().from(invites).where(and(eq(invites.tokenHash, sha256(token)), gt(invites.expiresAt, now()))).get();
    const s = row ? db.select().from(servers).where(eq(servers.id, row.serverId)).get() : undefined;
    if (!row || !s?.accountId) throw new HttpError(404, 'This invitation is not valid (any more). Ask for a new one.');
    return { row, server: s };
  };
  const inviteToken = z.object({ token: z.string().min(20).max(200) });

  app.post('/api/invite', async (request) => {
    limiter.check(`invite:${clientKey(request.ip)}`, now());
    const { server: s, row } = openInvite(inviteToken.parse(request.body).token);
    return { server: s.name, expiresAt: row.expiresAt };
  });

  /** Accepting an invitation (once): the server is in this account's list, and makes a user for it on first open. */
  app.post('/api/invite/accept', async (request) => {
    const me = account(request);
    limiter.check(`invite:${me.id}`, now());
    const { row, server: s } = openInvite(inviteToken.parse(request.body).token);
    if (accessible(me.id).some((x) => x.id === s.id)) throw new HttpError(409, `You already use ${s.name} with this account.`);
    db.insert(memberships).values({ serverId: s.id, userRef: invitedRef(row.ref), accountId: me.id, createdAt: now() }).onConflictDoNothing().run();
    db.delete(invites).where(eq(invites.tokenHash, row.tokenHash)).run();
    return serverView(s);
  });

  /** Entering the code a server shows links that server to this account. */
  app.post('/api/link', async (request) => {
    const me = account(request);
    limiter.check(`link:${me.id}`, now());
    const { code } = z.object({ code: z.string().max(20) }).parse(request.body);
    const normalized = normalizeLinkCode(code);
    const row = normalized ? db.select().from(linkCodes).where(and(eq(linkCodes.codeHash, sha256(normalized)), gt(linkCodes.expiresAt, now()))).get() : undefined;
    if (!row) throw new HttpError(400, 'This code is not valid (any more). Ask the server for a new one.');
    // Each linked server takes an address in the shared DNS zone and certificates: a few per account.
    const owned = db.select({ id: servers.id }).from(servers).where(eq(servers.accountId, me.id)).all().filter((s) => s.id !== row.serverId).length;
    if (owned >= config.maxServersPerAccount && !isCeo(me)) throw new HttpError(409, `One account can link at most ${config.maxServersPerAccount} servers. Unlink one first.`);
    db.update(servers).set({ accountId: me.id }).where(eq(servers.id, row.serverId)).run();
    // The administrator who linked it signs in with this account from now on.
    if (row.userRef) db.insert(memberships).values({ serverId: row.serverId, userRef: row.userRef, accountId: me.id, createdAt: now() }).onConflictDoUpdate({ target: [memberships.serverId, memberships.userRef], set: { accountId: me.id } }).run();
    db.delete(linkCodes).where(eq(linkCodes.serverId, row.serverId)).run();
    return serverView(db.select().from(servers).where(eq(servers.id, row.serverId)).get()!);
  });

  app.delete('/api/servers/:id', async (request) => {
    const me = account(request);
    const { id } = z.object({ id: z.string().max(64) }).parse(request.params);
    const res = db.update(servers).set({ accountId: null, relayEnabled: false }).where(and(eq(servers.id, id), eq(servers.accountId, me.id))).run();
    if (res.changes) {
      relay.drop(id);
      return { ok: true };
    }
    // Not the owner: leave the server (its user no longer signs in with this account).
    const left = db.delete(memberships).where(and(eq(memberships.serverId, id), eq(memberships.accountId, me.id))).run();
    if (!left.changes) throw new HttpError(404, 'Not found.');
    return { ok: true };
  });

  // ---- the server side: a Vidalune server registers, asks for codes, and reports in

  function server(request: FastifyRequest) {
    const auth = request.headers.authorization ?? '';
    const m = /^Server ([\w-]{1,64}):([\w-]{20,200})$/.exec(auth);
    const row = m ? db.select().from(servers).where(eq(servers.id, m[1])).get() : undefined;
    if (!row || !m || !crypto.timingSafeEqual(Buffer.from(row.secretHash), Buffer.from(sha256(m[2])))) throw new HttpError(401, 'Unknown server.');
    return row;
  }

  // Shared detection: a few hundred calls an hour per server (a whole library the first time).
  const detectionLimiter = new RateLimiter(600, 3_600_000);
  detectionRoutes(app, { db, server, now, limit: (key) => detectionLimiter.check(key, now()) });

  // Online subtitles with the one OpenSubtitles key of vidalune.com. Per server: new downloads are
  // a small share of the daily allowance there; files kept here and searches only stop floods.
  const subtitleLimiters = { settings: new RateLimiter(10, 60_000), search: new RateLimiter(120, 3_600_000), download: new RateLimiter(40, 86_400_000), kept: new RateLimiter(300, 3_600_000) };
  communityRoutes(app, {
    community,
    ceo: (request) => {
      const me = account(request);
      if (!isCeo(me)) throw new HttpError(403, 'Only for the CEO of Vidalune.');
      return me;
    },
    limit: (key) => subtitleLimiters.settings.check(key, now()),
  });
  billingRoutes(app, {
    billing,
    ceo: (request) => {
      const me = account(request);
      if (!isCeo(me)) throw new HttpError(403, 'Only for the CEO of Vidalune.');
      return me;
    },
    limit: (key) => subtitleLimiters.settings.check(key, now()),
    record: (actor, action, detail) => void db.insert(ceoEvents).values({ at: now(), actor, action, target: 'vidalune.com', detail: JSON.stringify(detail) }).run(),
  });
  mailRoutes(app, {
    settings: mailSettings,
    ceo: (request) => {
      const me = account(request);
      if (!isCeo(me)) throw new HttpError(403, 'Only for the CEO of Vidalune.');
      return me;
    },
    confirmSelf: (me) => {
      db.update(accounts).set({ emailVerifiedAt: now() }).where(and(eq(accounts.id, me.id), isNull(accounts.emailVerifiedAt))).run();
    },
    limit: (key) => limiter.check(key, now()),
    verify: opts.mailVerify ?? smtpVerify,
    sendNow: (c, message) => transportFor(c)({ ...message, from: c.from, headers: c.headers }),
    language: (request) => pickLanguage(request.body, request.headers['accept-language']),
    controlCenterUrl: `${config.publicUrl}/admin`,
    log: (message) => console.info(message),
  });
  app.decorate('mailStatus', () => mailSettings.describe());
  // Metadata with the one TMDB key of vidalune.com. Per server: a first scan of a large library is a
  // few thousand questions; answers kept here are shared by every server.
  const tmdbProxy = new TmdbProxy({ db, fetchImpl: opts.fetchImpl ?? ((input, init) => fetch(input, init)), now, log: (message) => console.warn(message) });
  const tmdbLimiter = new RateLimiter(6000, 3_600_000);
  const tvdbLimit = new RateLimiter(120, 3_600_000);
  function tvdbKey(): string {
    const row = db.select().from(serviceSettings).where(eq(serviceSettings.key, 'tvdb')).get();
    return row ? (JSON.parse(row.value) as { apiKey: string }).apiKey : '';
  }
  function tvdbOwner(request: Parameters<typeof account>[0]) {
    const me = account(request);
    if (!isCeo(me)) throw new HttpError(403, 'Only for the CEO of Vidalune.');
    return me;
  }
  app.get('/api/ceo/tvdb', async (request) => {
    tvdbOwner(request);
    return { configured: !!tvdbKey() };
  });
  app.put('/api/ceo/tvdb', async (request) => {
    const me = tvdbOwner(request);
    subtitleLimiters.settings.check('tvdb-settings:' + me.email, now());
    const { apiKey } = z.object({ apiKey: z.string().trim().min(1).max(512) }).parse(request.body);
    try {
      await tvdbLogin({ apiKey }, opts.fetchImpl);
    } catch {
      throw new HttpError(400, 'TVDB login failed.');
    }
    const fields = { value: JSON.stringify({ apiKey }), updatedAt: now(), updatedBy: me.email };
    db.insert(serviceSettings).values({ key: 'tvdb', ...fields }).onConflictDoUpdate({ target: serviceSettings.key, set: fields }).run();
    return { configured: true };
  });
  app.delete('/api/ceo/tvdb', async (request) => {
    tvdbOwner(request);
    db.delete(serviceSettings).where(eq(serviceSettings.key, 'tvdb')).run();
    return { configured: false };
  });
  app.post('/api/tvdb', async (request) => {
    const me = server(request);
    if (!me.accountId) throw new HttpError(403, 'Link this server first.');
    tvdbLimit.check('tvdb:' + me.id, now());
    const { title, year } = z.object({ title: z.string().trim().min(1).max(300), year: z.number().int().min(1800).max(2200) }).parse(request.body);
    const apiKey = tvdbKey();
    if (!apiKey) throw new HttpError(503, 'TVDB is unavailable.');
    try {
      return { id: await tvdbSeries({ apiKey }, title, year, opts.fetchImpl) };
    } catch {
      throw new HttpError(502, 'TVDB lookup failed.');
    }
  });
  tmdbRoutes(app, {
    proxy: tmdbProxy,
    ceo: (request) => {
      const me = account(request);
      if (!isCeo(me)) throw new HttpError(403, 'Only for the CEO of Vidalune.');
      return me;
    },
    server,
    limit: (key) => (key.startsWith('tmdb-settings:') ? subtitleLimiters.settings : tmdbLimiter).check(key, now()),
  });
  subtitleRoutes(app, {
    db,
    proxy: new SubtitleProxy({ db, fetchImpl: opts.fetchImpl ?? ((input, init) => fetch(input, init)), now, userAgent: 'Vidalune v1' }),
    ceo: (request) => {
      const me = account(request);
      if (!isCeo(me)) throw new HttpError(403, 'Only for the CEO of Vidalune.');
      return me;
    },
    server,
    limit: (key) => {
      const which = key.startsWith('subtitle-settings:') ? 'settings' : key.startsWith('subtitle-search:') ? 'search' : key.startsWith('subtitle-download:') ? 'download' : 'kept';
      subtitleLimiters[which].check(key, now());
    },
  });

  /** Why each server's direct address is not ready, from its last check (kept in memory). */
  const directProblems = new Map<string, DirectProblem>();
  const directChecks = new Map<string, Promise<void>>();
  /** Points this server's hostname at its address and checks the port from outside; one at a time per server. */
  const checkDirect = (id: string, accountId: number | null, publicIp: string | null, port: number, tlsReady: boolean, recordHolds = false, home: { address: string | null; had: boolean } = { address: null, had: false }): Promise<void> => {
    const running = directChecks.get(id);
    if (running) return running;
    const job = (async () => {
      // The home name: points at the server's private address (only for a linked server). It works
      // only inside that home network; elsewhere apps fall back to the public address.
      let homeDnsReady = false;
      if (directDns && accountId && home.address) {
        try {
          await directDns.upsertAddress(homeHostname(id), home.address);
          homeDnsReady = true;
        } catch (err) {
          homeDnsReady = home.had;
          console.warn(`Home DNS update failed for server ${id}: ${(err as Error).message}`);
        }
      } else if (directDns && home.had) {
        try {
          await directDns.deleteAddress(homeHostname(id));
        } catch (err) {
          console.warn(`Home DNS cleanup failed for server ${id}: ${(err as Error).message}`);
        }
      }
      db.update(servers).set({ homeDnsReady }).where(eq(servers.id, id)).run();
      let dnsReady = false;
      let problem: DirectProblem = null;
      if (directDns && accountId && publicIp) {
        try {
          await directDns.upsertAddress(directHostname(id), publicIp);
          dnsReady = true;
          dnsHealth = { ok: true, problem: null, at: now() };
        } catch (err) {
          problem = dnsProblem(err);
          dnsHealth = { ok: false, problem, at: now() };
          // Cloudflare did not take the update, but the record it has still points at this address.
          dnsReady = recordHolds;
          console.warn(`Direct DNS update failed for server ${id}: ${(err as Error).message}`);
        }
      } else if (directDns && accountId) {
        problem = 'no-public-ip';
      } else if (directDns) {
        try {
          await directDns.deleteAddress(directHostname(id));
        } catch (err) {
          console.warn(`Direct DNS cleanup failed for server ${id}: ${(err as Error).message}`);
        }
      }
      let portOpen = false;
      if (dnsReady && tlsReady) {
        portOpen = await probeDirect(directHostname(id), port);
        if (!portOpen) problem ??= 'port';
      }
      const checkedAt = now();
      db.update(servers).set({ directDnsReady: dnsReady, directDnsCheckedAt: checkedAt, directPortOpen: portOpen, directPortCheckedAt: checkedAt }).where(eq(servers.id, id)).run();
      directProblems.set(id, problem);
    })()
      .catch((err: unknown) => console.warn(`Direct access check failed for server ${id}: ${(err as Error).message}`))
      .finally(() => directChecks.delete(id));
    directChecks.set(id, job);
    return job;
  };

  const directAccessView = (s: typeof servers.$inferSelect) => ({
    configured: !!directDns,
    problem: directProblems.get(s.id) ?? null,
    hostname: directHostname(s.id),
    port: s.directPort,
    localEndpoints: storedLocalEndpoints(s.localEndpoints),
    dnsReady: s.directDnsReady,
    tlsReady: s.directTlsReady,
    portOpen: s.directPortOpen,
    checkedAt: s.directPortCheckedAt,
    url: s.directDnsReady && s.directTlsReady && s.directPortOpen ? `https://${directHostname(s.id)}${s.directPort === 443 ? '' : `:${s.directPort}`}` : null,
    home: s.homeAddress ? { hostname: homeHostname(s.id), address: s.homeAddress, port: s.homePort ?? s.directPort, dnsReady: s.homeDnsReady } : null,
  });

  /** https://<id>-home.<domain>:<port>, once the name points at the home address and the server's certificate covers it. */
  const homeUrl = (s: typeof servers.$inferSelect) => {
    if (!s.homeAddress || !s.homeDnsReady || !s.homeTlsReady || !s.directTlsReady) return null;
    const port = s.homePort ?? s.directPort;
    return `https://${homeHostname(s.id)}${port === 443 ? '' : `:${port}`}`;
  };

  const serverEndpoints = (s: typeof servers.$inferSelect) => {
    // At home: the server's home name (a bare private address cannot have a certificate).
    const home = homeUrl(s);
    const local = home && s.homeAddress ? [{ type: 'lan' as const, address: s.homeAddress, port: s.homePort ?? s.directPort, protocol: 'https' as const, url: home }] : [];
    const publicEndpoint = s.publicIp ? [{
      type: 'public' as const,
      address: s.publicIp,
      port: s.directPort,
      protocol: 'https' as const,
      url: directAccessView(s).url,
      reachable: s.directPortOpen,
    }] : [];
    return [...local, ...publicEndpoint];
  };

  const directAccessHeartbeat = (s: typeof servers.$inferSelect) => ({ ...directAccessView(s), publicIp: s.publicIp, endpoints: serverEndpoints(s) });

  const serverStatus = (s: typeof servers.$inferSelect) => {
    const owner = s.accountId ? db.select().from(accounts).where(eq(accounts.id, s.accountId)).get() : undefined;
    // allowed: the owner has remote access (everyone may watch away from home); usable: the relay may
    // connect (the owner, or someone using the server, has remote access); remoteUsers: the server's
    // users with remote access of their own.
    return {
      linked: !!owner,
      account: owner?.email ?? null,
      directAccess: directAccessHeartbeat(s),
      relay: { enabled: s.relayEnabled && !!owner, allowed: hasRemote(owner), usable: relayUsable(s.id, s.accountId), url: owner ? relayUrl(s) : null, connected: s.relayEnabled && relay.connected(s.id) },
      remoteUsers: owner ? remoteUsers(s.id) : [],
    };
  };

  app.post('/api/server/register', async (request) => {
    limiter.check(`register:${clientKey(request.ip)}`, now());
    const body = z.object({ name: serverName, version, url: serverUrl, localEndpoints: z.array(localEndpointSchema).max(16).default([]), directPort: z.number().int().min(1).max(65535).default(DEFAULT_DIRECT_PORT) }).parse(request.body);
    const id = crypto.randomUUID();
    const secret = newToken();
    const t = now();
    db.insert(servers).values({ id, secretHash: sha256(secret), name: body.name, version: body.version, url: body.url ?? null, localEndpoints: JSON.stringify(body.localEndpoints), directPort: body.directPort, createdAt: t, lastSeenAt: t }).run();
    return { id, secret };
  });

  app.post('/api/server/code', async (request) => {
    const me = server(request);
    limiter.check(`code:${me.id}`, now());
    const { userRef: ref } = z.object({ userRef: userRef.optional() }).parse(request.body ?? {});
    const code = newLinkCode();
    const expiresAt = now() + CODE_MINUTES * 60_000;
    db.insert(linkCodes).values({ codeHash: sha256(code), serverId: me.id, userRef: ref ?? null, expiresAt }).onConflictDoUpdate({ target: linkCodes.serverId, set: { codeHash: sha256(code), userRef: ref ?? null, expiresAt } }).run();
    return { code, expiresAt, linkUrl: `${config.publicUrl}/link` };
  });

  /** A server reports its name, version and address; the answer says whether it is linked, and to whom. */
  app.post('/api/server/heartbeat', async (request) => {
    const me = server(request);
    limiter.check(`heartbeat:${me.id}`, now());
    const body = z.object({ name: serverName, version, url: serverUrl, localEndpoints: z.array(localEndpointSchema).max(16).default([]), directPort: z.number().int().min(1).max(65535).default(DEFAULT_DIRECT_PORT), directTlsReady: z.boolean().default(false), home: homeSchema.nullable().default(null), homeTlsReady: z.boolean().default(false) }).parse(request.body);
    const publicIp = publicAddress(request.ip);
    db.update(servers)
      .set({ name: body.name, version: body.version, url: body.url ?? null, localEndpoints: JSON.stringify(body.localEndpoints), publicIp, directPort: body.directPort, directTlsReady: body.directTlsReady, homeAddress: body.home?.address ?? null, homePort: body.home?.port ?? null, homeTlsReady: body.homeTlsReady, lastSeenAt: now() })
      .where(eq(servers.id, me.id))
      .run();
    // DNS and the port check run on their own: the answer waits for them a few seconds at most, so a
    // slow or refusing Cloudflare never makes the server think vidalune.com is unreachable.
    // The record set before still points here when the address did not change: a failed update keeps it.
    const recordHolds = me.directDnsReady && !!publicIp && me.publicIp === publicIp;
    // The home name follows the reported home address (the old record is kept while Cloudflare refuses an update).
    // `had`: the record is there as far as this service knows (kept while Cloudflare refuses an update
    // to the same address; removed when the server no longer reports one).
    const home = { address: body.home?.address ?? null, had: me.homeDnsReady && (!body.home || body.home.address === me.homeAddress) };
    await settleWithin(checkDirect(me.id, me.accountId, publicIp, body.directPort, body.directTlsReady, recordHolds, home), opts.heartbeatWaitMs ?? HEARTBEAT_WAIT_MS);
    // Whether this server gets its metadata through vidalune.com (linked, and a key is set here).
    // The latest Vidalune (this service is built with every release): administrators see an update notice within minutes.
    return { ...serverStatus(db.select().from(servers).where(eq(servers.id, me.id)).get()!), tmdb: tmdbProxy.available && !!me.accountId, tvdb: !!me.accountId && !!tvdbKey(), release: { version: releaseVersion, url: `${config.publicUrl}/install` } };
  });

  const certificateJobs = new Map<string, CertificateJob>();

  app.post('/api/server/direct/certificate', async (request, reply) => {
    const me = server(request);
    if (!me.accountId) throw new HttpError(409, 'Link this server to a Vidalune account first.');
    if (!directCertificates || !me.directDnsReady) throw new HttpError(503, 'Direct server DNS is not ready.');
    const { csr, keyId } = z.object({ csr: z.string().min(1).max(30_000), keyId: z.string().regex(/^[a-f0-9]{64}$/).optional() }).parse(request.body);
    limiter.check(`direct-certificate:${me.id}`, now());
    const hostname = directHostname(me.id);
    // The home name may be in the same certificate (it is this server's, whatever address it points at).
    const home = homeHostname(me.id);
    // A new certificate costs from Let's Encrypt's weekly limit for the whole domain: one server may
    // ask a few a day, and all servers together stay well under that limit. Asking again for the same
    // key (waiting for its result) costs nothing.
    const job0 = certificateJobs.get(me.id);
    if (!(keyId && job0?.keyId === keyId)) {
      certificatesPerServer.check(`certificate:${me.id}`, now());
      certificatesAll.check('certificates', now());
    }
    if (!keyId) {
      try {
        return { hostname, homeHostname: home, certificate: await directCertificates.issue(hostname, csr, [home]) };
      } catch (err) {
        console.warn(`Direct TLS certificate issuance failed for server ${me.id}: ${(err as Error).message}`);
        throw new HttpError(502, 'Could not issue the direct server certificate. Check DNS and try again later.');
      }
    }

    let job = certificateJobs.get(me.id);
    if (job && job.keyId !== keyId && !job.result) return reply.code(202).send({ pending: true });
    if (job?.result && (job.keyId !== keyId || now() - job.finishedAt! > CERTIFICATE_KEEP_MS)) {
      certificateJobs.delete(me.id);
      job = undefined;
    }
    if (!job) {
      const started: CertificateJob = { keyId, promise: Promise.resolve() };
      started.promise = directCertificates.issue(hostname, csr, [home]).then(
        (certificate) => {
          started.result = { certificate };
          started.finishedAt = now();
        },
        (err) => {
          console.warn(`Direct TLS certificate issuance failed for server ${me.id}: ${(err as Error).message}`);
          started.result = { failed: true };
          started.finishedAt = now();
        },
      );
      certificateJobs.set(me.id, started);
      job = started;
    }
    const current = job;
    await Promise.race([current.promise, new Promise<void>((resolve) => setTimeout(resolve, opts.directCertificateWaitMs ?? 25_000).unref())]);
    if (!current.result) return reply.code(202).send({ pending: true });
    if ('failed' in current.result) {
      certificateJobs.delete(me.id);
      throw new HttpError(502, 'Could not issue the direct server certificate. Check DNS and try again later.');
    }
    return { hostname, homeHostname: home, certificate: current.result.certificate };
  });

  /** The server's administrator turns the relay on or off (only for a linked server). */
  app.post('/api/server/relay', async (request) => {
    const me = server(request);
    const { enabled } = z.object({ enabled: z.boolean() }).parse(request.body);
    if (enabled && !me.accountId) throw new HttpError(409, 'Link this server to a Vidalune account first.');
    if (enabled && !relayUsable(me.id, me.accountId)) throw new HttpError(402, 'Remote access through Vidalune needs a subscription.');
    let slug = me.relaySlug;
    if (enabled && !slug) {
      // A new, unused address (kept when the relay is turned off and on again).
      do slug = newSlug();
      while (db.select({ id: servers.id }).from(servers).where(eq(servers.relaySlug, slug)).get());
    }
    db.update(servers).set({ relayEnabled: enabled, relaySlug: slug }).where(eq(servers.id, me.id)).run();
    return serverStatus(db.select().from(servers).where(eq(servers.id, me.id)).get()!).relay;
  });

  /** A code for one of the server's users to connect their own Vidalune account. */
  app.post('/api/server/member-code', async (request) => {
    const me = server(request);
    if (!me.accountId) throw new HttpError(409, 'Link this server to a Vidalune account first.');
    limiter.check(`member-code:${me.id}`, now());
    const { userRef: ref } = z.object({ userRef }).parse(request.body);
    const code = newLinkCode();
    const expiresAt = now() + CODE_MINUTES * 60_000;
    db.delete(memberCodes).where(and(eq(memberCodes.serverId, me.id), eq(memberCodes.userRef, ref))).run();
    db.insert(memberCodes).values({ codeHash: sha256(code), serverId: me.id, userRef: ref, expiresAt }).run();
    return { code, expiresAt, linkUrl: `${config.publicUrl}/join` };
  });

  /** Which of the server's users have connected a Vidalune account. */
  app.get('/api/server/members', async (request) => {
    const me = server(request);
    return db
      .select({ userRef: memberships.userRef, email: accounts.email })
      .from(memberships)
      .innerJoin(accounts, eq(memberships.accountId, accounts.id))
      .where(eq(memberships.serverId, me.id))
      .all();
  });

  app.delete('/api/server/members/:userRef', async (request) => {
    const me = server(request);
    const { userRef: ref } = z.object({ userRef }).parse(request.params);
    db.delete(memberships).where(and(eq(memberships.serverId, me.id), eq(memberships.userRef, ref))).run();
    return { ok: true };
  });

  /** An invitation link for someone to use this server (seven days, once). */
  app.post('/api/server/invites', async (request) => {
    const me = server(request);
    if (!me.accountId) throw new HttpError(409, 'Link this server to a Vidalune account first.');
    limiter.check(`invites:${me.id}`, now());
    const { ref } = z.object({ ref: inviteRef }).parse(request.body);
    const token = newToken();
    const t = now();
    db.delete(invites).where(lt(invites.expiresAt, t)).run();
    db.insert(invites).values({ tokenHash: sha256(token), serverId: me.id, ref, createdAt: t, expiresAt: t + INVITE_MS }).onConflictDoUpdate({ target: [invites.serverId, invites.ref], set: { tokenHash: sha256(token), createdAt: t, expiresAt: t + INVITE_MS } }).run();
    // The token rides along after "#": it is not sent to the service in the page request.
    return { url: `${config.publicUrl}/invite#${token}`, expiresAt: t + INVITE_MS };
  });

  /** Withdrawn: the link stops working, and whoever accepted it no longer has the server in their list. */
  app.delete('/api/server/invites/:ref', async (request) => {
    const me = server(request);
    const { ref } = z.object({ ref: inviteRef }).parse(request.params);
    db.delete(invites).where(and(eq(invites.serverId, me.id), eq(invites.ref, ref))).run();
    db.delete(memberships).where(and(eq(memberships.serverId, me.id), eq(memberships.userRef, invitedRef(ref)))).run();
    return { ok: true };
  });

  /** The server made a user for an accepted invitation: that account signs in as this user from now on. */
  app.post('/api/server/invites/:ref/user', async (request) => {
    const me = server(request);
    const { ref } = z.object({ ref: inviteRef }).parse(request.params);
    const { userRef: to } = z.object({ userRef }).parse(request.body);
    const row = db.select().from(memberships).where(and(eq(memberships.serverId, me.id), eq(memberships.userRef, invitedRef(ref)))).get();
    if (!row) throw new HttpError(404, 'Not found.');
    db.delete(memberships).where(and(eq(memberships.serverId, me.id), eq(memberships.userRef, to))).run();
    db.update(memberships).set({ userRef: to }).where(and(eq(memberships.serverId, me.id), eq(memberships.userRef, invitedRef(ref)))).run();
    return { ok: true };
  });

  /** The server exchanges a ticket (once) for who is opening it: the account and its user there. */
  app.post('/api/server/ticket', async (request) => {
    const me = server(request);
    const { ticket } = z.object({ ticket: z.string().min(20).max(200) }).parse(request.body);
    const row = db.select().from(tickets).where(and(eq(tickets.ticketHash, sha256(ticket)), eq(tickets.serverId, me.id))).get();
    if (row) db.delete(tickets).where(eq(tickets.ticketHash, row.ticketHash)).run();
    if (!row || row.expiresAt < now()) throw new HttpError(401, 'This sign-in link is not valid (any more).');
    const who = db.select().from(accounts).where(eq(accounts.id, row.accountId)).get();
    const member = db
      .select()
      .from(memberships)
      .where(and(eq(memberships.serverId, me.id), eq(memberships.accountId, row.accountId)))
      .orderBy(desc(memberships.createdAt))
      .get();
    // The server's owner (the account it is linked to) is known without a user of their own yet:
    // the server then signs them in as its administrator and connects them (see owner-member).
    return { email: who?.email ?? null, userRef: member?.userRef ?? null, owner: me.accountId !== null && row.accountId === me.accountId };
  });

  /**
   * The server connects its owner's Vidalune account to a user there (its administrator), so the
   * owner signs in with that account alone. Only ever for the account the server is linked to.
   */
  app.post('/api/server/owner-member', async (request) => {
    const me = server(request);
    if (!me.accountId) throw new HttpError(409, 'Link this server to a Vidalune account first.');
    const body = z.object({ userRef }).parse(request.body);
    db.delete(memberships).where(and(eq(memberships.serverId, me.id), eq(memberships.accountId, me.accountId))).run();
    db.insert(memberships).values({ serverId: me.id, userRef: body.userRef, accountId: me.accountId, createdAt: now() }).onConflictDoUpdate({ target: [memberships.serverId, memberships.userRef], set: { accountId: me.accountId, createdAt: now() } }).run();
    return { email: db.select().from(accounts).where(eq(accounts.id, me.accountId)).get()?.email ?? null };
  });

  /**
   * After someone signed in on the server with a username and password (their Vidalune account did
   * not know that user yet), the server connects that user to the account the ticket was for: from
   * then on they sign in there with their Vidalune account alone.
   */
  app.post('/api/server/claim', async (request) => {
    const me = server(request);
    if (!me.accountId) throw new HttpError(409, 'Link this server to a Vidalune account first.');
    const body = z.object({ ticket: z.string().min(20).max(200), userRef }).parse(request.body);
    const row = db.select().from(tickets).where(and(eq(tickets.ticketHash, sha256(body.ticket)), eq(tickets.serverId, me.id))).get();
    if (row) db.delete(tickets).where(eq(tickets.ticketHash, row.ticketHash)).run();
    if (!row || row.expiresAt < now()) throw new HttpError(401, 'This sign-in link is not valid (any more).');
    // One Vidalune account per user here: the account moves to this user if it had another one.
    db.delete(memberships).where(and(eq(memberships.serverId, me.id), eq(memberships.accountId, row.accountId))).run();
    db.insert(memberships).values({ serverId: me.id, userRef: body.userRef, accountId: row.accountId, createdAt: now() }).onConflictDoUpdate({ target: [memberships.serverId, memberships.userRef], set: { accountId: row.accountId, createdAt: now() } }).run();
    return { email: db.select().from(accounts).where(eq(accounts.id, row.accountId)).get()?.email ?? null };
  });

  /** The server's administrator stops using the account service: everything about it is removed. */
  app.delete('/api/server', async (request) => {
    const me = server(request);
    relay.drop(me.id);
    // The row goes too, so afterwards nothing could tell which record was this server's.
    if (directDns) {
      try {
        await directDns.deleteAddress(directHostname(me.id));
        if (me.homeDnsReady) await directDns.deleteAddress(homeHostname(me.id));
      } catch (err) {
        console.warn(`Direct DNS cleanup failed for server ${me.id}: ${(err as Error).message}`);
      }
    }
    db.delete(servers).where(eq(servers.id, me.id)).run();
    return { ok: true };
  });

  // ---- the CEO panel (/ceo): customers, access, relays and figures over time
  const ceo = ceoRoutes(app, {
    db,
    account,
    isCeo,
    now,
    mainCapacityMbps: config.relayMaxMbps,
    defaultServerMbps: config.relayServerMbps,
    relay,
    accessChanged: () => relay.dropUnallowed(),
    signOut: (accountId) => void db.delete(accountSessions).where(eq(accountSessions.accountId, accountId)).run(),
    fetchImpl: opts.fetchImpl,
    directDnsUsage: () => dnsUsage,
    directDnsHealth: () => dnsHealth,
    mailEnabled: () => mailer.enabled,
  });
  app.decorate('ceoMonitor', ceo.monitor);
  // Intros and credits: what servers found, and the CEO's corrections every server takes over.
  detectionCeoRoutes(app, {
    db,
    now,
    ceo: (request) => {
      const me = account(request);
      if (!isCeo(me)) throw new CeoError(403, 'Only for the CEO of Vidalune.');
      return me;
    },
    record: (actor, action, target, detail) => void db.insert(ceoEvents).values({ at: now(), actor, action, target, detail: detail ? JSON.stringify(detail) : null }).run(),
    showTitle: async (tmdbShow) => {
      if (!tmdbProxy.available) return undefined;
      const answer = await tmdbProxy.answer(questionKey({ path: `/tv/${tmdbShow}`, params: {} }));
      if (answer.status !== 200) return null;
      const name = (JSON.parse(answer.body) as { name?: unknown }).name;
      return typeof name === 'string' && name ? name.slice(0, 300) : null;
    },
  });

  // ---- installing Vidalune: the page, a compose file, the installer, the app and the latest version

  const APK = /^vidalune-(\d+\.\d+\.\d+)\.apk$/;
  /** The newest Android app present (null: none in this image). */
  const latestApk = () => {
    let files: string[];
    try {
      files = fs.readdirSync(config.downloadDir).filter((f) => APK.test(f));
    } catch {
      return null;
    }
    const v = (f: string) => APK.exec(f)![1].split('.').map(Number);
    return files.sort((a, b) => {
      const [x, y] = [v(a), v(b)];
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    }).at(-1) ?? null;
  };

  const DEB = /^vidalune_(\d+\.\d+\.\d+)_(amd64|arm64)\.deb$/;
  /** The newest Debian/Ubuntu package present for an architecture (null: none in this image). */
  const latestDeb = (arch: 'amd64' | 'arm64') => {
    let files: string[];
    try {
      files = fs.readdirSync(config.downloadDir).filter((f) => DEB.exec(f)?.[2] === arch);
    } catch {
      return null;
    }
    const v = (f: string) => DEB.exec(f)![1].split('.').map(Number);
    return files.sort((a, b) => {
      const [x, y] = [v(a), v(b)];
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    }).at(-1) ?? null;
  };

  const EXE = /^vidalune-(\d+\.\d+\.\d+)-setup\.exe$/;
  /** The newest installer for Windows present (null: none in this image). */
  const latestWindows = () => {
    let files: string[];
    try {
      files = fs.readdirSync(config.downloadDir).filter((f) => EXE.test(f));
    } catch {
      return null;
    }
    const v = (f: string) => EXE.exec(f)![1].split('.').map(Number);
    return files.sort((a, b) => {
      const [x, y] = [v(a), v(b)];
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    }).at(-1) ?? null;
  };

  app.get('/api/releases/latest', async (_request, reply) => {
    reply.header('Cache-Control', 'public, max-age=3600');
    return { version: releaseVersion, url: `${config.publicUrl}/install`, app: latestApk() ? `${config.publicUrl}/download/app` : null };
  });

  app.get('/robots.txt', async (request, reply) => {
    if (isAppHost(request.raw)) return reply.type('text/plain; charset=utf-8').send('User-agent: *\nDisallow: /\n');
    return reply
      .type('text/plain; charset=utf-8')
      .header('Cache-Control', 'public, max-age=3600')
      .send(`User-agent: *\nDisallow: /api/\nDisallow: /apt/\nDisallow: /download/\nDisallow: /get\nDisallow: /get-deb\n\nSitemap: ${config.publicUrl}/sitemap.xml\n`);
  });
  app.get('/sitemap.xml', async (request, reply) => {
    if (isAppHost(request.raw)) return reply.code(404).header('X-Robots-Tag', 'noindex').send();
    return reply.type('application/xml; charset=utf-8').header('Cache-Control', 'public, max-age=3600').send(sitemap);
  });

  app.get('/install', async (request, reply) =>
    reply.type('text/html').header('Cache-Control', 'no-cache').send(installPage(pickLanguage(request.query, request.headers['accept-language']), config.publicUrl, releaseVersion, !!latestApk(), !!accountByToken(request.cookies[sessionCookie]), !!latestDeb('amd64'), !!community.discord(), !!latestWindows())),
  );
  app.get('/privacy', async (request, reply) => {
    if (isAppHost(request.raw)) throw new HttpError(404, 'Not found.');
    return reply.type('text/html').header('Cache-Control', 'no-cache').send(privacyPage(pickLanguage(request.query, request.headers['accept-language']), !!accountByToken(request.cookies[sessionCookie]), !!community.discord(), config.publicUrl, releaseVersion));
  });
  app.get('/install/docker-compose.yml', async (_request, reply) =>
    reply.type('text/yaml; charset=utf-8').header('Content-Disposition', 'attachment; filename="docker-compose.yml"').send(composeFile()),
  );
  app.get('/get', async (_request, reply) => reply.type('text/plain; charset=utf-8').header('Cache-Control', 'no-cache').send(installScript(config.publicUrl)));
  app.get('/get-deb', async (_request, reply) => reply.type('text/plain; charset=utf-8').header('Cache-Control', 'no-cache').send(debInstallScript(config.publicUrl)));

  /** The newest Android app. */
  app.get('/download/app', async (_request, reply) => {
    const file = latestApk();
    if (!file) throw new HttpError(404, 'The Android app is not available for download right now.');
    return reply.header('Cache-Control', 'no-cache').redirect(`/download/${file}`);
  });
  /** The signed apt repository Debian/Ubuntu installations update from (built into the image with the packages). */
  const APT_INDEX: Record<string, string> = {
    Packages: 'text/plain; charset=utf-8',
    'Packages.gz': 'application/gzip',
    Release: 'text/plain; charset=utf-8',
    InRelease: 'text/plain; charset=utf-8',
    'Release.gpg': 'application/pgp-signature',
    'vidalune.gpg': 'application/pgp-keys',
    'vidalune.asc': 'application/pgp-keys',
  };
  app.get<{ Params: { '*': string } }>('/apt/*', async (request, reply) => {
    const match = /^(?:\.\/)?([^/]+)$/.exec(request.params['*']);
    const { file } = z.object({ file: z.string().refine((f) => Object.hasOwn(APT_INDEX, f) || DEB.test(f)) }).parse({ file: match?.[1] });
    const full = path.join(config.downloadDir, 'apt', file);
    if (!fs.existsSync(full)) throw new HttpError(404, 'Not found.');
    const deb = DEB.test(file);
    return reply
      .type(deb ? 'application/vnd.debian.binary-package' : APT_INDEX[file])
      .header('Content-Length', String(fs.statSync(full).size))
      .header('Cache-Control', deb ? 'public, max-age=86400' : 'no-cache')
      .send(fs.createReadStream(full));
  });

  /** The newest Debian/Ubuntu package for amd64 or arm64. */
  app.get('/download/deb/:arch', async (request, reply) => {
    const { arch } = z.object({ arch: z.enum(['amd64', 'arm64']) }).parse(request.params);
    const file = latestDeb(arch);
    if (!file) throw new HttpError(404, 'The package is not available for download right now.');
    return reply.header('Cache-Control', 'no-cache').redirect(`/download/${file}`);
  });
  /** The newest installer for Windows. */
  app.get('/download/windows', async (_request, reply) => {
    const file = latestWindows();
    if (!file) throw new HttpError(404, 'The installer for Windows is not available for download right now.');
    return reply.header('Cache-Control', 'no-cache').redirect(`/download/${file}`);
  });
  app.get('/download/:file', async (request, reply) => {
    const { file } = z.object({ file: z.string().refine((f) => APK.test(f) || DEB.test(f) || EXE.test(f)) }).parse(request.params);
    const full = path.join(config.downloadDir, file);
    if (!fs.existsSync(full)) throw new HttpError(404, 'Not found.');
    return reply
      .type(DEB.test(file) ? 'application/vnd.debian.binary-package' : EXE.test(file) ? 'application/vnd.microsoft.portable-executable' : 'application/vnd.android.package-archive')
      .header('Content-Disposition', `attachment; filename="${file}"`)
      .header('Content-Length', String(fs.statSync(full).size))
      .header('Cache-Control', 'public, max-age=86400')
      .send(fs.createReadStream(full));
  });

  // ---- housekeeping and pages

  app.get('/health', async () => ({ status: 'ok' }));

  const prune = () => {
    const t = now();
    db.delete(accountSessions).where(lt(accountSessions.expiresAt, t)).run();
    db.delete(linkCodes).where(lt(linkCodes.expiresAt, t)).run();
    db.delete(memberCodes).where(lt(memberCodes.expiresAt, t)).run();
    db.delete(tickets).where(lt(tickets.expiresAt, t)).run();
    // Plans that ended: those servers are no longer reachable through the relay.
    relay.dropUnallowed();
    // Registered but never linked, and silent for 30 days: forgotten.
    db.delete(servers)
      .where(and(isNull(servers.accountId), lt(servers.lastSeenAt, t - 30 * DAY)))
      .run();
  };
  app.decorate('prune', prune);
  app.decorate('sweepDirectDns', runDnsSweep);

  if (config.webDir && fs.existsSync(path.join(config.webDir, 'index.html'))) {
    const webDir = config.webDir;
    await app.register(fastifyStatic, { root: webDir, prefix: '/', index: false, wildcard: false });
    const page = (_req: FastifyRequest, reply: FastifyReply) => reply.type('text/html').header('Cache-Control', 'no-cache').send(fs.readFileSync(path.join(webDir, 'index.html')));
    // The website's home page; on app.vidalune.com (reached as /_vl/) the account pages.
    app.get('/', async (request, reply) => {
      if (isAppHost(request.raw)) return page(request, reply);
      const lang = pickLanguage(request.query, request.headers['accept-language']);
      return reply.type('text/html').header('Cache-Control', 'no-cache').send(homePage(lang, !!accountByToken(request.cookies[sessionCookie]), !!community.discord(), config.publicUrl, releaseVersion, !billing.paying()));
    });
    app.get('/account', page);
    app.get('/link', page);
    app.get('/servers', page);
    app.get('/join', page);
    app.get('/invite', page);
    app.get('/verify', page);
    app.get('/reset', page);
    app.get('/email', page);
    app.get('/tv', page);
    // The Control Center: the page for everyone, its data only for the CEO and administrators
    // (checked by /api/ceo on every call). /ceo was its address before.
    app.get('/admin', (_req, reply) => reply.type('text/html').header('Cache-Control', 'no-cache').send(fs.readFileSync(path.join(webDir, 'ceo.html'))));
    app.get('/ceo', (_req, reply) => reply.redirect('/admin'));
  }
  const frontendDir = config.frontendDir;
  if (frontendDir) {
    // app.vidalune.com's web interface (requests there are rewritten to /_app/…; see serverFactory).
    await app.register(fastifyStatic, {
      root: frontendDir,
      prefix: '/_app/',
      index: false,
      wildcard: true,
      decorateReply: !config.webDir,
      preCompressed: true,
      allowedPath: (pathName, _root, request) => isAppHost(request.raw) && pathName !== '/index.html',
      setHeaders: (reply, file) => {
        reply.header('Cache-Control', /[/\\]assets[/\\]/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache');
        reply.header('Content-Security-Policy', appCsp(config.directDomain));
      },
    });
  }
  /** A page of the web interface: the app itself, once there is a server to show; else choose one. */
  const appPage = async (request: FastifyRequest, reply: FastifyReply) => {
    const cookies = cookiesOf(request.raw);
    const get = (name: string) => cookies.find(([cookieName]) => cookieName === name)?.[1];
    const { server } = chosenServer(get(sessionCookie), get(SERVER_COOKIE));
    if (!server || !(await relay.ready(server.id, reply.raw))) return reply.redirect(`${APP_PREFIX}/servers`);
    return reply.type('text/html').header('Cache-Control', 'no-cache').header('Content-Security-Policy', appCsp(config.directDomain, server.url)).send(fs.readFileSync(path.join(frontendDir!, 'index.html')));
  };
  if (frontendDir) {
    app.get('/_app/', async (request, reply) => {
      if (!isAppHost(request.raw)) throw new HttpError(404, 'Not found.');
      return appPage(request, reply);
    });
  }
  app.setNotFoundHandler(async (request, reply) => {
    // A script or style of another version (a tab from before an update) is missing, not a page.
    if (frontendDir && request.method === 'GET' && request.url.startsWith('/_app/') && !request.url.startsWith('/_app/assets/') && isAppHost(request.raw)) return appPage(request, reply);
    return reply.code(404).send({ error: 'Not found.' });
  });

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    prune: () => void;
    /** Removes the DNS records of servers that are gone (hourly); logs its findings, never throws. */
    sweepDirectDns: () => Promise<void>;
    relay: Relay;
    /** Checks the relays and writes down their state (every five minutes). */
    ceoMonitor: () => Promise<void>;
    /** One line for the log: where mail goes now. */
    mailStatus: () => string;
  }
}
