import { knownLanguage } from './languageNames';
import type { AudioTrackInfo } from './playback';

/** A line in the audio menu: what it is ("Tamil 5.1"), and smaller what the file says about it ("Commentary · AAC"). */
export interface TrackLine {
  label: string;
  note: string | null;
}

const CODEC_NAMES: Record<string, string> = { aac: 'AAC', ac3: 'Dolby Digital', eac3: 'Dolby Digital+', dts: 'DTS', truehd: 'TrueHD', flac: 'FLAC', mp3: 'MP3', opus: 'Opus', vorbis: 'Vorbis' };

function channelLabel(channels: number | null, t: (key: 'player.channels', values: { n: number }) => string): string | null {
  if (!channels) return null;
  return { 1: 'Mono', 2: 'Stereo', 6: '5.1', 8: '7.1' }[channels] ?? t('player.channels', { n: channels });
}

/**
 * How an audio track is named, as on the website: language and channels first. The title a file gives a
 * track is often the name of the release, so it only comes first when the language is not known.
 */
export function audioTrackLine(track: AudioTrackInfo, appLanguage: string, t: Parameters<typeof channelLabel>[1]): TrackLine {
  const title = track.title?.trim() || null;
  const code = track.language?.toLowerCase();
  const language = knownLanguage(code, appLanguage) ?? (code && !['und', 'zxx', 'mul', 'mis'].includes(code) ? track.languageName || code.toUpperCase() : null);
  const codec = track.codec ? (CODEC_NAMES[track.codec] ?? track.codec.toUpperCase()) : null;
  const extra = language && title && ![language, track.languageName].some((n) => n?.toLowerCase() === title.toLowerCase()) ? title : null;
  return {
    label: [language ?? title ?? `#${track.index}`, channelLabel(track.channels, t)].filter(Boolean).join(' '),
    note: [extra, codec].filter(Boolean).join(' · ') || null,
  };
}
