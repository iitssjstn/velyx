import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { requireAdmin, requireUser } from '../app.js';
import { accountOf, type SessionUser } from '../auth/sessions.js';
import { musicRequests, users } from '../db/schema.js';
import { HttpError, notFound, parseId } from '../http-error.js';
import { normalizeArrUrl } from '../services/arr.js';
import { isMbid, LIDARR_UNKNOWN, type LidarrState } from '../services/lidarr.js';
import type { MusicRequestRow } from '../services/music-requests.js';
import { MUSICBRAINZ_URL } from '../services/settings.js';
import { readCapped } from '../services/read-capped.js';
import type { FetchLike } from '../services/tmdb.js';
import { sameOrigin } from './arr.js';

const lidarrBody = z
  .object({
    url: z.string().trim().max(300),
    apiKey: z.string().trim().min(8).max(200).optional(),
    qualityProfileId: z.number().int().positive().nullable().optional(),
    metadataProfileId: z.number().int().positive().nullable().optional(),
    rootFolder: z.string().trim().max(1000).optional(),
  })
  .strict();
/** An e-mail address or a web address: MusicBrainz asks every program for a way to reach whoever runs it. */
const contact = z
  .string()
  .trim()
  .max(200)
  .refine((v) => /^[^\s@()]+@[^\s@()]+\.[^\s@()]+$/.test(v) || /^https?:\/\/[^\s()]+$/.test(v), 'Enter an e-mail address or a web address MusicBrainz can reach you at.');
const musicbrainzBody = z
  .object({
    enabled: z.boolean(),
    contact: z.union([contact, z.literal('')]),
    url: z.string().trim().max(300).optional(),
    covers: z.boolean().optional(),
  })
  .strict();
const listenbrainzBody = z
  .object({
    enabled: z.boolean(),
    discover: z.enum(['off', 'suggest', 'auto']),
    perWeek: z.number().int().min(1).max(50),
  })
  .strict();
const mbid = z.string().trim().refine(isMbid, 'Not a MusicBrainz id.');
const searchQuery = z.object({ q: z.string().trim().min(2).max(200) }).strict();
const requestBody = z.object({ mbid }).strict();
const declineBody = z.object({ reason: z.string().trim().max(300).optional() }).strict().optional();
/** Albums one person may ask for per hour, unless an administrator set another number for the account. */
const REQUESTS_PER_HOUR = 20;
/** Where Lidarr's album covers live; the only places the cover route below fetches from. */
const COVER_HOSTS = ['coverartarchive.org', 'archive.org', 'imagecache.lidarr.audio'];
const COVER_MAX_BYTES = 3 * 1024 * 1024;

/** Whether a cover address from Lidarr may be fetched: https on one of the known picture hosts (or below them). */
export function coverAllowed(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && COVER_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const COVER_REDIRECTS = 5;

/**
 * Fetches a cover from a picture host. Redirects are followed by hand, and every hop must be a
 * picture host too, so a redirect never makes this server ask anything else (the Cover Art Archive
 * sends you on to archive.org). The body is read up to COVER_MAX_BYTES and no further.
 */
export async function fetchCover(fetchImpl: FetchLike, url: string): Promise<{ type: string; bytes: Buffer } | null> {
  const signal = AbortSignal.timeout(15_000);
  let at = url;
  try {
    for (let hop = 0; hop <= COVER_REDIRECTS; hop++) {
      if (!coverAllowed(at)) return null;
      const response = await fetchImpl(at, { signal, redirect: 'manual' });
      if (response.status >= 300 && response.status < 400) {
        const next = response.headers.get('location');
        await response.body?.cancel().catch(() => undefined);
        if (!next) return null;
        at = new URL(next, at).toString();
        continue;
      }
      const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
      if (!response.ok || !COVER_TYPES.includes(type)) {
        await response.body?.cancel().catch(() => undefined);
        return null;
      }
      const length = Number(response.headers.get('content-length'));
      if (Number.isFinite(length) && length > COVER_MAX_BYTES) {
        await response.body?.cancel().catch(() => undefined);
        return null;
      }
      const bytes = await readCapped(response, COVER_MAX_BYTES);
      return bytes ? { type, bytes } : null;
    }
    return null;
  } catch {
    return null;
  }
}


/** The page asks this server for a cover (the browser only loads pictures from this server). */
export function coverPath(raw: string | null | undefined): string | null {
  return coverAllowed(raw) ? `/api/music/requests/cover?url=${encodeURIComponent(raw!)}` : null;
}

/**
 * The music connections an administrator sets up (Admin → Integrations): Lidarr, which fetches albums
 * viewers ask for, and MusicBrainz, which fills in albums' years, genres and covers. Both optional; both
 * are asked by this server itself, never through vidalune.com.
 */
export async function musicConnectionRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db } = ctx;

  // ------------------------------------------------------------------ Lidarr (administrators)
  app.get('/api/admin/lidarr', { preHandler: requireAdmin }, async () => ({ ...ctx.lidarr.safeConfig(), autoApprove: ctx.settings.get().requests.autoApprove }));

  app.put('/api/admin/lidarr', { preHandler: requireAdmin }, async (request) => {
    const body = lidarrBody.parse(request.body);
    const url = normalizeArrUrl(body.url, 'Lidarr');
    const previous = ctx.settings.get().lidarr;
    if (!url) {
      ctx.settings.update({ lidarr: { url: '', apiKey: '', qualityProfileId: null, metadataProfileId: null, rootFolder: '' } });
      ctx.lidarr.forget();
      ctx.audit.record('settings.updated', { actor: request.user, ip: request.ip, detail: 'lidarr disabled' });
      return ctx.lidarr.safeConfig();
    }
    const same = sameOrigin(previous.url, url);
    // The saved key only goes to the address it was saved for.
    const apiKey = body.apiKey || (same ? previous.apiKey : '');
    if (!apiKey) throw new HttpError(400, 'Enter the API key from Lidarr (Settings → General → Security).');
    const { version } = await ctx.lidarr.test(url, apiKey);
    // Profiles and folder belong to one Lidarr: another address starts without them.
    const keep = same && apiKey === previous.apiKey;
    const next = {
      url,
      apiKey,
      qualityProfileId: body.qualityProfileId !== undefined ? body.qualityProfileId : keep ? previous.qualityProfileId : null,
      metadataProfileId: body.metadataProfileId !== undefined ? body.metadataProfileId : keep ? previous.metadataProfileId : null,
      rootFolder: body.rootFolder !== undefined ? body.rootFolder : keep ? previous.rootFolder : '',
    };
    ctx.settings.update({ lidarr: next });
    ctx.lidarr.forget();
    if (body.qualityProfileId || body.metadataProfileId || body.rootFolder) {
      // Only what Lidarr has can be chosen.
      const options = await ctx.lidarr.options();
      const bad =
        (next.qualityProfileId !== null && !options.qualityProfiles.some((p) => p.id === next.qualityProfileId)) ||
        (next.metadataProfileId !== null && !options.metadataProfiles.some((p) => p.id === next.metadataProfileId)) ||
        (next.rootFolder !== '' && !options.rootFolders.some((f) => f.path === next.rootFolder));
      if (bad) {
        ctx.settings.update({ lidarr: { ...next, qualityProfileId: previous.qualityProfileId, metadataProfileId: previous.metadataProfileId, rootFolder: previous.rootFolder } });
        throw new HttpError(400, 'Choose a profile and folder that Lidarr has.');
      }
    }
    ctx.audit.record('settings.updated', { actor: request.user, ip: request.ip, detail: `lidarr connected at ${url}` });
    return { ...ctx.lidarr.safeConfig(), version };
  });

  app.post('/api/admin/lidarr/test', { preHandler: requireAdmin }, async () => {
    const { version } = await ctx.lidarr.testSaved();
    return { ...ctx.lidarr.safeConfig(), version, connected: true };
  });

  app.get('/api/admin/lidarr/options', { preHandler: requireAdmin }, async () => ctx.lidarr.options());

  // ------------------------------------------------------------------ MusicBrainz (administrators)
  app.get('/api/admin/musicbrainz', { preHandler: requireAdmin }, async () => ({ ...ctx.musicbrainz.safeConfig(), status: ctx.musicbrainz.status() }));

  app.put('/api/admin/musicbrainz', { preHandler: requireAdmin }, async (request) => {
    const body = musicbrainzBody.parse(request.body);
    const previous = ctx.settings.get().musicbrainz;
    const url = body.url ? normalizeArrUrl(body.url, 'MusicBrainz') || MUSICBRAINZ_URL : previous.url || MUSICBRAINZ_URL;
    if (body.enabled) {
      if (!body.contact) throw new HttpError(400, 'Enter an e-mail address or a web address MusicBrainz can reach you at.');
      await ctx.musicbrainz.test(url, body.contact);
    }
    ctx.settings.update({ musicbrainz: { enabled: body.enabled, contact: body.contact, url, covers: body.covers ?? previous.covers } });
    // Turned on, or another server: every album is looked at (again).
    if (body.enabled && (!previous.enabled || previous.url !== url)) ctx.musicbrainz.again();
    if (body.enabled) void ctx.musicbrainz.run();
    ctx.audit.record('settings.updated', { actor: request.user, ip: request.ip, detail: body.enabled ? `musicbrainz on (${url})` : 'musicbrainz off' });
    return { ...ctx.musicbrainz.safeConfig(), status: ctx.musicbrainz.status() };
  });

  app.post('/api/admin/musicbrainz/run', { preHandler: requireAdmin }, async () => {
    if (!ctx.musicbrainz.enabled()) throw new HttpError(409, 'Turn MusicBrainz on first.');
    void ctx.musicbrainz.run();
    return { status: { ...ctx.musicbrainz.status(), running: true } };
  });

  // ------------------------------------------------------------------ ListenBrainz and library growth (administrators)
  const listenbrainzView = () => ({
    ...ctx.settings.get().listenbrainz,
    status: { ...ctx.listenbrainz.status(), error: ctx.listenbrainz.error(), sentThisWeek: ctx.musicDiscovery.sentThisWeek(), lidarr: ctx.lidarr.ready(), lastRound: ctx.musicDiscovery.lastRound() },
  });

  app.get('/api/admin/listenbrainz', { preHandler: requireAdmin }, async () => listenbrainzView());

  app.put('/api/admin/listenbrainz', { preHandler: requireAdmin }, async (request) => {
    const body = listenbrainzBody.parse(request.body);
    const previous = ctx.settings.get().listenbrainz;
    if (body.enabled && !previous.enabled) await ctx.listenbrainz.test();
    ctx.settings.update({ listenbrainz: body });
    if (body.enabled && body.discover !== 'off') void ctx.musicDiscovery.run().catch(() => undefined);
    ctx.audit.record('settings.updated', {
      actor: request.user,
      ip: request.ip,
      detail: body.enabled ? `listenbrainz on (${body.discover}, ${body.perWeek} per week)` : 'listenbrainz off',
    });
    return listenbrainzView();
  });

  const discoveryView = (r: Awaited<ReturnType<typeof ctx.musicDiscovery.list>>[number]) => ({
    id: r.id,
    artist: r.artist,
    because: r.because,
    albumMbid: r.albumMbid,
    title: r.title,
    year: r.year,
    cover: coverPath(r.cover),
    state: r.state === 'sent' && (r.lidarr?.state === 'available' || (r.albumMbid && ctx.musicRequests.here([r.albumMbid]).size)) ? 'available' : r.state,
    download: r.state === 'sent' && r.lidarr?.state === 'fetching' ? r.lidarr.download : null,
    error: r.error,
    sentAt: r.sentAt,
    createdAt: r.createdAt,
  });

  app.get('/api/admin/music/discoveries', { preHandler: requireAdmin }, async () => ({
    active: ctx.musicDiscovery.active(),
    discover: ctx.settings.get().listenbrainz.discover,
    perWeek: ctx.settings.get().listenbrainz.perWeek,
    sentThisWeek: ctx.musicDiscovery.sentThisWeek(),
    lastRound: ctx.musicDiscovery.lastRound(),
    items: (await ctx.musicDiscovery.list()).map(discoveryView),
  }));

  app.post('/api/admin/music/discoveries/run', { preHandler: requireAdmin }, async () => {
    if (!ctx.musicDiscovery.active()) throw new HttpError(409, 'Turn ListenBrainz and new music on, and set up Lidarr first.');
    const found = await ctx.musicDiscovery.run();
    return { found };
  });

  app.post<{ Params: { id: string } }>('/api/admin/music/discoveries/:id/send', { preHandler: requireAdmin }, async (request) => {
    const row = await ctx.musicDiscovery.send(parseId(request.params.id));
    ctx.audit.record('seerr.approved', { actor: request.user, ip: request.ip, detail: `${row.artist} - ${row.title ?? ''}` });
    const view = (await ctx.musicDiscovery.list()).find((r) => r.id === row.id) ?? { ...row, lidarr: null };
    return discoveryView(view);
  });

  app.post<{ Params: { id: string } }>('/api/admin/music/discoveries/:id/dismiss', { preHandler: requireAdmin }, async (request) => {
    const row = ctx.musicDiscovery.dismiss(parseId(request.params.id));
    return discoveryView({ ...row, lidarr: null });
  });

  // ------------------------------------------------------------------ music requests (everyone signed in)
  /** Requests on for this person: Lidarr ready, not a kids profile, and requests not turned off for the account. */
  const allowed = (user: SessionUser) =>
    user.maxAge == null && (user.role === 'admin' || (db.select({ on: users.seerrAccess }).from(users).where(eq(users.id, accountOf(user))).get()?.on ?? false));
  const enabled = (user: SessionUser) => ctx.lidarr.ready() && allowed(user);
  const mayRequest = async (request: FastifyRequest) => {
    if (!allowed(request.user!)) throw new HttpError(403, 'Requests are turned off for your account.');
    if (!ctx.lidarr.ready()) throw new HttpError(409, 'Music requests are not set up on this server.');
  };
  const requester = { preHandler: [requireUser, mayRequest] };
  const instant = (user: SessionUser) => user.role === 'admin' || ctx.settings.get().requests.autoApprove;

  const whoOf = (userId: number) => {
    const a = db.select({ username: users.username, displayName: users.displayName }).from(users).where(eq(users.id, userId)).get();
    return a?.displayName || a?.username || '';
  };

  /** A request Lidarr did not know yet shows as waiting (Vidalune sends it again by itself), not as failed. */
  const shownState = (r: MusicRequestRow) => (r.state === 'failed' && r.error === LIDARR_UNKNOWN ? 'waiting' : r.state);

  async function views(rows: MusicRequestRow[], admin: boolean) {
    const open = rows.filter((r) => r.state === 'approved').map((r) => r.mbid);
    const states: Map<string, LidarrState> = open.length ? await ctx.lidarr.states(open).catch(() => new Map()) : new Map();
    const here = ctx.musicRequests.here(rows.map((r) => r.mbid));
    return rows.map((r) => {
      const s = states.get(r.mbid);
      const state = r.state === 'approved' && (here.has(r.mbid) || s?.state === 'available') ? 'available' : shownState(r);
      return {
        id: r.id,
        mbid: r.mbid,
        title: r.title,
        artist: r.artist,
        year: r.year,
        cover: coverPath(r.cover),
        state,
        download: state === 'approved' && s?.state === 'fetching' ? s.download : null,
        declineReason: r.declineReason,
        createdAt: r.createdAt,
        ...(admin ? { user: whoOf(r.userId), error: r.error } : {}),
      };
    });
  }

  app.get('/api/music/requests/status', { preHandler: requireUser }, async (request) => ({ enabled: enabled(request.user!), instant: instant(request.user!) }));

  /** Albums to ask for, as Lidarr finds them; with what is here or asked for already. */
  app.get('/api/music/requests/search', requester, async (request) => {
    const q = searchQuery.safeParse(request.query);
    if (!q.success) throw new HttpError(400, 'Type at least two letters.');
    // Lidarr's metadata server and MusicBrainz itself (when the administrator set it up): MusicBrainz
    // also has singles, EPs and new releases Lidarr's server does not show (yet). Lidarr's come first.
    const [fromLidarr, fromMusicBrainz] = await Promise.allSettled([ctx.lidarr.search(q.data.q), ctx.musicbrainz.search(q.data.q)]);
    if (fromLidarr.status === 'rejected' && (fromMusicBrainz.status === 'rejected' || !fromMusicBrainz.value.length)) throw fromLidarr.reason;
    const seen = new Set<string>();
    const results = [...(fromLidarr.status === 'fulfilled' ? fromLidarr.value : []), ...(fromMusicBrainz.status === 'fulfilled' ? fromMusicBrainz.value : [])]
      .filter((r) => !seen.has(r.mbid) && seen.add(r.mbid))
      .slice(0, 40);
    const mbids = results.map((r) => r.mbid);
    const here = ctx.musicRequests.here(mbids);
    const asked = new Map(
      (mbids.length ? db.select().from(musicRequests).where(and(inArray(musicRequests.mbid, mbids), ne(musicRequests.state, 'declined'))).all() : []).map((r) => [r.mbid, shownState(r)]),
    );
    // What Lidarr already has or looks for (without a request here): no need to ask for it again.
    const states: Map<string, LidarrState> = mbids.length ? await ctx.lidarr.states(mbids).catch(() => new Map()) : new Map();
    const lidarrOf = (mbid: string) => {
      const s = states.get(mbid)?.state;
      return s === 'available' || s === 'fetching' || s === 'wanted' ? s : null;
    };
    return { results: results.map((r) => ({ ...r, cover: coverPath(r.cover), here: here.has(r.mbid), requested: asked.get(r.mbid) ?? null, lidarr: lidarrOf(r.mbid) })) };
  });

  /** A cover of an album that is not here yet, fetched by the server from a known picture host. */
  app.get('/api/music/requests/cover', { preHandler: requireUser }, async (request, reply) => {
    const q = z.object({ url: z.string().max(1000).refine(coverAllowed, 'Not a cover address.') }).strict().safeParse(request.query);
    if (!q.success) throw new HttpError(400, 'Not a cover address.');
    const cover = await fetchCover(ctx.fetchImpl ?? fetch, q.data.url);
    if (!cover) throw new HttpError(502, 'The cover could not be fetched.');
    const { type, bytes } = cover;
    return reply.header('Content-Type', type).header('Cache-Control', 'private, max-age=86400').header('X-Content-Type-Options', 'nosniff').send(bytes);
  });

  const recent = new Map<number, number[]>();
  app.post('/api/music/requests', requester, async (request, reply) => {
    const body = requestBody.parse(request.body);
    const user = request.user!;
    const id = body.mbid.toLowerCase();
    const now = Date.now();
    const mine = (recent.get(accountOf(user)) ?? []).filter((t) => t > now - 3_600_000);
    const own = db.select({ limit: users.requestLimit }).from(users).where(eq(users.id, accountOf(user))).get()?.limit ?? null;
    const limit = own ?? REQUESTS_PER_HOUR;
    if (limit > 0 && mine.length >= limit) throw new HttpError(429, 'You made many requests in the last hour. Try again later.');
    if (ctx.musicRequests.here([id]).size) throw new HttpError(409, 'This is already in the library.');
    const existing = db.select().from(musicRequests).where(and(eq(musicRequests.mbid, id), ne(musicRequests.state, 'declined'))).get();
    if (existing && existing.state !== 'failed') throw new HttpError(409, 'This is already requested.');
    // Title, artist and cover from Lidarr or MusicBrainz itself (never taken from the browser).
    const album = (await ctx.lidarr.album(id).catch(() => null)) ?? (await ctx.musicbrainz.album(id).catch(() => null));
    if (!album) throw notFound('Album');
    mine.push(now);
    recent.set(accountOf(user), mine);
    let row =
      existing ??
      db
        .insert(musicRequests)
        .values({ userId: accountOf(user), mbid: album.mbid, artistMbid: album.artistMbid, title: album.title.slice(0, 500), artist: album.artist.slice(0, 500), year: album.year, cover: album.cover, state: 'pending' })
        .returning()
        .get();
    if (instant(user)) row = await ctx.musicRequests.send(row);
    else ctx.notifications.notify('requestNew', { title: `${album.artist} - ${album.title}`, user: whoOf(accountOf(user)) });
    const [view] = await views([row], false);
    return reply.code(201).send(view);
  });

  /** This account's requests; an administrator sees everyone's (with who asked). */
  app.get('/api/music/requests', { preHandler: requireUser }, async (request) => {
    const user = request.user!;
    const admin = user.role === 'admin' && user.maxAge == null;
    const rows = db
      .select()
      .from(musicRequests)
      .where(admin ? undefined : eq(musicRequests.userId, accountOf(user)))
      .orderBy(desc(musicRequests.createdAt), desc(musicRequests.id))
      .limit(200)
      .all();
    return { items: await views(rows, admin) };
  });

  /** Cancels a request: one's own while it waits, an administrator's any time (Lidarr keeps what it has). */
  app.delete<{ Params: { id: string } }>('/api/music/requests/:id', { preHandler: requireUser }, async (request) => {
    const user = request.user!;
    const row = db.select().from(musicRequests).where(eq(musicRequests.id, parseId(request.params.id))).get();
    const admin = user.role === 'admin' && user.maxAge == null;
    if (!row || (!admin && row.userId !== accountOf(user))) throw notFound('Request');
    if (!admin && row.state !== 'pending') throw new HttpError(409, 'Only a request that waits for approval can be cancelled.');
    db.delete(musicRequests).where(eq(musicRequests.id, row.id)).run();
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/admin/music/requests/:id/approve', { preHandler: requireAdmin }, async (request) => {
    const row = db.select().from(musicRequests).where(eq(musicRequests.id, parseId(request.params.id))).get();
    if (!row) throw notFound('Request');
    if (!['pending', 'failed'].includes(row.state)) throw new HttpError(409, 'This request was handled already.');
    if (!ctx.lidarr.ready()) throw new HttpError(409, 'Choose a quality profile, a metadata profile and a folder for Lidarr first.');
    const sent = await ctx.musicRequests.send(row);
    ctx.audit.record('seerr.approved', { actor: request.user, ip: request.ip, detail: `${row.artist} - ${row.title}` });
    const [view] = await views([sent], true);
    return view;
  });

  app.post<{ Params: { id: string } }>('/api/admin/music/requests/:id/decline', { preHandler: requireAdmin }, async (request) => {
    const body = declineBody.parse(request.body ?? undefined);
    const row = db.select().from(musicRequests).where(eq(musicRequests.id, parseId(request.params.id))).get();
    if (!row) throw notFound('Request');
    if (!['pending', 'failed'].includes(row.state)) throw new HttpError(409, 'This request was handled already.');
    const done = ctx.musicRequests.set(row.id, { state: 'declined', declineReason: body?.reason || null });
    ctx.audit.record('seerr.declined', { actor: request.user, ip: request.ip, detail: `${row.artist} - ${row.title}` });
    const [view] = await views([done], true);
    return view;
  });
}
