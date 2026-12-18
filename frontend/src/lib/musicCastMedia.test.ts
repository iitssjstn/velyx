import { describe, expect, it } from 'vitest';
import { castMusicBase, castMusicMedia, castTrackId } from './musicCastMedia';
import type { MusicPlayback, MusicTrack } from './music';

const track = (id: number): MusicTrack => ({ id, title: `Track ${id}`, artist: 'Band', artistId: 1, albumId: 4, album: 'LP', disc: 1, number: id, durationSec: 180, codec: 'flac', bitDepth: 16, sampleRate: 44100, lossless: true, cover: '/api/music/albums/4/cover', playable: true, favorite: false });
const info = (endpoints: { type: 'lan' | 'public'; url: string }[], direct = true): MusicPlayback => ({ trackId: 1, direct, streamUrl: `/api/music/tracks/1/stream${direct ? '' : '?format=aac'}`, durationSec: 180, directPlayback: { endpoints, atHome: true, token: 'tok' } });

describe('music on a Chromecast', () => {
  it('plays from the server\'s own name, never a bare address', () => {
    expect(castMusicBase(info([{ type: 'lan', url: 'https://192.168.1.5:32400' }, { type: 'public', url: 'https://abc.media.vidalune.com:32400' }]))).toBe('https://abc.media.vidalune.com:32400');
    expect(castMusicBase(info([{ type: 'lan', url: 'https://192.168.1.5:32400' }]))).toBeNull();
    expect(castMusicBase({ directPlayback: undefined })).toBeNull();
  });

  it('gives the TV the stream and cover with the track\'s token, and what comes next', () => {
    const media = castMusicMedia(track(1), info([{ type: 'public', url: 'https://abc.media.vidalune.com:32400' }], false), track(2))!;
    expect(media.contentId).toBe('https://abc.media.vidalune.com:32400/api/music/tracks/1/stream?format=aac&cast=tok');
    expect(media.contentType).toBe('audio/aac');
    expect(media.cover).toBe('https://abc.media.vidalune.com:32400/api/music/albums/4/cover?cast=tok');
    expect(media.customData.vidalune).toMatchObject({ kind: 'music', trackId: 1, next: { title: 'Track 2', artist: 'Band' } });
    expect(castTrackId({ customData: media.customData })).toBe(1);
    expect(castTrackId({ customData: { vidalune: { fileId: 3 } } })).toBeNull();
    expect(castMusicMedia(track(1), info([]), null)).toBeNull();
  });
});
