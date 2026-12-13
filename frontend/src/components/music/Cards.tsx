import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import { useT } from '../../i18n';
import { musicApi, type MusicAlbumCard, type MusicArtistCard } from '../../lib/music';
import { useMusicPlayer } from '../../lib/music-player';
import { toast } from '../Toast';
import { Cover } from './Cover';

/** An album with its cover; the play button on the cover plays the whole album. */
export function AlbumCard({ album, wide = false }: { album: MusicAlbumCard; wide?: boolean }) {
  const { t } = useT();
  const player = useMusicPlayer();
  const playAlbum = async () => {
    try {
      const full = await musicApi.album(album.id);
      player.play(full.trackList.filter((track) => track.playable));
    } catch (err) {
      toast.error(err);
    }
  };
  return (
    <div className={`group relative ${wide ? '' : 'w-36 shrink-0 snap-start sm:w-44'}`}>
      <Link to={`/music/albums/${album.id}`} className="block rounded-lg focus-visible:outline-accent">
        <Cover src={album.cover} title={album.title} className="shadow-lg transition-shadow group-hover:shadow-lift" />
        <p className="mt-2 truncate text-sm font-medium text-ink">{album.title}</p>
        <p className="truncate text-xs text-muted">{album.compilation ? t('music.compilation') : album.artist}{album.year ? ` · ${album.year}` : ''}</p>
      </Link>
      <button type="button" onClick={() => void playAlbum()} aria-label={t('music.playTrack', { title: album.title })} className="absolute right-2 top-[calc(100%-4.5rem)] grid size-10 -translate-y-full place-items-center rounded-full bg-button text-button-ink opacity-0 shadow-glow transition-opacity group-hover:opacity-100 focus-visible:opacity-100">
        <Play className="size-5 translate-x-px" fill="currentColor" />
      </button>
    </div>
  );
}

/** An artist as a round picture with the name under it. */
export function ArtistCard({ artist, wide = false }: { artist: MusicArtistCard; wide?: boolean }) {
  const { t } = useT();
  return (
    <Link to={`/music/artists/${artist.id}`} className={`group block text-center focus-visible:outline-accent ${wide ? '' : 'w-36 shrink-0 snap-start sm:w-44'}`}>
      <Cover src={artist.cover} title={artist.name} className="!rounded-full shadow-lg transition-shadow group-hover:shadow-lift" />
      <p className="mt-2 truncate text-sm font-medium text-ink">{artist.name}</p>
      <p className="truncate text-xs text-muted">{t('music.albumCount', { count: artist.albums })}</p>
    </Link>
  );
}
