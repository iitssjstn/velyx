type TvdbFetch = (url: string, init?: RequestInit) => Promise<Response>;
type Credentials = { apiKey: string; pin?: string };
const base = 'https://api4.thetvdb.com/v4';

export async function tvdbLogin(credentials: Credentials, send: TvdbFetch = fetch): Promise<string> {
  const res = await send(base + '/login', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(6000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apikey: credentials.apiKey, pin: credentials.pin || undefined }),
  });
  if (!res.ok) throw new Error('TVDB login failed');
  const data = (await res.json()) as { data?: { token?: string } };
  const token = data.data?.token;
  if (typeof token !== 'string' || !token) throw new Error('TVDB token missing');
  return token;
}

export async function tvdbSeries(credentials: Credentials, title: string, year: number, send: TvdbFetch = fetch): Promise<number | null> {
  const token = await tvdbLogin(credentials, send);
  const query = new URLSearchParams({ query: title, type: 'series', year: String(year), limit: '50' });
  const res = await send(base + '/search?' + query, {
    headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error('TVDB search failed');
  const result = (await res.json()) as { data?: { name?: string; year?: string; tvdb_id?: string; type?: string }[] };
  if (!Array.isArray(result.data) || result.data.length >= 50) return null;
  const ids = new Set<number>();
  for (const row of result.data) {
    if (row.type !== 'series' || Number(row.year) !== year || row.name?.trim().toLowerCase() !== title.trim().toLowerCase()) continue;
    const id = Number(row.tvdb_id);
    if (Number.isSafeInteger(id) && id > 0) ids.add(id);
  }
  return ids.size === 1 ? [...ids][0]! : null;
}
