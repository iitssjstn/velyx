import type { DB } from '../src/db/client.js';
import { serviceSettings } from '../src/db/schema.js';

/**
 * Paying on, before the service starts: new accounts get no free remote access, as these tests
 * expect (see billing.test.ts for what happens while paying is off).
 */
export function payingOn(db: DB): void {
  db.insert(serviceSettings).values({ key: 'billing', value: JSON.stringify({ paying: true }), updatedAt: 0, updatedBy: 'test' }).onConflictDoNothing().run();
}
