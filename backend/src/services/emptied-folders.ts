import fs from 'node:fs';
import path from 'node:path';
import type { KeptFiles } from '../db/schema.js';
import { isInside } from './paths.js';

/**
 * A drive that fell away from below a library folder leaves its folder behind, empty. That looks
 * just like someone deleting everything in it, so files that were in a folder that is still there
 * but empty are not simply gone: they are kept until an administrator confirms it.
 */

/** What is in a folder (null: it cannot be read), each folder read once. */
export type FolderNames = (dir: string) => { all: Set<string>; empty: boolean } | null;

export function folderNames(): FolderNames {
  const known = new Map<string, ReturnType<FolderNames>>();
  return (dir) => {
    let hit = known.get(dir);
    if (hit === undefined) {
      try {
        const names = fs.readdirSync(dir);
        // Hidden files (.DS_Store, .stfolder) do not make a folder used.
        hit = { all: new Set(names), empty: names.every((n) => n.startsWith('.')) };
      } catch {
        hit = null;
      }
      known.set(dir, hit);
    }
    return hit;
  };
}

/** The empty folder a missing file was in (at any depth); null when what is left of its path is not empty. */
export function emptiedFolder(root: string, file: string, names: FolderNames = folderNames()): string | null {
  let dir = path.resolve(root);
  for (const part of path.relative(dir, path.resolve(file)).split(path.sep).slice(0, -1)) {
    const here = names(dir);
    if (!here) return null;
    if (!here.all.has(part)) break;
    dir = path.join(dir, part);
  }
  return names(dir)?.empty ? dir : null;
}

/** Whether an administrator confirmed that what was in `folder` is really gone. */
export const isConfirmed = (folder: string, confirmed: string[]) => confirmed.some((c) => isInside(c, folder));

/** The empty folders confirmed with this scan: the ones the last scan reported (all, when it did not say which). */
export function confirmedFolders(lib: { path: string; lastScanKept: KeptFiles | null }, confirmEmpty: boolean | undefined): string[] {
  return confirmEmpty ? (lib.lastScanKept?.folders ?? [lib.path]) : [];
}

/**
 * Of these missing files, the ones in an emptied folder that held several titles, unless that folder
 * was confirmed. One title gone from its own folder is ordinary (a movie deleted, a season removed);
 * a folder full of them is a drive. `titleOf` gives null for a file whose title has another file that
 * is still there (it moved, or an extra version was deleted): that says nothing about a drive.
 */
export function awayFiles<T extends { path: string }>(root: string, missing: T[], titleOf: (file: T) => string | null, confirmed: string[] = []): { files: T[]; folders: string[] } {
  const names = folderNames();
  const byFolder = new Map<string, T[]>();
  for (const f of missing) {
    const folder = emptiedFolder(root, f.path, names);
    if (folder && !isConfirmed(folder, confirmed)) {
      const files = byFolder.get(folder);
      if (files) files.push(f);
      else byFolder.set(folder, [f]);
    }
  }
  const away = [...byFolder].filter(([, files]) => new Set(files.map(titleOf).filter((t) => t !== null)).size > 1);
  return { files: away.flatMap(([, files]) => files), folders: away.map(([folder]) => folder).sort() };
}
