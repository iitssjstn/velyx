import { ListPlus, ListStart, Play, Radio } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useT } from '../../i18n';
import { qualityLabel, trackTime, type MusicTrack } from '../../lib/music';
import { useMusicPlayer } from '../../lib/music-player';
import { toast } from '../Toast';
import { Cover } from './Cover';
import { FavoriteToggle } from './FavoriteToggle';

/**
 * Tracks under each other. Choosing one plays the whole list from there, so the album or the
 * search goes on after it. `numbered` shows the track number (an album), otherwise the cover.
 */
export function TrackList({ tracks, numbered = false, showAlbum = false }: { tracks: MusicTrack[]; numbered?: boolean; showAlbum?: boolean }) {
  const { t } = useT();
  const player = useMusicPlayer();
  const playable = tracks.filter((track) => track.playable);
  return (
    <ol className="divide-y divide-line/60">
      {tracks.map((track, index) => {
        const current = player.current?.id === track.id;
        const quality = qualityLabel(track);
        return (
          <li key={track.id} className={`group flex items-center gap-3 px-2 py-2 sm:px-3 ${current ? 'bg-raised/60' : 'hover:bg-raised/40'} ${track.playable ? '' : 'opacity-50'}`}>
            <button
              type="button"
              disabled={!track.playable}
              onClick={() => player.play(playable, track.id)}
              aria-label={t('music.playTrack', { title: track.title })}
              title={track.playable ? undefined : t('music.unreadable')}
              className="relative grid w-10 shrink-0 place-items-center text-sm text-muted tabular-nums"
            >
              {numbered ? (
                <span className={`group-hover:invisible ${current ? 'text-accent' : ''}`}>{track.number ?? index + 1}</span>
              ) : (
                <Cover src={track.cover} title={track.album} className="size-10 group-hover:opacity-40" />
              )}
              <Play className="absolute size-4 opacity-0 group-hover:opacity-100" fill="currentColor" />
            </button>
            <div className="min-w-0 flex-1">
              <p className={`truncate text-sm ${current ? 'font-semibold text-accent' : 'text-ink'}`}>{track.title}</p>
              <p className="truncate text-xs text-muted">
                <Link to={`/music/artists/${track.artistId}`} className="hover:text-ink hover:underline">{track.artist}</Link>
                {showAlbum && (
                  <>
                    {' · '}
                    <Link to={`/music/albums/${track.albumId}`} className="hover:text-ink hover:underline">{track.album}</Link>
                  </>
                )}
              </p>
            </div>
            {quality && <span className="hidden shrink-0 rounded border border-line px-1.5 py-0.5 text-[0.65rem] text-faint md:inline">{quality}</span>}
            <button type="button" disabled={!track.playable} onClick={() => { player.playNext([track]); toast.success(t('music.addedToQueue')); }} aria-label={t('music.playNext')} title={t('music.playNext')} className="hidden size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-raised hover:text-ink group-hover:grid group-focus-within:grid">
              <ListStart className="size-4" />
            </button>
            <button type="button" disabled={!track.playable} onClick={() => void player.startRadio({ kind: 'track', id: track.id }).catch(() => undefined)} aria-label={t('music.startRadio')} title={t('music.startRadio')} className="hidden size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-raised hover:text-ink group-hover:grid group-focus-within:grid">
              <Radio className="size-4" />
            </button>
            <button type="button" disabled={!track.playable} onClick={() => { player.addToQueue([track]); toast.success(t('music.addedToQueue')); }} aria-label={t('music.addToQueue')} title={t('music.addToQueue')} className="hidden size-8 shrink-0 place-items-center rounded-full text-muted hover:bg-raised hover:text-ink group-hover:grid group-focus-within:grid">
              <ListPlus className="size-4" />
            </button>
            <FavoriteToggle kind="track" id={track.id} favorite={track.favorite} />
            <span className="w-12 shrink-0 text-right text-xs text-muted tabular-nums">{trackTime(track.durationSec)}</span>
          </li>
        );
      })}
    </ol>
  );
}
