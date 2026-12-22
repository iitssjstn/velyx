import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { addLibrary, createTestEnv, rescan, setupAdmin, touch, type TestEnv } from './helpers.js';
import { auditLog, cleanupDecisions, cleanupPlanned, mediaFiles, movieSegments, movies, users, watchProgress } from '../src/db/schema.js';
import { awayFiles, emptiedFolder } from '../src/services/emptied-folders.js';
import { partKey } from '../src/services/parser.js';

const DAY = 86_400_000;
let env: TestEnv;
let admin: string;

beforeEach(async () => {
  env = await createTestEnv();
  admin = await setupAdmin(env.app, 'justin');
});
afterEach(async () => {
  // Saving rules runs them right away (in the background): let that finish first.
  await new Promise((r) => setImmediate(r));
  await env.ctx.scans.whenIdle();
  await env.cleanup();
});

const db = () => env.ctx.db;
const at = (...p: string[]) => path.join(env.mediaDir, ...p);
const call = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => (await env.app.inject({ method, url, headers: { cookie: admin }, ...(payload ? { payload } : {}) })).json();
const fileOf = (name: string) => db().select().from(mediaFiles).all().find((f) => f.path.endsWith(name))!;
const allow = () => call('PUT', '/api/admin/cleanup/settings', { deletion: true });
const remove = async (...names: string[]) => (await call('POST', '/api/admin/cleanup/delete', { fileIds: names.map((n) => fileOf(n).id), confirm: true })).results as Array<{ ok: boolean; error: string | null }>;
const duplicates = async () => ((await call('GET', '/api/admin/cleanup?rule=duplicates')).items as Array<{ path: string }>).map((c) => path.basename(c.path)).sort();
const titles = () => db().select().from(movies).all().map((m) => m.title).sort();
/** A rule that deletes what nobody watched for a month, a day after it was planned. */
const planOld = async (name: string) => {
  db().update(mediaFiles).set({ addedAt: Date.now() - 90 * DAY }).where(eq(mediaFiles.id, fileOf(name).id)).run();
  await allow();
  await call('PUT', '/api/admin/cleanup/rules', { rules: [{ name: 'Old', enabled: true, kind: 'all', libraryId: null, watched: 'nobody', addedDays: 30, notPlayedDays: null, minGb: null, action: 'delete', graceDays: 1 }] });
  env.ctx.cleanupScheduler.run();
  expect(db().select().from(cleanupPlanned).all()).toHaveLength(1);
};

describe('clean-up looks at the drive before it deletes', () => {
  it('keeps a file that was replaced under the same name since the last scan, and scans again', async () => {
    touch(at('films/Heat (1995)/Heat.1995.720p.mkv'), 'old');
    touch(at('films/Heat (1995)/Heat.1995.2160p.mkv'), 'the larger one');
    await addLibrary(env, admin, 'movies', 'films');
    await allow();
    fs.writeFileSync(at('films/Heat (1995)/Heat.1995.720p.mkv'), 'a new and better release');
    expect(await remove('Heat.1995.720p.mkv')).toMatchObject([{ ok: false, error: expect.stringContaining('changed since the last scan') }]);
    expect(fs.existsSync(at('films/Heat (1995)/Heat.1995.720p.mkv'))).toBe(true);
    await env.ctx.scans.whenIdle();
    expect(fileOf('Heat.1995.720p.mkv').size).toBe('a new and better release'.length);
  });

  it('does the same for a planned deletion, and drops the plan', async () => {
    touch(at('films/Alien (1979)/Alien.1979.mkv'), 'old');
    touch(at('films/Dune (2021)/Dune.2021.mkv'), 'dune');
    await addLibrary(env, admin, 'movies', 'films');
    await planOld('Alien.1979.mkv');
    fs.writeFileSync(at('films/Alien (1979)/Alien.1979.mkv'), 'a new and better release');
    const later = Date.now() + 2 * DAY;
    expect(env.ctx.cleanupScheduler.run(later)).toMatchObject({ deleted: 0, failed: 1 });
    await env.ctx.scans.whenIdle();
    // It still matches the rule, so it is planned anew: with a new day to keep it.
    env.ctx.cleanupScheduler.run();
    const size = 'a new and better release'.length;
    expect(db().select().from(cleanupPlanned).all()).toMatchObject([{ size }]);
    expect(env.ctx.cleanupScheduler.run().deleted).toBe(0);
    expect(fs.readFileSync(at('films/Alien (1979)/Alien.1979.mkv'), 'utf8')).toBe('a new and better release');
  });

  it('never deletes the last version of a title', async () => {
    for (const [q, s] of [['480p', 'x'], ['720p', 'xx'], ['2160p', 'xxx']]) touch(at(`films/Heat (1995)/Heat.1995.${q}.mkv`), s);
    await addLibrary(env, admin, 'movies', 'films');
    await allow();
    // The best one is gone, and not scanned yet. Together the other two would be all there is.
    fs.rmSync(at('films/Heat (1995)/Heat.1995.2160p.mkv'));
    expect((await remove('Heat.1995.480p.mkv', 'Heat.1995.720p.mkv')).map((r) => r.ok)).toEqual([false, false]);
    expect(fs.readdirSync(at('films/Heat (1995)'))).toHaveLength(2);
    await env.ctx.scans.whenIdle();
    // One of them may go: the other stays.
    expect((await remove('Heat.1995.480p.mkv')).map((r) => r.ok)).toEqual([true]);
    expect(fs.readdirSync(at('films/Heat (1995)'))).toEqual(['Heat.1995.720p.mkv']);
  });

  it('does not take a link, or the file it points to, for a second version', async () => {
    touch(at('films/Heat (1995)/Heat (1995).mkv'), 'heat');
    fs.mkdirSync(at('films/Best'));
    fs.symlinkSync(at('films/Heat (1995)/Heat (1995).mkv'), at('films/Best/Heat (1995).mkv'));
    await addLibrary(env, admin, 'movies', 'films');
    await allow();
    for (const f of db().select().from(mediaFiles).all()) {
      const { results } = await call('POST', '/api/admin/cleanup/delete', { fileIds: [f.id], confirm: true });
      expect(results[0].ok).toBe(false);
    }
    expect(fs.readFileSync(at('films/Best/Heat (1995).mkv'), 'utf8')).toBe('heat');
  });

  it('does not delete one file that two libraries both have (a folder mounted twice)', async () => {
    touch(at('films/The Matrix (1999).mkv'), 'matrix');
    fs.mkdirSync(at('films2'));
    // The same file under two paths, as with a folder that is mounted in two places.
    fs.linkSync(at('films/The Matrix (1999).mkv'), at('films2/The Matrix (1999).mkv'));
    await addLibrary(env, admin, 'movies', 'films');
    await addLibrary(env, admin, 'movies', 'films2');
    db().update(movies).set({ tmdbId: 603 }).run();
    await allow();
    const { items } = await call('GET', '/api/admin/cleanup?rule=duplicates');
    expect(items).toHaveLength(1);
    const { results } = await call('POST', '/api/admin/cleanup/delete', { fileIds: [items[0].fileId], confirm: true });
    expect(results[0]).toMatchObject({ ok: false, error: expect.stringContaining('This is the same file as') });
    expect(fs.existsSync(items[0].path)).toBe(true);
  });

  it('does not say a file was deleted while its drive is away', async () => {
    touch(at('films/disk1/Dune (2021).mkv'), 'dune');
    touch(at('films/disk2/Alien (1979)/Alien.1979.mkv'), 'alien');
    await addLibrary(env, admin, 'movies', 'films');
    await planOld('Alien.1979.mkv');
    fs.renameSync(at('films/disk2'), at('away'));
    fs.mkdirSync(at('films/disk2'));
    expect(env.ctx.cleanupScheduler.run(Date.now() + 2 * DAY)).toMatchObject({ deleted: 0, failed: 1 });
    expect(db().select().from(auditLog).where(eq(auditLog.action, 'cleanup.deleted')).all()).toEqual([]);
    expect(await remove('Alien.1979.mkv')).toMatchObject([{ ok: false, error: 'The file is not there right now. Is its drive connected?' }]);
  });

  it('does not count the halves of a movie or a double episode as versions', async () => {
    for (const n of [1, 2]) touch(at(`films/Gettysburg (1993)/Gettysburg (1993) cd${n}.avi`), 'x'.repeat(n));
    for (const q of ['720p', '1080p']) touch(at(`films/Harry (2010)/Harry Part 1 (2010) ${q}.mkv`), q);
    for (const n of ['S01E01', 'S01E01E02 720p', 'S01E01E02 1080p']) touch(at(`tv/Show/Show ${n}.mkv`), n);
    await addLibrary(env, admin, 'movies', 'films');
    await addLibrary(env, admin, 'shows', 'tv');
    expect(await duplicates()).toEqual(['Harry Part 1 (2010) 720p.mkv', 'Show S01E01E02 720p.mkv']);
  });

  it('reads parts and double episodes from file names', () => {
    expect(partKey('/a/Gettysburg.1993.CD2.avi')).toBe('2/');
    expect(partKey('/a/Gettysburg-part-1.avi')).toBe('1/');
    expect(partKey('/part 3/Heat (1995).mkv')).toBe('/');
    expect(partKey('/a/Show S01E01-E03.mkv')).toBe('/3');
    expect(partKey('/a/Show 1x01x02.mkv')).toBe('/2');
    // A resolution after the number is not an episode; neither is what is in a word.
    expect(partKey('/a/Show S01E01-720p.mkv')).toBe('/');
    expect(partKey('/a/Apart 7.mkv')).toBe('/');
  });
});

describe('deleting a title', () => {
  const del = (title: string) => call('POST', '/api/admin/titles/delete', { type: 'movie', id: db().select().from(movies).where(eq(movies.title, title)).get()!.id, confirm: true });

  it('removes a link itself, and leaves the file it points to alone', async () => {
    touch(at('films/Heat (1995).mkv'), 'heat');
    fs.symlinkSync(at('films/Heat (1995).mkv'), at('films/Ronin (1998).mkv'));
    await addLibrary(env, admin, 'movies', 'films');
    expect(await del('Ronin')).toMatchObject({ deleted: 1, failed: [] });
    expect(fs.readdirSync(at('films'))).toEqual(['Heat (1995).mkv']);
  });

  it('fails when the drive of the title is away, and works when only its own folder is gone', async () => {
    touch(at('films/disk1/Dune (2021)/Dune (2021).mkv'), 'dune');
    for (const t of ['Alien (1979)', 'Heat (1995)']) touch(at(`films/disk2/${t}/${t}.mkv`), t);
    await addLibrary(env, admin, 'movies', 'films');
    fs.renameSync(at('films/disk2'), at('away'));
    fs.mkdirSync(at('films/disk2'));
    expect(await del('Alien')).toMatchObject({ deleted: 0, failed: [{ error: 'The file is not there right now. Is its drive connected?' }] });
    // The only movie of its folder, deleted by hand: that is what was asked.
    fs.rmSync(at('films/disk1/Dune (2021)'), { recursive: true });
    expect(await del('Dune')).toMatchObject({ deleted: 1, failed: [] });
  });
});

describe('a drive below the library folder that falls away', () => {
  const heat = () => db().select().from(movies).where(eq(movies.title, 'Heat')).get()!;
  const away = () => {
    fs.renameSync(at('films/disk2'), at('away'));
    fs.mkdirSync(at('films/disk2'));
  };

  it('keeps its titles and all that belongs to them until the drive is back', async () => {
    touch(at('films/disk1/Dune (2021)/Dune (2021).mkv'), 'dune');
    for (const t of ['Alien (1979)', 'Heat (1995)']) touch(at(`films/disk2/${t}/${t}.mkv`), t);
    const lib = await addLibrary(env, admin, 'movies', 'films');
    const me = db().select().from(users).get()!;
    const { id: movieId } = heat();
    const file = fileOf('Heat (1995).mkv');
    db().update(movies).set({ tmdbId: 949, matchStatus: 'matched' }).where(eq(movies.id, movieId)).run();
    db().insert(watchProgress).values({ userId: me.id, movieId, positionSec: 50, durationSec: 100, updatedAt: Date.now() }).run();
    db().insert(cleanupDecisions).values({ mediaFileId: file.id, size: file.size, decidedBy: 'justin', decidedAt: Date.now() }).run();
    db().insert(movieSegments).values({ movieId, mediaFileId: file.id, status: 'analyzed', version: 1, manual: true, creditsStart: 90, creditsSource: 'manual' }).run();
    away();
    // Meanwhile a movie on the drive that is there is really deleted.
    fs.rmSync(at('films/disk1/Dune (2021)'), { recursive: true });
    touch(at('films/disk1/Ronin (1998).mkv'), 'ronin');
    await rescan(env, lib.id);
    expect(titles()).toEqual(['Alien', 'Heat', 'Ronin']);
    expect((await call('GET', '/api/libraries')).libraries[0]).toMatchObject({ lastScanStatus: 'empty', lastScanMessage: '2 files kept', lastScanKept: { files: 2, folders: [at('films/disk2')] } });
    // Back again: nothing happened.
    fs.rmdirSync(at('films/disk2'));
    fs.renameSync(at('away'), at('films/disk2'));
    await rescan(env, lib.id);
    expect((await call('GET', '/api/libraries')).libraries[0]).toMatchObject({ lastScanStatus: 'ok', lastScanKept: null });
    expect(heat()).toMatchObject({ id: movieId, tmdbId: 949 });
    expect(fileOf('Heat (1995).mkv')).toMatchObject({ id: file.id, addedAt: file.addedAt });
    expect(db().select().from(cleanupDecisions).all()).toHaveLength(1);
    expect(db().select().from(movieSegments).all()).toMatchObject([{ manual: true }]);
  });

  it('removes them once confirmed, but not those of a folder that emptied since', async () => {
    touch(at('films/disk1/Dune (2021).mkv'), 'dune');
    for (const t of ['Alien (1979)', 'Heat (1995)']) touch(at(`films/disk2/${t}.mkv`), t);
    for (const t of ['Ronin (1998)', 'Zodiac (2007)']) touch(at(`films/disk3/${t}.mkv`), t);
    const lib = await addLibrary(env, admin, 'movies', 'films');
    away();
    await rescan(env, lib.id);
    fs.rmSync(at('films/disk3'), { recursive: true });
    fs.mkdirSync(at('films/disk3'));
    await call('POST', `/api/libraries/${lib.id}/scan`, { confirmEmpty: true });
    await env.ctx.scans.whenIdle();
    expect(titles()).toEqual(['Dune', 'Ronin', 'Zodiac']);
    expect((await call('GET', '/api/libraries')).libraries[0].lastScanKept).toEqual({ files: 2, folders: [at('films/disk3')] });
  });

  it('does not get in the way of ordinary deleting and moving', async () => {
    for (const t of ['Alien (1979)', 'Heat (1995)']) touch(at(`films/Action/${t}/${t}.mkv`), t);
    touch(at('films/Drama/Ronin (1998)/Ronin (1998).mkv'), 'ronin');
    touch(at('films/Dune (2021)/Dune (2021).mkv'), 'dune');
    for (const e of ['S01E01', 'S01E02']) touch(at(`tv/Reacher/Season 1/Reacher ${e}.mkv`), e);
    touch(at('tv/Lupin/Lupin S01E01.mkv'), 'lupin');
    const films = await addLibrary(env, admin, 'movies', 'films');
    const tv = await addLibrary(env, admin, 'shows', 'tv');
    // Moved to another folder; a movie and a season deleted that leave their folder empty.
    for (const t of ['Alien (1979)', 'Heat (1995)']) fs.renameSync(at(`films/Action/${t}`), at(`films/${t}`));
    fs.rmSync(at('films/Drama/Ronin (1998)'), { recursive: true });
    for (const e of ['S01E01', 'S01E02']) fs.rmSync(at(`tv/Reacher/Season 1/Reacher ${e}.mkv`));
    await rescan(env, films.id);
    await rescan(env, tv.id);
    expect(titles()).toEqual(['Alien', 'Dune', 'Heat']);
    expect(db().select().from(mediaFiles).all()).toHaveLength(4);
    expect((await call('GET', '/api/libraries')).libraries.map((l: { lastScanStatus: string }) => l.lastScanStatus)).toEqual(['ok', 'ok']);
  });

  it('finds the empty folder a file was in', () => {
    fs.mkdirSync(at('x/disk2'), { recursive: true });
    touch(at('x/disk1/a.mkv'));
    touch(at('x/disk3/.hidden'));
    expect(emptiedFolder(at('x'), at('x/disk2/Heat/Heat.mkv'))).toBe(at('x/disk2'));
    expect(emptiedFolder(at('x'), at('x/disk3/Heat.mkv'))).toBe(at('x/disk3'));
    expect(emptiedFolder(at('x'), at('x/disk1/b.mkv'))).toBeNull();
    // The folder itself is gone: deleted, not fallen away.
    expect(emptiedFolder(at('x'), at('x/disk4/b.mkv'))).toBeNull();
    const files = [{ path: at('x/disk2/a.mkv'), t: 'a' }, { path: at('x/disk2/b.mkv'), t: 'b' }, { path: at('x/disk3/c.mkv'), t: 'c' }];
    expect(awayFiles(at('x'), files, (f) => f.t)).toEqual({ files: files.slice(0, 2), folders: [at('x/disk2')] });
    expect(awayFiles(at('x'), files, (f) => f.t, [at('x/disk2')])).toEqual({ files: [], folders: [] });
  });
});
