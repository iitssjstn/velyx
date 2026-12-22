import type { Library } from './types';

/** What a scan kept because its folder was empty: how many files, and which folders ("/a, /b +2"). */
export function keptFiles(l: Pick<Library, 'path' | 'fileCount' | 'lastScanKept'>): { count: number; path: string } {
  const folders = l.lastScanKept?.folders ?? [l.path];
  return { count: l.lastScanKept?.files ?? l.fileCount, path: folders.slice(0, 3).join(', ') + (folders.length > 3 ? ` +${folders.length - 3}` : '') };
}
