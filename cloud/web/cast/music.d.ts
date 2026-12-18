export interface CastMusic {
  title: string;
  artist: string;
  album: string;
  cover: string;
  next: { title: string; artist: string } | null;
}
export function musicOf(customData: unknown): CastMusic | null;
export function musicWords(language: unknown): { nowPlaying: string; next: string };
export function nextLine(music: CastMusic | null, words: { next: string }): string;
