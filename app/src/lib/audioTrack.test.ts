import { describe, expect, it } from 'vitest';
import { audioTrackLine } from './audioTrack';
import { translator } from './i18n';
import type { AudioTrackInfo } from './playback';

const t = translator('en');
const track = (over: Partial<AudioTrackInfo>): AudioTrackInfo => ({ index: 1, codec: 'eac3', language: 'eng', languageName: 'English', channels: 6, title: null, isDefault: false, ...over });

describe('the name of an audio track', () => {
  it('starts with the language and channels, not with the title the file gives it', () => {
    const release = 'www.example.org - [DD+ 5.1 - 640Kbps]';
    // An older server only knows the code of these languages.
    expect(audioTrackLine(track({ language: 'tam', languageName: 'TAM', title: release }), 'en', t)).toEqual({ label: 'Tamil 5.1', note: `${release} · Dolby Digital+` });
    expect(audioTrackLine(track({ language: 'tel', languageName: 'TEL', title: release }), 'en', t).label).toBe('Telugu 5.1');
    expect(audioTrackLine(track({ title: release }), 'nl', t).label).toBe('Engels 5.1');
  });

  it('keeps what tells two tracks in one language apart, and does not say the language twice', () => {
    expect(audioTrackLine(track({ title: 'Commentary', codec: 'aac', channels: 2 }), 'en', t)).toEqual({ label: 'English Stereo', note: 'Commentary · AAC' });
    expect(audioTrackLine(track({ title: 'English' }), 'nl', t).note).toBe('Dolby Digital+');
    expect(audioTrackLine(track({ title: 'engels' }), 'nl', t).note).toBe('Dolby Digital+');
  });

  it('uses the title, or the number, when the language is not known', () => {
    expect(audioTrackLine(track({ language: null, languageName: null, title: 'Original' }), 'en', t)).toEqual({ label: 'Original 5.1', note: 'Dolby Digital+' });
    expect(audioTrackLine(track({ language: 'und', languageName: 'UND', title: 'Original' }), 'en', t).label).toBe('Original 5.1');
    expect(audioTrackLine(track({ index: 3, language: null, languageName: null, codec: null, channels: null }), 'en', t)).toEqual({ label: '#3', note: null });
    expect(audioTrackLine(track({ language: 'qaa', languageName: 'QAA', channels: 4 }), 'en', t).label).toBe('QAA 4 channels');
  });
});
