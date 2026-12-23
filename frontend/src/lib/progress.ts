import { ApiError, api, call } from './api';
import { SpotKeeper, readSpots, type Spot } from './pendingProgress';

const KEY = 'vidalune.progress-kept';

/** Spots that could not be sent, in this browser (see pendingProgress). */
export const spots = new SpotKeeper(
  {
    load: () => {
      try {
        return readSpots(localStorage.getItem(KEY));
      } catch {
        return [];
      }
    },
    save: (list) => {
      try {
        if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
        else localStorage.removeItem(KEY);
      } catch {
        // Private window: not kept.
      }
    },
  },
  // Signed out meanwhile: worth keeping until they are back.
  (err) => err instanceof ApiError && (err.unreachable || err.status === 401),
);

/** Saves where the viewer is. `closing`: the page is going away (the request may outlive it). True when the server has it. */
export function sendSpot(spot: Spot, closing = false): Promise<boolean> {
  // Not through `api`: a sign-in that ended does not stop the film.
  return spots.save(spot, (body) => call('POST', '/api/progress', body, { keepalive: closing }), closing);
}

/** Sends what was kept while the server was away; the number of titles it was for. */
export const flushSpots = (): Promise<number> => spots.flush((body) => api.post('/api/progress', body));
