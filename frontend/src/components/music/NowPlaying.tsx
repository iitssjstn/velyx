import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Infinity as KeepPlaying, LoaderCircle, Pause, Play, Radio, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, X } from 'lucide-react';
import { useT } from '../../i18n';
import { trackTime } from '../../lib/music';
import type { MusicPlayer } from '../../lib/music-player';
import { DeviceButton, PlayingOn } from './Devices';
import { Cover } from './Cover';
import { FavoriteToggle } from './FavoriteToggle';

const round = 'grid place-items-center rounded-full transition-colors disabled:opacity-40';
/** How long the player takes to slide away again. */
export const NOW_PLAYING_CLOSE_MS = 320;

/**
 * The whole screen for what plays: a big cover on its own colours, the controls, and what comes next.
 * Slides up from the bar and back down; Escape closes it.
 */
export function NowPlaying({ player, onClose }: { player: MusicPlayer; onClose: () => void }) {
  const { t } = useT();
  const [leaving, setLeaving] = useState(false);
  const closer = useRef<HTMLButtonElement>(null);
  const close = () => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(onClose, NOW_PLAYING_CLOSE_MS);
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    closer.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', key);
      document.body.style.overflow = overflow;
    };
  }, []);

  const track = player.current;
  if (!track) return null;
  const { queue } = player;
  const duration = player.duration || track.durationSec || 0;
  const repeatLabel = queue.repeat === 'one' ? t('music.repeatOne') : queue.repeat === 'all' ? t('music.repeatAll') : t('music.repeatOff');
  const RepeatIcon = queue.repeat === 'one' ? Repeat1 : Repeat;
  const upcoming = queue.tracks.map((item, position) => ({ item, position })).filter(({ position }) => position > queue.index).slice(0, 30);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('music.nowPlaying')}
      className={`fixed inset-0 z-50 overflow-hidden bg-bg ${leaving ? 'translate-y-full transition-transform duration-300 ease-in' : 'animate-sheet-up'}`}
    >
      {track.cover && <img src={track.cover} alt="" aria-hidden className="absolute inset-0 size-full scale-125 object-cover opacity-45 blur-3xl" />}
      <div className="absolute inset-0 bg-gradient-to-b from-bg/40 via-bg/70 to-bg" aria-hidden />

      <div className="relative mx-auto flex h-full max-w-6xl flex-col px-4 pt-4 pb-6 sm:px-8">
        <header className="flex items-center justify-between gap-3">
          <button ref={closer} type="button" onClick={close} aria-label={t('music.closeNowPlaying')} title={t('music.closeNowPlaying')} className={`${round} size-10 text-ink hover:bg-raised/70`}>
            <ChevronDown className="size-6" />
          </button>
          <div className="min-w-0 text-center">
            <p className="text-[0.7rem] font-semibold tracking-widest text-muted uppercase">{player.radio ? t('music.radio') : t('music.nowPlaying')}</p>
            <Link to={`/music/albums/${track.albumId}`} onClick={close} className="block truncate text-sm font-semibold hover:underline">{track.album}</Link>
            <PlayingOn player={player} className="justify-center" />
          </div>
          <div className="flex items-center gap-1">
          <DeviceButton player={player} size="size-10" up={false} />
          <button type="button" onClick={() => { player.stop(); close(); }} aria-label={t('music.stop')} title={t('music.stop')} className={`${round} size-10 text-muted hover:bg-raised/70 hover:text-ink`}>
            <X className="size-5" />
          </button>
          </div>
        </header>

        <div className="mt-6 grid min-h-0 flex-1 gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12">
          <div className="flex min-h-0 flex-col items-center justify-center">
            <Cover src={track.cover} title={track.album} className="aspect-square w-[min(100%,26rem,52vh)] shadow-2xl shadow-black/60" />
            <div className="mt-6 flex w-[min(100%,32rem)] items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 className="truncate font-display text-2xl font-semibold tracking-tight sm:text-3xl">{track.title}</h2>
                <Link to={`/music/artists/${track.artistId}`} onClick={close} className="block truncate text-muted hover:text-ink hover:underline">{track.artist}</Link>
              </div>
              <FavoriteToggle kind="track" id={track.id} favorite={track.favorite} className="mt-1 shrink-0" />
            </div>

            <div className="mt-5 w-[min(100%,32rem)]">
              <input
                type="range"
                min={0}
                max={Math.max(duration, 1)}
                step={1}
                value={Math.min(player.position, duration || player.position)}
                onChange={(event) => player.seek(Number(event.target.value))}
                aria-label={t('music.seek')}
                aria-valuetext={`${trackTime(player.position)} / ${trackTime(duration)}`}
                className="music-seek h-3 w-full cursor-pointer"
                style={{ ['--fill' as string]: `${duration ? (player.position / duration) * 100 : 0}%` }}
              />
              <div className="mt-1 flex justify-between text-xs text-muted tabular-nums">
                <span>{trackTime(player.position)}</span>
                <span>{trackTime(duration)}</span>
              </div>
            </div>

            <div className="mt-3 flex items-center gap-3 sm:gap-5">
              <button type="button" onClick={player.toggleShuffle} aria-pressed={queue.shuffle} aria-label={queue.shuffle ? t('music.shuffleOn') : t('music.shuffleOff')} className={`${round} size-10 ${queue.shuffle ? 'text-accent' : 'text-muted hover:text-ink'}`}><Shuffle className="size-5" /></button>
              <button type="button" onClick={player.previous} aria-label={t('music.previous')} className={`${round} size-12 text-ink hover:bg-raised/70`}><SkipBack className="size-6" fill="currentColor" /></button>
              <button type="button" onClick={player.toggle} aria-label={player.playing ? t('music.pause') : t('music.resume')} className={`${round} size-16 bg-button text-button-ink shadow-glow hover:bg-button-strong`}>
                {player.loading ? <LoaderCircle className="size-7 animate-spin" /> : player.playing ? <Pause className="size-7" fill="currentColor" /> : <Play className="size-7 translate-x-0.5" fill="currentColor" />}
              </button>
              <button type="button" onClick={player.next} disabled={queue.index >= queue.tracks.length - 1 && queue.repeat === 'off' && !player.autoplay && !player.radio} aria-label={t('music.next')} className={`${round} size-12 text-ink hover:bg-raised/70`}><SkipForward className="size-6" fill="currentColor" /></button>
              <button type="button" onClick={player.cycleRepeat} aria-label={repeatLabel} className={`${round} size-10 ${queue.repeat !== 'off' ? 'text-accent' : 'text-muted hover:text-ink'}`}><RepeatIcon className="size-5" /></button>
            </div>
            {player.error && <p role="alert" className="mt-2 text-sm text-danger">{player.error}</p>}
          </div>

          <section aria-label={t('music.upNext')} className="hidden min-h-0 flex-col rounded-2xl border border-line/60 bg-surface/50 backdrop-blur lg:flex">
            <header className="flex items-center justify-between px-4 pt-4 pb-2">
              <h2 className="font-semibold">{t('music.upNext')}</h2>
              <button type="button" onClick={player.toggleAutoplay} aria-pressed={player.autoplay} aria-label={player.autoplay ? t('music.autoplayOn') : t('music.autoplayOff')} title={player.autoplay ? t('music.autoplayOn') : t('music.autoplayOff')} className={`${round} size-8 ${player.autoplay ? 'text-accent' : 'text-muted hover:text-ink'}`}><KeepPlaying className="size-4" /></button>
            </header>
            {player.radio && (
              <p className="mx-4 mb-2 flex items-center gap-1.5 text-xs font-medium text-accent"><Radio className="size-3.5" aria-hidden />{t('music.radio')}</p>
            )}
            <ol className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
              {upcoming.map(({ item, position }) => (
                <li key={`${item.id}-${position}`}>
                  <button type="button" onClick={() => player.jumpTo(position)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-raised/60" aria-label={t('music.playTrack', { title: item.title })}>
                    <Cover src={item.cover} title={item.album} className="size-10 shrink-0" />
                    <span className="min-w-0"><span className="block truncate text-sm">{item.title}</span><span className="block truncate text-xs text-muted">{item.artist}</span></span>
                  </button>
                </li>
              ))}
              {upcoming.length === 0 && <li className="px-2 py-3 text-sm text-muted">{player.autoplay || player.radio ? t('music.radioForYouHint') : t('music.queueEmpty')}</li>}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}
