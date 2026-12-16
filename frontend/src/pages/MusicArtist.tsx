import { useQuery } from '@tanstack/react-query';
import { Play, Radio, Shuffle } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { useT } from '../i18n';
import { musicApi } from '../lib/music';
import { useMusicPlayer } from '../lib/music-player';
import { Button } from '../components/Button';
import { Shelf } from '../components/Shelf';
import { DetailSkeleton, ErrorState } from '../components/States';
import { toast } from '../components/Toast';
import { AlbumCard } from '../components/music/Cards';
import { Cover } from '../components/music/Cover';
import { FavoriteToggle } from '../components/music/FavoriteToggle';
import { TrackList } from '../components/music/TrackList';
import { NotFoundPage } from './NotFound';

/** One artist: their most played tracks, their albums and the albums they appear on. */
export function MusicArtistPage() {
  const { t } = useT();
  const id = Number(useParams().id);
  const player = useMusicPlayer();
  const artist = useQuery({ queryKey: ['music', 'artist', id], queryFn: () => musicApi.artist(id), enabled: Number.isInteger(id) && id > 0 });
  if (!Number.isInteger(id) || id <= 0) return <NotFoundPage />;
  if (artist.isPending) return <DetailSkeleton />;
  if (artist.isError) return <ErrorState error={artist.error} onRetry={() => void artist.refetch()} />;
  const data = artist.data;

  // Playing an artist plays all their albums, newest first, in album order.
  const playAll = async (shuffle: boolean) => {
    try {
      const albums = await Promise.all(data.albums.map((album) => musicApi.album(album.id)));
      const tracks = albums.flatMap((album) => album.trackList).filter((track) => track.playable);
      if (shuffle && !player.queue.shuffle) player.toggleShuffle();
      player.play(tracks);
    } catch (err) {
      toast.error(err);
    }
  };

  return (
    <div>
      <div className="relative overflow-hidden">
        {data.cover && <img src={data.cover} alt="" aria-hidden className="absolute inset-0 size-full scale-110 object-cover opacity-25 blur-3xl" />}
        <div className="absolute inset-0 bg-gradient-to-b from-transparent to-bg" />
        <div className="relative flex flex-col gap-6 px-4 pt-8 pb-6 sm:flex-row sm:items-end sm:px-8 sm:pt-12">
          <Cover src={data.cover} title={data.name} className="w-40 shrink-0 !rounded-full shadow-lift sm:w-48" />
          <div className="min-w-0">
            <p className="text-xs font-medium tracking-wide text-faint uppercase">{t('music.artist')}</p>
            <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-5xl">{data.name}</h1>
            <p className="mt-2 text-sm text-muted">{t('music.albumCount', { count: data.albums.length })}</p>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button type="button" disabled={!data.albums.length} onClick={() => void playAll(false)} aria-label={t('music.play')} title={t('music.play')} className="grid size-14 shrink-0 place-items-center rounded-full bg-button text-button-ink shadow-glow transition-transform hover:scale-105 hover:bg-button-strong disabled:opacity-40 disabled:hover:scale-100"><Play className="size-6 translate-x-0.5" fill="currentColor" /></button>
              <Button variant="secondary" icon={<Shuffle className="size-4" />} disabled={!data.albums.length} onClick={() => void playAll(true)}>{t('music.shuffle')}</Button>
              <Button variant="secondary" icon={<Radio className="size-4" />} disabled={!data.albums.length} onClick={() => void player.startRadio({ kind: 'artist', id: data.id }).catch((err) => toast.error(err))}>{t('music.startRadio')}</Button>
              <FavoriteToggle kind="artist" id={data.id} favorite={data.favorite} />
            </div>
          </div>
        </div>
      </div>
      {data.topTracks.length > 0 && (
        <section className="px-2 sm:px-6">
          <h2 className="mb-3 px-2 font-display text-xl font-semibold tracking-tight sm:text-[1.4rem]">{t('music.topTracks')}</h2>
          <TrackList tracks={data.topTracks} showAlbum />
        </section>
      )}
      {data.albums.length > 0 && <Shelf title={t('music.albums')}>{data.albums.map((album) => <AlbumCard key={album.id} album={album} />)}</Shelf>}
      {data.appearsOn.length > 0 && <Shelf title={t('music.appearsOn')}>{data.appearsOn.map((album) => <AlbumCard key={album.id} album={album} />)}</Shelf>}
    </div>
  );
}
