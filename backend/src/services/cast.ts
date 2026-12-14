import { createHmac } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';

/**
 * Casting (Chromecast and TVs with it built in): the Chromecast fetches the video itself and
 * cannot sign in, so it gets addresses with a short-lived HS256 playback JWT that opens exactly one
 * file (its stream, subtitles and artwork) for the user who cast it — nothing else. The JWT is
 * signed with a key derived from the server's secret; nothing is stored.
 */

/** Long enough for the selected media session, bounded so playback credentials cannot linger. */
export const MAX_PLAYBACK_JWT_MS = 8 * 3_600_000;
const PLAYBACK_JWT_GRACE_MS = 15 * 60_000;
const MIN_PLAYBACK_JWT_MS = 30 * 60_000;

/**
 * How long one cast may keep going from the TV itself (the next episode, another audio track) before
 * someone casts again from a phone or browser: a token that leaked cannot renew itself for ever.
 */
export const MAX_CAST_CHAIN_MS = 12 * 3_600_000;

export interface PlaybackJwtClaims {
  userId: number;
  /** The video file it opens; 0 for a token that opens a music track instead. */
  fileId: number;
  /** The music track it opens (its stream only). */
  trackId?: number;
  expiresAt: number;
  artwork?: boolean;
  /** The public id of the sign-in it came from: signing that out (or out everywhere) ends the token too. */
  sid: string;
  /** When the cast this token belongs to was started from a phone or browser (ms). */
  root: number;
}

function playbackKey(secret: string): Uint8Array {
  return createHmac('sha256', secret).update('vidalune-playback-jwt-v1').digest();
}

export function playbackJwtExpiresAt(durationSec: number | null, now = Date.now()): number {
  const durationMs = durationSec && Number.isFinite(durationSec) && durationSec > 0 ? durationSec * 1000 : 60 * 60_000;
  return now + Math.min(Math.max(durationMs + PLAYBACK_JWT_GRACE_MS, MIN_PLAYBACK_JWT_MS), MAX_PLAYBACK_JWT_MS);
}

export async function signPlaybackJwt(secret: string, claims: PlaybackJwtClaims, now = Date.now()): Promise<string> {
  const target = claims.trackId ? { trackId: claims.trackId } : { fileId: claims.fileId };
  return new SignJWT({ ...target, scope: 'media:read', artwork: claims.artwork ?? true, sid: claims.sid, root: Math.floor(claims.root / 1000) })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer('vidalune-media')
    .setAudience('vidalune-media')
    .setSubject(String(claims.userId))
    .setIssuedAt(Math.floor(now / 1000))
    .setExpirationTime(Math.floor(claims.expiresAt / 1000))
    .sign(playbackKey(secret));
}

/** A valid, unexpired, file-scoped playback JWT; null for any invalid or mismatched token. */
export async function verifyPlaybackJwt(secret: string, token: string | undefined, now = Date.now()): Promise<PlaybackJwtClaims | null> {
  if (!token || token.length > 2048) return null;
  try {
    const { payload, protectedHeader } = await jwtVerify(token, playbackKey(secret), {
      algorithms: ['HS256'],
      issuer: 'vidalune-media',
      audience: 'vidalune-media',
      currentDate: new Date(now),
      clockTolerance: 0,
    });
    const userId = Number(payload.sub);
    const track = payload.trackId;
    // A token opens either one file or one music track, never both.
    const fileId = track === undefined ? payload.fileId : payload.fileId === undefined ? 0 : -1;
    if (track !== undefined && (!Number.isSafeInteger(track) || Number(track) <= 0)) return null;
    const issuedAt = payload.iat;
    const expiresAt = payload.exp;
    if (protectedHeader.typ !== 'JWT' || !Number.isSafeInteger(userId) || userId <= 0 || !Number.isSafeInteger(fileId) || Number(fileId) < (track === undefined ? 1 : 0)) return null;
    if (payload.scope !== 'media:read' || typeof payload.artwork !== 'boolean') return null;
    if (!Number.isSafeInteger(issuedAt) || !Number.isSafeInteger(expiresAt) || expiresAt! <= issuedAt! || expiresAt! - issuedAt! > MAX_PLAYBACK_JWT_MS / 1000) return null;
    const { sid, root } = payload;
    if (typeof sid !== 'string' || !/^[a-f0-9]{20}$/.test(sid) || !Number.isSafeInteger(root) || Number(root) > issuedAt!) return null;
    return { userId, fileId: Number(fileId), ...(track !== undefined ? { trackId: Number(track) } : {}), expiresAt: Number(expiresAt) * 1000, artwork: payload.artwork, sid, root: Number(root) * 1000 };
  } catch {
    return null;
  }
}

/**
 * What a cast token opens: this file's stream (as it is, or repackaged), its subtitles and the
 * artwork and the preview pictures of its seek bar, saving the TV's progress in it, and what the TV needs to be operated with a remote. Returns
 * the file id a path belongs to, 'image' for artwork, 'progress' for saving progress, 'tv' and
 * 'tv-session' for the TV's own questions, or null.
 */
export function castPath(pathname: string): { fileId: number } | { trackId: number } | { albumId: number } | { subtitleId: number; table: 'subtitles' | 'online' } | 'image' | 'progress' | 'tv' | 'tv-session' | null {
  // Vidalune's own cast player saves where the TV is (a POST, with the cast token).
  if (pathname === '/api/cast/progress') return 'progress';
  // …and asks what it needs to be operated with a remote (GET), or for the next episode or another audio track (POST).
  if (pathname === '/api/cast/tv') return 'tv';
  if (pathname === '/api/cast/tv/session') return 'tv-session';
  let m = /^\/api\/media\/(\d+)\/(stream|remux|hls\/(?:index\.m3u8|init\.mp4|seg\/\d+\.m4s)|subtitles\/\d+\.vtt|thumbnails(?:\/\d+\.jpg)?)$/.exec(pathname);
  if (m) return { fileId: Number(m[1]) };
  // A music track played from the server's direct address (its stream only).
  m = /^\/api\/music\/tracks\/(\d+)\/stream$/.exec(pathname);
  if (m) return { trackId: Number(m[1]) };
  // …and the cover of that track's album (the phone's lock screen fetches it without a sign-in).
  m = /^\/api\/music\/albums\/(\d+)\/cover$/.exec(pathname);
  if (m) return { albumId: Number(m[1]) };
  // Two tables with their own ids: the one the address names is the one checked.
  m = /^\/api\/(subtitles|online-subtitles)\/(\d+)\.vtt$/.exec(pathname);
  if (m) return { subtitleId: Number(m[2]), table: m[1] === 'subtitles' ? 'subtitles' : 'online' };
  if (/^\/api\/images\/[\w-]+\/[\w.-]+$/.test(pathname)) return 'image';
  return null;
}

/**
 * What a Chromecast plays (Google's list for Chromecast with Google TV and TVs with Chromecast
 * built in; older Chromecasts lack HEVC and 10-bit): anything else is repackaged or said so —
 * never transcoded.
 */
export const CHROMECAST_CAPS = {
  containers: ['mp4', 'm4v', 'webm'],
  videoCodecs: ['h264', 'hevc', 'vp8', 'vp9'],
  audioCodecs: ['aac', 'mp3', 'opus', 'vorbis', 'flac', 'ac3', 'eac3'],
  tenBitCodecs: ['hevc', 'vp9'],
  hdr: false,
  audioTrackSwitching: false,
  imageSubtitles: false,
};
