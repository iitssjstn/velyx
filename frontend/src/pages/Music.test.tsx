import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MusicPlayerProvider } from '../lib/music-player';
import { RequestDialog } from '../components/RequestDialog';
import { toast } from '../components/Toast';
import { MusicBar } from '../components/music/MusicBar';
import { MusicPage } from './Music';
import { MusicAlbumPage } from './MusicAlbum';
import { MusicArtistPage } from './MusicArtist';
import { MusicGenrePage } from './MusicGenre';

afterEach(() => vi.unstubAllGlobals());

/** Enough of an <audio> element for the player: it records what it was given and plays at once. */
class FakeAudio extends EventTarget {
  src = '';
  currentTime = 0;
  duration = NaN;
  volume = 1;
  muted = false;
  error: { code: number } | null = null;
  paused = true;
  play = vi.fn(async () => {
    this.paused = false;
    this.dispatchEvent(new Event('play'));
    this.dispatchEvent(new Event('playing'));
  });
  pause = vi.fn(() => {
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  });
  load = vi.fn();
  getAttribute(name: string) {
    return name === 'src' && this.src ? this.src : null;
  }
  removeAttribute(name: string) {
    if (name === 'src') this.src = '';
  }
  at(seconds: number) {
    this.currentTime = seconds;
    this.dispatchEvent(new Event('timeupdate'));
  }
}

const track = (id: number, title: string, extra: Record<string, unknown> = {}) => ({
  id, title, artist: 'Nina Low', artistId: 3, albumId: 1, album: 'Night Lines', disc: 1, number: id, durationSec: 180,
  codec: 'flac', bitDepth: 24, sampleRate: 96000, lossless: true, cover: '/api/music/albums/1/cover', playable: true, favorite: false, ...extra,
});
const albumCard = { id: 1, title: 'Night Lines', artist: 'Nina Low', artistId: 3, year: 2021, compilation: false, tracks: 3, cover: '/api/music/albums/1/cover', favorite: false, addedAt: 1 };
const album = { ...albumCard, genre: 'Jazz', durationSec: 540, discs: 1, tracks: [track(1, 'First Light'), track(2, 'Blue Hour'), track(3, 'Broken', { playable: false })] };

function setup(path: string, { overview = { enabled: true, albums: 1, artists: 1, tracks: 3, recentlyAdded: [albumCard], recentlyPlayed: [], radioArtists: [] as unknown[] } as Record<string, unknown> } = {}) {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body as string | undefined });
    const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s });
    if (url === '/api/seerr') return json({ enabled: true });
    if (url === '/api/seerr/requests') return json({ state: 'failed', title: 'A Show' });
    if (url === '/api/music') return json(overview);
    if (url === '/api/music/albums/1') return json(album);
    if (url === '/api/music/artists/3') return json({ id: 3, name: 'Nina Low', cover: null, favorite: false, albums: [albumCard], appearsOn: [], topTracks: [track(2, 'Blue Hour')] });
    const playback = url.match(/^\/api\/music\/tracks\/(\d+)\/playback$/);
    if (playback) return json({ direct: true, streamUrl: `/api/music/tracks/${playback[1]}/stream`, durationSec: 180, directPlayback: null });
    if (url === '/api/music/plays') return json({ ok: true });
    if (url === '/api/music/radio') return json({ tracks: [track(2, 'Blue Hour'), track(1, 'First Light')] });
    if (url.startsWith('/api/music/favorites/')) return json({ favorite: init.method === 'PUT' });
    if (url === '/api/music/genres') return json({ items: [{ genre: 'jazz', name: 'Jazz', albums: 1, tracks: 3, cover: '/api/music/albums/1/cover' }] });
    if (url === '/api/music/genres/jazz') return json({ genre: 'jazz', name: 'Jazz', albums: 1, tracks: 3, cover: '/api/music/albums/1/cover' });
    if (url.startsWith('/api/music/albums?')) return json({ items: [albumCard], total: 1 });
    if (url.startsWith('/api/music/artists?')) return json({ items: [], total: 0 });
    if (url.startsWith('/api/music/tracks?')) return json({ items: [track(2, 'Blue Hour')], total: 1 });
    return json({}, 404);
  }));
  const audio = new FakeAudio();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <MusicPlayerProvider audio={audio as unknown as HTMLAudioElement}>
          <Routes>
            <Route path="/music" element={<MusicPage />} />
            <Route path="/music/albums/:id" element={<MusicAlbumPage />} />
            <Route path="/music/artists/:id" element={<MusicArtistPage />} />
            <Route path="/music/genres/:genre" element={<MusicGenrePage />} />
            <Route path="/request/tv/1" element={<RequestDialog open onClose={() => undefined} details={{
              mediaType: 'tv', tmdbId: 1, title: 'A Show', year: 2026, overview: '', posterPath: null,
              state: null, inLibrary: false, local: null, genres: [], runtime: null, backdropPath: null,
              tagline: null, rating: null, releaseDate: null, cast: [],
              seasons: [1, 2].map((seasonNumber) => ({ seasonNumber, episodeCount: 1, name: null, state: null })),
            }} />} />
            <Route path="/" element={<p>Home page</p>} />
          </Routes>
          <Link to="/request/tv/1">Request show</Link>
          <Link to="/">Go home</Link>
          <Link to="/music">Go to music</Link>
          <MusicBar />
        </MusicPlayerProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { audio, calls };
}

describe('music', () => {
  it('an album plays from its first track, goes on to the next, and counts a play after 30 seconds', async () => {
    const user = userEvent.setup();
    const { audio, calls } = setup('/music/albums/1');
    expect(await screen.findByRole('heading', { name: 'Night Lines' })).toBeTruthy();
    expect(screen.getByText(/Album · 2021 · 3 tracks · 9:00/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Jazz' }).getAttribute('href')).toBe('/music/genres/jazz');
    expect(screen.getAllByText('FLAC 24-bit / 96 kHz')[0]).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Music player' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(audio.src).toMatch(/\/api\/music\/tracks\/1\/stream$/));
    expect(audio.play).toHaveBeenCalled();
    const bar = await screen.findByRole('region', { name: 'Music player' });
    expect(within(bar).getByText('First Light')).toBeTruthy();
    expect(document.documentElement.classList.contains('has-music-bar')).toBe(true);

    // Not counted before 30 seconds, once after.
    act(() => audio.at(10));
    act(() => audio.at(31));
    act(() => audio.at(40));
    await waitFor(() => expect(calls.filter((c) => c.url === '/api/music/plays')).toHaveLength(1));
    expect(JSON.parse(calls.find((c) => c.url === '/api/music/plays')!.body!)).toEqual({ trackId: 1 });

    // The track plays out: the next one starts; the unreadable one is not in the queue.
    act(() => audio.dispatchEvent(new Event('ended')));
    await waitFor(() => expect(audio.src).toMatch(/\/tracks\/2\/stream$/));
    expect(within(bar).getByText('Blue Hour')).toBeTruthy();
    act(() => audio.dispatchEvent(new Event('ended')));
    await waitFor(() => expect(audio.pause).toHaveBeenCalled());
    expect(audio.src).toMatch(/\/tracks\/2\/stream$/);
  });

  it('a track in the list plays the album from there, the queue shows what comes next, and stop closes the bar', async () => {
    const user = userEvent.setup();
    const { audio } = setup('/music/albums/1');
    await user.click(await screen.findByRole('button', { name: 'Play First Light' }));
    await waitFor(() => expect(audio.src).toMatch(/\/tracks\/1\/stream$/));
    const bar = await screen.findByRole('region', { name: 'Music player' });

    await user.click(within(bar).getByRole('button', { name: 'Queue' }));
    const queue = screen.getByRole('region', { name: 'Queue' });
    expect(within(queue).getByText('Blue Hour')).toBeTruthy();
    expect(within(queue).queryByText('Broken')).toBeNull();
    await user.click(within(queue).getByRole('button', { name: 'Play Blue Hour' }));
    await waitFor(() => expect(audio.src).toMatch(/\/tracks\/2\/stream$/));

    // Shuffle does not restart the track that is playing.
    const loads = audio.play.mock.calls.length;
    await user.click(within(bar).getByRole('button', { name: 'Shuffle: off' }));
    expect(within(bar).getByRole('button', { name: 'Shuffle: on' })).toBeTruthy();
    expect(audio.play.mock.calls.length).toBe(loads);
    expect(audio.src).toMatch(/\/tracks\/2\/stream$/);

    await user.click(within(bar).getByRole('button', { name: 'Repeat: off' }));
    expect(within(bar).getByRole('button', { name: 'Repeat: all' })).toBeTruthy();

    await user.click(within(bar).getByRole('button', { name: 'Stop and close' }));
    expect(screen.queryByRole('region', { name: 'Music player' })).toBeNull();
    expect(document.documentElement.classList.contains('has-music-bar')).toBe(false);
  });

  it('keeps the same playing source and position when Sonarr rejects a request', async () => {
    const user = userEvent.setup();
    const { audio } = setup('/music/albums/1');
    await user.click(await screen.findByRole('button', { name: 'Play First Light' }));
    await waitFor(() => expect(audio.paused).toBe(false));
    act(() => audio.at(18));
    const src = audio.src;
    const failure = vi.spyOn(toast, 'error').mockImplementation(() => undefined);
    try {
      await user.click(screen.getByRole('link', { name: 'Request show' }));
      const dialog = within(await screen.findByRole('dialog'));
      await user.click(dialog.getByLabelText(/Season 1 ·/));
      await user.click(dialog.getByRole('button', { name: 'Request 1 season(s)' }));
      await waitFor(() => expect(failure).toHaveBeenCalledWith(expect.stringContaining('A Show')));
      expect(document.documentElement.classList.contains('has-music-bar')).toBe(true);
      expect(audio.src).toBe(src);
      expect(audio.currentTime).toBe(18);
      expect(audio.paused).toBe(false);
      expect(audio.play).toHaveBeenCalledTimes(1);
    } finally {
      failure.mockRestore();
    }
  });

  it('refreshes a broken music stream once, keeping the track position', async () => {
    const { audio, calls } = setup('/music/albums/1');
    await userEvent.click(await screen.findByRole('button', { name: 'Play First Light' }));
    await waitFor(() => expect(audio.paused).toBe(false));
    act(() => audio.at(22));
    audio.error = { code: 2 };
    act(() => { audio.dispatchEvent(new Event('error')); });
    await waitFor(() => expect(audio.play).toHaveBeenCalledTimes(2));
    expect(audio.currentTime).toBe(22);
    act(() => { audio.dispatchEvent(new Event('error')); });
    expect(calls.filter((c) => c.url === '/api/music/tracks/1/playback')).toHaveLength(2);
  });

  it('hides the bar on the home page while the music plays on', async () => {
    const user = userEvent.setup();
    const { audio } = setup('/music/albums/1');
    await user.click(await screen.findByRole('button', { name: 'Play First Light' }));
    await waitFor(() => expect(audio.src).toMatch(/\/tracks\/1\/stream$/));
    expect(await screen.findByRole('region', { name: 'Music player' })).toBeTruthy();
    const pauses = audio.pause.mock.calls.length;

    await user.click(screen.getByRole('link', { name: 'Go home' }));
    expect(await screen.findByText('Home page')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Music player' })).toBeNull();
    expect(document.documentElement.classList.contains('has-music-bar')).toBe(false);
    expect(audio.pause.mock.calls.length).toBe(pauses);
    expect(audio.src).toMatch(/\/tracks\/1\/stream$/);

    await user.click(screen.getByRole('link', { name: 'Go to music' }));
    expect(await screen.findByRole('region', { name: 'Music player' })).toBeTruthy();
    expect(document.documentElement.classList.contains('has-music-bar')).toBe(true);
  });

  it('a heart marks an album as favorite at once', async () => {
    const user = userEvent.setup();
    const { calls } = setup('/music/albums/1');
    await screen.findByRole('heading', { name: 'Night Lines' });
    const hearts = screen.getAllByRole('button', { name: 'Favorite' });
    await user.click(hearts[0]!);
    expect(hearts[0].getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect(calls.some((c) => c.url === '/api/music/favorites/album/1' && c.method === 'PUT')).toBe(true));
  });

  it('the music page shows what came in last, and searches albums, artists and tracks', async () => {
    const user = userEvent.setup();
    const { calls } = setup('/music');
    expect(await screen.findByRole('heading', { name: 'Music' })).toBeTruthy();
    expect(screen.getByText('Recently added')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /Night Lines/ }).every((link) => link.getAttribute('href') === '/music/albums/1')).toBe(true);

    await user.type(screen.getByRole('searchbox', { name: 'Search music' }), 'blue');
    expect(await screen.findByText('Blue Hour')).toBeTruthy();
    expect(calls.some((c) => c.url === '/api/music/tracks?q=blue&limit=50')).toBe(true);
  });

  it('the overview greets, offers quick picks and starts a radio from an artist', async () => {
    const user = userEvent.setup();
    const artist = { id: 3, name: 'Nina Low', cover: null, albums: 1, favorite: false };
    const { calls, audio } = setup('/music', { overview: { enabled: true, albums: 1, artists: 1, tracks: 3, recentlyAdded: [albumCard], recentlyPlayed: [], radioArtists: [artist] } });
    expect(await screen.findByRole('heading', { name: /Good (morning|afternoon|evening)|Still up\?/ })).toBeTruthy();
    expect(screen.getByText('Radio for you')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Radio based on Nina Low' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/music/radio' && c.method === 'POST' && JSON.parse(c.body ?? '{}').kind === 'artist' && JSON.parse(c.body ?? '{}').id === 3)).toBe(true));
    await waitFor(() => expect(audio.src).toContain('/api/music/tracks/2/stream'));
  });

  it('says how much listening is still needed before radios appear', async () => {
    setup('/music', { overview: { enabled: true, albums: 1, artists: 1, tracks: 3, recentlyAdded: [albumCard], recentlyPlayed: [], radioArtists: [], radioGenres: [], radio: { ready: false, plays: 12, artists: 3, needPlays: 50, needArtists: 8 } } });
    expect(await screen.findByTestId('radio-progress')).toBeTruthy();
    expect(screen.getByTestId('radio-progress').textContent).toContain('So far: 12 tracks, 3 artists');
    expect(screen.queryByRole('button', { name: /Radio based on/ })).toBeNull();
  });

  it('lists the genres in their own tab and opens one with its albums and radio', async () => {
    const user = userEvent.setup();
    const { calls } = setup('/music?tab=genres');
    const card = await screen.findByRole('link', { name: /Jazz/ });
    expect(card.textContent).toMatch(/1 album · 3 tracks/);
    await user.click(card);
    expect(await screen.findByRole('heading', { name: 'Jazz' })).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.url.startsWith('/api/music/albums?') && c.url.includes('genre=jazz'))).toBe(true));
    expect(await screen.findByText('Night Lines')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Jazz radio' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/music/radio' && JSON.parse(c.body ?? '{}').genre === 'jazz')).toBe(true));
  });

  it('starts a genre radio from the overview', async () => {
    const user = userEvent.setup();
    const { calls } = setup('/music', { overview: { enabled: true, albums: 1, artists: 1, tracks: 3, recentlyAdded: [albumCard], recentlyPlayed: [], radioArtists: [], radioGenres: [{ genre: 'synthwave', name: 'Synthwave', tracks: 16, cover: null }], radio: { ready: true, plays: 60, artists: 9, needPlays: 50, needArtists: 8 } } });
    await user.click(await screen.findByRole('button', { name: /Synthwave radio/ }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/music/radio' && JSON.parse(c.body ?? '{}').kind === 'genre' && JSON.parse(c.body ?? '{}').genre === 'synthwave')).toBe(true));
    expect(screen.queryByTestId('radio-progress')).toBeNull();
  });

  it('the cover in the bar opens the full player, which shows what comes next and closes again', async () => {
    const user = userEvent.setup();
    setup('/music/albums/1');
    await screen.findByRole('heading', { name: 'Night Lines' });
    await user.click(screen.getByRole('button', { name: 'Play' }));
    await user.click(await screen.findByRole('button', { name: 'Open the player' }));
    const dialog = await screen.findByRole('dialog', { name: 'Now playing' });
    expect(within(dialog).getByText('Up next')).toBeTruthy();
    expect(within(dialog).getByText('Blue Hour')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Close the player' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Now playing' })).toBeNull());
  });

  it('without music it says how to add it', async () => {
    setup('/music', { overview: { enabled: false, albums: 0, artists: 0, tracks: 0, recentlyAdded: [], recentlyPlayed: [], radioArtists: [] } });
    expect(await screen.findByText('No music yet')).toBeTruthy();
    expect(screen.getByText(/Admin → Libraries/)).toBeTruthy();
  });

  it('an artist page shows the most played tracks and the albums', async () => {
    setup('/music/artists/3');
    expect(await screen.findByRole('heading', { name: 'Nina Low' })).toBeTruthy();
    expect(screen.getByText('Most played')).toBeTruthy();
    expect(screen.getByText('Blue Hour')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /Night Lines/ }).every((link) => link.getAttribute('href') === '/music/albums/1')).toBe(true);
  });
});
