import { and, eq, isNull, ne } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { activeGrant } from './ceo.js';
import type { DB } from './db/client.js';
import { accessGrants, accounts, serviceSettings } from './db/schema.js';

const SETTING = 'billing';
/** The note on a founder's grant (shown in the Control Center and on the account). */
export const FOUNDER_NOTE = 'Founder: free for life';

/**
 * Whether people pay for remote access. While paying is off (the start), every new account gets the
 * highest plan for free and for life (a "founder" grant). Turning paying on only changes new accounts:
 * a founder keeps the free plan, whatever happens to the switch later.
 */
export class Billing {
  private saved: boolean | undefined;

  constructor(private readonly deps: { db: DB; now: () => number }) {}

  /** Whether new accounts have to pay (false: they become founders). */
  paying(): boolean {
    if (this.saved === undefined) {
      const row = this.deps.db.select().from(serviceSettings).where(eq(serviceSettings.key, SETTING)).get();
      this.saved = row ? (JSON.parse(row.value) as { paying: boolean }).paying === true : false;
    }
    return this.saved;
  }

  save(paying: boolean, by: string): void {
    const value = JSON.stringify({ paying });
    const t = this.deps.now();
    this.deps.db.insert(serviceSettings).values({ key: SETTING, value, updatedAt: t, updatedBy: by }).onConflictDoUpdate({ target: serviceSettings.key, set: { value, updatedAt: t, updatedBy: by } }).run();
    this.saved = paying;
  }

  /** How many accounts are founders (a founder grant that was not taken back). */
  founders(): number {
    return this.deps.db
      .select({ id: accessGrants.id })
      .from(accessGrants)
      .where(and(eq(accessGrants.type, 'founder'), isNull(accessGrants.revokedAt)))
      .all().length;
  }

  /** Whether this account has remote access for life as a founder (not taken back). */
  isFounder(accountId: number): boolean {
    const g = activeGrant(this.deps.db.select().from(accessGrants).where(eq(accessGrants.accountId, accountId)).all(), this.deps.now());
    return g?.type === 'founder';
  }

  /**
   * A new account: while paying is off it becomes a founder, unless it already has access (an
   * account the CEO made and gave access to keeps that). Returns whether it became a founder.
   */
  welcome(accountId: number): boolean {
    if (this.paying()) return false;
    return this.makeFounder(accountId, 'signup');
  }

  /**
   * Once, the first time this runs: accounts that existed before the switch did (and have no access
   * now) become founders too, since they signed up before anyone had to pay. Not again afterwards.
   */
  foundExisting(): number {
    const done = this.deps.db.select().from(serviceSettings).where(eq(serviceSettings.key, SETTING)).get();
    if (done) return 0;
    let made = 0;
    const all = this.deps.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(isNull(accounts.suspendedAt), ne(accounts.passwordHash, '')))
      .all();
    for (const a of all) if (this.makeFounder(a.id, 'system')) made++;
    this.save(false, 'system');
    return made;
  }

  private makeFounder(accountId: number, by: string): boolean {
    const { db } = this.deps;
    const t = this.deps.now();
    if (activeGrant(db.select().from(accessGrants).where(eq(accessGrants.accountId, accountId)).all(), t)) return false;
    db.insert(accessGrants).values({ accountId, type: 'founder', plan: 'remote', startsAt: t, endsAt: null, note: FOUNDER_NOTE, grantedBy: by, createdAt: t }).run();
    db.update(accounts).set({ plan: 'remote', planUntil: null, planNote: FOUNDER_NOTE, planChangedAt: t }).where(eq(accounts.id, accountId)).run();
    return true;
  }
}

const body = z.object({ paying: z.boolean() }).strict();

export function billingRoutes(
  app: FastifyInstance,
  deps: { billing: Billing; ceo: (request: FastifyRequest) => { email: string }; limit: (key: string) => void; record: (actor: string, action: string, detail: Record<string, unknown>) => void },
): void {
  const { billing } = deps;
  const view = () => ({ paying: billing.paying(), founders: billing.founders() });
  app.get('/api/ceo/billing', async (request) => {
    deps.ceo(request);
    return view();
  });
  app.put('/api/ceo/billing', async (request) => {
    const me = deps.ceo(request);
    deps.limit(`billing-settings:${me.email}`);
    const { paying } = body.parse(request.body);
    if (paying !== billing.paying()) {
      billing.save(paying, me.email);
      deps.record(me.email, paying ? 'billing.on' : 'billing.off', { paying });
    }
    return view();
  });
}
