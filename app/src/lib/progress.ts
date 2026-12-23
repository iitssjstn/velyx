import * as SecureStore from 'expo-secure-store';
import type { Api } from './api';
import { SpotKeeper, readSpots, type KeptSpot, type Spot } from './pendingProgress';

const KEY = 'vidalune.progressKept';

// Read once when the app starts; from then on this list counts and the device follows.
let list: KeptSpot[] = [];
let writing: Promise<unknown> = Promise.resolve();
const loaded = SecureStore.getItemAsync(KEY)
  .then((raw) => {
    list = [...readSpots(raw), ...list];
  })
  .catch(() => undefined);

/** Spots that could not be sent, on this device (see pendingProgress). */
export const spots = new SpotKeeper(
  {
    load: () => list,
    save: (next) => {
      list = next;
      writing = writing.then(() => (next.length ? SecureStore.setItemAsync(KEY, JSON.stringify(next)) : SecureStore.deleteItemAsync(KEY))).catch(() => undefined);
    },
  },
  // Signed out meanwhile: worth keeping until they are back.
  (err) => [0, 401].includes((err as { status?: number } | null)?.status ?? -1),
);

/** Saves where the viewer is; kept on the device while the server is away. True when the server has it. */
export const sendSpot = (api: Api, spot: Spot): Promise<boolean> => spots.save(spot, (body) => api.post('/api/progress', body));

/** Sends what was kept while the server was away; the number of titles it was for. */
export async function flushSpots(api: Api): Promise<number> {
  await loaded;
  return spots.flush((body) => api.post('/api/progress', body));
}
