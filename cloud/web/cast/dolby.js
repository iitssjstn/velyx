/**
 * Dolby Digital (Plus) untouched on the TV. A Chromecast does not decode it: it hands it to the TV,
 * soundbar or receiver behind it, and only when that takes it. Only the TV knows, so a sender gives
 * both: the stream with converted audio (plays anywhere) and, in `customData.vidalune.dolby`, the same
 * stream with the original track. The TV takes that one when it says it can, and goes back to the
 * converted audio when it does not play after all.
 */

/** What Google's framework and the browser call them. */
const CODECS = { ac3: 'ac-3', eac3: 'ec-3' };
const REFUSED_KEY = 'vidalune.noDolby';
/** After Dolby failed on this TV it is not tried again for this long. */
export const REFUSED_FOR_MS = 7 * 24 * 3_600_000;

const originOf = (value) => {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
};

/** The stream with the original track, or null. Only from the same server as the title itself. */
export function dolbyOf(media) {
  const dolby = media?.customData?.vidalune?.dolby;
  if (!dolby || typeof dolby.url !== 'string' || !Object.hasOwn(CODECS, dolby.codec)) return null;
  const origin = originOf(dolby.url);
  return origin && origin === originOf(media.contentUrl ?? media.contentId) ? { url: dolby.url, codec: dolby.codec } : null;
}

/** Whether this TV says it plays the codec: Google's framework, and the browser when it can tell. */
export function playsDolby(codec, context, mediaSource) {
  const name = CODECS[codec];
  if (!name) return false;
  try {
    if (typeof context?.canDisplayType !== 'function' || !context.canDisplayType('audio/mp4', name)) return false;
    return typeof mediaSource?.isTypeSupported !== 'function' || mediaSource.isTypeSupported(`audio/mp4; codecs="${name}"`);
  } catch {
    return false;
  }
}

/** Remembers on this TV that Dolby did not play, for a while (a soundbar may be added later). */
export function refusals(storage, clock = () => Date.now()) {
  return {
    active() {
      try {
        const at = Number(storage.getItem(REFUSED_KEY));
        return at > 0 && clock() - at < REFUSED_FOR_MS;
      } catch {
        return false;
      }
    },
    remember() {
      try {
        storage.setItem(REFUSED_KEY, String(clock()));
      } catch {
        // Without storage it is tried again with the next title.
      }
    },
  };
}

/**
 * Points a load request at the original Dolby track when `can(codec)` says the TV plays it. Returns
 * what is needed to go back (`plain`: the address it had), or null when nothing changed. `contentId`
 * stays, so senders keep recognising the title.
 */
export function takeDolby(request, can) {
  const media = request?.media;
  const dolby = dolbyOf(media);
  if (!dolby || !can(dolby.codec)) return null;
  const plain = media.contentUrl ?? media.contentId;
  media.contentUrl = dolby.url;
  return { media, plain, loaded: false, seconds: 0 };
}

/** Errors that have nothing to do with the stream itself: another title loading, a subtitle, a picture. */
const OTHER = new Set([101, 600, 901, 902, 903, 904]);
/** The connection failed, not the audio. */
const NETWORK = new Set([103, 300, 301, 311, 312, 313, 314, 321, 331]);

/**
 * What an error means while the original Dolby track is loaded: `back` = load the title again with
 * converted audio; `refuse` = Dolby itself is to blame (it never played), so not again on this TV.
 */
export function dolbyError(event, played) {
  const code = event?.detailedErrorCode;
  // 1 = recoverable: the framework goes on by itself.
  if (OTHER.has(code) || event?.severity === 1) return { back: false, refuse: false };
  return { back: true, refuse: !played && !NETWORK.has(code) };
}
