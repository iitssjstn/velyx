/**
 * Playing at home over the home network. A sender at home gives the server's own name on the home
 * network (`home.to`) next to its public address (`home.from`). The TV checks once that the home name
 * answers (DNS can refuse a name that points at a home address, and the TV may use other DNS than the
 * phone); then every address of the title moves to it, so the film does not depend on the internet
 * connection. Otherwise nothing changes and it plays over the public address as before.
 */

export const HOME_CHECK_MS = 2500;
/** A home name that answered (or not) is not asked again for this long. */
export const HOME_REMEMBER_MS = 10 * 60_000;
const HEALTH_PATH = '/api/server/direct/health';

const origin = (value) => {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
};

/** The two addresses from a sender's customData, or null when there is no (valid) home name. */
export function homeOf(customData) {
  const home = customData?.vidalune?.home;
  const from = origin(home?.from);
  const to = origin(home?.to);
  return from && to && from !== to ? { from, to } : null;
}

/** A copy with every text that starts with `from` (followed by / ? or its end) starting with `to`. */
export function rewrite(value, from, to) {
  if (typeof value === 'string') {
    if (value === from || value.startsWith(`${from}/`) || value.startsWith(`${from}?`)) return to + value.slice(from.length);
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => rewrite(v, from, to));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = rewrite(v, from, to);
    return out;
  }
  return value;
}

/** Whether the home name answers within `HOME_CHECK_MS`, remembered for a while per name. */
export function homeChecker(fetchFn = (url, init) => fetch(url, init), clock = () => Date.now()) {
  const known = new Map();
  return async (to) => {
    const kept = known.get(to);
    if (kept && clock() - kept.at < HOME_REMEMBER_MS) return kept.ok;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HOME_CHECK_MS);
    let ok;
    try {
      // The health check needs no token; `no-cors`: reaching it over TLS is what counts.
      await fetchFn(`${to}${HEALTH_PATH}`, { mode: 'no-cors', cache: 'no-store', signal: controller.signal });
      ok = true;
    } catch {
      ok = false;
    } finally {
      clearTimeout(timer);
    }
    known.set(to, { ok, at: clock() });
    return ok;
  };
}

/** Moves a load request to the home name when the sender gave one and it answers. */
export async function preferHome(request, check) {
  const media = request?.media;
  const home = homeOf(media?.customData);
  if (!home || !(await check(home.to))) return request;
  // In place: the framework keeps its own object.
  for (const key of Object.keys(media)) media[key] = rewrite(media[key], home.from, home.to);
  return request;
}
