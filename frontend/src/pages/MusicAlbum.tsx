import { useQuery } from '@tanstack/react-query';
import { ListPlus, Play, Radio, Shuffle } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { useT } from '../i18n';
import { genreHref, genresIn, musicApi, trackTime } from '../lib/music';
import { useMusicPlayer } from '../lib/music-player';
import { Button } from '../components/Button';
import { DetailSkeleton, ErrorState } from '../components/States';
import { toast } from '../components/Toast';
import { Cover } from '../components/music/Cover';
import { FavoriteToggle } from '../components/music/FavoriteToggle';
import { TrackList } from '../components/music/TrackList';
import { NotFoundPage } from './NotFound';

/** One album: cover, facts and its tracks, per disc when there are several. */
export function MusicAlbumPage() {
  const { t } = useT();
  const id = Number(useParams().id);
  const player = useMusicPlayer();
  const album = useQuery({ queryKey: ['music', 'album', id], queryFn: () => musicApi.album(id), enabled: Number.isInteger(id) && id > 0 });
  if (!Number.isInteger(id) || id <= 0) return <NotFoundPage />;
  if (album.isPending) return <DetailSkeleton />;
  if (album.isError) return <ErrorState error={album.error} onRetry={() => void album.refetch()} />;
  const data = album.data;
  const playable = data.trackList.filter((track) => track.playable);
  const discs = [...new Set(data.trackList.map((track) => track.disc ?? 1))];
  const facts = [
    data.compilation ? t('music.compilation') : t('music.album'),
    data.year,
    t('music.trackCount', { count: data.tracks }),
    trackTime(data.durationSec),
  ].filter(Boolean);

  return (
    <div>
      <div className="relative overflow-hidden">
        {data.cover && <img src={data.cover} alt="" aria-hidden className="absolute inset-0 size-full scale-110 object-cover opacity-25 blur-3xl" />}
        <div className="absolute inset-0 bg-gradient-to-b from-transparent to-bg" />
        <div className="relative flex flex-col gap-6 px-4 pt-8 pb-6 sm:flex-row sm:items-end sm:px-8 sm:pt-12">
          <Cover src={data.cover} title={data.title} className="w-48 shrink-0 shadow-lift sm:w-56" />
          <div className="min-w-0">
            <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">{data.title}</h1>
            {!data.compilation && <Link to={`/music/artists/${data.artistId}`} className="mt-1 inline-block text-lg text-ink/90 hover:text-accent">{data.artist}</Link>}
            <p className="mt-2 text-sm text-muted">{facts.join(' · ')}</p>
            {genresIn(data.genre).length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {genresIn(data.genre).map((g) => (
                  <Link key={g.genre} to={genreHref(g.genre)} className="rounded-full border border-line bg-surface/60 px-3 py-1 text-xs text-muted transition-colors hover:border-accent hover:text-ink">{g.name}</Link>
                ))}
              </div>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button type="button" disabled={!playable.length} onClick={() => player.play(playable)} aria-label={t('music.play')} title={t('music.play')} className="grid size-14 shrink-0 place-items-center rounded-full bg-button text-button-ink shadow-glow transition-transform hover:scale-105 hover:bg-button-strong disabled:opacity-40 disabled:hover:scale-100"><Play className="size-6 translate-x-0.5" fill="currentColor" /></button>
              <Button variant="secondary" icon={<Shuffle className="size-4" />} disabled={!playable.length} onClick={() => { if (!player.queue.shuffle) player.toggleShuffle(); player.play(playable); }}>{t('music.shuffle')}</Button>
              <Button variant="secondary" icon={<Radio className="size-4" />} disabled={!playable.length} onClick={() => void player.startRadio({ kind: 'album', id: data.id }).catch((err) => toast.error(err))}>{t('music.startRadio')}</Button>
              <Button variant="ghost" icon={<ListPlus className="size-4" />} disabled={!playable.length} onClick={() => { player.addToQueue(playable); toast.success(t('music.addedToQueue')); }}>{t('music.addToQueue')}</Button>
              <FavoriteToggle kind="album" id={data.id} favorite={data.favorite} />
            </div>
          </div>
        </div>
      </div>
      <div className="px-2 pb-8 sm:px-6">
        {discs.length > 1
          ? discs.map((disc) => (
              <section key={disc} className="mt-4">
                <h2 className="px-3 pb-1 text-xs font-medium tracking-wide text-faint uppercase">{t('music.disc', { n: disc })}</h2>
                <TrackList tracks={data.trackList.filter((track) => (track.disc ?? 1) === disc)} numbered />
              </section>
            ))
          : <TrackList tracks={data.trackList} numbered />}
      </div>
    </div>
  );
}
