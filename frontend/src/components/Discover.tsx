import { useCallback, useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Check } from 'lucide-react';
import { api } from '../lib/api';
import { useCatalogPrefetch } from '../lib/prefetch';
import { DOWNLOAD_POLL_MS, downloadPercent, downloadTimeLeft, type Download } from '../lib/download';
import { imageUrl } from '../lib/format';
import { seriesContinue } from '../lib/series';
import type { ShowDetail } from '../lib/types';
import type { requests } from '../i18n/en/requests';
import { Shelf } from './Shelf';
import { toast } from './Toast';
import { useT, type MessageKey } from '../i18n';

export type RequestState = 'requested' | 'approved' | 'processing' | 'partiallyAvailable' | 'available' | 'declined' | 'failed' | 'removed';

export interface SeerrResult {
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  year: number | null;
  rating?: number | null;
  overview: string;
  posterPath: string | null;
  state: RequestState | null;
  inLibrary: boolean;
  /** Where it is on this server (only libraries you may see). */
  local: { type: 'movie' | 'show'; id: number } | null;
}

export function seerrDetailsHref(item: SeerrResult): string {
  if (item.local) return item.local.type === 'movie' ? `/movies/${item.local.id}` : `/shows/${item.local.id}`;
  return `/request/${item.mediaType}/${item.tmdbId}`;
}

/** Whether requests are on for this person, who takes each kind, and whether theirs go out without approval. */
export interface RequestStatus {
  enabled: boolean;
  /** Absent from an older server. */
  via?: { movie: 'seerr' | 'vidalune' | null; tv: 'seerr' | 'vidalune' | null };
  instant?: boolean;
}

export const useRequestStatus = () =>
  useQuery({ queryKey: ['seerr', 'status'], queryFn: () => api.get<RequestStatus>('/api/seerr'), staleTime: 5 * 60_000 });

/**
 * Titles from Seerr for a search, when Seerr is set up: only what is not here (the library has
 * results of its own). Nothing is asked of Seerr without it.
 */
export function useCatalogSearch(query: string) {
  const status = useQuery({ queryKey: ['seerr', 'status'], queryFn: () => api.get<{ enabled: boolean }>('/api/seerr'), staleTime: 5 * 60_000 });
  const q = useQuery({
    queryKey: ['seerr', 'search', query],
    queryFn: () => api.get<{ results: SeerrResult[] }>(`/api/seerr/search?q=${encodeURIComponent(query)}`),
    enabled: query.length > 0 && !!status.data?.enabled,
    staleTime: 60_000,
    retry: false,
  });
  const results = query ? (q.data?.results ?? []).filter((r) => !r.inLibrary) : [];
  return { enabled: !!status.data?.enabled, results, isFetching: q.isFetching, error: query ? q.error : null };
}

export interface MyRequest {
  id: number;
  mediaType: 'movie' | 'tv';
  tmdbId: number;
  title: string;
  posterPath: string | null;
  state: RequestState;
  /** How far fetching it is (null: nothing is being fetched). */
  download?: Download | null;
  createdAt: number;
  /** Why an administrator declined it (when they said). */
  declineReason?: string | null;
}

const TONE: Record<RequestState, string> = {
  requested: 'bg-raised text-muted',
  approved: 'bg-accent/15 text-accent',
  processing: 'bg-accent/15 text-accent',
  partiallyAvailable: 'bg-ok/15 text-ok',
  available: 'bg-ok/15 text-ok',
  declined: 'bg-danger/15 text-danger',
  failed: 'bg-danger/15 text-danger',
  removed: 'bg-raised text-faint',
};

export function StateBadge({ state }: { state: RequestState }) {
  const { t } = useT();
  return <span className={`rounded-full px-2.5 py-0.5 text-xs whitespace-nowrap ${TONE[state]}`}>{t(`requests.states.${state}`)}</span>;
}

/** How far fetching a request is: a bar, the percentage or what it waits for, and the time left. */
export function DownloadBar({ download: d, title }: { download: Download; title: string }) {
  const { t } = useT();
  const pct = downloadPercent(d);
  const left = downloadTimeLeft(d, Date.now());
  const seasons = d.seasons ?? [];
  const parts = [
    seasons.length > 0 ? t(seasons.length === 1 ? 'requests.download.season' : 'requests.download.seasons', { list: seasons.join(', ') }) : null,
    d.status === 'downloading' ? t('requests.download.downloading', { pct }) : d.status === 'warning' ? t('requests.download.warning', { pct }) : t(`requests.download.${d.status}`),
    left === null ? null : left === '' ? t('requests.download.almost') : t('requests.download.left', { time: left }),
    d.items > 1 ? t('requests.download.files', { n: d.items }) : null,
  ].filter(Boolean);
  return (
    <div className="mt-1.5 max-w-sm space-y-1">
      <div
        role="progressbar"
        aria-label={t('requests.download.label', { title })}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="h-1.5 overflow-hidden rounded-full bg-raised"
      >
        <div className={`h-full rounded-full transition-[width] duration-700 ${d.status === 'warning' ? 'bg-danger' : d.status === 'downloading' ? 'bg-accent' : 'bg-muted'}`} style={{ width: `${pct}%` }} />
      </div>
      <p className={`text-xs ${d.status === 'warning' ? 'text-danger' : 'text-muted'}`}>{parts.join(' · ')}</p>
    </div>
  );
}

/** While nothing is fetched for a title, how often its page asks again. */
const IDLE_POLL_MS = 60_000;

/**
 * How far fetching a title in the library is, on its page: a new season of a show that is here, or
 * a movie fetched again. Nothing while nothing is fetched, without Seerr or without access to it.
 */
export function TitleDownload({ type, tmdbId, title }: { type: 'movie' | 'tv'; tmdbId: number | null; title: string }) {
  const status = useQuery({ queryKey: ['seerr', 'status'], queryFn: () => api.get<{ enabled: boolean }>('/api/seerr'), staleTime: 5 * 60_000 });
  const q = useQuery({
    queryKey: ['seerr', 'download', type, tmdbId],
    queryFn: () => api.get<{ download: Download | null }>(`/api/seerr/${type}/${tmdbId}/download`),
    enabled: !!status.data?.enabled && tmdbId !== null,
    // Every few seconds while something is fetched; now and then otherwise, so a season that starts
    // while the page is open shows up.
    refetchInterval: (query) => (query.state.data?.download ? DOWNLOAD_POLL_MS : IDLE_POLL_MS),
  });
  const d = q.data?.download;
  return d ? <DownloadBar download={d} title={title} /> : null;
}

export function Poster({ path, title }: { path: string | null; title: string }) {
  return path ? (
    <img src={imageUrl(path, 'w342') ?? undefined} alt={title} loading="lazy" className="aspect-[2/3] w-full rounded-lg bg-raised object-cover" />
  ) : (
    <div className="grid aspect-[2/3] w-full place-items-center rounded-lg bg-raised px-2 text-center text-xs text-faint">{title}</div>
  );
}

/**
 * Opens what is already here: a movie starts playing (with the usual "resume?" question), a show
 * goes on with its next episode (or its page when it has nothing to play).
 */
export function useOpenLocal() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const open = useCallback(
    async (local: NonNullable<SeerrResult['local']>) => {
      if (local.type === 'movie') return navigate(`/play/movie/${local.id}`);
      setBusy(true);
      try {
        const show = await api.get<ShowDetail>(`/api/shows/${local.id}`);
        navigate(seriesContinue(show)?.href ?? `/shows/${local.id}`);
      } catch (err) {
        toast.error(err);
      } finally {
        setBusy(false);
      }
    },
    [navigate],
  );
  return { open, busy };
}

/** A poster from Seerr: a check when it is here, the request's state when it is on its way. */
export function DiscoverCard({ item, onSelect, className = '' }: { item: SeerrResult; onSelect: (item: SeerrResult) => void; className?: string }) {
  const { t } = useT();
  const ahead = useCatalogPrefetch(item);
  return (
    <button type="button" onClick={() => onSelect(item)} {...ahead} className={`group block space-y-2 text-left focus-visible:outline-none ${className}`}>
      <div className="relative overflow-hidden rounded-lg ring-1 ring-white/5 transition duration-300 group-hover:-translate-y-1 group-hover:shadow-lift group-hover:ring-accent/60 group-focus-visible:shadow-lift group-focus-visible:ring-2 group-focus-visible:ring-accent">
        <Poster path={item.posterPath} title={item.title} />
        {item.inLibrary ? (
          <span className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-ok text-bg shadow" title={t('requests.inLibrary')}>
            <Check className="size-4" strokeWidth={3} />
          </span>
        ) : item.state ? (
          <span className="absolute inset-x-2 bottom-2 flex justify-center">
            {/* A dark base, so the label reads on any poster (as in the app and on the TV). */}
            <span className="rounded-full bg-bg/90">
              <StateBadge state={item.state} />
            </span>
          </span>
        ) : null}
      </div>
      <p className="truncate text-sm font-medium text-ink/90 group-hover:text-ink">{item.title}</p>
      <p className="text-xs text-faint">
        {item.mediaType === 'movie' ? t('requests.movie') : t('requests.tv')}
        {item.year ? ` · ${item.year}` : ''}
      </p>
    </button>
  );
}

export type DiscoverRow = 'trending' | 'movies' | 'tv' | 'upcomingMovies' | 'upcomingTv';
type Row = { row: DiscoverRow; genre?: number; title: MessageKey; genreName?: MessageKey };

/** Rows that have no page of their own elsewhere: shown in full on /discover/:row. */
export const ROW_PAGES = ['trending', 'upcomingMovies', 'upcomingTv'] as const;

/** Where a catalog row's title leads: its genre, Movies or TV Shows from Seerr, or the row in full. */
export function rowHref(spec: Row): string {
  const kind = spec.row === 'tv' ? 'shows' : 'movies';
  if (spec.genre) return `/genres?scope=seerr&kind=${kind}&genre=${spec.genre}`;
  if (spec.row === 'movies' || spec.row === 'tv') return `/${kind}?source=seerr`;
  return `/discover/${spec.row}`;
}

type GenreName = keyof typeof requests.discover.genres;
const movieGenre = (genre: number, name: GenreName): Row => ({ row: 'movies', genre, title: 'requests.discover.movieGenre', genreName: `requests.discover.genres.${name}` as MessageKey });
const showGenre = (genre: number, name: GenreName): Row => ({ row: 'tv', genre, title: 'requests.discover.showGenre', genreName: `requests.discover.genres.${name}` as MessageKey });

/** Every TMDB genre of the catalog (for the genre page, the genre menu and the filters); talk shows and news left out. */
export const CATALOG_GENRES: Row[] = [
  movieGenre(28, 'action'), movieGenre(12, 'adventure'), movieGenre(16, 'animation'), movieGenre(35, 'comedy'),
  movieGenre(80, 'crime'), movieGenre(99, 'documentary'), movieGenre(18, 'drama'), movieGenre(10751, 'family'),
  movieGenre(14, 'fantasyFilm'), movieGenre(36, 'history'), movieGenre(27, 'horror'), movieGenre(10402, 'music'),
  movieGenre(9648, 'mystery'), movieGenre(10749, 'romance'), movieGenre(878, 'scifi'), movieGenre(10770, 'tvMovie'),
  movieGenre(53, 'thriller'), movieGenre(10752, 'war'), movieGenre(37, 'western'),
  showGenre(10759, 'actionAdventure'), showGenre(16, 'animation'), showGenre(35, 'comedy'), showGenre(80, 'crime'),
  showGenre(99, 'documentary'), showGenre(18, 'drama'), showGenre(10751, 'family'), showGenre(10762, 'kids'),
  showGenre(9648, 'mystery'), showGenre(10764, 'reality'), showGenre(10765, 'fantasy'), showGenre(10766, 'soap'),
  showGenre(10768, 'warPolitics'), showGenre(37, 'western'),
];

/** The catalog rows under the library on the home screen (TMDB genre ids). */
export const DISCOVER_ROWS: Row[] = [
  { row: 'trending', title: 'requests.discover.trending' },
  { row: 'movies', title: 'requests.discover.popularMovies' },
  { row: 'tv', title: 'requests.discover.popularShows' },
  movieGenre(28, 'action'),
  movieGenre(35, 'comedy'),
  showGenre(80, 'crime'),
  movieGenre(12, 'adventure'),
  movieGenre(18, 'drama'),
  movieGenre(878, 'scifi'),
  showGenre(18, 'drama'),
  movieGenre(80, 'crime'),
  movieGenre(16, 'animation'),
  showGenre(16, 'animation'),
  movieGenre(10751, 'family'),
  showGenre(35, 'comedy'),
  movieGenre(10749, 'romance'),
  movieGenre(53, 'thriller'),
  showGenre(99, 'documentary'),
  movieGenre(27, 'horror'),
  showGenre(10765, 'fantasy'),
  { row: 'upcomingMovies', title: 'requests.discover.upcomingMovies' },
  { row: 'upcomingTv', title: 'requests.discover.upcomingShows' },
];

/** Becomes true once the element comes near the screen (and stays true). */
function useNear<T extends Element>(margin = '400px') {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [near, margin]);
  return [ref, near] as const;
}

/** A catalog row: loaded when it comes near, and loading its next page when scrolled to the end. */
function DiscoverShelf({ spec, onSelect }: { spec: Row; onSelect: (item: SeerrResult) => void }) {
  const { t } = useT();
  const [ref, near] = useNear<HTMLDivElement>();
  const q = useInfiniteQuery({
    queryKey: ['seerr', 'discover', spec.row, spec.genre ?? null],
    queryFn: ({ pageParam }) => api.get<{ page: number; totalPages: number; results: SeerrResult[] }>(`/api/seerr/discover?row=${spec.row}${spec.genre ? `&genre=${spec.genre}` : ''}&page=${pageParam}`),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    enabled: near,
    staleTime: 10 * 60_000,
  });
  const [endRef, atEnd] = useNearEnd();
  useEffect(() => {
    if (atEnd && q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage();
  }, [atEnd, q]);
  // The same title can come back on a later page.
  const seen = new Set<string>();
  const items = (q.data?.pages ?? []).flatMap((p) => p.results).filter((r) => {
    const k = `${r.mediaType}-${r.tmdbId}`;
    return seen.has(k) ? false : (seen.add(k), true);
  });
  const title = spec.genreName ? t(spec.title, { genre: t(spec.genreName) }) : t(spec.title);
  // Nothing (or Seerr away): the row is left out rather than shown empty.
  if (near && !q.isLoading && items.length === 0) return null;
  return (
    <div ref={ref} className="mt-10">
      <Shelf title={title} moreHref={rowHref(spec)}>
        {items.length === 0
          ? Array.from({ length: 6 }, (_, i) => <div key={i} className="aspect-[2/3] w-36 shrink-0 animate-pulse rounded-lg bg-raised sm:w-40" />)
          : items.map((r) => <DiscoverCard key={`${r.mediaType}-${r.tmdbId}`} item={r} onSelect={onSelect} className="w-36 shrink-0 snap-start sm:w-40" />)}
        {q.hasNextPage && <div ref={endRef} className="w-8 shrink-0" aria-label={t('requests.discover.loadMore')} />}
      </Shelf>
    </div>
  );
}

/** Like useNear, but for the end of a horizontal row: true while it is in view. */
function useNearEnd() {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => setInView(entries.some((e) => e.isIntersecting)), { rootMargin: '0px 600px 0px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [el]);
  return [setEl, inView] as const;
}

/**
 * Everything else there is to watch, from Seerr: rows of movies and shows under the library.
 * What is here plays right away; the rest is one click from a request.
 */
export function DiscoverShelves() {
  const { t } = useT();
  const status = useQuery({ queryKey: ['seerr', 'status'], queryFn: () => api.get<{ enabled: boolean }>('/api/seerr'), staleTime: 5 * 60_000 });
  const navigate = useNavigate();
  if (!status.data?.enabled) return null;
  const select = (item: SeerrResult) => navigate(seerrDetailsHref(item));
  return (
    <div>
      <section className="mx-4 mt-12 border-t border-line pt-4 sm:mx-8" aria-labelledby="discover-library-boundary">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="discover-library-boundary" className="text-sm font-semibold text-ink">{t('requests.discover.catalogLabel')}</h2>
            <p className="mt-1 text-xs text-faint">{t('requests.discover.catalogHint')}</p>
          </div>
          <Link to="/genres?scope=all&kind=movies" className="text-sm font-medium text-accent hover:text-ink focus-visible:outline-accent">{t('browse.categoryTitle')}</Link>
        </div>
      </section>
      {DISCOVER_ROWS.map((spec) => (
        <DiscoverShelf key={`${spec.row}-${spec.genre ?? ''}`} spec={spec} onSelect={select} />
      ))}
    </div>
  );
}
