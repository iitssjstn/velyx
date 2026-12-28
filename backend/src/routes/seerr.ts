import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { z } from 'zod';
import type { AppContext } from '../app.js';
import { requireAdmin, requireUser } from '../app.js';
import { episodes, mediaFiles, movies, seerrRequests, shows, users } from '../db/schema.js';
import { HttpError, parseId } from '../http-error.js';
import type { Download, RequestState } from '../services/seerr.js';
import { STATE_FRESH_MS, seasonsOf } from '../services/requests.js';
import { canSee } from '../services/access.js';
import { sameOrigin } from './arr.js';
import { accountOf, type SessionUser } from '../auth/sessions.js';

const mediaType = z.enum(['movie', 'tv']);
const tmdbId = z.coerce.number().int().positive().max(100_000_000);
/** Requests one person may make per hour, unless an administrator set another limit for the account. */
export const REQUESTS_PER_HOUR = 20;
/** How long what Seerr knows of a show's seasons is used for its page's button. */
const SHOW_FRESH_MS = 5 * 60_000;
/** Only asked again after this long (a list of requests does not ask Seerr for each one every time). */
/** While a request is being fetched, how far it is is asked again after this long. */
const DOWNLOAD_FRESH_MS = 15_000;
/** Seerr is asked about this many requests at most per list. */
const REFRESH_PER_LIST = 10;
/** States in which Sonarr or Radarr may be fetching a request. */
const FETCHING = new Set<string>(['approved', 'processing', 'partiallyAvailable']);

/**
 * Seerr (optional): administrators set its address and API key; everyone signed in can search for
 * movies and shows that are not in the library, request them, and follow their requests. Seerr
 * decides what happens with a request (approval, downloading).
 */
export async function seerrRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db } = ctx;
  const lang = (l: string | undefined) => (l === 'nl' ? 'nl' : 'en');

  // ---- administrators: the connection
  app.get('/api/admin/seerr', { preHandler: requireAdmin }, async () => {
    const s = ctx.settings.get().seerr;
    return { url: s.url, hasKey: !!s.apiKey };
  });

  app.put('/api/admin/seerr', { preHandler: requireAdmin }, async (request) => {
    const body = z
      .object({
        url: z
          .string()
          .trim()
          .max(300)
          .refine((u) => u === '' || /^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(u), 'Enter the address Seerr is opened at, such as http://192.168.1.10:5055.'),
        /** Left out: keep the saved key. */
        apiKey: z.string().trim().min(10).max(200).optional(),
      })
      .parse(request.body);
    const url = body.url.replace(/\/+$/, '');
    const current = ctx.settings.get().seerr;
    if (!url) {
      ctx.settings.update({ seerr: { url: '', apiKey: '' } });
      ctx.audit.record('seerr.settings', { actor: request.user, ip: request.ip, detail: 'off' });
      return { url: '', hasKey: false, version: null };
    }
    // The saved key only goes to the address it was saved for.
    const apiKey = body.apiKey ?? (sameOrigin(current.url, url) ? current.apiKey : '');
    if (!apiKey) throw new HttpError(400, 'Enter the API key from Seerr (Settings → General).');
    // Only saved when it works: a wrong address or key is said now, not later to every user.
    const { version } = await ctx.seerr.test(url, apiKey);
    ctx.settings.update({ seerr: { url, apiKey } });
    ctx.audit.record('seerr.settings', { actor: request.user, ip: request.ip, detail: url });
    return { url, hasKey: true, version };
  });

  // ---- everyone signed in
  /** Whether this person sees Seerr: administrators always, others unless an administrator turned it off for them. */
  const seerrAllowed = (user: SessionUser) =>
    // A kids profile never sees Seerr (it can show anything); otherwise the account decides.
    user.maxAge == null &&
    (user.role === 'admin' || (db.select({ on: users.seerrAccess }).from(users).where(eq(users.id, accountOf(user))).get()?.on ?? false));
  const mayUseSeerr = async (request: FastifyRequest) => {
    if (!seerrAllowed(request.user!)) throw new HttpError(403, 'Requests are turned off for your account.');
  };
  /** Signed in, and Seerr is not turned off for this person. */
  const seerrUser = { preHandler: [requireUser, mayUseSeerr] };

  // Requests are on when Seerr or Vidalune itself (Sonarr/Radarr) takes them, and there is a catalog
  // to request from (TMDB, or Seerr's).
  const requestsOn = () => ctx.requests.configured() && (ctx.seerr.configured() || ctx.discover.fromTmdb);
  // `via` says who takes a movie or a show request, so the screens name the right service;
  // `instant` says whether this person's requests go out without an administrator approving them.
  app.get('/api/seerr', { preHandler: requireUser }, async (request) => {
    const enabled = requestsOn() && seerrAllowed(request.user!);
    return {
      enabled,
      via: { movie: enabled ? ctx.requests.handler('movie') : null, tv: enabled ? ctx.requests.handler('tv') : null },
      instant: request.user!.role === 'admin' || ctx.settings.get().requests.autoApprove,
    };
  });

  /**
   * Which of these are in the library already (by TMDB id), and where: a movie opens its player,
   * a show its next episode. Several copies of one title: the first one added. With a user, only
   * the libraries that user may see count.
   */
  const inLibrary = (items: Array<{ mediaType: 'movie' | 'tv'; tmdbId: number }>, user?: SessionUser) => {
    const scope = user ? ctx.access.scope(user) : null;
    const ids = (t: 'movie' | 'tv') => [...new Set(items.filter((i) => i.mediaType === t).map((i) => i.tmdbId))];
    const m = ids('movie');
    const s = ids('tv');
    const byTmdb = (rows: Array<{ id: number; tmdbId: number | null; libraryId: number; minAge: number | null }>) => {
      const map = new Map<number, number>();
      for (const r of rows) if (r.tmdbId !== null && (!scope || canSee(scope, r.libraryId, r.minAge)) && (!map.has(r.tmdbId) || r.id < map.get(r.tmdbId)!)) map.set(r.tmdbId, r.id);
      return map;
    };
    const haveMovies = byTmdb(m.length ? db.select({ id: movies.id, tmdbId: movies.tmdbId, libraryId: movies.libraryId, minAge: movies.minAge }).from(movies).where(and(isNotNull(movies.tmdbId), inArray(movies.tmdbId, m))).all() : []);
    const haveShows = byTmdb(s.length ? db.select({ id: shows.id, tmdbId: shows.tmdbId, libraryId: shows.libraryId, minAge: shows.minAge }).from(shows).where(and(isNotNull(shows.tmdbId), inArray(shows.tmdbId, s))).all() : []);
    return (i: { mediaType: 'movie' | 'tv'; tmdbId: number }): { type: 'movie' | 'show'; id: number } | null => {
      const id = (i.mediaType === 'movie' ? haveMovies : haveShows).get(i.tmdbId);
      return id === undefined ? null : { type: i.mediaType === 'movie' ? 'movie' : 'show', id };
    };
  };
  /**
   * The seasons of these shows (by TMDB id) that are on this server: with at least one episode that
   * has a file. With a user, only in the libraries that user may see (what is in the others is not
   * shown to them); without, anywhere on the server.
   */
  const seasonsHere = (tmdbIds: number[], user?: SessionUser): Map<number, Set<number>> => {
    const map = new Map<number, Set<number>>();
    const ids = [...new Set(tmdbIds)];
    if (ids.length === 0) return map;
    const scope = user ? ctx.access.scope(user) : null;
    const rows = db
      .selectDistinct({ tmdbId: shows.tmdbId, season: episodes.seasonNumber, libraryId: shows.libraryId, minAge: shows.minAge })
      .from(episodes)
      .innerJoin(shows, eq(shows.id, episodes.showId))
      .innerJoin(mediaFiles, eq(mediaFiles.episodeId, episodes.id))
      .where(inArray(shows.tmdbId, ids))
      .all();
    for (const r of rows) if (r.tmdbId !== null && (!scope || canSee(scope, r.libraryId, r.minAge))) map.set(r.tmdbId, (map.get(r.tmdbId) ?? new Set()).add(r.season));
    return map;
  };
  const open = (s: RequestState | null) => s === null || s === 'declined' || s === 'failed';
  const withLibrary = <T extends { mediaType: 'movie' | 'tv'; tmdbId: number; state?: RequestState | null; seasons?: Array<{ seasonNumber: number; state: RequestState | null }> }>(items: T[], user: SessionUser) => {
    const local = inLibrary(items, user);
    // Anywhere on this server (also in libraries this user cannot see).
    const anywhere = inLibrary(items);
    const here = seasonsHere(items.filter((x) => x.mediaType === 'tv' && x.seasons).map((x) => x.tmdbId), user);
    return items.map((x) => {
      const l = local(x);
      // This server decides what is here: a title removed from it can still be "available" in
      // Seerr for a while (until Seerr checks again). Then it is shown as not here, and requestable.
      const removed = anywhere(x) === null;
      const gone = (s: RequestState | null | undefined) => removed && (s === 'available' || s === 'partiallyAvailable');
      // A season on this server is there, also when Seerr never fetched it (it was there before):
      // one season of a show being here leaves the others requestable.
      const onServer = x.mediaType === 'tv' ? here.get(x.tmdbId) : undefined;
      const seasons = x.seasons?.map((s) => {
        const state = gone(s.state) ? null : s.state;
        return { ...s, state: open(state) && onServer?.has(s.seasonNumber) ? ('available' as const) : state };
      });
      return { ...x, ...(x.state !== undefined ? { state: gone(x.state) ? null : x.state } : {}), ...(seasons ? { seasons } : {}), inLibrary: l !== null, local: l };
    });
  };

  app.get('/api/seerr/search', seerrUser, async (request) => {
    const q = z.object({ q: z.string().trim().min(1).max(100), page: z.coerce.number().int().min(1).max(20).default(1) }).parse(request.query);
    const r = await ctx.discover.search(q.q, q.page, lang(request.user!.language));
    return { ...r, results: withLibrary(r.results, request.user!) };
  });

  /** One row of the catalog for the home screen: trending, popular, a genre, coming soon. */
  app.get('/api/seerr/discover', seerrUser, async (request) => {
    const q = z
      .object({
        row: z.enum(['trending', 'movies', 'tv', 'upcomingMovies', 'upcomingTv']),
        genre: z.coerce.number().int().positive().max(100_000).optional(),
        page: z.coerce.number().int().min(1).max(20).default(1),
      })
      .refine((x) => x.genre === undefined || x.row === 'movies' || x.row === 'tv', 'Only movies and shows have genres.')
      .parse(request.query);
    const r = await ctx.discover.discover({ kind: q.row, genre: q.genre }, q.page, lang(request.user!.language));
    return { ...r, results: withLibrary(r.results, request.user!) };
  });

  /**
   * Whether a show has seasons left to request, for the "Request seasons" button on its page. What
   * Seerr knows is kept a few minutes (the page asks on every visit); what is here is looked up fresh.
   * Seerr away: the button stays (true), as before.
   */
  const showDetails = new Map<number, { at: number; details: Awaited<ReturnType<typeof ctx.discover.title>> }>();
  const forget = (mediaType: string, id: number) => {
    if (mediaType === 'tv') showDetails.delete(id);
  };
  app.get('/api/seerr/tv/:id/open', seerrUser, async (request) => {
    const p = z.object({ id: tmdbId }).parse(request.params);
    let hit = showDetails.get(p.id);
    if (!hit || Date.now() - hit.at > SHOW_FRESH_MS) {
      try {
        hit = { at: Date.now(), details: await ctx.discover.title('tv', p.id, lang(request.user!.language)) };
      } catch {
        return { open: true };
      }
      showDetails.delete(p.id);
      showDetails.set(p.id, hit);
      if (showDetails.size > 500) showDetails.delete(showDetails.keys().next().value!);
    }
    const d = withLibrary([hit.details], request.user!)[0]!;
    return { open: d.seasons.some((s) => open(s.state)) };
  });

  app.get('/api/seerr/:type/:id', seerrUser, async (request) => {
    const p = z.object({ type: mediaType, id: tmdbId }).parse(request.params);
    const d = await ctx.discover.title(p.type, p.id, lang(request.user!.language));
    return withLibrary([d], request.user!)[0];
  });

  /**
   * How far fetching a title is, for its page in the library (a new season of a show that is here,
   * or a movie fetched again). Everyone on the page shares one answer for a few seconds, so Seerr is
   * asked at most every so often per title. Seerr away: nothing is being fetched, as far as we know.
   */
  const titleDownloads = new Map<string, { at: number; download: Promise<Download | null> }>();
  app.get('/api/seerr/:type/:id/download', seerrUser, async (request) => {
    const p = z.object({ type: mediaType, id: tmdbId }).parse(request.params);
    const key = `${p.type}/${p.id}`;
    let hit = titleDownloads.get(key);
    if (!hit || Date.now() - hit.at > DOWNLOAD_FRESH_MS) {
      hit = { at: Date.now(), download: ctx.requests.record(p.type, p.id).then((r) => r?.download ?? null, () => null) };
      titleDownloads.delete(key);
      titleDownloads.set(key, hit);
      if (titleDownloads.size > 500) titleDownloads.delete(titleDownloads.keys().next().value!);
    }
    return { download: await hit.download };
  });

  /** The trailer of a title that is not in the library: at TMDB, or through Seerr without a TMDB key. */
  app.get('/api/seerr/:type/:id/trailer', seerrUser, async (request) => {
    const p = z.object({ type: mediaType, id: tmdbId }).parse(request.params);
    return ctx.trailers.get(p.type, p.id, { viaSeerr: true });
  });

  /** Titles like this one, for its page (what is here opens straight away). */
  app.get('/api/seerr/:type/:id/recommendations', seerrUser, async (request) => {
    const p = z.object({ type: mediaType, id: tmdbId }).parse(request.params);
    const r = await ctx.discover.recommendations(p.type, p.id, lang(request.user!.language));
    return { ...r, results: withLibrary(r.results, request.user!) };
  });

  const recent = new Map<number, number[]>();
  app.post('/api/seerr/requests', seerrUser, async (request) => {
    const body = z.object({ mediaType, tmdbId, seasons: z.array(z.number().int().min(1).max(1000)).max(200).nullable().default(null) }).parse(request.body);
    const user = request.user!;
    const now = Date.now();
    const mine = (recent.get(accountOf(user)) ?? []).filter((t) => t > now - 3_600_000);
    // The account's own limit (profiles share it); null = the usual one, 0 = none.
    const own = db.select({ limit: users.requestLimit }).from(users).where(eq(users.id, accountOf(user))).get()?.limit ?? null;
    const limit = own ?? REQUESTS_PER_HOUR;
    if (limit > 0 && mine.length >= limit) throw new HttpError(429, 'You made many requests in the last hour. Try again later.');
    // Title and poster from the catalog itself (never taken from the browser).
    let d = await ctx.discover.title(body.mediaType, body.tmdbId, lang(user.language));
    // A movie here is here; of a show, only the seasons that are here (the others can be requested).
    // Here in a library this user cannot see: not fetched twice, but not said where it is either.
    if (body.mediaType === 'movie' && inLibrary([d], user)(d) !== null) throw new HttpError(409, 'This is already in the library.');
    if (body.mediaType === 'movie' && inLibrary([d])(d) !== null) throw new HttpError(409, 'This cannot be requested.');
    const handler = ctx.requests.handler(body.mediaType);
    if (!handler) throw new HttpError(409, 'Requests are not set up on this server.');
    // Removed from this server but still (partly) available in Seerr: Seerr forgets it first, so it
    // can be requested again. Never while (a season of) it is here: Seerr would also forget the
    // requests of the seasons still being fetched (a show's next season asked for meanwhile).
    if (handler === 'seerr' && inLibrary([d])(d) === null && (await ctx.seerr.clearIfGone(body.mediaType, body.tmdbId))) d = await ctx.discover.title(body.mediaType, body.tmdbId, lang(user.language));
    if (handler === 'vidalune' && body.mediaType === 'movie' && !open(d.state)) throw new HttpError(409, 'This has already been requested.');
    // A show with seasons requested before: only the others can be asked for.
    let seasons = body.seasons;
    if (body.mediaType === 'tv') {
      const here = seasonsHere([body.tmdbId]).get(body.tmdbId) ?? new Set<number>();
      const visible = seasonsHere([body.tmdbId], user).get(body.tmdbId) ?? new Set<number>();
      const free = d.seasons.filter((s) => open(s.state) && !here.has(s.seasonNumber)).map((s) => s.seasonNumber);
      if (seasons) seasons = seasons.filter((n) => free.includes(n));
      else if (free.length < d.seasons.length) seasons = free;
      if (seasons && seasons.length === 0) {
        const asked = body.seasons ?? d.seasons.map((s) => s.seasonNumber);
        if (asked.length > 0 && asked.every((n) => visible.has(n))) throw new HttpError(409, 'This is already in the library.');
        throw new HttpError(409, asked.some((n) => here.has(n) && !visible.has(n)) ? 'This cannot be requested.' : 'This has already been requested.');
      }
    }
    const target = `${d.title}${d.year ? ` (${d.year})` : ''}`;
    if (handler === 'vidalune') {
      // Vidalune keeps it; an administrator's request (or everyone's, when so set) is sent to
      // Sonarr/Radarr straight away.
      const asked = body.mediaType === 'tv' ? (seasons ?? d.seasons.map((x) => x.seasonNumber)) : null;
      let row = db
        .insert(seerrRequests)
        .values({ userId: accountOf(user), via: 'vidalune', mediaType: body.mediaType, tmdbId: body.tmdbId, title: d.title.slice(0, 300), posterPath: d.posterPath, seasons: asked ? JSON.stringify(asked) : null, state: 'requested', createdAt: now, updatedAt: now })
        .returning()
        .get();
      forget(body.mediaType, body.tmdbId);
      mine.push(now);
      recent.set(accountOf(user), mine);
      ctx.discover.forget();
      ctx.audit.record('seerr.requested', { actor: user, ip: request.ip, target });
      if (user.role === 'admin' || ctx.settings.get().requests.autoApprove) {
        try {
          row = await ctx.requests.send(row);
          ctx.audit.record('seerr.approved', { actor: user, ip: request.ip, target, detail: 'automatically' });
        } catch {
          row = db.select().from(seerrRequests).where(eq(seerrRequests.id, row.id)).get()!;
        }
      } else ctx.notifications.notify('requestNew', { title: target, user: whoOf(user) });
      return view(row);
    }
    const r = await ctx.seerr.request(body.mediaType, body.tmdbId, body.mediaType === 'tv' ? seasons : null);
    forget(body.mediaType, body.tmdbId);
    mine.push(now);
    recent.set(accountOf(user), mine);
    const row = db
      .insert(seerrRequests)
      .values({
        userId: accountOf(user),
        seerrId: r.id,
        mediaType: body.mediaType,
        tmdbId: body.tmdbId,
        title: d.title.slice(0, 300),
        posterPath: d.posterPath,
        // The seasons asked for, kept should Vidalune take the request over later.
        seasons: body.mediaType === 'tv' ? JSON.stringify(seasons ?? d.seasons.map((x) => x.seasonNumber)) : null,
        state: r.state,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
    ctx.audit.record('seerr.requested', { actor: user, ip: request.ip, target });
    // Waiting for an administrator in Seerr: they can approve it from here too.
    if (r.state === 'requested') ctx.notifications.notify('requestNew', { title: target, user: whoOf(user) });
    return view(row);
  });

  /** The name an administrator knows someone by (the account, not a profile). */
  const whoOf = (user: SessionUser) => {
    const a = db.select({ username: users.username, displayName: users.displayName }).from(users).where(eq(users.id, accountOf(user))).get();
    return a?.displayName || a?.username || user.username;
  };

  /** How far fetching each request is (by our request id), as last asked; kept in memory only. */
  const downloads = new Map<number, { at: number; download: Download | null }>();
  const downloadOf = (r: typeof seerrRequests.$inferSelect) => (FETCHING.has(r.state) ? (downloads.get(r.id)?.download ?? null) : null);
  const view = (r: typeof seerrRequests.$inferSelect) => ({
    id: r.id,
    mediaType: r.mediaType,
    tmdbId: r.tmdbId,
    title: r.title,
    posterPath: r.posterPath,
    state: r.state as RequestState | 'removed',
    download: downloadOf(r),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    via: r.via,
    seasons: seasonsOf(r),
    declineReason: r.state === 'declined' ? r.declineReason : null,
  });

  /**
   * Asks Seerr where requests stand: every few minutes each, and every few seconds while one is being
   * fetched (for its progress). A few per list at most; Seerr away: the last known state.
   */
  const follow = async (rows: Array<typeof seerrRequests.$inferSelect>) => {
    const now = Date.now();
    const due = rows
      .filter((r) => r.state !== 'available' && r.state !== 'removed')
      .filter((r) => r.via === 'vidalune' || (ctx.seerr.configured() && r.seerrId !== null))
      .filter((r) => now - r.updatedAt > STATE_FRESH_MS || (FETCHING.has(r.state) && now - (downloads.get(r.id)?.at ?? 0) > DOWNLOAD_FRESH_MS))
      .slice(0, REFRESH_PER_LIST);
    await Promise.all(
      due.map(async (r) => {
        try {
          const status = r.via === 'vidalune' ? await ctx.requests.follow(r) : await ctx.seerr.requestStatus(r.seerrId!);
          // Stored, and whoever asked is told the first time it is here.
          ctx.requests.settle(r, status?.state ?? 'removed');
          const at = Date.now();
          downloads.delete(r.id);
          downloads.set(r.id, { at, download: status?.download ?? null });
          if (downloads.size > 1000) downloads.delete(downloads.keys().next().value!);
        } catch {
          /* Seerr unreachable: the last known state */
        }
      }),
    );
  };

  // ---- messages for whoever asked: here now, or declined (with why)

  /** Your messages (newest first) and how many are unread; a kids profile has none. */
  app.get('/api/notices', { preHandler: requireUser }, async (request) => {
    const user = request.user!;
    if (user.maxAge != null) return { items: [], unread: 0 };
    return ctx.notices.list(accountOf(user));
  });

  app.post('/api/notices/read', { preHandler: requireUser }, async (request) => {
    z.object({}).strict().parse(request.body ?? {});
    const user = request.user!;
    if (user.maxAge == null) ctx.notices.markAllRead(accountOf(user));
    return { ok: true };
  });

  /** Your requests, with where they stand now and how far fetching them is. */
  app.get('/api/seerr/requests', seerrUser, async (request) => {
    const rows = db.select().from(seerrRequests).where(eq(seerrRequests.userId, accountOf(request.user!))).orderBy(desc(seerrRequests.createdAt)).limit(50).all();
    await follow(rows);
    return rows.map(view);
  });

  // ---- administrators: everyone's requests, and cancelling one

  app.get('/api/admin/seerr/requests', { preHandler: requireAdmin }, async () => {
    const rows = db
      .select({ r: seerrRequests, username: users.username, displayName: users.displayName })
      .from(seerrRequests)
      .leftJoin(users, eq(users.id, seerrRequests.userId))
      .orderBy(desc(seerrRequests.createdAt))
      .limit(200)
      .all();
    await follow(rows.map((x) => x.r));
    return rows.map((x) => ({ ...view(x.r), user: x.displayName || x.username || null, error: x.r.state === 'failed' ? x.r.error : null }));
  });

  /**
   * Cancels a request: removed in Seerr (it may still be waiting for approval or being added) and
   * here, and Radarr/Sonarr stop fetching what only this request asked for (`stopFetching`). What is
   * already on disk or in the library stays.
   */
  app.delete<{ Params: { id: string } }>('/api/admin/seerr/requests/:id', { preHandler: requireAdmin }, async (request) => {
    const id = parseId(request.params.id);
    const row = db.select().from(seerrRequests).where(eq(seerrRequests.id, id)).get();
    if (!row) throw new HttpError(404, 'Request not found.');
    // Seerr no longer having it is fine: it is removed here too.
    const viaSeerr = row.via === 'seerr' && row.seerrId !== null;
    const inSeerr = viaSeerr ? await ctx.seerr.cancel(row.seerrId!) : false;
    db.delete(seerrRequests).where(eq(seerrRequests.id, id)).run();
    forget(row.mediaType, row.tmdbId);
    ctx.discover.forget();
    // No other request left for it: requestable again (instead of "being added" for good).
    if (viaSeerr) {
      try {
        await ctx.seerr.resetIfUnrequested(row.mediaType as 'movie' | 'tv', row.tmdbId);
      } catch {
        /* Seerr away: the request itself is gone; resetting the title is possible from its page */
      }
    }
    // The download stops too (also for one Seerr sent on). Radarr/Sonarr away: the request is still
    // cancelled, and the page says the download could not be stopped.
    let stopped: { downloads: number; removed: boolean } | null = null;
    let stopFailed = false;
    try {
      stopped = await ctx.requests.stopFetching(row);
    } catch (error) {
      stopFailed = true;
      request.log.warn({ err: error }, 'Could not stop the download of a cancelled request');
    }
    const notes = [viaSeerr && !inSeerr ? 'no longer at Seerr' : '', stopped?.downloads ? `${stopped.downloads} download(s) stopped` : '', stopFailed ? 'download not stopped' : ''].filter(Boolean);
    ctx.audit.record('seerr.cancelled', { actor: request.user, ip: request.ip, target: row.title, detail: notes.length ? notes.join('; ') : undefined });
    return { ok: true, inSeerr, downloads: stopped?.downloads ?? 0, stopFailed };
  });

  /** Approves or declines a request that waits for approval in Seerr (from the website or the app). */
  app.post<{ Params: { id: string; action: string } }>('/api/admin/seerr/requests/:id/:action', { preHandler: requireAdmin }, async (request) => {
    const id = parseId(request.params.id);
    const { action } = z.object({ action: z.enum(['approve', 'decline']) }).strict().parse({ action: request.params.action });
    // Declining may say why (shown to whoever asked); approving a request of Vidalune's may choose
    // another quality profile or folder of Radarr/Sonarr than the usual ones, for this request only.
    const body = z
      .object({
        reason: z.string().trim().max(300).optional(),
        qualityProfileId: z.number().int().positive().optional(),
        rootFolder: z.string().trim().min(1).max(1000).optional(),
      })
      .strict()
      .parse(request.body ?? {});
    const reason = action === 'decline' && body.reason ? body.reason : null;
    const row = db.select().from(seerrRequests).where(eq(seerrRequests.id, id)).get();
    if (!row) throw new HttpError(404, 'Request not found.');
    const choice = body.qualityProfileId !== undefined || body.rootFolder !== undefined ? { qualityProfileId: body.qualityProfileId, rootFolder: body.rootFolder } : null;
    if (choice) {
      if (action !== 'approve' || row.via !== 'vidalune') throw new HttpError(400, 'A quality profile or folder can only be chosen when approving a request that Vidalune sends to Radarr or Sonarr.');
      await ctx.requests.checkChoice(row, choice);
    }
    if (row.via === 'vidalune') {
      // Waiting, or failed before (tried again); what is under way already is not sent twice.
      if (row.state !== 'requested' && row.state !== 'failed' && !(action === 'decline' && row.state === 'approved')) throw new HttpError(409, 'This request was handled already.');
      let next: typeof row;
      if (action === 'approve') next = await ctx.requests.send(row, choice ?? undefined);
      else {
        const now = Date.now();
        db.update(seerrRequests).set({ state: 'declined', declineReason: reason, updatedAt: now }).where(eq(seerrRequests.id, id)).run();
        next = { ...row, state: 'declined', declineReason: reason, updatedAt: now };
        ctx.requests.declined(row, reason);
      }
      forget(row.mediaType, row.tmdbId);
      ctx.discover.forget();
      ctx.audit.record(action === 'approve' ? 'seerr.approved' : 'seerr.declined', {
        actor: request.user,
        ip: request.ip,
        target: row.title,
        detail: choice ? [choice.qualityProfileId ? `profile ${choice.qualityProfileId}` : null, choice.rootFolder ? `folder ${choice.rootFolder}` : null].filter(Boolean).join(', ') : undefined,
      });
      return view(next);
    }
    if (row.seerrId === null) throw new HttpError(404, 'Seerr no longer has this request.');
    const state = await ctx.seerr.decide(row.seerrId, action === 'approve');
    const now = Date.now();
    const declineReason = state === 'declined' ? reason : row.declineReason;
    db.update(seerrRequests).set({ state: state ?? 'removed', declineReason, updatedAt: now }).where(eq(seerrRequests.id, id)).run();
    forget(row.mediaType, row.tmdbId);
    if (!state) throw new HttpError(404, 'Seerr no longer has this request.');
    if (state === 'declined') ctx.requests.declined(row, reason);
    ctx.audit.record(action === 'approve' ? 'seerr.approved' : 'seerr.declined', { actor: request.user, ip: request.ip, target: row.title });
    return view({ ...row, state, declineReason, updatedAt: now });
  });

  /**
   * Makes a title requestable again: every request for it is cancelled in Seerr (whoever made it,
   * also outside Vidalune) and Seerr forgets it. Not for what is (partly) available already.
   */
  app.delete('/api/admin/seerr/media/:type/:id', { preHandler: requireAdmin }, async (request) => {
    const p = z.object({ type: mediaType, id: tmdbId }).parse(request.params);
    const r = ctx.seerr.configured() ? await ctx.seerr.reset(p.type, p.id) : { requests: 0 };
    forget(p.type, p.id);
    ctx.discover.forget();
    const mine = db.select().from(seerrRequests).where(and(eq(seerrRequests.mediaType, p.type), eq(seerrRequests.tmdbId, p.id))).all();
    db.delete(seerrRequests).where(and(eq(seerrRequests.mediaType, p.type), eq(seerrRequests.tmdbId, p.id))).run();
    const requests = Math.max(r.requests, mine.length);
    ctx.audit.record('seerr.reset', { actor: request.user, ip: request.ip, target: mine[0]?.title ?? `${p.type} ${p.id}`, detail: `${requests} request(s)` });
    return { ok: true, requests };
  });
}
