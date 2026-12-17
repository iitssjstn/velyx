import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isHomeAddress } from './remote-access.js';

/** Letters and digits that are hard to mix up when read from a log ("0"/"O", "1"/"I" left out). */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const SETUP_CODE_FILE = 'setup-code.txt';

/**
 * The first-run setup creates the administrator. From the home network (or this computer) that needs
 * nothing extra; from anywhere else the person setting up must also give this code, which only
 * someone who can read the server's log or data folder has. So a server whose port is open to the
 * internet before it is set up cannot be taken over by a stranger who finds it first.
 */
export class SetupCode {
  private code: string | null = null;

  constructor(private readonly dataDir: string) {}

  /** The code, made on first use and kept in the data folder (`setup-code.txt`) until setup is done. */
  current(): string {
    if (this.code) return this.code;
    const file = path.join(this.dataDir, SETUP_CODE_FILE);
    try {
      const saved = fs.readFileSync(file, 'utf8').trim();
      if (/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(saved)) this.code = saved;
    } catch {
      /* not made yet */
    }
    if (!this.code) {
      const bytes = crypto.randomBytes(8);
      const chars = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
      this.code = `${chars.slice(0, 4)}-${chars.slice(4)}`;
      try {
        fs.mkdirSync(this.dataDir, { recursive: true });
        fs.writeFileSync(file, `${this.code}\n`, { mode: 0o600 });
      } catch {
        /* the log still has it */
      }
    }
    return this.code;
  }

  /**
   * Whether a setup request needs the code. A request that a proxy passed on, while that proxy is not
   * trusted (`TRUST_PROXY`), always does: its address is the proxy's (often a home address), not the
   * visitor's.
   */
  needed(request: { ip: string; ips?: string[]; headers: Record<string, unknown> }): boolean {
    if (!isHomeAddress(request.ip)) return true;
    const passedOn = ['x-forwarded-for', 'forwarded', 'x-real-ip'].some((h) => request.headers[h] !== undefined);
    // Fastify lists the forwarded addresses it believed after the socket's own; only that one = not trusted.
    return passedOn && (request.ips?.length ?? 1) < 2;
  }

  /** Whether the given code is right (case, spaces and a missing dash do not matter). */
  matches(given: string | undefined): boolean {
    if (!given) return false;
    const clean = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const a = Buffer.from(clean(given));
    const b = Buffer.from(clean(this.current()));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  /** Setup is done: the code is not needed any more. */
  forget(): void {
    this.code = null;
    fs.rmSync(path.join(this.dataDir, SETUP_CODE_FILE), { force: true });
  }
}
