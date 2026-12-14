// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Vidalune never uses emoji, or text symbols standing in for an icon, in what people see (owner's
 * rule): they look different on every device and not like the rest of the design. Icons come from the
 * icon sets (lucide on the website, Feather in the app, SVG on the TV page and the Control Center).
 * This checks the code of the website, the app (phone and TV) and vidalune.com, comments left out.
 */
const ROOT = resolve(__dirname, '../../..');
const DIRS = ['frontend/src', 'app/src', 'cloud/web', 'cloud/src'];
const CODE = /\.(tsx?|jsx?|css|html)$/;
// Emoji and pictographs, plus the text symbols that were used as icons (check, star, arrows, chevrons).
const FORBIDDEN = /[\p{Extended_Pictographic}✓★✕▸◀▶▲▼↩‹›⋮]|️/u;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name === 'dist') return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return CODE.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

/** The code of a line without its comment (good enough: our comments start a line or follow `//`). */
function codeOf(line: string): string {
  const trimmed = line.trim();
  if (trimmed.startsWith('*') || trimmed.startsWith('/*') || trimmed.startsWith('//') || trimmed.startsWith('<!--')) return '';
  return line.replace(/\s\/\/\s.*$/, '').replace(/\{\/\*.*?\*\/\}/g, '');
}

describe('no emoji in the UI', () => {
  it('uses icons instead of emoji or symbol characters on the website, in the app and on vidalune.com', () => {
    const found: string[] = [];
    for (const dir of DIRS) {
      for (const path of files(join(ROOT, dir))) {
        readFileSync(path, 'utf8').split('\n').forEach((line, i) => {
          const match = codeOf(line).replace(/[©®™]/g, '').match(FORBIDDEN); // ©, ® and ™ are plain text
          if (match) found.push(`${relative(ROOT, path)}:${i + 1} ${match[0]}`);
        });
      }
    }
    expect(found).toEqual([]);
  });
});
