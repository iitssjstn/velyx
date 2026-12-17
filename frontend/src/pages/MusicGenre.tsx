import { useQuery } from '@tanstack/react-query';
import { Play, Radio } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { useT } from '../i18n';
import { musicApi } from '../lib/music';
import { useMusicPlayer } from '../lib/music-player';
import { Button } from '../components/Button';
import { DetailSkeleton, ErrorState, Spinner } from '../components/States';
import { toast } from '../components/Toast';
import { AlbumCard } from '../components/music/Cards';
import { Cover } from '../components/music/Cover';
import { NotFoundPage } from './NotFound';

const grid = 'grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-x-4 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]';

/** One genre: its albums, and its radio to play (the genre's music in a fitting order). */
export function MusicGenrePage() {
  const { t } = useT();
  const name = useParams().genre ?? '';
  const player = useMusicPlayer();
  const genre = useQuery({ queryKey: ['music', 'genre', name], queryFn: () => musicApi.genre(name), enabled: !!name });
  const albums = useQuery({ queryKey: ['music', 'albums', 'genre', name], queryFn: () => musicApi.albums({ genre: name, sort: 'artist', limit: 500 }), enabled: !!name });
  if (!name) return <NotFoundPage />;
  if (genre.isPending) return <DetailSkeleton />;
  if (genre.isError) return <ErrorState error={genre.error} onRetry={() => void genre.refetch()} />;
  const data = genre.data;
  const radio = () => void player.startRadio({ kind: 'genre', genre: data.genre }).catch((err) => toast.error(err));

  return (
    <div>
      <div className="relative overflow-hidden">
        {data.cover && <img src={data.cover} alt="" aria-hidden className="absolute inset-0 size-full scale-110 object-cover opacity-25 blur-3xl" />}
        <div className="absolute inset-0 bg-gradient-to-b from-accent/10 to-bg" />
        <div className="relative flex flex-col gap-6 px-4 pt-8 pb-6 sm:flex-row sm:items-end sm:px-8 sm:pt-12">
          <Cover src={data.cover} title={data.name} className="w-40 shrink-0 shadow-lift sm:w-48" />
          <div className="min-w-0">
            <p className="text-xs font-medium tracking-wide text-faint uppercase">{t('music.genre')}</p>
            <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-5xl">{data.name}</h1>
            <p className="mt-2 text-sm text-muted">{t('music.albumCount', { count: data.albums })} · {t('music.trackCount', { count: data.tracks })}</p>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button type="button" onClick={radio} aria-label={t('music.play')} title={t('music.play')} className="grid size-14 shrink-0 place-items-center rounded-full bg-button text-button-ink shadow-glow transition-transform hover:scale-105 hover:bg-button-strong"><Play className="size-6 translate-x-0.5" fill="currentColor" /></button>
              <Button variant="secondary" icon={<Radio className="size-4" />} onClick={radio}>{t('music.radioGenre', { name: data.name })}</Button>
            </div>
          </div>
        </div>
      </div>
      <section className="px-4 pb-8 sm:px-8">
        <h2 className="mb-3 font-display text-xl font-semibold tracking-tight sm:text-[1.4rem]">{t('music.albums')}</h2>
        {albums.isPending ? <div className="grid place-items-center py-16"><Spinner /></div>
          : albums.isError ? <ErrorState error={albums.error} onRetry={() => void albums.refetch()} />
          : <div className={grid}>{albums.data.items.map((album) => <AlbumCard key={album.id} album={album} wide />)}</div>}
      </section>
    </div>
  );
}
