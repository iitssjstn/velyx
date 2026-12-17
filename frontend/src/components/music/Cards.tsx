import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AudioLines, Play, Radio } from 'lucide-react';
import { useT } from '../../i18n';
import { genreHref, musicApi, type MusicAlbumCard, type MusicArtistCard, type MusicGenre, type MusicGenreRadio, type RadioSeed } from '../../lib/music';
import { useMusicPlayer } from '../../lib/music-player';
import { toast } from '../Toast';
import { Cover } from './Cover';

/**
 * Fetches an album or artist page while the pointer rests on its card (or it is pressed or focused),
 * so it opens at once.
 */
function usePrefetch(kind: 'album' | 'artist', id: number) {
  const client = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const now = () => {
    if (timer.current) clearTimeout(timer.current);
    if (kind === 'album') void client.prefetchQuery({ queryKey: ['music', 'album', id], queryFn: () => musicApi.album(id), staleTime: 60_000 });
    else void client.prefetchQuery({ queryKey: ['music', 'artist', id], queryFn: () => musicApi.artist(id), staleTime: 60_000 });
  };
  return {
    onPointerEnter: () => {
      timer.current = setTimeout(now, 150);
    },
    onPointerLeave: () => {
      if (timer.current) clearTimeout(timer.current);
    },
    onPointerDown: now,
    onFocus: now,
  };
}

/** Plays a whole album (the play buttons on cards). */
function usePlayAlbum() {
  const player = useMusicPlayer();
  return async (id: number) => {
    try {
      const full = await musicApi.album(id);
      player.play(full.trackList.filter((track) => track.playable));
    } catch (err) {
      toast.error(err);
    }
  };
}

const playRound = 'grid place-items-center rounded-full bg-button text-button-ink shadow-glow transition-all duration-200';

/** An album with its cover; the play button on the cover plays the whole album. */
export function AlbumCard({ album, wide = false }: { album: MusicAlbumCard; wide?: boolean }) {
  const { t } = useT();
  const playAlbum = usePlayAlbum();
  const prefetch = usePrefetch('album', album.id);
  return (
    <div className={`group relative rounded-xl p-2 transition-colors hover:bg-raised/60 ${wide ? '' : 'w-40 shrink-0 snap-start sm:w-48'}`}>
      <Link to={`/music/albums/${album.id}`} {...prefetch} className="block rounded-lg focus-visible:outline-accent">
        <Cover src={album.cover} title={album.title} className="shadow-lg" />
        <p className="mt-2.5 truncate text-sm font-semibold text-ink">{album.title}</p>
        <p className="truncate text-xs text-muted">{album.compilation ? t('music.compilation') : album.artist}{album.year ? ` · ${album.year}` : ''}</p>
      </Link>
      <button
        type="button"
        onClick={() => void playAlbum(album.id)}
        aria-label={t('music.playTrack', { title: album.title })}
        className={`${playRound} absolute right-4 top-[calc(100%-4.75rem)] size-11 -translate-y-[calc(100%-0.5rem)] opacity-0 group-hover:-translate-y-full group-hover:opacity-100 focus-visible:-translate-y-full focus-visible:opacity-100`}
      >
        <Play className="size-5 translate-x-px" fill="currentColor" />
      </button>
    </div>
  );
}

/** An artist as a round picture with the name under it. */
export function ArtistCard({ artist, wide = false }: { artist: MusicArtistCard; wide?: boolean }) {
  const { t } = useT();
  const prefetch = usePrefetch('artist', artist.id);
  return (
    <Link to={`/music/artists/${artist.id}`} {...prefetch} className={`group block rounded-xl p-2 text-center transition-colors hover:bg-raised/60 focus-visible:outline-accent ${wide ? '' : 'w-40 shrink-0 snap-start sm:w-48'}`}>
      <Cover src={artist.cover} title={artist.name} className="!rounded-full shadow-lg" />
      <p className="mt-2.5 truncate text-sm font-semibold text-ink">{artist.name}</p>
      <p className="truncate text-xs text-muted">{t('music.albumCount', { count: artist.albums })}</p>
    </Link>
  );
}

/**
 * A wide tile for the quick picks at the top of Music: small cover, the title, and a play button that
 * comes in on hover. Shows that it plays when its album is playing.
 */
export function QuickPick({ album }: { album: MusicAlbumCard }) {
  const { t } = useT();
  const player = useMusicPlayer();
  const playAlbum = usePlayAlbum();
  const prefetch = usePrefetch('album', album.id);
  const here = player.current?.albumId === album.id;
  return (
    <div className="group relative flex h-16 items-center overflow-hidden rounded-lg bg-raised/70 transition-colors hover:bg-raised sm:h-[4.5rem]">
      <Link to={`/music/albums/${album.id}`} {...prefetch} className="flex min-w-0 flex-1 items-center gap-3 self-stretch pr-14 focus-visible:outline-accent">
        <Cover src={album.cover} title={album.title} className="h-full w-auto shrink-0 !rounded-none shadow-lg" />
        <span className="min-w-0">
          <span className={`block truncate text-sm font-semibold ${here ? 'text-accent' : 'text-ink'}`}>{album.title}</span>
          <span className="block truncate text-xs text-muted">{album.compilation ? t('music.compilation') : album.artist}</span>
        </span>
      </Link>
      {here && player.playing ? (
        <AudioLines className="pointer-events-none absolute right-4 size-5 text-accent group-hover:opacity-0" aria-hidden />
      ) : null}
      <button
        type="button"
        onClick={() => void playAlbum(album.id)}
        aria-label={t('music.playTrack', { title: album.title })}
        className={`${playRound} absolute right-3 size-10 opacity-0 group-hover:opacity-100 focus-visible:opacity-100`}
      >
        <Play className="size-[1.1rem] translate-x-px" fill="currentColor" />
      </button>
    </div>
  );
}

/** A radio from an artist or a genre: a picture with a tint and the radio mark; the button starts it. */
export function RadioCard({ artist, genre }: { artist?: MusicArtistCard; genre?: MusicGenreRadio }) {
  const { t } = useT();
  const player = useMusicPlayer();
  const seed: RadioSeed = genre ? { kind: 'genre', genre: genre.genre } : { kind: 'artist', id: artist!.id };
  const item = genre ? { name: genre.name, cover: genre.cover } : { name: artist!.name, cover: artist!.cover };
  const label = genre ? t('music.radioGenre', { name: item.name }) : t('music.radioOf', { name: item.name });
  const start = () => void player.startRadio(seed).catch((err) => toast.error(err));
  return (
    <div className="group relative w-40 shrink-0 snap-start rounded-xl p-2 transition-colors hover:bg-raised/60 sm:w-48">
      <button type="button" onClick={start} aria-label={label} className="block w-full rounded-lg text-left focus-visible:outline-accent">
        <div className="relative">
          <Cover src={item.cover} title={item.name} className="shadow-lg" />
          <div className="absolute inset-0 rounded-lg bg-gradient-to-t from-accent/70 via-accent/15 to-transparent mix-blend-multiply" aria-hidden />
          <span className="absolute top-2 left-2 flex items-center gap-1 rounded-full bg-bg/70 px-2 py-0.5 text-[0.65rem] font-semibold tracking-wide text-ink uppercase backdrop-blur">
            <Radio className="size-3" aria-hidden />
            {t('music.radio')}
          </span>
          <span className="absolute inset-x-2 bottom-2 truncate font-display text-lg font-semibold text-white drop-shadow">{item.name}</span>
          <span className={`${playRound} absolute right-2 bottom-10 size-11 translate-y-2 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100`} aria-hidden>
            <Play className="size-5 translate-x-px" fill="currentColor" />
          </span>
        </div>
        <p className="mt-2.5 truncate text-xs text-muted">{label}</p>
      </button>
    </div>
  );
}

/** A genre: a cover with a tint and the name over it; opens the genre's own page. */
export function GenreCard({ genre }: { genre: MusicGenre }) {
  const { t } = useT();
  return (
    <Link to={genreHref(genre.genre)} className="group block rounded-xl p-2 transition-colors hover:bg-raised/60 focus-visible:outline-accent">
      <div className="relative">
        <Cover src={genre.cover} title={genre.name} className="shadow-lg transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:shadow-lift" />
        <div className="absolute inset-0 rounded-lg bg-gradient-to-t from-black/75 via-black/15 to-transparent" aria-hidden />
        <span className="absolute inset-x-3 bottom-2.5 truncate font-display text-lg font-semibold text-white drop-shadow">{genre.name}</span>
      </div>
      <p className="mt-2.5 truncate text-xs text-muted">{t('music.albumCount', { count: genre.albums })} · {t('music.trackCount', { count: genre.tracks })}</p>
    </Link>
  );
}
