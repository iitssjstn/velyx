import type os from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestEnv, setupAdmin, type TestEnv } from './helpers.js';
import { homeAddressFromHost, inDockerBridge, interfaceHomeAddresses, isHomeLanAddress, pickHomeAddress } from '../src/services/home-address.js';

type Interfaces = ReturnType<typeof os.networkInterfaces>;
const v4 = (address: string, netmask = '255.255.255.0', internal = false) => ({ address, netmask, family: 'IPv4' as const, mac: '00:00:00:00:00:00', internal, cidr: null });
const v6 = (address: string) => ({ address, netmask: 'ffff:ffff:ffff:ffff::', family: 'IPv6' as const, mac: '00:00:00:00:00:00', internal: false, cidr: null, scopeid: 0 });

/** A Debian machine (or Docker with host networking) at home: Docker's own cards are visible. */
const host: Interfaces = {
  lo: [v4('127.0.0.1', '255.0.0.0', true)],
  docker0: [v4('172.17.0.1', '255.255.0.0')],
  'br-3f2a9c': [v4('172.18.0.1', '255.255.0.0')],
  veth12ab: [v4('169.254.3.3', '255.255.0.0')],
  virbr0: [v4('192.168.122.1')],
  tailscale0: [v4('100.101.1.2', '255.255.255.255')],
  wg0: [v4('10.8.0.1')],
  enp3s0: [v4('192.168.1.10'), v6('fd00::10')],
};
/** Inside a Docker bridge network: only the container's own card. */
const container: Interfaces = {
  lo: [v4('127.0.0.1', '255.0.0.0', true)],
  eth0: [v4('172.18.0.14', '255.255.0.0')],
};

describe('finding the home address', () => {
  it('only counts private IPv4 home ranges', () => {
    for (const a of ['192.168.1.10', '10.0.0.4', '172.16.0.1', '172.31.255.1']) expect(isHomeLanAddress(a)).toBe(true);
    for (const a of ['8.8.8.8', '100.64.1.2', '127.0.0.1', '169.254.1.1', '172.32.0.1', 'fd00::1', 'example.com', '']) expect(isHomeLanAddress(a)).toBe(false);
  });

  it('takes the machine\'s own card, never Docker, VM or VPN cards', () => {
    expect(interfaceHomeAddresses(host)).toEqual(['192.168.1.10']);
    expect(interfaceHomeAddresses({ Ethernet: [v4('192.168.2.5')], 'vEthernet (WSL)': [v4('172.20.0.1')], 'VirtualBox Host-Only Network': [v4('192.168.56.1')] })).toEqual(['192.168.2.5']);
  });

  it('tells a Docker bridge network from host networking', () => {
    expect(inDockerBridge(container, true)).toBe(true);
    expect(inDockerBridge(host, true)).toBe(false);
    expect(inDockerBridge(container, false)).toBe(false);
  });

  it('learns the address the web interface was opened with at home', () => {
    expect(homeAddressFromHost('192.168.1.10:8096', container, true)).toBe('192.168.1.10');
    expect(homeAddressFromHost('10.0.0.5', container, true)).toBe('10.0.0.5');
    // A name, a public or loopback address, IPv6, or the container's own network: not the home address.
    for (const h of ['vidalune.local:8096', 'app.vidalune.com', '8.8.8.8:3000', '127.0.0.1:3000', 'localhost:3000', '[fd00::1]:3000', '172.18.0.14:3000', '172.18.0.1:3000', undefined]) {
      expect(homeAddressFromHost(h, container, true)).toBeNull();
    }
    // Outside a bridge network the machine's own address counts.
    expect(homeAddressFromHost('192.168.1.10:3000', host, false)).toBe('192.168.1.10');
  });

  it('prefers the address set by hand, then what fits the setup', () => {
    expect(pickHomeAddress({ manual: '192.168.1.99', seen: '192.168.1.10', interfaces: host, bridge: false })).toEqual({ address: '192.168.1.99', source: 'manual' });
    // Docker bridge: only what a browser at home used (never the container's address).
    expect(pickHomeAddress({ manual: '', seen: '', interfaces: container, bridge: true })).toBeNull();
    expect(pickHomeAddress({ manual: '', seen: '192.168.1.10', interfaces: container, bridge: true })).toEqual({ address: '192.168.1.10', source: 'browser' });
    // A machine of its own: its network card; of several cards, the one a browser used.
    expect(pickHomeAddress({ manual: '', seen: '', interfaces: host, bridge: false })).toEqual({ address: '192.168.1.10', source: 'network' });
    const twoCards = { ...host, wlp2s0: [v4('10.0.0.7')] };
    expect(pickHomeAddress({ manual: '', seen: '10.0.0.7', interfaces: twoCards, bridge: false })).toEqual({ address: '10.0.0.7', source: 'network' });
    expect(pickHomeAddress({ manual: '', seen: '192.168.5.5', interfaces: { lo: host.lo }, bridge: false })).toEqual({ address: '192.168.5.5', source: 'browser' });
  });
});

describe('the home address on a server in a Docker bridge network', () => {
  let env: TestEnv;
  let calls: Array<{ path: string; body: Record<string, unknown> | null }>;
  const fakeService = async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    calls.push({ path, body: init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null });
    const home = (calls.at(-1)?.body?.home ?? null) as { address: string; port: number } | null;
    if (path === '/api/server/heartbeat') {
      return new Response(JSON.stringify({
        linked: true,
        account: 'owner@example.com',
        directAccess: {
          configured: true, hostname: 'srv.media.vidalune.com', publicIp: '203.0.113.7', port: 32400, dnsReady: true, tlsReady: true, portOpen: true, checkedAt: 1,
          url: 'https://srv.media.vidalune.com:32400', localEndpoints: [],
          home: home ? { hostname: 'srv-home.media.vidalune.com', address: home.address, port: home.port, dnsReady: true } : null,
        },
      }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };
  afterEach(async () => {
    env.ctx.cloud.shutdown();
    await env.cleanup();
  });

  it('remembers the private address a browser at home used, reports it, and offers the home name once the certificate has it', async () => {
    calls = [];
    env = await createTestEnv({ fetchImpl: fakeService, cloudNetwork: { interfaces: () => container, dockerBridge: () => true } });
    const admin = await setupAdmin(env.app, 'justin');
    env.ctx.settings.update({ cloud: { serverId: 'srv', secret: 'secret-secret-secret-secret', account: 'owner@example.com', directTlsReady: true } });
    expect(env.ctx.cloud.status().homeAddress).toBeNull();

    // From outside (through the relay or the internet), or by name: nothing is learned.
    const me = (host: string, remoteAddress: string, cookie?: string) =>
      env.app.inject({ url: '/api/auth/me', headers: { host, ...(cookie ? { cookie } : {}) }, remoteAddress });
    await me('192.168.1.10:8096', '203.0.113.50', admin);
    await me('vidalune.example.com', '192.168.1.20', admin);
    expect(env.ctx.cloud.status().homeAddress).toBeNull();
    // Someone on the network who is not signed in cannot point the home name somewhere else.
    await me('192.168.1.66:8096', '192.168.1.20');
    await env.app.inject({ url: '/', headers: { host: '192.168.1.66:8096' }, remoteAddress: '192.168.1.20' });
    expect(env.ctx.cloud.status().homeAddress).toBeNull();

    await me('192.168.1.10:8096', '192.168.1.20', admin);
    expect(env.ctx.cloud.status().homeAddress).toEqual({ address: '192.168.1.10', source: 'browser' });
    // It tells vidalune.com right away (only the address and the listener's port).
    await new Promise((resolve) => setTimeout(resolve, 20));
    const beat = calls.filter((c) => c.path === '/api/server/heartbeat').at(-1);
    expect(beat?.body?.home).toEqual({ address: '192.168.1.10', port: env.ctx.config.directTlsPort });
    expect(beat?.body?.homeTlsReady).toBe(false);

    // The name is in DNS, but the certificate does not cover it yet: no home endpoint.
    const status = env.ctx.cloud.status();
    expect(status.directAccess?.home).toMatchObject({ hostname: 'srv-home.media.vidalune.com', dnsReady: true, tlsReady: false, url: null });
    env.ctx.cloud.setHomeTlsReady(true);
    expect(env.ctx.cloud.status().directAccess?.home?.url).toBe(`https://srv-home.media.vidalune.com:${env.ctx.config.directTlsPort}`);

    // An administrator can set it by hand (only a private address); '' goes back to automatic.
    const put = (address: unknown) => env.app.inject({ method: 'PUT', url: '/api/admin/cloud/home-address', headers: { cookie: admin }, payload: { address } });
    expect((await put('8.8.8.8')).statusCode).toBe(400);
    expect((await put('nas.local')).statusCode).toBe(400);
    expect((await env.app.inject({ method: 'PUT', url: '/api/admin/cloud/home-address', headers: { cookie: admin }, payload: { address: '', extra: 1 } })).statusCode).toBe(400);
    expect((await put('192.168.1.99')).json().homeAddress).toEqual({ address: '192.168.1.99', source: 'manual' });
    expect((await put('')).json().homeAddress).toEqual({ address: '192.168.1.10', source: 'browser' });
  });

  it('lets only administrators set the home address', async () => {
    calls = [];
    env = await createTestEnv({ fetchImpl: fakeService, cloudNetwork: { interfaces: () => container, dockerBridge: () => true } });
    await setupAdmin(env.app, 'justin');
    expect((await env.app.inject({ method: 'PUT', url: '/api/admin/cloud/home-address', payload: { address: '192.168.1.99' } })).statusCode).toBe(401);
  });
});
