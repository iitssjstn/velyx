import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronUp, Infinity as KeepPlaying, ListMusic, LoaderCircle, Pause, Play, Radio, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX, X } from 'lucide-react';
import { useT } from '../../i18n';
import { trackTime } from '../../lib/music';
import { inMusicSection, useOptionalMusicPlayer, type MusicPlayer } from '../../lib/music-player';
import { Cover } from './Cover';
import { NowPlaying } from './NowPlaying';
import { DeviceButton, PlayingOn } from './Devices';

const round = 'grid place-items-center rounded-full transition-colors disabled:opacity-40';

/**
 * The music player along the bottom of the music pages while a track is chosen, with the queue above it.
 * Outside Music it is not shown (the music plays on; the Music link in the menu says so).
 */
export function MusicBar() {
  const player = useOptionalMusicPlayer();
  const { pathname } = useLocation();
  return player?.current && inMusicSection(pathname) ? <Bar player={player} /> : null;
}

function Bar({ player }: { player: MusicPlayer }) {
  const { t } = useT();
  const [queueOpen, setQueueOpen] = useState(false);
  const [full, setFull] = useState(false);
  const track = player.current!;
  const { queue } = player;
  const duration = player.duration || track.durationSec || 0;
  const repeatLabel = queue.repeat === 'one' ? t('music.repeatOne') : queue.repeat === 'all' ? t('music.repeatAll') : t('music.repeatOff');
  const RepeatIcon = queue.repeat === 'one' ? Repeat1 : Repeat;
  const upcoming = queue.tracks.map((item, position) => ({ item, position })).filter(({ position }) => position > queue.index);

  return (
    <>
      {full && <NowPlaying player={player} onClose={() => setFull(false)} />}
      {queueOpen && (
        <section aria-label={t('music.queue')} className="fixed right-2 bottom-[5.75rem] z-40 flex max-h-[60vh] w-[min(24rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl sm:right-4">
          <header className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="font-semibold">{t('music.queue')}</h2>
            <button type="button" onClick={() => setQueueOpen(false)} aria-label={t('music.closeQueue')} className={`${round} size-8 text-muted hover:bg-raised hover:text-ink`}><X className="size-4" /></button>
          </header>
          <div className="overflow-y-auto p-2">
            <p className="px-2 pt-1 pb-2 text-xs font-medium tracking-wide text-faint uppercase">{t('music.nowPlaying')}</p>
            <div className="flex items-center gap-3 rounded-lg bg-raised/60 px-2 py-2">
              <Cover src={track.cover} title={track.album} className="size-10 shrink-0" />
              <div className="min-w-0"><p className="truncate text-sm font-semibold text-accent">{track.title}</p><p className="truncate text-xs text-muted">{track.artist}</p></div>
            </div>
            {upcoming.length > 0 && <p className="px-2 pt-4 pb-2 text-xs font-medium tracking-wide text-faint uppercase">{t('music.queueTitle')}</p>}
            <ol>
              {upcoming.map(({ item, position }) => (
                <li key={`${item.id}-${position}`} className="group flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-raised/50">
                  <button type="button" onClick={() => player.jumpTo(position)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label={t('music.playTrack', { title: item.title })}>
                    <Cover src={item.cover} title={item.album} className="size-9 shrink-0" />
                    <span className="min-w-0"><span className="block truncate text-sm">{item.title}</span><span className="block truncate text-xs text-muted">{item.artist}</span></span>
                  </button>
                  <button type="button" onClick={() => player.remove(position)} aria-label={t('music.removeFromQueue')} title={t('music.removeFromQueue')} className={`${round} size-8 text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-raised hover:text-ink`}><X className="size-4" /></button>
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}

      <div role="region" aria-label={t('music.player')} className="animate-bar-up fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur">
        <input
          type="range"
          min={0}
          max={Math.max(duration, 1)}
          step={1}
          value={Math.min(player.position, duration || player.position)}
          onChange={(event) => player.seek(Number(event.target.value))}
          aria-label={t('music.seek')}
          aria-valuetext={`${trackTime(player.position)} / ${trackTime(duration)}`}
          className="music-seek absolute inset-x-0 -top-1.5 h-3 w-full cursor-pointer"
          style={{ ['--fill' as string]: `${duration ? (player.position / duration) * 100 : 0}%` }}
        />
        <div className="mx-auto flex h-[5.25rem] max-w-[100rem] items-center gap-3 px-3 sm:gap-4 sm:px-6">
          <button type="button" onClick={() => { setQueueOpen(false); setFull(true); }} aria-label={t('music.openNowPlaying')} title={t('music.openNowPlaying')} className="group/cover relative shrink-0 rounded-lg focus-visible:outline-accent">
            <Cover src={track.cover} title={track.album} className="size-14 shadow-glow transition-transform group-hover/cover:scale-105" />
            <span className="absolute inset-0 grid place-items-center rounded-lg bg-bg/50 opacity-0 transition-opacity group-hover/cover:opacity-100" aria-hidden><ChevronUp className="size-5" /></span>
          </button>
          <div className="min-w-0 flex-1 sm:flex-none sm:basis-64 lg:basis-80">
            <p className="truncate text-sm font-semibold">{track.title}</p>
            {player.radio && (
              <p className="flex items-center gap-1 truncate text-[0.7rem] font-medium tracking-wide text-accent uppercase">
                <Radio className="size-3 shrink-0" aria-hidden />
                {t('music.radio')}
              </p>
            )}
            <p className="truncate text-xs text-muted">
              <Link to={`/music/artists/${track.artistId}`} className="hover:text-ink hover:underline">{track.artist}</Link>
              {' · '}
              <Link to={`/music/albums/${track.albumId}`} className="hover:text-ink hover:underline">{track.album}</Link>
            </p>
            <PlayingOn player={player} />
            {player.error && <p role="alert" className="truncate text-xs text-danger">{player.error}</p>}
          </div>

          <div className="flex items-center gap-1 sm:flex-1 sm:justify-center sm:gap-2">
            <button type="button" onClick={player.toggleShuffle} aria-pressed={queue.shuffle} aria-label={queue.shuffle ? t('music.shuffleOn') : t('music.shuffleOff')} title={queue.shuffle ? t('music.shuffleOn') : t('music.shuffleOff')} className={`${round} hidden size-9 sm:grid ${queue.shuffle ? 'text-accent' : 'text-muted hover:text-ink'}`}><Shuffle className="size-4" /></button>
            <button type="button" onClick={player.previous} aria-label={t('music.previous')} title={t('music.previous')} className={`${round} hidden size-10 text-ink hover:bg-raised sm:grid`}><SkipBack className="size-5" fill="currentColor" /></button>
            <button type="button" onClick={player.toggle} aria-label={player.playing ? t('music.pause') : t('music.resume')} title={player.playing ? t('music.pause') : t('music.resume')} className={`${round} size-12 bg-button text-button-ink shadow-glow hover:bg-button-strong`}>
              {player.loading ? <LoaderCircle className="size-5 animate-spin" /> : player.playing ? <Pause className="size-5" fill="currentColor" /> : <Play className="size-5 translate-x-px" fill="currentColor" />}
            </button>
            <button type="button" onClick={player.next} disabled={queue.index >= queue.tracks.length - 1 && queue.repeat === 'off' && !player.autoplay && !player.radio} aria-label={t('music.next')} title={t('music.next')} className={`${round} size-10 text-ink hover:bg-raised`}><SkipForward className="size-5" fill="currentColor" /></button>
            <button type="button" onClick={player.cycleRepeat} aria-label={repeatLabel} title={repeatLabel} className={`${round} hidden size-9 sm:grid ${queue.repeat !== 'off' ? 'text-accent' : 'text-muted hover:text-ink'}`}><RepeatIcon className="size-4" /></button>
            <span className="ml-2 hidden text-xs text-muted tabular-nums lg:inline">{trackTime(player.position)} / {trackTime(duration)}</span>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:basis-64 sm:justify-end lg:basis-80">
            <button type="button" onClick={player.toggleAutoplay} aria-pressed={player.autoplay} aria-label={player.autoplay ? t('music.autoplayOn') : t('music.autoplayOff')} title={player.autoplay ? t('music.autoplayOn') : t('music.autoplayOff')} className={`${round} size-9 ${player.autoplay ? 'text-accent' : 'text-muted hover:text-ink'}`}><KeepPlaying className="size-4" /></button>
            <button type="button" onClick={player.toggleMute} aria-label={player.muted ? t('music.unmute') : t('music.mute')} title={player.muted ? t('music.unmute') : t('music.mute')} className={`${round} hidden size-9 text-muted hover:text-ink md:grid`}>
              {player.muted || player.volume === 0 ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
            </button>
            <input type="range" min={0} max={1} step={0.05} value={player.muted ? 0 : player.volume} onChange={(event) => player.setVolume(Number(event.target.value))} aria-label={t('music.volume')} className="hidden w-24 accent-[var(--color-accent)] md:block" />
            <DeviceButton player={player} />
            <button type="button" onClick={() => setQueueOpen((open) => !open)} aria-pressed={queueOpen} aria-label={t('music.queue')} title={t('music.queue')} className={`${round} size-9 ${queueOpen ? 'text-accent' : 'text-muted hover:text-ink'}`}><ListMusic className="size-[1.1rem]" /></button>
            <button type="button" onClick={() => { setQueueOpen(false); player.stop(); }} aria-label={t('music.stop')} title={t('music.stop')} className={`${round} hidden size-9 text-muted hover:text-ink sm:grid`}><X className="size-4" /></button>
          </div>
        </div>
      </div>
    </>
  );
}
