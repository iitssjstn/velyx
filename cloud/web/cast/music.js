/**
 * Music on the cast player: a sender (website or app) loads one track at a time with
 * customData.vidalune.kind = 'music'. The TV then shows the cover large with the title, artist and
 * album and how far it is, instead of the film's bar (no subtitles, no intro, no next episode).
 */

const text = (value, max = 200) => (typeof value === 'string' ? value.slice(0, max) : '');
const httpsUrl = (value) => (typeof value === 'string' && /^https:\/\//.test(value) ? value : '');

/** What the TV shows for a music track, or null when what loads is not music. */
export function musicOf(customData) {
  const data = customData && typeof customData === 'object' ? customData.vidalune : null;
  if (!data || data.kind !== 'music') return null;
  const next = data.next && typeof data.next === 'object' ? { title: text(data.next.title), artist: text(data.next.artist) } : null;
  return {
    title: text(data.title),
    artist: text(data.artist),
    album: text(data.album),
    cover: httpsUrl(data.cover),
    next: next && next.title ? next : null,
  };
}

/** The labels on the music screen, in the TV's language (Dutch or English). */
export function musicWords(language) {
  const nl = typeof language === 'string' && language.toLowerCase().startsWith('nl');
  return nl ? { nowPlaying: 'Nu aan het afspelen', next: 'Volgende' } : { nowPlaying: 'Now playing', next: 'Next' };
}

/** "Next: Paper Satellites · Lunar Avenue", or nothing. */
export function nextLine(music, words) {
  if (!music?.next) return '';
  return `${words.next}: ${music.next.title}${music.next.artist ? ` · ${music.next.artist}` : ''}`;
}
