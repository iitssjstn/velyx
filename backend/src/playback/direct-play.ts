import fs from 'node:fs';
import path from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { videoSupport } from './compatibility.js';
import { requestLanguage, tr } from '../i18n/index.js';
import { defaultAudioIndex, wantsAudioProcessing, type ClientCapabilities, type MediaFileRow, type PlaybackDecision, type PlaybackEngine, type PlaybackOptions } from './engine.js';

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.ts': 'video/mp2t',
  '.m2ts': 'video/mp2t',
  '.wmv': 'video/x-ms-wmv',
  '.mpg': 'video/mpeg',
  '.mpeg': 'video/mpeg',
  '.ogv': 'video/ogg',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.m4b': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.weba': 'audio/webm',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export function mimeFor(file: string): string {
  return MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

export interface ByteRange {
  start: number;
  end: number;
}

/**
 * Parses a single-range HTTP Range header. Returns null when absent, 'invalid' when unsatisfiable.
 * Multi-range requests are served as the first range (browsers never send them for media).
 */
export function parseRange(header: string | undefined, size: number): ByteRange | null | 'invalid' {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return 'invalid';
  let start: number;
  let end: number;
  if (m[1] === '') {
    const suffix = Number(m[2]);
    if (suffix === 0) return 'invalid';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return 'invalid';
  return { start, end };
}

const BROWSER_FRIENDLY_VIDEO = new Set(['h264', 'vp8', 'vp9', 'av1', 'hevc']);
const BROWSER_FRIENDLY_AUDIO = new Set(['aac', 'mp3', 'opus', 'vorbis', 'flac', 'ac3', 'eac3']);

export class DirectPlayEngine implements PlaybackEngine {
  readonly id = 'direct';

  decide(file: MediaFileRow, caps: ClientCapabilities, options: PlaybackOptions = {}): PlaybackDecision {
    const lang = options.lang ?? 'en';
    const T = (message: string, params?: Record<string, string>) => tr(lang, message, params);
    const reasons: string[] = [];
    const reported = Boolean(caps.videoCodecs?.length || caps.audioCodecs?.length || caps.containers?.length);
    let compatible: boolean | 'unknown' = reported ? true : 'unknown';
    const check = (value: string | null, list: string[] | undefined, kind: 'container' | 'video' | 'audio') => {
      if (!value || !list) return;
      if (!list.includes(value)) {
        compatible = false;
        const message = { container: 'Container {name} is not supported by this browser', video: 'Video codec {name} is not supported by this browser', audio: 'Audio codec {name} is not supported by this browser' }[kind];
        reasons.push(T(message, { name: value.toUpperCase() }));
        if (kind === 'video') videoReported = true;
      }
    };
    let videoReported = false;
    if (reported) {
      check(file.container, caps.containers, 'container');
      check(file.videoCodec, caps.videoCodecs, 'video');
      check(file.audioCodec, caps.audioCodecs, 'audio');
      const video = videoSupport(file, caps, lang);
      // Codec supported but not at this bit depth (e.g. 10-bit H.264).
      if (video.ok === false && !videoReported) {
        compatible = false;
        reasons.push(video.problem!);
      }
    } else {
      if (file.videoCodec && !BROWSER_FRIENDLY_VIDEO.has(file.videoCodec)) reasons.push(T('Video codec {name} may not play in browsers', { name: file.videoCodec.toUpperCase() }));
      if (file.audioCodec && !BROWSER_FRIENDLY_AUDIO.has(file.audioCodec)) reasons.push(T('Audio codec {name} may not play in browsers', { name: file.audioCodec.toUpperCase() }));
    }
    const defaultAudio = defaultAudioIndex(file);
    let audioIndex = defaultAudio;
    if (options.audioIndex !== undefined && options.audioIndex !== defaultAudio) {
      if (caps.audioTrackSwitching) {
        // A player that switches tracks itself (the Vidalune app) plays the original file.
        audioIndex = options.audioIndex;
        const track = (file.audioTracks ?? []).find((t) => t.index === audioIndex);
        if (reported && track?.codec && caps.audioCodecs && !caps.audioCodecs.includes(track.codec)) {
          compatible = false;
          reasons.push(T('Audio codec {name} is not supported by this browser', { name: track.codec.toUpperCase() }));
        }
      } else {
        // Browsers without the audioTracks API always play the default track.
        compatible = false;
        reasons.push(T('Another audio track was selected'));
      }
    }
    if (wantsAudioProcessing(options)) {
      compatible = false;
      reasons.push(T('Audio enhancements are enabled'));
    }
    return {
      engine: this.id,
      streamUrl: `/api/media/${file.id}/stream`,
      compatible,
      reasons,
      seek: 'range',
      audioIndex,
      note: null,
      durationSec: file.durationSec,
    };
  }

  async serve(request: FastifyRequest, reply: FastifyReply, _file: MediaFileRow, absolutePath: string): Promise<FastifyReply> {
    return serveBytes(request, reply, absolutePath);
  }
}

/** A file as it is, with byte ranges (seeking) and validators. */
export async function serveBytes(request: FastifyRequest, reply: FastifyReply, absolutePath: string): Promise<FastifyReply> {
    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(absolutePath);
    } catch {
      return reply.code(404).send({ error: tr(requestLanguage(request), 'Media file is no longer available. Try rescanning the library.') });
    }
    const size = stat.size;
    const etag = `"${size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    reply.header('Accept-Ranges', 'bytes');
    reply.header('Content-Type', mimeFor(absolutePath));
    reply.header('ETag', etag);
    reply.header('Last-Modified', stat.mtime.toUTCString());
    reply.header('Cache-Control', 'private, max-age=0, must-revalidate');
    reply.header('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(path.basename(absolutePath))}`);

    // If-Range: only honour the range when the validator still matches.
    const ifRange = request.headers['if-range'];
    const rangeHeader = ifRange && ifRange !== etag && ifRange !== stat.mtime.toUTCString() ? undefined : request.headers.range;
    const range = parseRange(rangeHeader, size);

    if (range === 'invalid') {
      reply.header('Content-Range', `bytes */${size}`);
      return reply.code(416).send();
    }
    if (request.method === 'HEAD') {
      reply.header('Content-Length', String(range ? range.end - range.start + 1 : size));
      if (range) reply.header('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
      return reply.code(range ? 206 : 200).send();
    }
    if (!range) {
      if (request.headers['if-none-match'] === etag) return reply.code(304).send();
      reply.header('Content-Length', String(size));
      return reply.code(200).send(fs.createReadStream(absolutePath, { highWaterMark: 256 * 1024 }));
    }
    reply.header('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
    reply.header('Content-Length', String(range.end - range.start + 1));
    return reply.code(206).send(fs.createReadStream(absolutePath, { start: range.start, end: range.end, highWaterMark: 256 * 1024 }));
}
