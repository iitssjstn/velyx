import { useEffect, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Music2, Search } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useT, type MessageKey } from '../i18n';
import { musicApi, musicGreeting, quickPicks, type MusicAlbumCard, type MusicArtistCard, type MusicOverview, type MusicTrack, type Page } from '../lib/music';
import { Shelf } from '../components/Shelf';
import { EmptyState, ErrorState, ShelfSkeleton, Spinner } from '../components/States';
import { AlbumCard, ArtistCard, GenreCard, QuickPick, RadioCard } from '../components/music/Cards';
import { TrackList } from '../components/music/TrackList';
import { MusicRequests, RequestResults } from '../components/music/MusicRequests';
import { musicRequestsApi } from '../lib/musicRequests';
import { MusicDiscoveries } from '../components/music/MusicDiscoveries';
import { useOptionalAuth } from '../lib/auth';

const TABS = ['overview', 'albums', 'artists', 'genres', 'tracks', 'favorites', 'requests'] as const;
type Tab = (typeof TABS)[number];
const SORTS = ['title', 'artist', 'year', 'added'] as const;
type Sort = (typeof SORTS)[number];
const SORT_LABEL: Record<Sort, MessageKey> = { title: 'music.sortTitle', artist: 'music.sortArtist', year: 'music.sortYear', added: 'music.sortAdded' };
const PAGE = 60;

const grid = 'grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-x-4 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]';

/** Music: an overview with what was played and added last, and every album, artist and track. */
export function MusicPage() {
  const { t } = useT();
  const user = useOptionalAuth()?.user;
  const [params, setParams] = useSearchParams();
  const tab: Tab = (TABS as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'overview';
  const sort: Sort = (SORTS as readonly string[]).includes(params.get('sort') ?? '') ? (params.get('sort') as Sort) : 'title';
  const [typed, setTyped] = useState(params.get('q') ?? '');
  const q = params.get('q') ?? '';
  const overview = useQuery({ queryKey: ['music', 'overview'], queryFn: musicApi.overview });
  // Asking for albums: only with Lidarr set up, and for people who may ask for things.
  const requests = useQuery({ queryKey: ['music', 'requests', 'status'], queryFn: musicRequestsApi.status });
  const canRequest = requests.data?.enabled ?? false;
  const tabs = TABS.filter((name) => name !== 'requests' || canRequest);
  const shown: Tab = tab === 'requests' && !canRequest ? 'overview' : tab;

  // Searching waits for a pause in typing, and searches albums, artists and tracks at once.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (typed.trim() === q) return;
      const next = new URLSearchParams(params);
      if (typed.trim()) next.set('q', typed.trim());
      else next.delete('q');
      setParams(next, { replace: true });
    }, 300);
    return () => clearTimeout(timer);
  }, [typed, q, params, setParams]);

  const choose = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: key !== 'tab' });
  };

  if (overview.isPending) return <div className="pt-8"><ShelfSkeleton /></div>;
  if (overview.isError) return <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />;
  // With no music yet, someone who may ask for albums still can.
  if ((!overview.data.enabled || overview.data.tracks === 0) && !(canRequest && overview.data.enabled)) {
    return <div className="px-4 pt-16 sm:px-8"><EmptyState icon={<Music2 className="size-8" />} title={t('music.empty')}>{t('music.emptyHint')}</EmptyState></div>;
  }
  const data = overview.data;

  return (
    <div className="pt-6 sm:pt-8">
      <div className="flex flex-wrap items-end justify-between gap-4 px-4 sm:px-8">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">{t('music.title')}</h1>
          <p className="mt-1 text-sm text-muted">
            {t('music.albumCount', { count: data.albums })} · {t('music.trackCount', { count: data.tracks })}
          </p>
        </div>
        <label className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
          <input type="search" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder={t(canRequest ? 'music.searchPlaceholderAll' : 'music.searchPlaceholder')} aria-label={t(canRequest ? 'music.searchPlaceholderAll' : 'music.searchPlaceholder')} className="h-10 w-full rounded-lg border border-line bg-surface pr-3 pl-9 text-sm placeholder:text-faint focus:border-accent focus:outline-none" />
        </label>
      </div>

      <div role="tablist" aria-label={t('music.title')} className="no-scrollbar mt-5 flex gap-1 overflow-x-auto border-b border-line px-4 sm:px-8">
        {tabs.map((name) => (
          <button key={name} role="tab" type="button" aria-selected={shown === name} onClick={() => choose('tab', name === 'overview' ? null : name)} className={`-mb-px shrink-0 border-b-2 px-3 py-2.5 text-sm transition-colors ${shown === name ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink'}`}>
            {name === 'requests' ? t('musicConnections.tab') : t(`music.${name}`)}
          </button>
        ))}
      </div>

      <div className="pt-6">
        {shown === 'requests' && canRequest ? (
          <div className="space-y-10">
            <MusicRequests instant={requests.data?.instant ?? false} />
            {user?.role === 'admin' && <MusicDiscoveries />}
          </div>
        ) : q ? (
          <SearchResults q={q} canRequest={canRequest} />
        ) : shown === 'overview' ? (
          <Overview data={data} />
        ) : shown === 'albums' ? (
          <div className="px-4 sm:px-8">
            <label className="mb-4 flex items-center gap-2 text-sm text-muted">
              {t('music.sortBy')}
              <select value={sort} onChange={(event) => choose('sort', event.target.value === 'title' ? null : event.target.value)} className="h-9 rounded-lg border border-line bg-surface px-2 text-ink">
                {SORTS.map((name) => <option key={name} value={name}>{t(SORT_LABEL[name])}</option>)}
              </select>
            </label>
            <Paged queryKey={['music', 'albums', sort]} load={(offset) => musicApi.albums({ sort, limit: PAGE, offset })} render={(items: MusicAlbumCard[]) => <div className={grid}>{items.map((album) => <AlbumCard key={album.id} album={album} wide />)}</div>} />
          </div>
        ) : shown === 'artists' ? (
          <div className="px-4 sm:px-8">
            <Paged queryKey={['music', 'artists']} load={(offset) => musicApi.artists({ limit: PAGE, offset })} render={(items: MusicArtistCard[]) => <div className={grid}>{items.map((artist) => <ArtistCard key={artist.id} artist={artist} wide />)}</div>} />
          </div>
        ) : shown === 'genres' ? (
          <div className="px-4 sm:px-8">
            <Genres />
          </div>
        ) : shown === 'tracks' ? (
          <div className="px-2 sm:px-6">
            <Paged queryKey={['music', 'tracks']} load={(offset) => musicApi.tracks({ limit: PAGE, offset })} render={(items: MusicTrack[]) => <TrackList tracks={items} showAlbum />} />
          </div>
        ) : (
          <Favorites />
        )}
      </div>
    </div>
  );
}

/** A list that loads more when its end comes into view. */
function Paged<T>({ queryKey, load, render }: { queryKey: unknown[]; load: (offset: number) => Promise<Page<T>>; render: (items: T[]) => React.ReactNode }) {
  const { t } = useT();
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => load(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < last.total && last.items.length > 0 ? loaded : undefined;
    },
  });
  const [end, setEnd] = useState<HTMLDivElement | null>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  useEffect(() => {
    if (!end || !hasNextPage || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && !isFetchingNextPage) void fetchNextPage();
    }, { rootMargin: '600px' });
    observer.observe(end);
    return () => observer.disconnect();
  }, [end, hasNextPage, isFetchingNextPage, fetchNextPage]);
  if (query.isPending) return <div className="grid place-items-center py-16"><Spinner /></div>;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const items = query.data.pages.flatMap((page) => page.items);
  if (items.length === 0) return <p className="py-12 text-center text-sm text-muted">{t('music.noResults')}</p>;
  return (
    <>
      {render(items)}
      <div ref={setEnd} className="h-8" />
      {isFetchingNextPage && <div className="grid place-items-center py-4"><Spinner /></div>}
    </>
  );
}

/**
 * One search over the library (albums, artists, tracks) and, with Lidarr, over what is not on the
 * server yet: those albums come below, each with its request button, so finding and asking are one.
 */
function SearchResults({ q, canRequest }: { q: string; canRequest: boolean }) {
  const { t } = useT();
  const albums = useQuery({ queryKey: ['music', 'search', 'albums', q], queryFn: () => musicApi.albums({ q, limit: 20 }) });
  const artists = useQuery({ queryKey: ['music', 'search', 'artists', q], queryFn: () => musicApi.artists({ q, limit: 20 }) });
  const tracks = useQuery({ queryKey: ['music', 'search', 'tracks', q], queryFn: () => musicApi.tracks({ q, limit: 50 }) });
  const elsewhere = canRequest && q.length >= 2 ? (
    <section className="mt-10 px-4 sm:px-8" aria-labelledby="music-not-here">
      <h2 id="music-not-here" className="font-display text-xl font-semibold tracking-tight sm:text-[1.4rem]">{t('musicConnections.notHere')}</h2>
      <p className="mt-1 mb-3 text-xs text-faint">{t('musicConnections.notHereHint')}</p>
      <RequestResults q={q} skipHere />
    </section>
  ) : null;
  // The library answers at once; Lidarr may take a while and shows its own spinner below.
  if (albums.isPending || artists.isPending || tracks.isPending) return <><div className="grid place-items-center py-16"><Spinner /></div>{elsewhere}</>;
  const error = albums.error ?? artists.error ?? tracks.error;
  if (error) return <><ErrorState error={error} onRetry={() => { void albums.refetch(); void artists.refetch(); void tracks.refetch(); }} />{elsewhere}</>;
  const none = !albums.data?.items.length && !artists.data?.items.length && !tracks.data?.items.length;
  if (none) return <><p className="py-12 text-center text-sm text-muted">{t(elsewhere ? 'music.noLibraryResults' : 'music.noResults')}</p>{elsewhere}</>;
  return (
    <>
      {artists.data?.items.length ? <Shelf title={t('music.artists')}>{artists.data.items.map((artist) => <ArtistCard key={artist.id} artist={artist} />)}</Shelf> : null}
      {albums.data?.items.length ? <Shelf title={t('music.albums')}>{albums.data.items.map((album) => <AlbumCard key={album.id} album={album} />)}</Shelf> : null}
      {tracks.data?.items.length ? (
        <section className="mt-10 px-2 sm:px-6">
          <h2 className="mb-3 px-2 font-display text-xl font-semibold tracking-tight sm:text-[1.4rem]">{t('music.tracks')}</h2>
          <TrackList tracks={tracks.data.items} showAlbum />
        </section>
      ) : null}
      {elsewhere}
    </>
  );
}

/** Every genre of the music here, most albums first. */
function Genres() {
  const { t } = useT();
  const genres = useQuery({ queryKey: ['music', 'genres'], queryFn: musicApi.genres });
  if (genres.isPending) return <div className="grid place-items-center py-16"><Spinner /></div>;
  if (genres.isError) return <ErrorState error={genres.error} onRetry={() => void genres.refetch()} />;
  if (!genres.data.items.length) return <p className="py-12 text-center text-sm text-muted">{t('music.noGenres')}</p>;
  return <div className={grid}>{genres.data.items.map((genre) => <GenreCard key={genre.genre} genre={genre} />)}</div>;
}

function Favorites() {
  const { t } = useT();
  const albums = useQuery({ queryKey: ['music', 'favorites', 'albums'], queryFn: () => musicApi.albums({ favorites: true, limit: 100 }) });
  const artists = useQuery({ queryKey: ['music', 'favorites', 'artists'], queryFn: () => musicApi.artists({ favorites: true, limit: 100 }) });
  const tracks = useQuery({ queryKey: ['music', 'favorites', 'tracks'], queryFn: () => musicApi.tracks({ favorites: true, limit: 200 }) });
  if (albums.isPending || artists.isPending || tracks.isPending) return <div className="grid place-items-center py-16"><Spinner /></div>;
  const error = albums.error ?? artists.error ?? tracks.error;
  if (error) return <ErrorState error={error} />;
  if (!albums.data?.items.length && !artists.data?.items.length && !tracks.data?.items.length) return <p className="px-4 py-12 text-center text-sm text-muted">{t('music.noFavorites')}</p>;
  return (
    <>
      {artists.data?.items.length ? <Shelf title={t('music.artists')}>{artists.data.items.map((artist) => <ArtistCard key={artist.id} artist={artist} />)}</Shelf> : null}
      {albums.data?.items.length ? <Shelf title={t('music.albums')}>{albums.data.items.map((album) => <AlbumCard key={album.id} album={album} />)}</Shelf> : null}
      {tracks.data?.items.length ? (
        <section className="mt-10 px-2 sm:px-6">
          <h2 className="mb-3 px-2 font-display text-xl font-semibold tracking-tight sm:text-[1.4rem]">{t('music.tracks')}</h2>
          <TrackList tracks={tracks.data.items} showAlbum />
        </section>
      ) : null}
    </>
  );
}

/** The start of Music: a greeting with quick picks, radios to start from, then what was played and added last. */
function Overview({ data }: { data: MusicOverview }) {
  const { t } = useT();
  const picks = quickPicks(data.recentlyPlayed, data.recentlyAdded);
  const radios = data.radioArtists ?? [];
  const genres = data.radioGenres ?? [];
  const progress = data.radio;
  return (
    <>
      {picks.length > 0 && (
        <section className="relative mb-10 px-4 sm:px-8">
          <div className="pointer-events-none absolute inset-x-0 -top-6 h-48 bg-gradient-to-b from-accent/15 to-transparent" aria-hidden />
          <h2 className="relative font-display text-2xl font-semibold tracking-tight sm:text-3xl">{t(musicGreeting(new Date().getHours()))}</h2>
          <div className="relative mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 xl:grid-cols-4">
            {picks.map((album) => <QuickPick key={album.id} album={album} />)}
          </div>
        </section>
      )}
      {(genres.length > 0 || radios.length > 0) && (
        <Shelf title={t('music.radioForYou')}>
          {genres.map((genre) => <RadioCard key={`g-${genre.genre}`} genre={genre} />)}
          {radios.map((artist) => <RadioCard key={artist.id} artist={artist} />)}
        </Shelf>
      )}
      {progress && !progress.ready && (
        <section className="mb-10 px-4 sm:px-8">
          <h2 className="font-display text-xl font-semibold">{t('music.radioForYou')}</h2>
          <p className="mt-1 text-sm text-muted" data-testid="radio-progress">{t('music.radioNotYet', { plays: progress.plays, artists: progress.artists, needPlays: progress.needPlays, needArtists: progress.needArtists })}</p>
        </section>
      )}
      {data.recentlyPlayed.length > 0 && <Shelf title={t('music.recentlyPlayed')}>{data.recentlyPlayed.map((album) => <AlbumCard key={album.id} album={album} />)}</Shelf>}
      {data.recentlyAdded.length > 0 && <Shelf title={t('music.recentlyAdded')} moreHref="/music?tab=albums&sort=added">{data.recentlyAdded.map((album) => <AlbumCard key={album.id} album={album} />)}</Shelf>}
    </>
  );
}
