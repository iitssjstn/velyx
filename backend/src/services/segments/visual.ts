/**
 * Recognising end credits in the picture: lines of small text on an even background of any colour
 * ("cards", standing still or scrolling), or over the picture itself ("overlay"). Works on small
 * grayscale frames (320×180) decoded from the last minutes of an episode, so it also finds credits
 * whose music differs every episode. A coarse grid per frame lets the detector compare the picture
 * of two episodes (the intro looks the same in every episode). Pure functions; decoding is done by
 * the detector service.
 */

export const FRAME_W = 320;
export const FRAME_H = 180;

/** `credits`: text on an even background. `overlay`: lines of text over the picture. */
export type FrameKind = 'credits' | 'overlay' | 'black' | 'scene';

export interface FrameStats {
  /** Seconds from the start of the file. */
  t: number;
  /** Mean brightness 0–255. */
  mean: number;
  /** Share of dark pixels (< 50). */
  dark: number;
  /** Share of bright pixels (> 120). */
  bright: number;
  /** Rows that jump between the background and something clearly lighter or darker at least 6 times: lines of text. */
  textRows: number;
  /** Share of pixels close to the most common grey (an even background, of any colour). */
  even: number;
  /** Share of pixels clearly lighter or darker than that background. */
  contrast: number;
  /** Rows with many narrow strokes (letters), and how many separate lines of text they form. */
  strokeRows: number;
  lines: number;
  /** Rows with at least a few letter-like strokes, small or big: a dim scene on an even background has none. */
  letterRows: number;
  /** Lines of text in a centred block on a calm strip of the background, while the rest of the picture may be busy (names over artwork). */
  centred: number;
  /** Rows of light lettering in one shade on an otherwise soft picture (clouds, silhouettes, a gradient), 0 when the picture is no title card. */
  lettering: number;
  /** Mean grey of an 8×8 grid over the frame, to compare two frames. */
  grid: number[];
}

const DARK = 50;
const BRIGHT = 120;
const TEXT_TRANSITIONS = 6;
/** Pixels this much lighter or darker than the background are text (or something else on it). */
const CONTRAST = 60;
/** A pixel standing out this much from the pixels 3 to its left and right is part of a narrow stroke. */
const STROKE = 50;
const STROKE_REACH = 3;
const STROKES_PER_ROW = 6;
const GRID = 8;
/** Centred text: the block's middle this close to the middle of the frame (share of the width). */
const CENTRE_SLACK = 0.06;
/** Rows above and below a centred block that must be free of ink across its width (and a little beyond). */
const CALM_ROWS = 6;
const CALM_MARGIN = 8;
/** A calm row may hold this many stray ink pixels (the edge of a letter, a speck). */
const CALM_INK = 2;
/** Ink this close together on a row belongs to the same text (letters and the spaces between words). */
const CLUSTER_GAP = 12;
/** Lettering: how far to look beside a pixel for its background (small letters, big letters), and how much lighter it must be. */
const LETTER_REACH = [3, 6];
const LETTER_LIGHTER = 40;
const LETTER_ROWS = 4;
/** A card must hold at least this many rows with this many strokes. */
const CARD_LETTER_ROWS = 5;
const CARD_STROKES = 6;
/** Text comes in one shade: most lettering pixels lie within this range. */
const LETTER_SPREAD = 80;
/** On a title card this share of the rows holds (almost) no sharp edges at all. */
const SOFT_EDGE = 30;
const SOFT_ROW_EDGES = 2;
const SOFT_ROWS = 0.3;

export function frameStats(gray: Uint8Array, t: number, w = FRAME_W, h = FRAME_H): FrameStats {
  let sum = 0;
  let dark = 0;
  let bright = 0;
  const hist = new Uint32Array(32);
  const cells = new Float64Array(GRID * GRID);
  const cellCount = new Uint32Array(GRID * GRID);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const gy = Math.floor((y * GRID) / h) * GRID;
    for (let x = 0; x < w; x++) {
      const v = gray[row + x];
      sum += v;
      if (v < DARK) dark++;
      if (v > BRIGHT) bright++;
      hist[v >> 3]++;
      const c = gy + Math.floor((x * GRID) / w);
      cells[c] += v;
      cellCount[c]++;
    }
  }
  // The background: the most common grey, give or take one bin on either side.
  let best = 0;
  let bestCount = -1;
  for (let b = 0; b < 32; b++) {
    const n = hist[b] + (b > 0 ? hist[b - 1] : 0) + (b < 31 ? hist[b + 1] : 0);
    if (n > bestCount) {
      bestCount = n;
      best = b;
    }
  }
  const bg = best * 8 + 4;
  let contrast = 0;
  let textRows = 0;
  let strokeRows = 0;
  let letterRows = 0;
  const strokeRow = new Uint8Array(h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let transitions = 0;
    let wasOff = false;
    let strokes = 0;
    let inStroke = false;
    for (let x = 0; x < w; x++) {
      const v = gray[row + x];
      const off = Math.abs(v - bg) > CONTRAST;
      if (off) contrast++;
      if (off && !wasOff) transitions++;
      wasOff = off;
      if (x >= STROKE_REACH && x < w - STROKE_REACH) {
        const l = gray[row + x - STROKE_REACH];
        const r = gray[row + x + STROKE_REACH];
        const peak = v - Math.max(l, r) > STROKE || Math.min(l, r) - v > STROKE;
        if (peak && !inStroke) strokes++;
        inStroke = peak;
      }
    }
    if (transitions >= TEXT_TRANSITIONS) textRows++;
    if (LETTER_REACH.some((reach) => strokesIn(gray, row, w, reach) >= CARD_STROKES)) letterRows++;
    if (strokes >= STROKES_PER_ROW) {
      strokeRows++;
      strokeRow[y] = 1;
    }
  }
  // Lines of text: runs of stroke rows a few pixels high (a gap of one row allowed).
  let lines = 0;
  let inLines = 0;
  for (let y = 0; y < h; ) {
    if (!strokeRow[y]) {
      y++;
      continue;
    }
    let end = y;
    while (end + 1 < h && (strokeRow[end + 1] || (end + 2 < h && strokeRow[end + 2]))) end++;
    let rows = 0;
    for (let k = y; k <= end; k++) rows += strokeRow[k];
    const height = end - y + 1;
    if (height >= 2 && height <= 16) {
      lines++;
      inLines += rows;
    }
    y = end + 1;
  }
  const n = w * h;
  const centred = centredText(gray, w, h);
  return {
    t,
    mean: sum / n,
    dark: dark / n,
    bright: bright / n,
    textRows,
    even: bestCount / n,
    contrast: contrast / n,
    strokeRows,
    letterRows,
    lines: strokeRows && inLines / strokeRows >= 0.7 ? lines : 0,
    centred,
    lettering: letteringRows(gray, w, h),
    grid: Array.from(cells, (c, i) => Math.round(c / Math.max(1, cellCount[i]))),
  };
}

/** Narrow strokes (letters) in one row: pixels lighter, or darker, than the picture `reach` to both sides. */
function strokesIn(gray: Uint8Array, row: number, w: number, reach: number): number {
  let n = 0;
  let was = false;
  for (let i = row + reach; i < row + w - reach; i++) {
    const l = gray[i - reach];
    const r = gray[i + reach];
    const peak = gray[i] - Math.max(l, r) > LETTER_LIGHTER || Math.min(l, r) - gray[i] > LETTER_LIGHTER;
    if (peak && !was) n++;
    was = peak;
  }
  return n;
}

/**
 * Light text on a soft background that is not even: a title card over clouds, silhouettes or a
 * gradient. Such a card has rows of narrow strokes in one shade and many rows without any sharp
 * edge; a scene with people or furniture has edges everywhere and strokes in every shade.
 */
function letteringRows(gray: Uint8Array, w: number, h: number): number {
  let soft = 0;
  for (let y = 0; y < h; y++) {
    let edges = 0;
    for (let i = y * w + 3; i < (y + 1) * w && edges <= SOFT_ROW_EDGES; i++) if (Math.abs(gray[i] - gray[i - 3]) > SOFT_EDGE) edges++;
    if (edges <= SOFT_ROW_EDGES) soft++;
  }
  if (soft < h * SOFT_ROWS) return 0;
  for (const reach of LETTER_REACH) {
    let rows = 0;
    let total = 0;
    const shades = new Uint32Array(256);
    for (let y = 0; y < h; y++) {
      let strokes = 0;
      let inStroke = false;
      for (let i = y * w + reach; i < (y + 1) * w - reach; i++) {
        const peak = gray[i] - Math.max(gray[i - reach], gray[i + reach]) > LETTER_LIGHTER;
        if (peak) {
          shades[gray[i]]++;
          total++;
          if (!inStroke) strokes++;
        }
        inStroke = peak;
      }
      if (strokes >= STROKES_PER_ROW) rows++;
    }
    if (rows < LETTER_ROWS) continue;
    const shade = (share: number) => {
      let n = 0;
      for (let v = 0; v < 256; v++) if ((n += shades[v]) >= total * share) return v;
      return 255;
    };
    if (shade(0.8) - shade(0.2) <= LETTER_SPREAD) return rows;
  }
  return 0;
}

/**
 * Lines of text in the middle of the frame, standing on a calm strip of the background: the name
 * cards of credits laid over artwork or a moving picture (a busy frame otherwise). Looks only at
 * the middle of the frame: rows with ink (pixels clearly lighter or darker than the background there)
 * form lines 2 to 16 rows high with narrow strokes in them; lines close together form a block,
 * which must be centred, not too wide, not at the very bottom (subtitles) and have no ink right
 * above and below it. Returns the number of lines in the best such block, 0 when there is none.
 */
function centredText(gray: Uint8Array, w: number, h: number): number {
  const x0 = Math.round(w * 0.2);
  const x1 = Math.round(w * 0.8);
  // The background behind the names: the most common grey in the middle of the frame (the edges may be all drawings).
  const hist = new Uint32Array(32);
  for (let y = Math.round(h * 0.2); y < Math.round(h * 0.8); y++) for (let x = x0; x < x1; x++) hist[gray[y * w + x] >> 3]++;
  const around = (b: number) => hist[b] + (b > 0 ? hist[b - 1] : 0) + (b < 31 ? hist[b + 1] : 0);
  let common = 0;
  for (let b = 1; b < 32; b++) if (around(b) > around(common)) common = b;
  const bg = common * 8 + 4;
  const ink = (y: number, from: number, to: number) => {
    let n = 0;
    const row = y * w;
    for (let x = Math.max(0, from); x <= Math.min(w - 1, to); x++) if (Math.abs(gray[row + x] - bg) > CONTRAST) n++;
    return n;
  };
  // Separate pieces of ink in a row: letters give many, a solid shape few.
  const pieces = (y: number, from: number, to: number) => {
    let n = 0;
    let was = false;
    const row = y * w;
    for (let x = Math.max(0, from); x <= Math.min(w - 1, to); x++) {
      const off = Math.abs(gray[row + x] - bg) > CONTRAST;
      if (off && !was) n++;
      was = off;
    }
    return n;
  };
  // Runs of rows with ink in the middle of the frame, with where that ink lies: per row the ink
  // nearest the middle, grown sideways while more ink follows within a short gap (letters and the
  // spaces between words), so drawings further out on the same rows are left out.
  const runs: { y0: number; y1: number; xMin: number; xMax: number; pieces: number; ink: number }[] = [];
  let cur: (typeof runs)[number] | null = null;
  let gap = 0;
  const mid = Math.round(w / 2);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const isInk = (x: number) => Math.abs(gray[row + x] - bg) > CONTRAST;
    let seed = -1;
    for (let d = 0; d <= mid - x0 && seed < 0; d++) {
      if (isInk(mid - d)) seed = mid - d;
      else if (mid + d < x1 && isInk(mid + d)) seed = mid + d;
    }
    let xMin = seed;
    let xMax = seed;
    let n = 0;
    if (seed >= 0) {
      for (let x = seed, last = seed; x >= 0 && last - x <= CLUSTER_GAP; x--) if (isInk(x)) last = xMin = x;
      for (let x = seed, last = seed; x < w && x - last <= CLUSTER_GAP; x++) if (isInk(x)) last = xMax = x;
      for (let x = xMin; x <= xMax; x++) if (isInk(x)) n++;
    }
    if (n >= 3) {
      // Ink somewhere else than the rows above is something new (a drawing beside the names).
      if (cur && (xMin > cur.xMax || xMax < cur.xMin)) {
        runs.push(cur);
        cur = null;
      }
      if (!cur) cur = { y0: y, y1: y, xMin, xMax, pieces: 0, ink: 0 };
      cur.y1 = y;
      cur.xMin = Math.min(cur.xMin, xMin);
      cur.xMax = Math.max(cur.xMax, xMax);
      cur.ink += n;
      gap = 0;
    } else if (cur && ++gap > 1) {
      runs.push(cur);
      cur = null;
    }
  }
  if (cur) runs.push(cur);
  // Lines of text: a few rows high, not touching the edge of the middle (part of something bigger), broken up into letters.
  const lines = runs.filter((r) => {
    const height = r.y1 - r.y0 + 1;
    if (height < 2 || height > 16 || r.xMin <= x0 + 2 || r.xMax >= x1 - 3) return false;
    for (let y = r.y0; y <= r.y1; y++) r.pieces += pieces(y, r.xMin, r.xMax);
    const box = height * (r.xMax - r.xMin + 1);
    return r.pieces >= 3 * height && r.ink / box >= 0.05 && r.ink / box <= 0.5;
  });
  let best = 0;
  for (let i = 0; i < lines.length; ) {
    // Lines close together and lined up on the same middle form one block.
    let j = i;
    let xMin = lines[i].xMin;
    let xMax = lines[i].xMax;
    while (j + 1 < lines.length && lines[j + 1].y0 - lines[j].y1 <= 10 && Math.abs((lines[j + 1].xMin + lines[j + 1].xMax) / 2 - (xMin + xMax) / 2) <= w * CENTRE_SLACK) {
      j++;
      xMin = Math.min(xMin, lines[j].xMin);
      xMax = Math.max(xMax, lines[j].xMax);
    }
    const y0 = lines[i].y0;
    const y1 = lines[j].y1;
    const width = xMax - xMin + 1;
    const middle = (y0 + y1) / 2;
    const centred = Math.abs((xMin + xMax) / 2 - w / 2) <= w * CENTRE_SLACK;
    let calm = y0 - CALM_ROWS >= 0 && y1 + CALM_ROWS < h;
    for (let k = 1; calm && k <= CALM_ROWS; k++) {
      if (ink(y0 - k, xMin - CALM_MARGIN, xMax + CALM_MARGIN) > CALM_INK || ink(y1 + k, xMin - CALM_MARGIN, xMax + CALM_MARGIN) > CALM_INK) calm = false;
    }
    // Rows inside the block between its lines may hold nothing else either.
    for (let y = y0; calm && y <= y1; y++) {
      if (lines.slice(i, j + 1).some((l) => y >= l.y0 && y <= l.y1)) continue;
      if (ink(y, xMin - CALM_MARGIN, xMax + CALM_MARGIN) > CALM_INK) calm = false;
    }
    if (centred && calm && width >= w * 0.08 && width <= w * 0.6 && middle >= h * 0.12 && middle <= h * 0.8) best = Math.max(best, j - i + 1);
    i = j + 1;
  }
  return best;
}

export function classify(s: FrameStats): FrameKind {
  if (s.mean < 20 && s.bright < 0.002) return 'black';
  // An even background with a little content arranged in lines: text on a card (any colour).
  if (s.even >= 0.72 && s.contrast >= 0.002 && s.contrast <= 0.25 && s.textRows >= 3 && s.letterRows >= CARD_LETTER_ROWS) return 'credits';
  // A few lines of narrow strokes over the picture; a busy picture has strokes in nearly every row.
  if (s.lines >= 2 && s.strokeRows >= 4 && s.strokeRows <= FRAME_H * 0.3) return 'overlay';
  // Light text on a soft background that is not even (clouds, silhouettes).
  if (s.lettering > 0) return 'overlay';
  // Name cards in the middle of a busy picture (credits over artwork or moving drawings).
  if (s.centred >= 1) return 'overlay';
  return 'scene';
}

/** How different two frames look: mean difference of their grids (0–255). */
export function frameDiff(a: FrameStats, b: FrameStats): number {
  let d = 0;
  for (let i = 0; i < a.grid.length; i++) d += Math.abs(a.grid[i] - b.grid[i]);
  return d / Math.max(1, a.grid.length);
}

export interface VisualCredits {
  start: number;
  end: number;
  /** A scene after the credits (never skipped). */
  postCredits: { start: number; end: number } | null;
  confidence: 'high' | 'medium';
  /** Text on an even background, or over the picture (less certain: never trusted over a sure audio match). */
  kind: 'card' | 'overlay';
}

const MIN_CREDITS_SEC = 20;
const POST_CREDITS_MIN_SEC = 15;
/** A scene frame this short inside the credits (a logo, a still) does not end them. */
const MAX_INTERRUPTION_SEC = 6;
/** Black before the first credits frame that still belongs to them (a fade). */
const MAX_FADE_SEC = 5;

/**
 * The end credits in a series of frames (sorted by time): the last long stretch of credits and
 * black frames. What follows it is either the end of the file or a scene after the credits.
 */
export function findCredits(frames: FrameStats[], duration: number): VisualCredits | null {
  if (frames.length < 3) return null;
  const kinds = frames.map(classify);
  // Cards first: the clearest sign. Only without them, or when they are doubtful and text follows
  // up to the end of the file, text over the picture.
  const cards = creditsOf(frames, kinds.map((k) => (k === 'overlay' ? 'scene' : k)), duration, 'card');
  if (cards && (cards.confidence === 'high' || !cards.postCredits)) return cards;
  const overlay = creditsOf(frames, kinds.map((k) => (k === 'overlay' ? 'credits' : k)), duration, 'overlay');
  if (!cards) return overlay;
  return overlay && !overlay.postCredits && overlay.start >= cards.end - MAX_INTERRUPTION_SEC ? overlay : cards;
}

/** Credits over the picture must run longer and be text most of the time. */
const OVERLAY_MIN_SEC = 30;
const OVERLAY_SHARE = 0.7;
/** Text over the picture with more story than this after it is no end credits (a sign, a busy set). */
const OVERLAY_MAX_AFTER_SEC = 60;
/** Mostly title cards on a soft background: as clear as plain cards, so they may be as short. */
const LETTERING_SHARE = 0.5;

function creditsOf(frames: FrameStats[], kinds: FrameKind[], duration: number, kind: VisualCredits['kind']): VisualCredits | null {
  const step = (i: number) => (i + 1 < frames.length ? frames[i + 1].t - frames[i].t : Math.max(0.5, duration - frames[i].t));
  // Blocks of credits/black frames, allowing short interruptions.
  const blocks: { from: number; to: number; credits: number; other: number }[] = [];
  let cur: { from: number; to: number; credits: number; other: number } | null = null;
  let sceneSince = -1;
  for (let i = 0; i < frames.length; i++) {
    const k = kinds[i];
    if (k === 'scene') {
      if (cur) {
        if (sceneSince < 0) sceneSince = i;
        if (frames[i].t + step(i) - frames[sceneSince].t > MAX_INTERRUPTION_SEC) {
          blocks.push(cur);
          cur = null;
          sceneSince = -1;
        }
      }
      continue;
    }
    if (!cur) cur = { from: i, to: i, credits: 0, other: 0 };
    if (sceneSince >= 0) cur.other += i - sceneSince;
    sceneSince = -1;
    cur.to = i;
    if (k === 'credits') cur.credits++;
  }
  if (cur) blocks.push(cur);

  for (let b = blocks.length - 1; b >= 0; b--) {
    const block = blocks[b];
    // The credits start at the first frame with text; black before it only counts as a short fade
    // (a long dark stretch is more likely the last scene).
    const firstText = kinds.findIndex((k, i) => i >= block.from && k === 'credits');
    if (firstText < 0 || firstText > block.to) continue;
    let from = firstText;
    while (from > block.from && kinds[from - 1] === 'black' && frames[firstText].t - frames[from - 1].t <= MAX_FADE_SEC) from--;
    const start = frames[from].t;
    const end = Math.min(duration, frames[block.to].t + step(block.to));
    const creditFrames = block.credits;
    const share = creditFrames / (block.to - from + 1);
    if (end - start < MIN_CREDITS_SEC || creditFrames < 4 || share < 0.5) continue;
    if (kind === 'overlay') {
      const lettered = frames.filter((f, i) => i >= from && i <= block.to && kinds[i] === 'credits' && f.lettering > 0).length;
      if (lettered < creditFrames * LETTERING_SHARE && (end - start < OVERLAY_MIN_SEC || share < OVERLAY_SHARE)) continue;
      if (duration - end > OVERLAY_MAX_AFTER_SEC) continue;
    }
    const confidence = kind === 'card' && end - start >= 30 && share >= 0.7 ? 'high' : 'medium';
    // Real content after the credits is a scene; a few seconds of logos or black are not.
    const after = frames.filter((_, i) => i > block.to && kinds[i] === 'scene');
    const tail = duration - end;
    if (after.length >= 2 && tail >= POST_CREDITS_MIN_SEC) return { start: round(start), end: round(end), postCredits: { start: round(end), end: round(duration) }, confidence, kind };
    return { start: round(start), end: round(duration), postCredits: null, confidence, kind };
  }
  return null;
}

const round = (n: number) => Math.round(n * 10) / 10;

/** A styled opening of the end credits may run this long before the plain cards (movies). */
const LEAD_IN_MAX_SEC = 6 * 60;
/** Picture without text this long between two names still belongs to the styled opening. */
const LEAD_IN_GAP_SEC = 15;
const LEAD_IN_MIN_SEC = 15;
const LEAD_IN_MIN_FRAMES = 3;
const LEAD_IN_SHARE = 0.4;

/**
 * Many movies open their end credits with a styled part (names over the picture or over artwork,
 * big title cards) before the plain cards roll. When cards were found, this walks back from their
 * start over text frames (cards or text over the picture), allowing picture without text between
 * the names, and returns where that opening starts; otherwise the start of the cards.
 */
export function creditsLeadIn(frames: FrameStats[], start: number): number {
  const kinds = frames.map(classify);
  let first = -1;
  let lastText = start;
  let text = 0;
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i];
    if (f.t >= start) continue;
    if (start - f.t > LEAD_IN_MAX_SEC) break;
    const k = kinds[i];
    if (k === 'credits' || k === 'overlay') {
      if (lastText - f.t > LEAD_IN_GAP_SEC) break;
      lastText = f.t;
      first = i;
      text++;
      continue;
    }
    if (lastText - f.t > LEAD_IN_GAP_SEC) break;
  }
  if (first < 0) return start;
  // Frames from the first text frame up to the cards: enough of them must be text.
  const inside = frames.filter((f) => f.t >= frames[first].t && f.t < start);
  const textShare = text / Math.max(1, inside.length);
  if (text < LEAD_IN_MIN_FRAMES || start - frames[first].t < LEAD_IN_MIN_SEC || textShare < LEAD_IN_SHARE) return start;
  return frames[first].t;
}

/**
 * Keyframes can be seconds apart, so the found start is refined with every frame around it (a
 * second pass at 2 frames per second): the credits start right after the last scene frame.
 */
export function refineStart(frames: FrameStats[], coarse: number, kind: VisualCredits['kind'] = 'card'): number {
  let lastScene = -1;
  for (let i = 0; i < frames.length; i++) {
    if (frames[i].t > coarse + 3) break;
    const k = classify(frames[i]);
    if (k === 'scene' || (k === 'overlay' && kind === 'card')) lastScene = i;
  }
  if (lastScene < 0 || lastScene + 1 >= frames.length) return coarse;
  return round(Math.min(coarse, frames[lastScene + 1].t));
}

/** Frames this alike (grid difference) show the same picture: the intro in two episodes. */
const SAME_PICTURE = 16;
/** How far the two episodes may be out of step around the edge, in seconds. */
const MAX_SHIFT_SEC = 4;
const SHIFT_STEP_SEC = 0.25;
/** The picture may move the edge this far beyond the audio (skipping more); never further. */
export const EDGE_GROW_SEC = 3;
/** Two frames show the same shot from this correlation of their coarse pictures, and another shot below the second. */
const SAME_SHOT = 0.9;
const OTHER_SHOT = 0.7;
/** Coarse pictures with less spread than this (black, a fade, a plain card) say nothing. */
const FLAT_SPREAD = 5;
const PICTURE_INTRO_MIN = 10;
const PICTURE_INTRO_MAX = 200;
/** Seconds without a matching frame inside a shared opening, and the share of its frames that must match. */
const PICTURE_GAP = 8;
const PICTURE_SHARE = 0.4;
/** Different shots in the same order: with several episodes that agree, or with only one to compare with. */
const SHOTS_AGREED = 5;
const SHOTS_ALONE = 8;
/** Shots of a title sequence follow quickly; a set or a news desk stays the same for minutes. */
const SHOT_SEC = 10;
const PICTURE_AGREE_SEC = 4;

/** The coarse picture without its brightness and contrast: those differ between encodes of one show. */
function signature(f: FrameStats): Float32Array | null {
  const n = f.grid.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += f.grid[i] / n;
  let square = 0;
  for (let i = 0; i < n; i++) square += (f.grid[i] - mean) ** 2 / n;
  const spread = Math.sqrt(square);
  return spread < FLAT_SPREAD ? null : Float32Array.from(f.grid, (v) => (v - mean) / spread);
}

function correlation(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum / a.length;
}

interface SharedShots {
  start: number;
  end: number;
  shots: number;
}

/** The longest series of shots that follow each other at the same pace in both openings (keyframes). */
export function sharedShots(own: FrameStats[], peer: FrameStats[]): SharedShots | null {
  const mine = own.map((f) => ({ t: f.t, s: signature(f) }));
  const theirs = peer.map((f) => ({ t: f.t, s: signature(f) }));
  // How far apart the same pictures are in the two episodes: only shifts several shots agree on.
  const votes = new Map<number, number>();
  let previous: Float32Array | null = null;
  for (const a of mine) {
    if (!a.s || (previous && correlation(previous, a.s) >= OTHER_SHOT)) continue;
    previous = a.s;
    const seen = new Set<number>();
    for (const b of theirs) if (b.s && correlation(a.s, b.s) >= SAME_SHOT) seen.add(Math.round(b.t - a.t));
    for (const d of seen) votes.set(d, (votes.get(d) ?? 0) + 1);
  }
  let best: SharedShots | null = null;
  for (const [d] of votes) {
    if ((votes.get(d - 1) ?? 0) + votes.get(d)! + (votes.get(d + 1) ?? 0) < SHOTS_AGREED) continue;
    for (const shift of [d - 0.5, d, d + 0.5]) {
      const found = shotsAt(mine, theirs, shift);
      if (found && (!best || found.shots > best.shots || (found.shots === best.shots && found.end - found.start > best.end - best.start))) best = found;
    }
  }
  return best;
}

type Signed = { t: number; s: Float32Array | null };

function shotsAt(mine: Signed[], theirs: Signed[], shift: number): SharedShots | null {
  let best: SharedShots | null = null;
  let run: (SharedShots & { hits: number; compared: number; missed: number; last: Float32Array }) | null = null;
  const close = () => {
    if (run && run.hits >= (run.compared - run.missed) * PICTURE_SHARE && run.end - run.start >= PICTURE_INTRO_MIN && run.end - run.start <= PICTURE_INTRO_MAX && run.shots >= SHOTS_AGREED && run.shots >= (run.end - run.start) / SHOT_SEC && (!best || run.shots > best.shots)) best = { start: run.start, end: run.end, shots: run.shots };
    run = null;
  };
  let from = 0;
  for (const a of mine) {
    // Keyframes of the two files do not fall on the same moments: any within a second counts.
    while (from < theirs.length && theirs[from].t < a.t + shift - 1) from++;
    if (run && a.t - run.end > PICTURE_GAP) close();
    if (!a.s) continue;
    let compared = false;
    let same = false;
    for (let j = from; j < theirs.length && theirs[j].t <= a.t + shift + 1 && !same; j++) {
      compared = true;
      const other = theirs[j].s;
      same = !!other && correlation(a.s, other) >= SAME_SHOT;
    }
    if (!compared) continue;
    if (same) {
      if (!run) run = { start: a.t, end: a.t, shots: 1, hits: 1, compared: 1, missed: 0, last: a.s };
      else {
        if (correlation(run.last, a.s) < OTHER_SHOT) run.shots++;
        run.last = a.s;
        run.end = a.t;
        run.hits++;
        run.compared++;
        run.missed = 0;
      }
    } else if (run) {
      run.compared++;
      run.missed++;
    }
  }
  close();
  return best;
}

/**
 * An intro recognised by its picture, for a theme that sounds different every episode: the same
 * series of shots in the openings of other episodes. Two episodes that agree are enough; with one
 * other episode to look at, it takes more shots.
 */
export function pictureIntro(own: FrameStats[], peers: FrameStats[][]): { start: number; end: number } | null {
  const found = peers.map((p) => sharedShots(own, p)).filter((x) => x !== null);
  for (const f of [...found].sort((a, b) => b.shots - a.shots)) {
    const same = found.filter((o) => Math.abs(o.start - f.start) <= PICTURE_AGREE_SEC && Math.abs(o.end - f.end) <= PICTURE_AGREE_SEC);
    if (same.length >= 2 || f.shots >= SHOTS_ALONE) return { start: round(f.start), end: round(f.end) };
  }
  return null;
}

/** At least this many matching frames that are not black: black looks the same everywhere. */
const MIN_MATCHING = 3;
/** Frames taken as surely inside the intro, this far from the edge the audio gave (the first that works). */
const INSIDE_SEC = [3, 5];

/**
 * Where the intro starts (or ends) in the picture. `own` are dense frames around this episode's
 * edge (from the audio), `peer` the same around another episode's edge (`peerEdge`). The intro looks the same
 * in both; the scene before (or after) it does not. The two are lined up at the shift where the
 * most frames on the intro side match, and the edge is where that run of matching frames stops.
 * Null when the picture does not settle it (no match, black only, or the run reaches the window).
 */
export function pictureEdge(own: FrameStats[], edge: number, peer: FrameStats[], peerEdge: number, side: 'start' | 'end'): number | null {
  if (own.length < 4 || peer.length < 4) return null;
  // A frame surely inside the intro; further in when the audio ran on past the picture.
  for (const into of INSIDE_SEC) {
    const found = edgeFrom(own, edge, peer, peerEdge, side, side === 'start' ? edge + into : edge - into);
    if (found !== null) return found;
  }
  return null;
}

function edgeFrom(own: FrameStats[], edge: number, peer: FrameStats[], peerEdge: number, side: 'start' | 'end', inside: number): number | null {
  let anchor = 0;
  for (let i = 1; i < own.length; i++) if (Math.abs(own[i].t - inside) < Math.abs(own[anchor].t - inside)) anchor = i;
  if (Math.abs(own[anchor].t - inside) > 0.5) return null;
  let best: { from: number; to: number; score: number; cost: number } | null = null;
  for (let d = -MAX_SHIFT_SEC; d <= MAX_SHIFT_SEC + 1e-9; d += SHIFT_STEP_SEC) {
    const peerAt = peerIndexer(peer, peerEdge - edge + d);
    const diffs = own.map((f) => {
      const p = peerAt(f.t);
      return p ? frameDiff(f, p) : Infinity;
    });
    if (!(diffs[anchor] <= SAME_PICTURE)) continue;
    let from = anchor;
    let to = anchor;
    while (from > 0 && diffs[from - 1] <= SAME_PICTURE) from--;
    while (to + 1 < own.length && diffs[to + 1] <= SAME_PICTURE) to++;
    let score = 0;
    let cost = 0;
    for (let i = from; i <= to; i++) {
      if (classify(own[i]) !== 'black') score++;
      cost += diffs[i];
    }
    if (score < MIN_MATCHING) continue;
    if (!best || score > best.score || (score === best.score && cost < best.cost)) best = { from, to, score, cost };
  }
  if (!best) return null;
  if (side === 'start') {
    if (best.from === 0) return null;
    const at = (own[best.from - 1].t + own[best.from].t) / 2;
    return round(Math.max(at, edge - EDGE_GROW_SEC));
  }
  if (best.to === own.length - 1) return null;
  const at = (own[best.to].t + own[best.to + 1].t) / 2;
  return round(Math.min(at, edge + EDGE_GROW_SEC));
}

/** The peer frame shown at `t + shift`, when one lies close enough. */
function peerIndexer(peer: FrameStats[], shift: number) {
  return (t: number): FrameStats | null => {
    const want = t + shift;
    let lo = 0;
    let hi = peer.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (peer[mid].t < want) lo = mid + 1;
      else hi = mid;
    }
    let best = peer[lo];
    if (lo > 0 && Math.abs(peer[lo - 1].t - want) < Math.abs(best.t - want)) best = peer[lo - 1];
    return Math.abs(best.t - want) <= 0.3 ? best : null;
  };
}

/** Frames this different from the one before show another shot: a cut. */
const CUT = 28;

/**
 * The cut nearest to `t` (within `within` seconds), as the moment between its two frames. Null when
 * the picture does not change shot there.
 */
export function cutNear(frames: FrameStats[], t: number, within: number): number | null {
  let best: number | null = null;
  for (let i = 1; i < frames.length; i++) {
    if (frameDiff(frames[i - 1], frames[i]) < CUT) continue;
    const at = (frames[i - 1].t + frames[i].t) / 2;
    if (Math.abs(at - t) <= within && (best === null || Math.abs(at - t) < Math.abs(best - t))) best = at;
  }
  return best === null ? null : round(best);
}

/**
 * Whether everything before `until` is a title card, text over the picture or black: the
 * "Previously on…" before the first clip of a recap.
 */
export function isTitleLeadIn(frames: FrameStats[], until: number): boolean {
  const before = frames.filter((f) => f.t < until - 0.5);
  return before.length >= 2 && before.every((f) => classify(f) !== 'scene');
}
