import { describe, expect, it } from 'vitest';
import { arrBody, arrOpensAt, thumbnailsLine, canSaveRequests, requestForm,
  canSaveService,
  changedFields,
  directStep,
  encoderNote,
  filterItems,
  hasChanges,
  homeAddressInput,
  homeLine,
  isTimeOfDay,
  normalizeTime,
  parseNetworks,
  prefetchLine,
  publicPort,
  relayLine,
  serviceBody,
  streamLimit,
  transcodingStatus,
  wholeNumberIn,
  type TranscodingState,
} from './adminSettings';

describe('changedFields', () => {
  it('returns only what differs', () => {
    const saved = { a: 1, b: true, c: 'x' };
    expect(changedFields(saved, { a: 1, b: false, c: 'y' })).toEqual({ b: false, c: 'y' });
    expect(hasChanges(changedFields(saved, { ...saved }))).toBe(false);
  });
});

describe('time of day', () => {
  it('accepts HH:MM only', () => {
    expect(isTimeOfDay('02:00')).toBe(true);
    expect(isTimeOfDay('23:59')).toBe(true);
    expect(isTimeOfDay('24:00')).toBe(false);
    expect(isTimeOfDay('2:00')).toBe(false);
    expect(isTimeOfDay('02:60')).toBe(false);
  });
  it('normalizes what a phone keyboard gives', () => {
    expect(normalizeTime('2:5')).toBe('02:05');
    expect(normalizeTime('0230')).toBe('02:30');
    expect(normalizeTime('23.00')).toBe('23:00');
    expect(normalizeTime('abc')).toBe('abc');
  });
});

describe('numbers', () => {
  it('wholeNumberIn', () => {
    expect(wholeNumberIn('120', 30, 3600)).toBe(120);
    expect(wholeNumberIn('29', 30, 3600)).toBeNull();
    expect(wholeNumberIn('3601', 30, 3600)).toBeNull();
    expect(wholeNumberIn('12.5', 30, 3600)).toBeNull();
    expect(wholeNumberIn('', 30, 3600)).toBeNull();
  });
  it('streamLimit: empty is no limit', () => {
    expect(streamLimit('')).toEqual({ ok: true, value: null });
    expect(streamLimit('3')).toEqual({ ok: true, value: 3 });
    expect(streamLimit('0')).toEqual({ ok: false });
    expect(streamLimit('101')).toEqual({ ok: false });
  });
  it('publicPort', () => {
    expect(publicPort('32400')).toBe(32400);
    expect(publicPort('80')).toBeNull();
    expect(publicPort('70000')).toBeNull();
  });
});

describe('transcoding', () => {
  const base: TranscodingState = { settings: { enabled: true, encoder: 'auto', maxStreams: null }, support: { software: true, vaapi: null, nvenc: false, noKeyframes: ['nvenc'], checkedAt: 1 }, inUse: 'software', active: 2 };
  it('status', () => {
    expect(transcodingStatus(base)).toEqual({ key: 'onWith', encoder: 'software', active: 2 });
    expect(transcodingStatus({ ...base, inUse: null }).key).toBe('noEncoder');
    expect(transcodingStatus({ ...base, settings: { ...base.settings, enabled: false } }).key).toBe('off');
  });
  it('encoder notes', () => {
    expect(encoderNote(base.support, 'software')).toBe('works');
    expect(encoderNote(base.support, 'nvenc')).toBe('noKeyframes');
    expect(encoderNote(base.support, 'vaapi')).toBe('notFound');
    expect(encoderNote({ ...base.support!, vaapi: '/dev/dri/renderD128' }, 'vaapi')).toBe('works');
    expect(encoderNote(null, 'software')).toBeNull();
  });
});

describe('services', () => {
  it('sends the key only when typed', () => {
    expect(serviceBody(' http://nas:5055 ', '  ')).toEqual({ url: 'http://nas:5055' });
    expect(serviceBody('http://nas:5055', ' abc ')).toEqual({ url: 'http://nas:5055', apiKey: 'abc' });
  });
  it('needs an address and a key unless saved', () => {
    expect(canSaveService('', 'k', true)).toBe(false);
    expect(canSaveService('http://x', '', false)).toBe(false);
    expect(canSaveService('http://x', '', true)).toBe(true);
    expect(canSaveService('http://x', 'k', false)).toBe(true);
  });
  it('filters titles', () => {
    const items = [{ id: 1, title: 'Lupin', year: 2021, monitored: true, status: null }, { id: 2, title: 'Dune', year: 2021, monitored: true, status: null }];
    expect(filterItems(items, 'lu').map((i) => i.id)).toEqual([1]);
    expect(filterItems(items, ' ')).toHaveLength(2);
  });
});

describe('cloud', () => {
  it('parses home networks', () => {
    expect(parseNetworks('100.64.0.0/10\n 10.8.0.0/24, ')).toEqual(['100.64.0.0/10', '10.8.0.0/24']);
    expect(parseNetworks('')).toEqual([]);
  });
  it('names the missing direct step', () => {
    const a = { configured: true, hostname: 'h', port: 1, dnsReady: true, tlsReady: true, portOpen: true, url: null };
    expect(directStep(a)).toBeNull();
    expect(directStep({ ...a, portOpen: false })).toBe('port');
    expect(directStep({ ...a, tlsReady: false, portOpen: false })).toBe('tls');
    expect(directStep({ ...a, dnsReady: false })).toBe('dns');
    expect(directStep({ ...a, configured: false })).toBe('notConfigured');
  });
  it('relay line', () => {
    const r = { enabled: true, url: null, connected: false, error: null, allowed: true };
    expect(relayLine(r)).toBe('connecting');
    expect(relayLine({ ...r, connected: true })).toBe('connected');
    expect(relayLine({ ...r, error: 'closed' })).toBe('closed');
  });
});

describe('prefetchLine', () => {
  const s = (pending: number, waitingFor: 'window' | null = null, on = true) => ({ subtitlePrefetch: on, subtitlePrefetchStatus: { enabled: on, pending, running: false, waitingFor } });
  it('picks the line', () => {
    expect(prefetchLine(s(0, null, false))).toBeNull();
    expect(prefetchLine(s(0))?.key).toBe('done');
    expect(prefetchLine(s(1))?.key).toBe('one');
    expect(prefetchLine(s(5, 'window'))).toEqual({ key: 'other', count: 5, waitsForWindow: true });
  });
});

describe('thumbnailsLine', () => {
  it('picks the line, and none for a server without preview pictures', () => {
    expect(thumbnailsLine({})).toBeNull();
    expect(thumbnailsLine({ thumbnails: false, thumbnailsStatus: { enabled: false, pending: 3, running: false, waitingFor: 'off' } })).toBeNull();
    expect(thumbnailsLine({ thumbnails: true, thumbnailsStatus: { enabled: true, pending: 0, running: false, waitingFor: null } })?.key).toBe('done');
    expect(thumbnailsLine({ thumbnails: true, thumbnailsStatus: { enabled: true, pending: 4, running: false, waitingFor: 'window' } })).toEqual({ key: 'other', count: 4, waitsForWindow: true });
  });
});

describe('the home address', () => {
  it('accepts only an address on a home network, or empty for automatic', () => {
    expect(homeAddressInput(' 192.168.1.10 ')).toBe('192.168.1.10');
    expect(homeAddressInput('10.0.0.4')).toBe('10.0.0.4');
    expect(homeAddressInput('172.20.1.2')).toBe('172.20.1.2');
    expect(homeAddressInput('')).toBe('');
    for (const a of ['8.8.8.8', '172.32.0.1', '100.64.0.1', '192.168.1', '192.168.1.300', 'nas.local']) expect(homeAddressInput(a)).toBeNull();
  });

  it('says whether it is found, being set up, waiting for its certificate, or in use', () => {
    const base = { account: 'owner@example.com', homeAddress: { address: '192.168.1.10', source: 'network' as const } };
    const access = (home: { dnsReady: boolean; tlsReady: boolean; url: string | null } | null) => ({ configured: true, hostname: 'h', port: 32400, dnsReady: true, tlsReady: true, portOpen: true, url: null, home });
    expect(homeLine({ ...base, homeAddress: null })).toBe('notFound');
    expect(homeLine({ ...base, account: null })).toBeNull();
    expect(homeLine({ ...base, directAccess: access(null) })).toBe('waiting');
    expect(homeLine({ ...base, directAccess: access({ dnsReady: true, tlsReady: false, url: null }) })).toBe('certificate');
    expect(homeLine({ ...base, directAccess: access({ dnsReady: true, tlsReady: true, url: 'https://x-home.media.vidalune.com:32400' }) })).toBe('ready');
  });
});

describe('who handles requests', () => {
  const settings = {
    via: 'seerr' as const,
    autoApprove: false,
    radarr: { qualityProfileId: 4, rootFolder: '/movies', connected: true, ready: true },
    sonarr: { qualityProfileId: null, rootFolder: '', connected: false, ready: false },
    seerr: true,
    catalog: true,
  };
  it('sends only what the server takes', () => {
    expect(requestForm(settings)).toEqual({ via: 'seerr', autoApprove: false, radarr: { qualityProfileId: 4, rootFolder: '/movies' }, sonarr: { qualityProfileId: null, rootFolder: '' } });
  });
  it('chooses Vidalune only with a profile and folder for a connected Radarr or Sonarr', () => {
    const f = requestForm(settings);
    expect(canSaveRequests(f, settings)).toBe(true);
    expect(canSaveRequests({ ...f, via: 'vidalune' }, settings)).toBe(true);
    expect(canSaveRequests({ ...f, via: 'vidalune', radarr: { qualityProfileId: 4, rootFolder: '' } }, settings)).toBe(false);
    // A profile for Sonarr does not count while Sonarr is not connected.
    expect(canSaveRequests({ ...f, via: 'vidalune', radarr: { qualityProfileId: null, rootFolder: '' }, sonarr: { qualityProfileId: 2, rootFolder: '/tv' } }, settings)).toBe(false);
  });
});

describe('the address a browser uses for Sonarr or Radarr', () => {
  it('sends it along (empty: the same address), with the key only when typed', () => {
    expect(arrBody(' http://sonarr:8989 ', '', ' https://sonarr.example.com ')).toEqual({ url: 'http://sonarr:8989', webUrl: 'https://sonarr.example.com' });
    expect(arrBody('http://sonarr:8989', 'key-12345678', '')).toEqual({ url: 'http://sonarr:8989', apiKey: 'key-12345678', webUrl: '' });
  });

  it('opens at the browser address when one is set', () => {
    expect(arrOpensAt({ url: 'http://sonarr:8989', webUrl: 'https://sonarr.example.com' })).toBe('https://sonarr.example.com');
    expect(arrOpensAt({ url: 'http://sonarr:8989', webUrl: '' })).toBe('http://sonarr:8989');
    expect(arrOpensAt({ url: 'http://sonarr:8989' })).toBe('http://sonarr:8989');
    // What the server says wins; null (a container name it cannot turn into an address): no button.
    expect(arrOpensAt({ url: 'http://sonarr:8989', webUrl: '', opensAt: 'http://192.168.1.10:8989' })).toBe('http://192.168.1.10:8989');
    expect(arrOpensAt({ url: 'http://sonarr:8989', webUrl: '', opensAt: null })).toBeNull();
    expect(arrOpensAt({ url: '' })).toBeNull();
  });
});
