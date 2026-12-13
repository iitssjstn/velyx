export const HOME_CHECK_MS: number;
export const HOME_REMEMBER_MS: number;
export function homeOf(customData: unknown): { from: string; to: string } | null;
export function rewrite<T>(value: T, from: string, to: string): T;
export function homeChecker(fetchFn?: (url: string, init: RequestInit) => Promise<unknown>, clock?: () => number): (to: string) => Promise<boolean>;
export function preferHome<T extends { media?: unknown }>(request: T, check: (to: string) => Promise<boolean>): Promise<T>;
