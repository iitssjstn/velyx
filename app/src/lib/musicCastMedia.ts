import type { MusicPlayback, MusicTrack } from './music';

/**
 * What a Chromecast is given for one music track (the same file is in frontend/ and app/). Music goes
 * straight from the server to the TV (the server's own address with a token for that one track),
 * never through vidalune.com; Vidalune's cast player shows the cover, title and artist.
 */

const bareAddress = (host: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || host.startsWith('[');

/** The server's own address the TV can play from (a name with a certificate: not a bare IP), or null. */
export function castMusicBase(info: Pick<MusicPlayback, 'directPlayback'>): string | null {
  for (const endpoint of info.directPlayback?.endpoints ?? []) {
    try {
      const url = new URL(endpoint.url);
      if (url.protocol === 'https:' && !bareAddress(url.hostname)) return url.origin;
    } catch {
      // Not an address.
    }
  }
  return null;
}

const withToken = (base: string, path: string, token: string) => {
  const url = new URL(path, `${base}/`);
  url.searchParams.set('cast', token);
  return url.toString();
};

/** What the TV is given for one track, or null when the server has no address the TV can reach. */
/**
 * `device`: the sender's own id in the list of devices: a Google TV with the Vidalune app asks it for
 * the whole queue and plays on itself.
 */
export function castMusicMedia(track: MusicTrack, info: MusicPlayback, next: MusicTrack | null, device: string | null = null) {
  const base = castMusicBase(info);
  const token = info.directPlayback?.token;
  if (!base || !token) return null;
  const cover = track.cover ? withToken(base, track.cover, token) : '';
  return {
    contentId: withToken(base, info.streamUrl, token),
    contentType: info.direct ? 'audio/*' : 'audio/aac',
    title: track.title,
    artist: track.artist,
    album: track.album,
    cover,
    duration: track.durationSec ?? info.durationSec ?? 0,
    customData: {
      vidalune: {
        kind: 'music',
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album,
        cover,
        next: next ? { title: next.title, artist: next.artist } : null,
        serverId: info.serverId ?? null,
        device,
      },
    },
  };
}

/** Whether what the TV says it plays is a music track (and which). */
export function castTrackId(mediaInfo: unknown): number | null {
  const data = (mediaInfo as { customData?: { vidalune?: { kind?: unknown; trackId?: unknown } } } | null | undefined)?.customData?.vidalune;
  return data?.kind === 'music' && typeof data.trackId === 'number' ? data.trackId : null;
}
