import { execFile } from 'node:child_process';
import path from 'node:path';
import { LOCAL_ONLY } from '../playback/local-input.js';

export const AUDIO_EXTENSIONS = new Set(['.mp3', '.flac', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.wav', '.aif', '.aiff', '.wma', '.ape', '.wv', '.alac', '.mka', '.dsf']);
/** Pictures next to the tracks that are the album's cover, best first. */
const COVER_NAMES = ['cover', 'folder', 'front', 'album', 'albumart', 'artwork'];
const COVER_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

export function isAudioFile(file: string): boolean {
  return AUDIO_EXTENSIONS.has(path.extname(file).toLowerCase());
}

/** The album cover among the file names of one folder (cover.jpg before folder.png before …); null: none. */
export function coverAmong(names: readonly string[]): string | null {
  let best: { name: string; rank: number } | null = null;
  for (const name of names) {
    const ext = path.extname(name).toLowerCase();
    if (!COVER_EXTENSIONS.includes(ext)) continue;
    const rank = COVER_NAMES.indexOf(path.basename(name, path.extname(name)).toLowerCase());
    if (rank >= 0 && (!best || rank < best.rank)) best = { name, rank };
  }
  return best?.name ?? null;
}

export interface MusicTags {
  title: string;
  artist: string;
  albumArtist: string;
  album: string;
  disc: number | null;
  number: number | null;
  year: number | null;
  genre: string | null;
  compilation: boolean;
  /** MusicBrainz release group id of the album, when the file is tagged with one (Lidarr and Picard do that). */
  releaseGroupId: string | null;
  /** MusicBrainz id of the album artist, when tagged. */
  albumArtistMbid: string | null;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
/** The first MusicBrainz id in a tag ("id1; id2" for several artists), lower case; null: none. */
export function mbidOf(value: string | undefined): string | null {
  const m = UUID.exec(value ?? '');
  return m ? m[0].toLowerCase() : null;
}

export interface AudioInfo {
  tags: MusicTags;
  durationSec: number | null;
  codec: string | null;
  container: string | null;
  bitrate: number | null;
  sampleRate: number | null;
  bitDepth: number | null;
  channels: number | null;
  hasPicture: boolean;
}

export type AudioProber = (file: string) => Promise<AudioInfo>;

interface FfStream {
  codec_type?: string;
  codec_name?: string;
  sample_rate?: string;
  channels?: number;
  bits_per_raw_sample?: string;
  bits_per_sample?: number;
  sample_fmt?: string;
  disposition?: { attached_pic?: number };
  tags?: Record<string, string>;
}

export interface FfAudioOutput {
  streams?: FfStream[];
  format?: { format_name?: string; duration?: string; bit_rate?: string; tags?: Record<string, string> };
}

function num(v: string | number | undefined | null): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** "3/11", "03", "3 of 11" → 3. */
function position(v: string | undefined): number | null {
  const m = /^\s*(\d{1,4})/.exec(v ?? '');
  const n = m ? Number(m[1]) : 0;
  return n > 0 ? n : null;
}

/** "2024-03-08", "2024", "8 March 2024" → 2024. */
function yearOf(v: string | undefined): number | null {
  const m = /(1[89]\d\d|20\d\d)/.exec(v ?? '');
  return m ? Number(m[1]) : null;
}

const clean = (v: string | undefined) => (v ?? '').replace(/\s+/g, ' ').trim();

/** Folder names like "2024 - Neon Tides" or "Neon Tides (2024)": the title without the year. */
function folderTitle(name: string): string {
  return clean(name.replace(/^\(?(1[89]\d\d|20\d\d)\)?\s*[-–.]\s*/, '').replace(/\s*[([](1[89]\d\d|20\d\d)[)\]]\s*$/, '')) || name;
}

/** "03 - Afterglow.flac", "1-03 Afterglow.mp3" → number 3, title "Afterglow". */
export function fromFileName(file: string): { number: number | null; title: string } {
  const base = path.basename(file, path.extname(file));
  const m = /^(?:\d{1,2}[-.])?(\d{1,3})\s*(?:[-–._)]\s*|\s+)(.+)$/.exec(base);
  if (m) return { number: Number(m[1]) || null, title: clean(m[2]) || base };
  return { number: null, title: clean(base.replace(/_/g, ' ')) || base };
}

/**
 * What the tags of one file say, with the folders as a fallback: Artist/Album/03 - Title.flac.
 * Tags may sit on the file or (Ogg, Opus) on the audio stream; names are matched without case.
 */
export function tagsOf(out: FfAudioOutput, file: string, libraryRoot: string): MusicTags {
  const raw: Record<string, string> = {};
  const add = (tags: Record<string, string> | undefined) => {
    for (const [k, v] of Object.entries(tags ?? {})) {
      const key = k.toLowerCase();
      if (raw[key] === undefined && typeof v === 'string' && v.trim()) raw[key] = v;
    }
  };
  add(out.format?.tags);
  for (const s of out.streams ?? []) if (s.codec_type === 'audio') add(s.tags);
  // MusicBrainz tags are written differently per format ("MusicBrainz Release Group Id",
  // MUSICBRAINZ_RELEASEGROUPID, "----:com.apple.iTunes:MusicBrainz Release Group Id").
  const mb: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = k.replace(/^.*:/, '').replace(/[^a-z]/g, '');
    if (key.startsWith('musicbrainz') && mb[key] === undefined) mb[key] = v;
  }

  const rel = path.relative(libraryRoot, file).split(path.sep);
  const albumFolder = rel.length >= 2 ? rel[rel.length - 2]! : '';
  const artistFolder = rel.length >= 3 ? rel[rel.length - 3]! : '';
  const fromName = fromFileName(file);

  const artist = clean(raw.artist ?? raw.performer) || clean(raw.album_artist ?? raw.albumartist ?? raw['album artist']) || clean(artistFolder) || 'Unknown artist';
  const albumArtist = clean(raw.album_artist ?? raw.albumartist ?? raw['album artist'] ?? raw.band) || (artistFolder ? clean(artistFolder) : '') || artist;
  return {
    title: clean(raw.title) || fromName.title,
    artist,
    albumArtist,
    album: clean(raw.album) || (albumFolder ? folderTitle(albumFolder) : '') || 'Unknown album',
    disc: position(raw.disc ?? raw.discnumber),
    number: position(raw.track ?? raw.tracknumber) ?? fromName.number,
    year: yearOf(raw.date ?? raw.year ?? raw.originaldate ?? raw.tdrc) ?? yearOf(albumFolder),
    genre: clean(raw.genre).split(/\s*[;/]\s*/)[0] || null,
    compilation: ['1', 'true', 'yes'].includes(clean(raw.compilation ?? raw.tcmp).toLowerCase()),
    releaseGroupId: mbidOf(mb.musicbrainzreleasegroupid),
    albumArtistMbid: mbidOf(mb.musicbrainzalbumartistid ?? mb.musicbrainzartistid),
  };
}

const lossless = (codec: string | undefined) => ['flac', 'alac', 'wavpack', 'ape', 'tta'].includes(codec ?? '') || (codec ?? '').startsWith('pcm_');

export function mapAudioOutput(out: FfAudioOutput, file: string, libraryRoot: string): AudioInfo {
  const audio = (out.streams ?? []).find((s) => s.codec_type === 'audio');
  if (!audio) throw new Error('No audio stream in this file');
  const depth = num(audio.bits_per_raw_sample) ?? num(audio.bits_per_sample);
  return {
    tags: tagsOf(out, file, libraryRoot),
    durationSec: num(out.format?.duration),
    codec: audio.codec_name ?? null,
    container: out.format?.format_name?.split(',')[0] ?? (path.extname(file).slice(1).toLowerCase() || null),
    bitrate: num(out.format?.bit_rate),
    sampleRate: num(audio.sample_rate),
    // Lossy codecs report the decoder's sample format (32-bit float), not a bit depth of the file.
    bitDepth: lossless(audio.codec_name) ? depth : null,
    channels: audio.channels ?? null,
    hasPicture: (out.streams ?? []).some((s) => s.codec_type === 'video' && s.disposition?.attached_pic === 1),
  };
}

export function createAudioProbe(ffprobePath: string, timeoutMs = 30000): (file: string, libraryRoot: string) => Promise<AudioInfo> {
  return (file, libraryRoot) =>
    new Promise((resolve, reject) => {
      execFile(
        ffprobePath,
        ['-v', 'error', ...LOCAL_ONLY, '-print_format', 'json', '-show_format', '-show_streams', '--', file],
        { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
        (err, stdout, stderr) => {
          if (err) return reject(new Error(stderr?.toString().trim() || err.message));
          try {
            resolve(mapAudioOutput(JSON.parse(stdout) as FfAudioOutput, file, libraryRoot));
          } catch (e) {
            reject(e as Error);
          }
        },
      );
    });
}

/** A name to sort and match by: no case, accents or a leading "The". */
export function musicKey(name: string): string {
  return name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function musicSortName(name: string): string {
  return musicKey(name).replace(/^(the|de|het|a|an)\s+/, '');
}
