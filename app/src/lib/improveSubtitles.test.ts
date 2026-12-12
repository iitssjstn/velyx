import { describe, expect, it } from 'vitest';
import { canStart, fitChoice, improveBody, improveLines, jobOutcome, nextOf, startLanguage, targetLanguages, withImproved, type ImproveInfo, type ImproveJob } from './improveSubtitles';
import type { SubtitleOption } from './playback';

const info = (x: Partial<ImproveInfo> = {}): ImproveInfo => ({
  available: true,
  languages: [{ code: 'nl', name: 'Dutch' }, { code: 'en', name: 'English' }],
  subtitles: [{ key: 'ext-3', label: 'English', language: 'en' }],
  job: null,
  result: null,
  ...x,
});
const job = (state: ImproveJob['state'], x: Partial<ImproveJob> = {}): ImproveJob => ({ action: 'search', state, language: 'nl', subtitle: null, error: null, startedAt: 5, finishedAt: null, ...x });
const option = (key: string, url: string): SubtitleOption => ({ key, kind: 'external', label: 'Dutch', language: 'nl', languageName: 'Dutch', title: null, forced: false, isDefault: false, url });

describe('improving a subtitle through Bazarr', () => {
  it('starts in the viewer\'s language when Bazarr has it', () => {
    expect(startLanguage(info().languages!, 'nld')).toBe('nl');
    expect(startLanguage(info().languages!, 'fr')).toBe('nl');
    expect(startLanguage([], 'fr')).toBe('');
  });

  it('translates only to another language than the subtitle\'s own', () => {
    expect(targetLanguages(info(), { action: 'translate', subtitle: 'ext-3' }).map((l) => l.code)).toEqual(['nl']);
    expect(targetLanguages(info(), { action: 'search', subtitle: 'ext-3' }).map((l) => l.code)).toEqual(['nl', 'en']);
    expect(fitChoice(info(), { action: 'translate', subtitle: '', language: 'en' }, 'en')).toEqual({ action: 'translate', subtitle: 'ext-3', language: 'nl' });
  });

  it('sends only what the action needs, and starts only when it can', () => {
    expect(improveBody({ action: 'search', language: 'nl', subtitle: 'ext-3' })).toEqual({ action: 'search', language: 'nl' });
    expect(improveBody({ action: 'sync', language: 'nl', subtitle: 'ext-3' })).toEqual({ action: 'sync', subtitle: 'ext-3' });
    expect(improveBody({ action: 'translate', language: 'nl', subtitle: 'ext-3' })).toEqual({ action: 'translate', language: 'nl', subtitle: 'ext-3' });
    expect(canStart(info(), { action: 'sync', language: '', subtitle: 'ext-3' })).toBe(true);
    expect(canStart(info({ subtitles: [] }), { action: 'sync', language: '', subtitle: '' })).toBe(false);
    expect(canStart(info({ job: job('running') }), { action: 'search', language: 'nl', subtitle: '' })).toBe(false);
    expect(canStart(info(), { action: 'translate', language: 'en', subtitle: 'ext-3' })).toBe(false);
  });

  it('gives the TV the lines each action needs', () => {
    expect(improveLines('search')).toEqual(['action', 'language', 'start']);
    expect(improveLines('sync')).toEqual(['action', 'subtitle', 'start']);
    expect(improveLines('translate')).toEqual(['action', 'subtitle', 'language', 'start']);
    expect(nextOf(['search', 'sync', 'translate'], 'translate')).toBe('search');
  });

  it('tells the viewer about a job only once they saw it running', () => {
    const done = info({ job: job('done'), result: option('ext-4', '/api/subtitles/4.vtt?v=9') });
    expect(jobOutcome(done, null)).toEqual({ kind: 'none' });
    expect(jobOutcome(info({ job: job('running') }), 5)).toEqual({ kind: 'none' });
    expect(jobOutcome(done, 5)).toEqual({ kind: 'result', option: done.result, action: 'search' });
    expect(jobOutcome(info({ job: job('done') }), 5)).toEqual({ kind: 'nothing' });
    expect(jobOutcome(info({ job: job('failed', { error: 'No luck' }) }), 5)).toEqual({ kind: 'failed', error: 'No luck' });
  });

  it('puts a synced subtitle in place of the old one, and adds a new one', () => {
    const list = [option('ext-3', '/api/subtitles/3.vtt')];
    expect(withImproved(list, option('ext-3', '/api/subtitles/3.vtt?v=9')).map((s) => s.url)).toEqual(['/api/subtitles/3.vtt?v=9']);
    expect(withImproved(list, option('ext-4', '/x')).map((s) => s.key)).toEqual(['ext-3', 'ext-4']);
  });
});
