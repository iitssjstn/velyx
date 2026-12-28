import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestEnv, createUser, setupAdmin, type TestEnv } from './helpers.js';
import { settings } from '../src/db/schema.js';

const URL = '/api/admin/setup-guide';
let env: TestEnv;
let admin: string;

beforeEach(async () => {
  env = await createTestEnv();
  admin = await setupAdmin(env.app);
});
afterEach(() => env.cleanup());

const get = (cookie: string) => env.app.inject({ url: URL, headers: { cookie } });
const put = (cookie: string, payload: object) => env.app.inject({ method: 'PUT', url: URL, headers: { cookie }, payload });

describe('Quick Setup', () => {
  it('starts on a new server and goes on where the administrator left off', async () => {
    expect((await get(admin)).json()).toMatchObject({ open: true, step: 'libraries', history: false, install: expect.any(String), mediaRoots: expect.any(Array) });
    expect((await put(admin, { step: 'account' })).json()).toMatchObject({ open: true, step: 'account', history: false });
    await put(admin, { history: true });
    await put(admin, { open: false });
    expect((await get(admin)).json()).toMatchObject({ open: false, step: 'account', history: true });
  });

  it('does not start on a server that was set up before it existed', async () => {
    env.ctx.db.delete(settings).where(eq(settings.key, 'setupGuide')).run();
    (env.ctx.settings as unknown as { cache: null }).cache = null;
    expect((await get(admin)).json()).toMatchObject({ open: false, step: 'libraries' });
  });

  it('is only for administrators and refuses anything else', async () => {
    const { cookie } = await createUser(env.app, admin, 'kijker');
    for (const c of [cookie, '']) {
      expect([401, 403]).toContain((await get(c)).statusCode);
      expect([401, 403]).toContain((await put(c, { open: false })).statusCode);
    }
    for (const bad of [{ step: 'nope' }, { open: 'yes' }, { history: false }, { extra: 1 }]) expect((await put(admin, bad)).statusCode).toBe(400);
  });
});
