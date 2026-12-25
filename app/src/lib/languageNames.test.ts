import { afterEach, describe, expect, it, vi } from 'vitest';
import { knownLanguage } from './languageNames';
import { ONLINE_SUBTITLE_LANGUAGES, languageName } from './onlineSubtitles';
import { MEDIA_LANGUAGES } from './settings';

describe('language names', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('come from the app itself: a phone or TV has none (Hermes has no Intl.DisplayNames)', () => {
    vi.stubGlobal('Intl', { ...Intl, DisplayNames: undefined });
    for (const code of [...MEDIA_LANGUAGES, ...ONLINE_SUBTITLE_LANGUAGES]) {
      for (const app of ['en', 'nl']) expect(languageName(code, app), `${code} in ${app}`).not.toBe(code.toUpperCase());
    }
    expect(languageName('nl', 'nl')).toBe('Nederlands');
    expect(languageName('pt-br', 'en')).toBe('Brazilian Portuguese');
  });

  it('knows the codes in video files, with or without a region, and says nothing about "und"', () => {
    expect(knownLanguage('tam', 'en')).toBe('Tamil');
    expect(knownLanguage('ger', 'nl')).toBe('Duits');
    expect(knownLanguage('en-US', 'en')).toBe('English');
    expect(knownLanguage('pt_BR', 'en')).toBe('Brazilian Portuguese');
    for (const code of ['und', 'xx', '', null, undefined]) expect(knownLanguage(code, 'en')).toBeNull();
  });

  it('are the names the website shows', () => {
    const names = new Intl.DisplayNames(['nl'], { type: 'language' });
    for (const code of MEDIA_LANGUAGES) expect(knownLanguage(code, 'nl')!.toLowerCase()).toBe(names.of(code)!.toLowerCase());
  });
});
