import { FRAME_SEC, commonSegments, longestCommonSegment, soundRatio, type CommonSegment, type Fingerprint } from './fingerprint.js';
import type { ChapterSegments } from './chapters.js';
import type { VisualCredits } from './visual.js';
import { detectRecap, type RecapSource } from './recap.js';

/**
 * Season-level intro and credits detection from audio fingerprints (pure logic; reading the audio
 * is done by the detector service).
 *
 * An intro is audio that recurs near the start of several episodes of the same season; credits
 * recur near the end. Each episode is compared with a few others of its season (and with stored
 * references of intros/credits confirmed earlier); the positions found are clustered, and only
 * results backed by enough agreement get a usable confidence. When in doubt nothing is reported.
 */

/** Bumped whenever the algorithm changes, so older automatic results are redone. */
export const DETECTION_VERSION = 7;

export type Confidence = 'high' | 'medium' | 'low';

export interface EpisodeAudio {
  id: number;
  /** Episode length in seconds. */
  duration: number;
  /** Fingerprint of the opening part, starting at 0 s. */
  head: Fingerprint;
  /** Fingerprint of the closing part, starting at `tailStart` seconds. */
  tail: Fingerprint;
  tailStart: number;
  /** Credits recognised in the picture (lines of text on an even background, or over the picture), when the video was analysed. */
  visual?: VisualCredits | null;
  /** Intro/credits chapters named as such in the file. */
  chapters?: ChapterSegments | null;
  /** Fingerprint of the whole episode (from 0 s): later episodes look for their recap clips in it. */
  full?: Fingerprint | null;
}

/**
 * Where a result came from: chapter markers, the picture, recurring audio, what other servers agree
 * on (`shared`), or a correction made centrally on vidalune.com (`central`).
 */
export type SegmentSource = 'chapters' | 'video' | 'audio' | 'shared' | 'central';

export interface Span {
  start: number;
  end: number;
}

export interface Detection {
  /** A recap ("previously on") before the intro. */
  recap: (Span & { confidence: Confidence; source: 'chapters' | 'audio' | 'shared' | 'central' }) | null;
  intro: (Span & { confidence: Confidence; source: SegmentSource }) | null;
  credits: (Span & { confidence: Confidence; source: SegmentSource }) | null;
  /** Content after the credits (a post-credits scene): never skipped automatically. */
  postCredits: Span | null;
  /** The frames of the intro/credits in this episode's own fingerprints, for new references. */
  introFrames: [number, number] | null;
  creditsFrames: [number, number] | null;
}

export interface References {
  intro: Fingerprint[];
  credits: Fingerprint[];
}

/** Opening part to analyse: the first 15 minutes (at most 35 % of the episode): some intros only start after a long opening scene. */
export function headWindow(duration: number): Span {
  return { start: 0, end: Math.min(900, duration * 0.35) };
}

/** Closing part to analyse: the last 6 minutes (at most 30 % of the episode). */
export function tailWindow(duration: number): Span {
  const len = Math.min(360, duration * 0.3);
  return { start: Math.max(0, duration - len), end: duration };
}

/** Where to start reading when the credits turn out longer than that: the last 15 minutes (at most 45 %). */
export function wideTailStart(duration: number): number {
  return Math.max(0, duration - Math.min(900, duration * 0.45));
}

const INTRO_MIN = 10;
const INTRO_MAX = 200;
/** Shared pieces of an intro shorter than this say nothing on their own. */
const PIECE_MIN = 4;
/** Shared pieces looked at per pair of episodes. */
const PIECES = 6;
/**
 * Pieces at (almost) the same place in both episodes belong together: a voice over the theme or a
 * line of dialogue breaks it up, and other versions of a theme drift a little.
 */
const JOIN_GAP = 10;
const JOIN_DRIFT = 1;
const JOIN_SHARE = 0.6;
/** A short title card: at least this long, nearly identical, and heard in half of the episodes compared. */
const TITLE_MIN = 6;
const TITLE_RATIO = 0.8;
/** A shared piece at the very start (a sponsor, a logo) gives way to a later one of at least this length. */
const AT_START = 3;
const LATER_MIN = 15;
const LATER_GAP = 10;
/** Without a known intro, a recap is looked for in this much of the opening (seconds). */
const RECAP_UNTIL = 330;
const CREDITS_MIN = 10;
const CREDITS_MAX = 600;
/** Episodes each episode is compared with (besides references). */
const PEERS = 4;
/** Candidates within this many seconds of each other describe the same part. */
const CLUSTER_SEC = 3;
/** A remainder after the credits shorter than this is not a scene. */
const POST_CREDITS_MIN = 15;

interface Candidate {
  start: number;
  end: number;
  ratio: number;
  /** Where the same part starts in the other episode. */
  peerStart?: number;
  /** Matched a stored reference (an intro/credits confirmed before) rather than a peer episode. */
  reference: boolean;
  frames: [number, number];
}

const frames = (sec: number) => Math.round(sec / FRAME_SEC);

/** The group of candidates that agree best: most votes, then the longest. */
function cluster(cands: Candidate[]): Candidate[] {
  let best: Candidate[] = [];
  for (const c of cands) {
    const group = cands.filter((o) => Math.abs(o.start - c.start) <= CLUSTER_SEC && Math.abs(o.end - c.end) <= CLUSTER_SEC);
    const weight = (g: Candidate[]) => g.reduce((n, x) => n + (x.reference ? 2 : 1), 0);
    if (weight(group) > weight(best) || (weight(group) === weight(best) && group.length && best.length && group[0].end - group[0].start > best[0].end - best[0].start)) best = group;
  }
  return best;
}

const votesOf = (g: Candidate[]) => g.reduce((n, x) => n + (x.reference ? 2 : 1), 0);

/** Pieces of one pair of episodes that belong to the same recurring part, joined (in order of time). */
function joinPieces(pieces: CommonSegment[]): CommonSegment[] {
  const out: Array<CommonSegment & { covered: number; drift: number }> = [];
  for (const p of [...pieces].sort((a, b) => a.aStart - b.aStart)) {
    const drift = p.aStart - p.bStart;
    const last = out[out.length - 1];
    const length = p.aEnd - p.aStart;
    if (last && p.aStart >= last.aEnd && p.bStart >= last.bEnd && p.aStart - last.aEnd <= frames(JOIN_GAP) && Math.abs(drift - last.drift) <= frames(JOIN_DRIFT) && last.covered + length >= (p.aEnd - last.aStart) * JOIN_SHARE) {
      last.ratio = (last.ratio * last.covered + p.ratio * length) / (last.covered + length);
      last.covered += length;
      last.aEnd = p.aEnd;
      last.bEnd = p.bEnd;
      last.drift = drift;
    } else out.push({ ...p, covered: length, drift });
  }
  return out;
}

/**
 * Which recurring part of the opening is the intro. Every shared part counts, not just the longest:
 * how many episodes have it, and how long it is.
 */
function pickIntro(cands: Candidate[], compared: number): Candidate[] {
  const length = (g: Candidate[]) => median(g.map((c) => c.end - c.start));
  const groups = cands.map((c) => cands.filter((o) => Math.abs(o.start - c.start) <= CLUSTER_SEC && Math.abs(o.end - c.end) <= CLUSTER_SEC));
  const full = groups.filter((g) => length(g) >= INTRO_MIN || g.some((c) => c.reference));
  // One other episode proves little: a part that two or more agree on goes first.
  const score = (g: Candidate[]) => votesOf(g) * Math.min(length(g), 60) * (votesOf(g) >= 2 ? 1 : 0.5);
  const best = full.sort((a, b) => score(b) - score(a))[0];
  if (best) {
    // A sponsor or a logo opens every file at 0 s; the intro is the part that follows later.
    const opening = best.every((c) => !c.reference && c.start <= AT_START && (c.peerStart ?? 0) <= AT_START);
    const end = Math.max(...best.map((c) => c.end));
    const later = opening ? full.find((g) => votesOf(g) >= Math.max(2, votesOf(best)) && length(g) >= LATER_MIN && g.every((c) => c.start >= end + LATER_GAP)) : undefined;
    return later ?? best;
  }
  const title = groups.filter((g) => length(g) >= TITLE_MIN && votesOf(g) >= Math.max(2, compared / 2) && g.every((c) => c.ratio >= TITLE_RATIO));
  return title.sort((a, b) => score(b) - score(a))[0] ?? [];
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * High: two or more episodes (or a confirmed reference) agree. Medium: one clear match of a
 * plausible length. Low: anything weaker — reported to admins, never used for skipping.
 */
function confidence(group: Candidate[]): Confidence {
  const votes = group.reduce((n, x) => n + (x.reference ? 2 : 1), 0);
  const ratio = group.reduce((n, x) => n + x.ratio, 0) / group.length;
  if (votes >= 2 && ratio >= 0.6) return 'high';
  if (votes === 1 && ratio >= 0.75) return 'medium';
  return 'low';
}

function peersOf(episodes: EpisodeAudio[], index: number): EpisodeAudio[] {
  // The nearest episodes of the season (intros change between seasons, rarely within one).
  return episodes
    .map((e, i) => ({ e, dist: Math.abs(i - index) }))
    .filter((x) => x.dist > 0)
    .sort((a, b) => a.dist - b.dist)
    .slice(0, PEERS)
    .map((x) => x.e);
}

/**
 * `outside`: episodes of the neighbouring seasons, compared too when this season has few episodes
 * (an intro or credits often stay the same across seasons; a season's own intro does not match them).
 */
export function detectEpisode(ep: EpisodeAudio, peers: EpisodeAudio[], refs: References, outside: EpisodeAudio[] = []): Detection {
  peers = [...peers, ...outside];
  // ---- intro: recurring audio in the opening part
  const introCands: Candidate[] = [];
  const introOpts = { minFrames: frames(INTRO_MIN), maxFrames: frames(INTRO_MAX) };
  for (const p of peers) {
    const pieces = commonSegments(ep.head, p.head, { minFrames: frames(PIECE_MIN), maxFrames: introOpts.maxFrames }, PIECES);
    for (const seg of joinPieces(pieces)) introCands.push({ start: seg.aStart * FRAME_SEC, end: seg.aEnd * FRAME_SEC, ratio: seg.ratio, peerStart: seg.bStart * FRAME_SEC, reference: false, frames: [seg.aStart, seg.aEnd] });
  }
  for (const r of refs.intro) {
    const seg = longestCommonSegment(ep.head, r, { ...introOpts, minFrames: Math.min(introOpts.minFrames, Math.round(r.words.length * 0.8)) });
    if (seg && seg.aEnd - seg.aStart >= r.words.length * 0.8) introCands.push({ start: seg.aStart * FRAME_SEC, end: seg.aEnd * FRAME_SEC, ratio: seg.ratio, reference: true, frames: [seg.aStart, seg.aEnd] });
  }
  const introGroup = pickIntro(introCands, peers.length);
  const titleOnly = introGroup.length > 0 && introGroup.every((c) => !c.reference && c.end - c.start < INTRO_MIN);
  const intro = ep.chapters?.intro
    ? { start: round(ep.chapters.intro.start), end: round(ep.chapters.intro.end), confidence: 'high' as Confidence, source: 'chapters' as SegmentSource }
    : introGroup.length
      ? { start: round(median(introGroup.map((c) => c.start))), end: round(median(introGroup.map((c) => c.end))), confidence: titleOnly ? ('medium' as Confidence) : confidence(introGroup), source: 'audio' as SegmentSource }
      : null;

  // ---- credits: recurring audio in the closing part
  const creditCands: Candidate[] = [];
  const creditOpts = { minFrames: frames(CREDITS_MIN), maxFrames: frames(CREDITS_MAX) };
  const toAbs = (f: number) => ep.tailStart + f * FRAME_SEC;
  for (const p of peers) {
    const seg = longestCommonSegment(ep.tail, p.tail, creditOpts);
    if (seg) creditCands.push({ start: toAbs(seg.aStart), end: toAbs(seg.aEnd), ratio: seg.ratio, reference: false, frames: [seg.aStart, seg.aEnd] });
  }
  for (const r of refs.credits) {
    const seg = longestCommonSegment(ep.tail, r, { ...creditOpts, minFrames: Math.min(creditOpts.minFrames, Math.round(r.words.length * 0.8)) });
    if (seg && seg.aEnd - seg.aStart >= r.words.length * 0.8) creditCands.push({ start: toAbs(seg.aStart), end: toAbs(seg.aEnd), ratio: seg.ratio, reference: true, frames: [seg.aStart, seg.aEnd] });
  }
  const creditGroup = cluster(creditCands);
  let credits: Detection['credits'] = creditGroup.length
    ? { start: round(median(creditGroup.map((c) => c.start))), end: round(median(creditGroup.map((c) => c.end))), confidence: confidence(creditGroup), source: 'audio' }
    : null;

  const introFrames = introGroup.length ? introGroup.sort((a, b) => b.ratio - a.ratio)[0].frames : null;
  const creditsFrames = creditGroup.length ? creditGroup.sort((a, b) => b.ratio - a.ratio)[0].frames : null;

  // Chapters and the picture are more direct than recurring audio: the credits really start where
  // the text appears, also when the music differs every episode.
  if (ep.chapters?.credits) {
    const c = ep.chapters;
    const end = c.postCredits ? c.postCredits.start : ep.duration;
    return { recap: null, intro, credits: { start: round(c.credits!.start), end: round(Math.max(c.credits!.end, end)), confidence: 'high', source: 'chapters' }, postCredits: c.postCredits ? { start: round(c.postCredits.start), end: round(c.postCredits.end) } : null, introFrames, creditsFrames };
  }
  if (ep.visual && !audioWins(ep.visual, credits)) {
    const v = { ...ep.visual };
    // Names over the picture and the recurring music point at the same credits, but the text seems to
    // start a little earlier: rather a few seconds of credits than story that is skipped.
    if (v.kind === 'overlay' && credits && credits.confidence !== 'low' && credits.start > v.start && credits.start - v.start <= OVERLAY_AHEAD && credits.start < v.end) v.start = credits.start;
    return { recap: null, intro, credits: { start: v.start, end: v.end, confidence: v.confidence, source: 'video' }, postCredits: v.postCredits, introFrames, creditsFrames };
  }

  // ---- after the credits: a scene (real sound, long enough) or just the end of the file
  let postCredits: Span | null = null;
  if (credits) {
    const remaining = ep.duration - credits.end;
    const from = frames(credits.end - ep.tailStart);
    if (remaining >= POST_CREDITS_MIN && soundRatio(ep.tail, from, ep.tail.words.length) >= 0.5) {
      postCredits = { start: credits.end, end: round(ep.duration) };
    } else {
      // Silence or a few seconds after the recurring music still belong to the credits.
      credits = { ...credits, end: round(ep.duration) };
    }
  }
  return { recap: null, intro, credits, postCredits, introFrames, creditsFrames };
}

const OVERLAY_AHEAD = 20;

/**
 * Whether the recurring music decides where the credits are, instead of the text in the picture.
 * Plain cards seen for long enough are certain, and text over the picture is less certain than music
 * that recurs in several episodes. In between, both must be talking about the same part: a story scene
 * taken for text lies elsewhere, and leaves the real credits (the music) behind as a "scene after them".
 */
function audioWins(visual: VisualCredits, audio: Detection['credits']): boolean {
  if (!audio || audio.confidence === 'low') return false;
  if (visual.kind === 'overlay' && audio.confidence === 'high') return true;
  if (visual.confidence === 'high') return false;
  return audio.start >= visual.end - CLUSTER_SEC || audio.end <= visual.start + CLUSTER_SEC;
}

/** With fewer peers than this in the season, episodes of the neighbouring seasons are compared too. */
export const OUTSIDE_WHEN_FEWER = 3;

/** Earlier episodes a recap may quote: the few before it (recaps also go back further than one episode). */
export const RECAP_SOURCES = 6;
/**
 * The last episodes of the season before, for the first episodes of a season: a season premiere
 * often opens with what happened in the previous season's finale.
 */
export const PREVIOUS_SEASON_SOURCES = 2;

/**
 * Detects every episode of one season (episodes in broadcast order). `known` holds results stored
 * earlier for episodes not analysed now, so their intro and credits are left out of recap clips.
 * `previous` are the last episodes of the season before (with their whole fingerprint, the last one
 * first): where an episode has fewer earlier episodes of its own season, they are searched too.
 */
export function detectSeason(episodes: EpisodeAudio[], refs: References, only?: Set<number>, known: Map<number, Pick<Detection, 'intro' | 'credits' | 'recap'>> = new Map(), outside: EpisodeAudio[] = [], previous: EpisodeAudio[] = []): Map<number, Detection> {
  const out = new Map<number, Detection>();
  episodes.forEach((ep, i) => {
    if (only && !only.has(ep.id)) return;
    const peers = peersOf(episodes, i);
    // Too few episodes in this season to compare with: the neighbouring seasons fill in.
    out.set(ep.id, detectEpisode(ep, peers, refs, outside.slice(0, Math.max(0, OUTSIDE_WHEN_FEWER - peers.length))));
  });
  // Recaps last: they need to know where the earlier episodes' intros and credits are.
  episodes.forEach((ep, i) => {
    const d = out.get(ep.id);
    if (!d) return;
    if (ep.chapters?.recap) {
      d.recap = { start: round(ep.chapters.recap.start), end: round(ep.chapters.recap.end), confidence: 'high', source: 'chapters' };
      return;
    }
    const sources: RecapSource[] = [];
    const earlier = [...episodes.slice(0, i).reverse(), ...previous.slice(0, PREVIOUS_SEASON_SOURCES)];
    for (const prev of earlier) {
      if (sources.length >= RECAP_SOURCES) break;
      if (!prev.full) continue;
      const p = out.get(prev.id) ?? known.get(prev.id);
      const exclude: Span[] = [];
      for (const x of [p?.intro, p?.credits, p?.recap]) if (x) exclude.push({ start: x.start, end: x.end });
      // Without a known intro, the opening minute is left out too (a logo, a theme).
      if (!p?.intro) exclude.push({ start: 0, end: 60 });
      sources.push({ full: prev.full, exclude });
    }
    if (!sources.length) return;
    const introKnown = d.intro && d.intro.confidence !== 'low' ? d.intro : null;
    const until = introKnown ? introKnown.start : Math.min(RECAP_UNTIL, headWindow(ep.duration).end);
    const r = detectRecap(ep.head, until, sources);
    if (r) d.recap = { ...r, source: 'audio' };
  });
  return out;
}

function round(sec: number): number {
  return Math.round(sec * 10) / 10;
}
