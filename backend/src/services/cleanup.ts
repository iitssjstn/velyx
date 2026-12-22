import fs from 'node:fs';
import path from 'node:path';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { cleanupDecisions, cleanupPlanned, episodes, libraries, mediaFiles, movies, shows, userLibraries, users, watchProgress } from '../db/schema.js';
import { emptiedFolder } from './emptied-folders.js';
import { partKey } from './parser.js';
import { isInside, realpathOrNull, resolveMediaPath } from './paths.js';
import { removeCopiesBeside } from './optimized-copy.js';
import { tr, type Language } from '../i18n/index.js';
import { DEFAULT_CLEANUP_RULES, type CleanupRules, type CustomCleanupRule } from './settings.js';
import { formatSummary } from './library-health.js';

export type CleanupRule = keyof CleanupRules | 'custom';
export const CLEANUP_RULES: CleanupRule[] = ['unwatched', 'stale', 'large', 'duplicates', 'missingInfo', 'custom'];
const BUILT_IN = CLEANUP_RULES.filter((r): r is keyof CleanupRules => r !== 'custom');

export interface CleanupCandidate {
  fileId: number;
  libraryId: number;
  library: string;
  kind: 'movie' | 'episode';
  title: string;
  subtitle: string | null;
  href: string | null;
  path: string;
  size: number;
  width: number | null;
  height: number | null;
  addedAt: number;
  /** Users who finished it, and whether anyone started it. */
  watchedBy: number;
  started: boolean;
  lastWatchedAt: number | null;
  /** "HEVC · 2160p · 10-bit · HDR10 · E-AC3 5.1 · MKV" */
  format: string;
  /** For possible duplicates: every version of the title, the one Vidalune would keep first. */
  versions: { fileId: number; name: string; format: string; size: number; keep: boolean }[] | null;
  reasons: { rule: CleanupRule; text: string; ruleId?: string }[];
  /** An own rule planned this file for deletion on `dueAt` (it can still be kept until then). */
  plan: { ruleId: string; rule: string; dueAt: number } | null;
}

/** What an own rule looks at for one file. */
export interface FileFacts {
  kind: 'movie' | 'episode';
  libraryId: number;
  size: number;
  addedAt: number;
  /** Anyone started it. */
  started: boolean;
  /** Users who finished it. */
  watchedBy: number;
  /** Users who can see its library (for "watched by everyone"). */
  audience: number;
  lastWatchedAt: number | null;
}

/** Whether a file matches an own rule: every condition that is set must hold. */
export function matchesCustomRule(rule: CustomCleanupRule, f: FileFacts, now: number): boolean {
  if (!rule.enabled) return false;
  if (rule.libraryId !== null && rule.libraryId !== f.libraryId) return false;
  if (rule.kind !== 'all' && rule.kind !== f.kind) return false;
  if (rule.watched === 'nobody' && f.started) return false;
  if (rule.watched === 'someone' && f.watchedBy < 1) return false;
  if (rule.watched === 'everyone' && (f.audience < 1 || f.watchedBy < f.audience)) return false;
  if (rule.addedDays !== null && now - f.addedAt < rule.addedDays * DAY) return false;
  if (rule.notPlayedDays !== null && now - (f.lastWatchedAt ?? f.addedAt) < rule.notPlayedDays * DAY) return false;
  if (rule.minGb !== null && f.size <= rule.minGb * GB) return false;
  // A rule without any condition would match everything: never.
  return rule.watched !== 'any' || rule.addedDays !== null || rule.notPlayedDays !== null || rule.minGb !== null;
}

/** How many active users can see each library (administrators see all of them). */
export function libraryAudience(db: DB): Map<number, number> {
  const libs = db.select({ id: libraries.id }).from(libraries).all();
  const people = db.select({ id: users.id, role: users.role, all: users.allLibraries }).from(users).where(eq(users.disabled, false)).all();
  const grants = db.select().from(userLibraries).all();
  const out = new Map<number, number>();
  for (const l of libs) out.set(l.id, people.filter((u) => u.role === 'admin' || u.all || grants.some((g) => g.userId === u.id && g.libraryId === l.id)).length);
  return out;
}

/** HDR and Dolby Vision count as better than SDR at the same resolution. */
const rangeRank = (r: string | null) => (r === 'DV' ? 2 : r === 'HDR10' || r === 'HLG' ? 1 : 0);
const heightBucket = (h: number | null) => (!h ? 0 : h >= 2000 ? 4 : h >= 1000 ? 3 : h >= 700 ? 2 : 1);

/**
 * Which of two versions is better to keep: higher resolution, then HDR, then the larger file (a
 * higher bitrate at the same resolution). Only a suggestion; the administrator decides.
 */
export function betterVersion<T extends { height: number | null; videoRange: string | null; size: number; probeError: string | null }>(a: T, b: T): T {
  if (Boolean(a.probeError) !== Boolean(b.probeError)) return a.probeError ? b : a;
  return (
    heightBucket(b.height) - heightBucket(a.height) ||
    rangeRank(b.videoRange) - rangeRank(a.videoRange) ||
    b.size - a.size
  ) > 0
    ? b
    : a;
}

export interface CleanupSummary {
  rules: CleanupRules;
  custom: CustomCleanupRule[];
  counts: Record<CleanupRule, { files: number; bytes: number }>;
  total: { files: number; bytes: number };
  kept: number;
}

const DAY = 86_400_000;

/** "8.2 GB": sizes inside reasons (the page formats sizes itself everywhere else). */
function formatBytesPlain(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
const GB = 1024 ** 3;

/** Stored rules with defaults filled in (settings from older versions may lack a rule). */
export function effectiveRules(stored: Partial<CleanupRules> | undefined): CleanupRules {
  const out = { ...DEFAULT_CLEANUP_RULES } as CleanupRules;
  for (const k of BUILT_IN) (out as unknown as Record<string, object>)[k] = { ...DEFAULT_CLEANUP_RULES[k], ...(stored?.[k] ?? {}) };
  return out;
}

const resolution = (h: number | null, lang: Language) => (!h ? tr(lang, 'unknown resolution') : h >= 2000 ? '4K' : h >= 1000 ? '1080p' : h >= 700 ? '720p' : `${h}p`);
const ago = (ms: number, lang: Language) => {
  const days = Math.floor(ms / DAY);
  if (days >= 60) return tr(lang, '{n} months', { n: Math.round(days / 30) });
  return days === 1 ? tr(lang, '1 day') : tr(lang, '{n} days', { n: days });
};

/**
 * Suggests files to remove, from data Vidalune already has (no file is read). Rules only produce
 * suggestions; files an administrator chose to keep are left out until they change.
 */
export function cleanupCandidates(db: DB, rules: CleanupRules, now = Date.now(), lang: Language = 'en', custom: CustomCleanupRule[] = []): { candidates: CleanupCandidate[]; kept: number } {
  const files = db
    .select({
      f: mediaFiles,
      library: libraries.name,
      movieTitle: movies.title,
      movieYear: movies.year,
      movieMatch: movies.matchStatus,
      movieTmdb: movies.tmdbId,
      showId: shows.id,
      showTitle: shows.title,
      showMatch: shows.matchStatus,
      season: episodes.seasonNumber,
      episode: episodes.episodeNumber,
    })
    .from(mediaFiles)
    .innerJoin(libraries, eq(libraries.id, mediaFiles.libraryId))
    .leftJoin(movies, eq(movies.id, mediaFiles.movieId))
    .leftJoin(episodes, eq(episodes.id, mediaFiles.episodeId))
    .leftJoin(shows, eq(shows.id, episodes.showId))
    .all()
    .filter((r) => r.f.movieId !== null || r.f.episodeId !== null);

  // Watch state per movie / episode, over all users.
  const watch = new Map<string, { started: boolean; watchedBy: number; last: number | null }>();
  for (const w of db
    .select({
      movieId: watchProgress.movieId,
      episodeId: watchProgress.episodeId,
      started: sql<number>`max(case when ${watchProgress.positionSec} > 0 or ${watchProgress.completed} or ${watchProgress.playCount} > 0 then 1 else 0 end)`,
      watchedBy: sql<number>`sum(case when ${watchProgress.completed} or ${watchProgress.playCount} > 0 then 1 else 0 end)`,
      last: sql<number | null>`max(case when ${watchProgress.positionSec} > 0 or ${watchProgress.completed} or ${watchProgress.playCount} > 0 then ${watchProgress.updatedAt} end)`,
    })
    .from(watchProgress)
    .groupBy(watchProgress.movieId, watchProgress.episodeId)
    .all()) {
    watch.set(w.movieId ? `m${w.movieId}` : `e${w.episodeId}`, { started: w.started === 1, watchedBy: w.watchedBy, last: w.last });
  }

  // Versions of one title: files of one movie or episode, and movies that are the same TMDB entry
  // (for example once in a normal and once in a 4K library). The best version is never the duplicate.
  // The two halves of a movie (cd1, cd2) and a double episode next to a single one are no versions.
  const titleOf = (r: (typeof files)[number]) => (r.f.movieId ? (r.movieTmdb ? `t${r.movieTmdb}` : `m${r.f.movieId}`) : `e${r.f.episodeId}`);
  const perTitle = new Map<string, number>();
  for (const r of files) perTitle.set(titleOf(r), (perTitle.get(titleOf(r)) ?? 0) + 1);
  const groupOf = (r: (typeof files)[number]) => (perTitle.get(titleOf(r))! > 1 ? `${titleOf(r)}|${partKey(r.f.path)}` : titleOf(r));
  const best = new Map<string, (typeof files)[number]['f']>();
  const members = new Map<string, Array<(typeof files)[number]['f']>>();
  for (const r of files) {
    const g = groupOf(r);
    members.set(g, [...(members.get(g) ?? []), r.f]);
    const b = best.get(g);
    best.set(g, b ? betterVersion(b, r.f) : r.f);
  }

  const kept = new Map(db.select().from(cleanupDecisions).all().map((d) => [d.mediaFileId, d.size]));
  const audience = custom.some((c) => c.enabled && c.watched === 'everyone') ? libraryAudience(db) : new Map<number, number>();
  const planned = new Map(db.select().from(cleanupPlanned).all().map((p) => [p.mediaFileId, p]));
  let keptCount = 0;
  const out: CleanupCandidate[] = [];
  for (const r of files) {
    const f = r.f;
    const key = f.movieId ? `m${f.movieId}` : `e${f.episodeId}`;
    const w = watch.get(key) ?? { started: false, watchedBy: 0, last: null };
    const reasons: CleanupCandidate['reasons'] = [];
    if (rules.unwatched.enabled && !w.started && now - f.addedAt > rules.unwatched.days * DAY) reasons.push({ rule: 'unwatched', text: tr(lang, 'Never watched, added {time} ago', { time: ago(now - f.addedAt, lang) }) });
    if (rules.stale.enabled && w.started && w.last !== null && now - w.last > rules.stale.days * DAY) reasons.push({ rule: 'stale', text: tr(lang, 'Not played for {time}', { time: ago(now - w.last, lang) }) });
    if (rules.large.enabled && f.size > rules.large.gb * GB) reasons.push({ rule: 'large', text: tr(lang, 'Larger than {n} GB', { n: rules.large.gb }) });
    const group = groupOf(r);
    const siblings = members.get(group) ?? [];
    const isDuplicate = rules.duplicates.enabled && siblings.length > 1 && best.get(group)!.id !== f.id;
    if (isDuplicate) {
      const b = best.get(group)!;
      reasons.push({ rule: 'duplicates', text: tr(lang, 'Another version exists: {version}', { version: `${formatSummary(b) || resolution(b.height, lang)}, ${formatBytesPlain(b.size)}, ${path.basename(b.path)}` }) });
    }
    if (rules.missingInfo.enabled) {
      if (f.probeError) reasons.push({ rule: 'missingInfo', text: tr(lang, 'The file could not be read: {error}', { error: f.probeError }) });
      else if ((f.movieId ? r.movieMatch : r.showMatch) === 'unmatched') reasons.push({ rule: 'missingInfo', text: tr(lang, 'Not identified: no metadata found') });
    }
    const facts: FileFacts = { kind: f.movieId ? 'movie' : 'episode', libraryId: f.libraryId, size: f.size, addedAt: f.addedAt, started: w.started, watchedBy: w.watchedBy, audience: audience.get(f.libraryId) ?? 0, lastWatchedAt: w.last };
    for (const c of custom) if (matchesCustomRule(c, facts, now)) reasons.push({ rule: 'custom', ruleId: c.id, text: tr(lang, 'Your rule "{rule}"', { rule: c.name }) });
    if (!reasons.length) continue;
    if (kept.get(f.id) === f.size) {
      keptCount++;
      continue;
    }
    out.push({
      fileId: f.id,
      libraryId: f.libraryId,
      library: r.library,
      kind: f.movieId ? 'movie' : 'episode',
      title: f.movieId ? (r.movieTitle ?? path.basename(f.path)) : (r.showTitle ?? path.basename(f.path)),
      subtitle: f.movieId ? (r.movieYear ? String(r.movieYear) : null) : r.season !== null ? `S${String(r.season).padStart(2, '0')}E${String(r.episode).padStart(2, '0')}` : null,
      href: f.movieId ? `/movies/${f.movieId}` : r.showId ? `/shows/${r.showId}` : null,
      path: f.path,
      size: f.size,
      width: f.width,
      height: f.height,
      addedAt: f.addedAt,
      watchedBy: w.watchedBy,
      started: w.started,
      lastWatchedAt: w.last,
      format: formatSummary(f),
      versions: isDuplicate
        ? [...siblings]
            .sort((a, b) => (betterVersion(a, b) === a ? -1 : 1))
            .map((v) => ({ fileId: v.id, name: path.basename(v.path), format: formatSummary(v), size: v.size, keep: v.id === best.get(group)!.id }))
        : null,
      reasons,
      plan: (() => {
        const p = planned.get(f.id);
        const rule = p && p.size === f.size ? custom.find((c) => c.id === p.ruleId) : undefined;
        return p && rule ? { ruleId: rule.id, rule: rule.name, dueAt: p.dueAt } : null;
      })(),
    });
  }
  out.sort((a, b) => b.size - a.size);
  return { candidates: out, kept: keptCount };
}

export function summarize(rules: CleanupRules, candidates: CleanupCandidate[], kept: number, custom: CustomCleanupRule[] = []): CleanupSummary {
  const counts = Object.fromEntries(CLEANUP_RULES.map((r) => [r, { files: 0, bytes: 0 }])) as CleanupSummary['counts'];
  for (const c of candidates) {
    for (const rule of new Set(c.reasons.map((x) => x.rule))) {
      counts[rule].files++;
      counts[rule].bytes += c.size;
    }
  }
  return { rules, custom, counts, total: { files: candidates.length, bytes: candidates.reduce((n, c) => n + c.size, 0) }, kept };
}

/** Whether Vidalune may write in the library folder (a read-only mount makes deleting impossible). */
export function libraryWritable(root: string): boolean {
  try {
    fs.accessSync(root, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function keepFiles(db: DB, fileIds: number[], by: string): number {
  if (!fileIds.length) return 0;
  const rows = db.select({ id: mediaFiles.id, size: mediaFiles.size }).from(mediaFiles).where(inArray(mediaFiles.id, fileIds)).all();
  for (const r of rows) {
    const values = { mediaFileId: r.id, size: r.size, decidedBy: by, decidedAt: Date.now() };
    db.insert(cleanupDecisions).values(values).onConflictDoUpdate({ target: cleanupDecisions.mediaFileId, set: values }).run();
  }
  return rows.length;
}

export function unkeepFile(db: DB, fileId: number): boolean {
  return db.delete(cleanupDecisions).where(eq(cleanupDecisions.mediaFileId, fileId)).run().changes > 0;
}

/** Files an administrator chose to keep, with who decided and when. */
export function keptFiles(db: DB) {
  return db
    .select({ fileId: cleanupDecisions.mediaFileId, path: mediaFiles.path, size: mediaFiles.size, decidedBy: cleanupDecisions.decidedBy, decidedAt: cleanupDecisions.decidedAt })
    .from(cleanupDecisions)
    .innerJoin(mediaFiles, and(eq(mediaFiles.id, cleanupDecisions.mediaFileId), eq(mediaFiles.size, cleanupDecisions.size)))
    .all();
}

export interface DeleteResult {
  fileId: number;
  libraryId: number | null;
  path: string | null;
  size: number;
  ok: boolean;
  error: string | null;
  /** Not deleted because the drive says something else than the library knows: scan it again. */
  stale?: 'changed' | 'missing';
}

/** What clean-up knows about a file it may delete: with `versions`, it goes because another version stays. */
export type DeleteCandidates = Map<number, Pick<CleanupCandidate, 'versions'>>;

const MISSING = 'The file is not there right now. Is its drive connected?';

/**
 * Deletes media files from disk: only regular files inside their library folder, and only when that
 * folder is writable. Callers check the setting and the explicit confirmation first. Returns a result
 * per file; nothing else is touched.
 *
 * `candidates`: only these may go (clean-up), and only when the drive still says what the suggestion
 * was based on (see `whyNot`). Null for a title an administrator deletes: whatever it is now, it goes.
 */
export function deleteFiles(db: DB, fileIds: number[], candidates: DeleteCandidates | null, lang: Language = 'en'): DeleteResult[] {
  const results: DeleteResult[] = [];
  const ids = [...new Set(fileIds)];
  for (const id of ids) {
    const row = db.select({ f: mediaFiles, root: libraries.path }).from(mediaFiles).innerJoin(libraries, eq(libraries.id, mediaFiles.libraryId)).where(eq(mediaFiles.id, id)).get();
    const fail = (error: string, params?: Record<string, string>, stale?: DeleteResult['stale']) => results.push({ fileId: id, libraryId: row?.f.libraryId ?? null, path: row?.f.path ?? null, size: row?.f.size ?? 0, ok: false, error: tr(lang, error, params), ...(stale ? { stale } : {}) });
    if (!row) {
      fail('This file is no longer in the library.');
      continue;
    }
    const candidate = candidates?.get(id);
    if (candidates && !candidate) {
      fail('This file is not a clean-up suggestion (any more).');
      continue;
    }
    // The optimizer's copy next to it goes too.
    const done = () => {
      removeCopiesBeside(db, [id]);
      results.push({ fileId: id, libraryId: row.f.libraryId, path: row.f.path, size: row.f.size, ok: true, error: null });
    };
    // Already gone: with a title that is what was asked (Radarr/Sonarr deleted it a moment ago, or
    // someone by hand). Clean-up deleted nothing then, and says so.
    const gone = () => {
      if (!candidate && !driveAway(db, row.f, row.root)) done();
      else fail(MISSING, undefined, 'missing');
    };
    const abs = ownPath(row.root, row.f.path);
    if (!abs) {
      if (missingInside(row.root, row.f.path)) gone();
      else fail('The file was not found inside its library folder.');
      continue;
    }
    try {
      const st = fs.lstatSync(abs);
      // A link in a title that goes: only the link. The file it points to has its own place.
      if (!st.isFile() && (candidate || !st.isSymbolicLink())) {
        fail(st.isSymbolicLink() ? 'This is a link to another file, not a file of its own.' : 'Not a regular file.');
        continue;
      }
      const why = candidate ? whyNot(db, row.f, st, candidate, ids) : null;
      if (why) {
        fail(why.error, why.params, why.stale);
        continue;
      }
      fs.accessSync(path.dirname(abs), fs.constants.W_OK);
    } catch (err) {
      if (isMissing(err)) gone();
      else fail('The library folder is read-only. Mount it without :ro to allow deleting.');
      continue;
    }
    try {
      fs.unlinkSync(abs);
      done();
    } catch (err) {
      if (isMissing(err)) gone();
      else fail('Could not delete the file: {reason}', { reason: (err as NodeJS.ErrnoException).code ?? (err as Error).message });
    }
  }
  return results;
}

type FileRow = typeof mediaFiles.$inferSelect;

/**
 * Why a clean-up suggestion must not be deleted after all. Suggestions come from what the last scan
 * saw; the drive may have changed since:
 *  - another file under the same name (a better release that just arrived);
 *  - the same file known under another name (a link, or a folder mounted twice): deleting one is
 *    deleting both;
 *  - a duplicate whose other version is gone: this one is the last.
 */
function whyNot(db: DB, f: FileRow, st: fs.Stats, candidate: Pick<CleanupCandidate, 'versions'>, requested: number[]): { error: string; params?: Record<string, string>; stale?: DeleteResult['stale'] } | null {
  if (!asScanned(f, st)) return { error: 'This file changed since the last scan. The library is scanned again first.', stale: 'changed' };
  const twin = db.select().from(mediaFiles).where(and(eq(mediaFiles.size, f.size), ne(mediaFiles.id, f.id))).all().find((x) => sameFile(x.path, f.path));
  if (twin) return { error: 'This is the same file as {path}, not a second one. Deleting it could leave you with none.', params: { path: twin.path } };
  // Versions that are deleted along with it were chosen too; one of the others has to be there.
  const others = (candidate.versions ?? []).map((v) => v.fileId).filter((id) => !requested.includes(id));
  if (others.length) {
    const there = db.select().from(mediaFiles).where(inArray(mediaFiles.id, others)).all().some((x) => {
      try {
        return asScanned(x, fs.statSync(x.path));
      } catch {
        return false;
      }
    });
    if (!there) return { error: 'The other version is not there (any more) as it was scanned, so this may be the only one left.', stale: 'changed' };
  }
  return null;
}

/** The file on the drive is still the one the scan saw (the scanner compares the same way). */
const asScanned = (f: FileRow, st: fs.Stats) => st.size === f.size && Math.floor(st.mtimeMs) === Math.floor(f.mtimeMs);

/** Two paths to one file: a link, a hard link, or a folder that is mounted in two places. */
function sameFile(a: string, b: string): boolean {
  try {
    const x = fs.statSync(a, { bigint: true });
    const y = fs.statSync(b, { bigint: true });
    // Not the device: one network share mounted twice can have two. Without inode numbers, size and time decide.
    return x.ino === y.ino && x.size === y.size && x.mtimeNs === y.mtimeNs;
  } catch {
    return false;
  }
}

const isMissing = (err: unknown) => ['ENOENT', 'ENOTDIR'].includes((err as NodeJS.ErrnoException)?.code ?? '');

/** The real path of a file inside its library; of a link, the link itself and not what it points to. */
function ownPath(root: string, filePath: string): string | null {
  try {
    if (!fs.lstatSync(filePath).isSymbolicLink()) return resolveMediaPath(root, filePath);
  } catch {
    return null;
  }
  const dir = resolveMediaPath(root, path.dirname(filePath));
  return dir && path.join(dir, path.basename(filePath));
}

/**
 * True when a file is simply not there, inside a library folder that is there. A missing library
 * folder (a NAS that is not mounted) is something else: nothing can be said about the file then.
 */
function missingInside(libraryRoot: string, filePath: string): boolean {
  const root = realpathOrNull(libraryRoot);
  if (!root || !(isInside(libraryRoot, filePath) || isInside(root, filePath))) return false;
  try {
    fs.lstatSync(filePath);
    return false;
  } catch (err) {
    return isMissing(err);
  }
}

/** A missing file whose folder is there but empty while other titles were in it too: its drive fell away. */
function driveAway(db: DB, f: FileRow, root: string): boolean {
  const folder = emptiedFolder(root, f.path);
  if (!folder) return false;
  const mine = f.movieId ? `m${f.movieId}` : `s${showOf(db, f.episodeId)}`;
  return db
    .select({ path: mediaFiles.path, movieId: mediaFiles.movieId, showId: episodes.showId })
    .from(mediaFiles)
    .leftJoin(episodes, eq(episodes.id, mediaFiles.episodeId))
    .where(eq(mediaFiles.libraryId, f.libraryId))
    .all()
    .some((x) => isInside(folder, x.path) && (x.movieId ? `m${x.movieId}` : `s${x.showId}`) !== mine);
}

const showOf = (db: DB, episodeId: number | null) => (episodeId === null ? null : (db.select({ showId: episodes.showId }).from(episodes).where(eq(episodes.id, episodeId)).get()?.showId ?? null));
