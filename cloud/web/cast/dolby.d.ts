export const REFUSED_FOR_MS: number;
export function dolbyOf(media: unknown): { url: string; codec: 'ac3' | 'eac3' } | null;
export function playsDolby(codec: string, context: unknown, mediaSource?: unknown): boolean;
export function refusals(storage: Pick<Storage, 'getItem' | 'setItem'>, clock?: () => number): { active(): boolean; remember(): void };
export function takeDolby(request: { media?: unknown }, can: (codec: 'ac3' | 'eac3') => boolean): { media: Record<string, unknown>; plain: string; loaded: boolean; seconds: number } | null;
export function dolbyError(event: { detailedErrorCode?: number; severity?: number } | null | undefined, played: boolean): { back: boolean; refuse: boolean };
