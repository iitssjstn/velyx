import { playHref, resumePoint } from '../lib/player';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, ChevronDown, Eye, Play, RotateCcw, Star } from 'lucide-react';
import { api } from '../lib/api';
import { useFreshMetadata } from '../lib/fresh-metadata';
import { useAuth } from '../lib/auth';
import { formatClock, formatDate, formatRuntime, progressFraction } from '../lib/format';
import { qualityLabel } from '../lib/media-details';
import type { MovieDetail } from '../lib/types';
import { AgeRating, ageLabel, CollectionLinks, DetailHero, DetailLoading, MetaList } from '../components/DetailHero';
import { TrailerButton } from '../components/TrailerButton';
import { FavoriteButton, WatchlistButton } from '../components/FavoriteButton';
import { AdminItemMenu } from '../components/AdminItemMenu';
import { CastRow } from '../components/People';
import { MoreLikeThis } from '../components/MoreLikeThis';
import { MediaInfo, TechnicalInfo } from '../components/MediaInfo';
import { DevicePlayback } from '../components/DevicePlayback';
import { ProgressBar } from '../components/ProgressBar';
import { ErrorState } from '../components/States';
import { toast } from '../components/Toast';
import { TitleDownload } from '../components/Discover';
import { useT } from '../i18n';

/** Keyed by id, so going straight from one movie to another starts with fresh state. */
export function MoviePage() {
  const id = Number(useParams().id);
  return <MovieScreen key={id} id={id} />;
}

function MovieScreen({ id }: { id: number }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { t } = useT();
  const [fileIdx, setFileIdx] = useState(0);
  // Technical details are for the curious (and the admin): folded away until asked for.
  const [technical, setTechnical] = useState(false);
  const q = useQuery({ queryKey: ['movie', id], queryFn: () => api.get<MovieDetail>(`/api/movies/${id}`) });
  useFreshMetadata('movie', id, (newId) => navigate(`/movies/${newId}`, { replace: true }));
  const watched = useMutation({
    mutationFn: (value: boolean) => api.post('/api/progress/watched', { movieId: id, watched: value }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['movie', id] });
      void qc.invalidateQueries({ queryKey: ['home'] });
      void qc.invalidateQueries({ queryKey: ['watchlist'] });
      void qc.invalidateQueries({ queryKey: ['movies'] });
    },
    onError: (err) => toast.error(err),
  });

  if (q.isLoading) return <DetailLoading kind="movie" id={id} />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const m = q.data;
  const file = m.files[fileIdx] ?? m.files[0];
  // Empty or damaged (a download that failed): nothing can play it, so no Play button either.
  const unreadable = Boolean(file?.probeError && !file.videoCodec);
  const resume = resumePoint(m.progress) !== null ? m.progress : null;
  const director = m.director ?? m.crew.find((c) => c.role === 'Director')?.name;
  const writers = m.crew.filter((c) => c.role === 'Screenplay' || c.role === 'Writer').map((c) => c.name);

  return (
    <div>
      <DetailHero backdropPath={m.backdropPath} posterPath={m.posterPath} title={m.title}>
        <h1 className="font-display text-4xl leading-[1.05] font-semibold tracking-tight sm:text-5xl">{m.title}</h1>
        {m.tagline && <p className="mt-2 font-display text-lg text-ink/70 italic">{m.tagline}</p>}
        <MetaList
          items={[
            m.year,
            ageLabel(m.minAge) && <AgeRating key="age" minAge={m.minAge} certification={m.certification} />,
            formatRuntime(m.runtime),
            m.rating ? (
              <span className="inline-flex items-center gap-1">
                <Star className="size-3.5 fill-amber text-amber" />
                {m.rating.toFixed(1)}
              </span>
            ) : null,
            qualityLabel(file),
            m.progress?.completed && (
              <span className="inline-flex items-center gap-1 text-ok">
                <Check className="size-3.5" /> {t('library.watched')}
              </span>
            ),
          ]}
        />
        {m.genres.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {m.genres.map((g) => (
              <Link key={g.id} to={`/movies?genre=${g.id}`} className="rounded-full border border-line px-3 py-1 text-xs text-muted hover:border-accent hover:text-ink">
                {g.name}
              </Link>
            ))}
          </div>
        )}
        <CollectionLinks collections={m.collections} />
        <div className="mt-6 flex flex-wrap items-center gap-3">
          {file && unreadable ? (
            <p role="alert" className="max-w-md text-sm text-danger">{t('detail.unreadableFile')}</p>
          ) : file ? (
            <>
              <Link to={playHref('movie', m.id, resume?.positionSec, m.files.length > 1 ? file.id : null)} className="inline-flex h-12 items-center gap-2 rounded-full bg-ink px-6 font-semibold text-bg hover:bg-white">
                <Play className="size-5 fill-current" />
                {resume ? t('player.resumeFrom', { time: formatClock(resume.positionSec) }) : t('player.play')}
              </Link>
              {resume && (
                <Link to={`/play/movie/${m.id}?t=0${m.files.length > 1 ? `&file=${file.id}` : ''}`} className="inline-flex h-12 items-center gap-2 rounded-full bg-ink/10 px-5 hover:bg-ink/20" title={t('player.playFromBeginning')}>
                  <RotateCcw className="size-4" /> {t('player.fromStart')}
                </Link>
              )}
            </>
          ) : (
            <p className="text-sm text-danger">{t('detail.noPlayableFile')}</p>
          )}
          <TrailerButton type="movie" id={m.id} title={m.title} />
          <WatchlistButton key={String(m.watchlist)} type="movie" id={m.id} initial={m.watchlist} />
          <FavoriteButton type="movie" id={m.id} initial={m.favorite} />
          <button
            type="button"
            onClick={() => watched.mutate(!m.progress?.completed)}
            className={`grid size-12 place-items-center rounded-full border transition-colors ${m.progress?.completed ? 'border-ok/50 bg-ok/10 text-ok' : 'border-line bg-surface/70 text-muted hover:text-ink'}`}
            aria-label={m.progress?.completed ? t('library.markUnwatched') : t('library.markWatched')}
            title={m.progress?.completed ? t('library.markUnwatched') : t('library.markWatched')}
          >
            {m.progress?.completed ? <Check className="size-5" /> : <Eye className="size-5" />}
          </button>
          {user?.role === 'admin' && (
            <AdminItemMenu type="movie" id={m.id} title={m.title} collections={m.collections} query={m.match.parsedTitle} year={m.match.parsedYear} onMatched={(newId) => newId !== m.id && navigate(`/movies/${newId}`, { replace: true })} />
          )}
        </div>
        {resume && <ProgressBar value={progressFraction(resume)} className="mt-4 max-w-sm" />}
        <div className="mt-3 empty:hidden">
          <TitleDownload type="movie" tmdbId={m.tmdbId} title={m.title} />
        </div>
      </DetailHero>

      <div className="mt-10 px-4 sm:px-8">
        <h2 className="mb-3 font-display text-xl font-semibold">{t('mediaInfo.overview')}</h2>
        {m.overview ? <p className="max-w-3xl text-lg leading-relaxed text-ink/85">{m.overview}</p> : <p className="text-muted">{t('detail.noDescription')}</p>}
        <dl className="mt-6 grid max-w-3xl gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
          {director && (
            <div>
              <dt className="text-faint">{t('detail.director')}</dt>
              <dd>{director}</dd>
            </div>
          )}
          {writers.length > 0 && (
            <div>
              <dt className="text-faint">{t('detail.writing')}</dt>
              <dd>{writers.join(', ')}</dd>
            </div>
          )}
          {m.releaseDate && (
            <div>
              <dt className="text-faint">{t('detail.released')}</dt>
              <dd>{formatDate(m.releaseDate)}</dd>
            </div>
          )}
          {m.originalTitle && m.originalTitle !== m.title && (
            <div>
              <dt className="text-faint">{t('detail.originalTitle')}</dt>
              <dd>{m.originalTitle}</dd>
            </div>
          )}
        </dl>
        {m.match.status === 'unmatched' && (
          <p className="mt-6 rounded-lg bg-amber/10 px-4 py-3 text-sm text-amber">
            {t('detail.unmatchedMovie')} {user?.role === 'admin' ? t('detail.unmatchedAdmin') : t('detail.unmatchedUser')}
          </p>
        )}
      </div>
      {file && (
        <section aria-labelledby="media-heading" className="mt-10 px-4 sm:px-8">
          <div className="mb-4 flex max-w-5xl flex-wrap items-center justify-between gap-3">
            <h2 id="media-heading" className="font-display text-xl font-semibold">
              {t('mediaInfo.media')}
            </h2>
            {m.files.length > 1 && (
              <select aria-label={t('mediaInfo.version')} className="input h-8 w-auto py-0 text-xs" value={fileIdx} onChange={(e) => setFileIdx(Number(e.target.value))}>
                {m.files.map((f, i) => (
                  <option key={f.id} value={i}>
                    {qualityLabel(f) ?? f.fileName}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="grid max-w-5xl gap-4 sm:grid-cols-2">
            <MediaInfo key={file.id} file={file} />
            <div className="sm:col-span-2">
              <button type="button" className="flex items-center gap-1.5 text-sm text-muted hover:text-ink" aria-expanded={technical} onClick={() => setTechnical(!technical)}>
                <ChevronDown className={`size-4 transition-transform ${technical ? 'rotate-180' : ''}`} aria-hidden />
                {t('mediaInfo.technicalInfo')}
              </button>
            </div>
            {technical && (
              <>
                <TechnicalInfo key={file.id} file={file} replacements={m.replacements} />
                <DevicePlayback fileId={file.id} />
              </>
            )}
          </div>
        </section>
      )}
      <CastRow cast={m.cast} />
      <MoreLikeThis type="movie" id={m.id} />
    </div>
  );
}
