import { z } from 'zod';
import type { VideoEncode } from './remux.js';

/**
 * Playback quality a viewer chooses in the player. 'auto' is the original at home and the
 * administrator's cap away from home; a lower quality than the source makes the server convert the
 * video (scaled, with a capped bitrate), or play the stored copy of that size when there is one.
 */
export const QUALITIES = ['auto', 'original', '1080p', '720p', '480p'] as const;
export type Quality = (typeof QUALITIES)[number];
/** What a choice comes down to: the original, or one of the sizes below it. */
export type AppliedQuality = Exclude<Quality, 'auto'>;
export type QualityLevel = Exclude<AppliedQuality, 'original'>;
export const QUALITY_CAPS = ['original', '1080p', '720p', '480p'] as const satisfies readonly AppliedQuality[];

export const qualitySchema = z.enum(QUALITIES);
export const qualityCapSchema = z.enum(QUALITY_CAPS);

/** The largest picture and the bitrate of each size (the optimizer's copies use the same for 720p and 1080p). */
export const QUALITY_LEVELS: Record<QualityLevel, { width: number; height: number; maxBitrate: string; maxBuffer: string }> = {
  '1080p': { width: 1920, height: 1080, maxBitrate: '8M', maxBuffer: '16M' },
  '720p': { width: 1280, height: 720, maxBitrate: '4M', maxBuffer: '8M' },
  '480p': { width: 854, height: 480, maxBitrate: '1500k', maxBuffer: '3M' },
};

/** The size in a stream address (`&h=720`). */
const HEIGHTS: Record<string, QualityLevel> = { '1080': '1080p', '720': '720p', '480': '480p' };
const heightParam = z.enum(['1080', '720', '480']);

/** What a viewer's choice means for this request: Automatic is the original at home, the cap away. */
export function resolveQuality(choice: Quality, atHome: boolean, remoteCap: AppliedQuality): AppliedQuality {
  if (choice !== 'auto') return choice;
  return atHome ? 'original' : remoteCap;
}

/**
 * The size to convert to, or null when the source is not larger (a choice above the source plays the
 * original). 5 % room, so 1280×720 counts as 720p and a wide 1920×800 film as 1080p. Unknown sizes play
 * the original.
 */
export function levelFor(file: { width: number | null; height: number | null }, wanted: AppliedQuality): QualityLevel | null {
  if (wanted === 'original' || !file.width || !file.height) return null;
  const { width, height } = QUALITY_LEVELS[wanted];
  return file.width > width * 1.05 || file.height > height * 1.05 ? wanted : null;
}

/** The optimizer's copy that has this size, if any. */
export function profileFor(level: QualityLevel): 'compat-720p' | 'compat-1080p' | null {
  return level === '720p' ? 'compat-720p' : level === '1080p' ? 'compat-1080p' : null;
}

/** The size of an optimizer copy. */
export function levelOfProfile(profile: 'compat-720p' | 'compat-1080p'): QualityLevel {
  return profile === 'compat-720p' ? '720p' : '1080p';
}

/** The stream-address parameter for a size (`&h=720`). */
export function heightQuery(level: QualityLevel): string {
  return `&h=${QUALITY_LEVELS[level].height}`;
}

/** Reads `h=` from a stream address: null when absent, an error when it is not one of the sizes. */
export function parseHeight(value: unknown): { level: QualityLevel | null } | { error: string } {
  if (value === undefined) return { level: null };
  const parsed = heightParam.safeParse(value);
  return parsed.success ? { level: HEIGHTS[parsed.data]! } : { error: 'Invalid quality.' };
}

/**
 * The encoder's arguments for a smaller picture: scaled down to fit (never up, even sizes) and the
 * bitrate capped for that size. Works for the processor, VAAPI (scaled before the upload) and NVENC.
 */
export function scaledEncode(encode: VideoEncode, level: QualityLevel): VideoEncode {
  const { width, height, maxBitrate, maxBuffer } = QUALITY_LEVELS[level];
  const scale = `scale=w='min(iw,${width})':h='min(ih,${height})':force_original_aspect_ratio=decrease,pad=ceil(iw/2)*2:ceil(ih/2)*2`;
  const output = [...encode.output];
  const filterIndex = output.indexOf('-vf');
  if (filterIndex >= 0) output[filterIndex + 1] = `${scale},${output[filterIndex + 1]}`;
  else output.unshift('-vf', scale);
  for (const [option, value] of [['-b:v', maxBitrate], ['-maxrate', maxBitrate], ['-bufsize', maxBuffer]] as const) {
    const index = output.indexOf(option);
    if (index >= 0 && !(option === '-b:v' && output[index + 1] === '0')) output[index + 1] = value;
  }
  // VAAPI has no -bufsize of its own: cap it as well.
  if (!output.includes('-bufsize')) output.push('-bufsize', maxBuffer);
  return { input: [...encode.input], output };
}
