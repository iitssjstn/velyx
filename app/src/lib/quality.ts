/**
 * Playback quality chosen in the player, the same on the website, the phone and the TV. Automatic plays
 * the original at home and the administrator's cap away from home (the server decides); a smaller size
 * than the file makes the server convert it, or play its stored copy of that size. Kept per device.
 */

export const QUALITIES = ['auto', 'original', '1080p', '720p', '480p'] as const;
export type Quality = (typeof QUALITIES)[number];
/** What plays: the original, or a smaller size. */
export type AppliedQuality = Exclude<Quality, 'auto'>;

/** What the server says about the quality of this stream. */
export interface QualityInfo {
  choice: Quality;
  applied: AppliedQuality;
  /** The chosen size could not be made on this server (conversion off and no copy): the original plays. */
  limited: boolean;
}

/** The translated words for the two choices that are not a size. */
export interface QualityNames {
  auto: string;
  original: string;
}

export function isQuality(value: unknown): value is Quality {
  return (QUALITIES as readonly unknown[]).includes(value);
}

/** The choice after `current` (after the smallest: Automatic again), for one button on the TV. */
export function nextQuality(current: Quality): Quality {
  return QUALITIES[(QUALITIES.indexOf(current) + 1) % QUALITIES.length]!;
}

/** "Automatic", "Original" or the size. */
export function qualityName(quality: Quality, names: QualityNames): string {
  return quality === 'auto' ? names.auto : quality === 'original' ? names.original : quality;
}

/**
 * The quality as the player shows it: Automatic with what it came down to ("Automatic (720p)"), a size
 * that could not be made here with what plays instead ("480p (Original)"), else the choice.
 */
export function qualityText(choice: Quality, info: QualityInfo | null | undefined, names: QualityNames): string {
  const name = qualityName(choice, names);
  if (!info || info.choice !== choice) return name;
  if (choice === 'auto' || (info.limited && info.applied !== choice)) return `${name} (${qualityName(info.applied, names)})`;
  return name;
}
