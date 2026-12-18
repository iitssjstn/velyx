import { useEffect, useRef, useState } from 'react';
import { Cast, Check, Monitor, MonitorSpeaker, Smartphone, Tablet, Tv, type LucideIcon } from 'lucide-react';
import { useT } from '../../i18n';
import type { MusicPlayer } from '../../lib/music-player';
import type { RemoteDevice, RemoteKind } from '../../lib/musicRemote';

const ICONS: Record<RemoteKind, LucideIcon> = { web: Monitor, phone: Smartphone, tablet: Tablet, tv: Tv };

/** The device that plays: this browser, or the one controlled from here. */
function playingOn(player: MusicPlayer): string | null {
  if (player.cast?.on) return player.cast.device ?? 'Chromecast';
  return player.remote?.name ?? null;
}

/** "Playing on Living room TV" above the controls while another device plays. */
export function PlayingOn({ player, className = '' }: { player: MusicPlayer; className?: string }) {
  const { t } = useT();
  const name = playingOn(player);
  if (!name) return null;
  const Icon = player.cast?.on ? Cast : ICONS[player.remote!.kind];
  return (
    <p className={`flex items-center gap-1.5 truncate text-xs font-medium text-accent ${className}`}>
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">{t('music.remote.playingOn', { name })}</span>
    </p>
  );
}

/** The button that opens the list of devices to play on (this browser and the profile's others). */
export function DeviceButton({ player, size = 'size-9', up = true }: { player: MusicPlayer; size?: string; up?: boolean }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const cast = player.cast;
  if (!player.devices.length && !cast?.supported) return null;
  const others = player.devices.filter((d) => !d.self);
  const self = player.devices.find((d) => d.self);
  const activeId = cast?.on ? null : (player.remote?.id ?? self?.id);
  const pick = (device: RemoteDevice) => {
    setOpen(false);
    player.pickDevice(device);
  };
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={t('music.remote.devices')}
        title={t('music.remote.devices')}
        className={`grid place-items-center rounded-full transition-colors ${size} ${player.remote || cast?.on ? 'text-accent' : 'text-muted hover:text-ink'}`}
      >
        <MonitorSpeaker className="size-[1.1rem]" />
      </button>
      {open && (
        <div role="menu" aria-label={t('music.remote.devices')} className={`absolute right-0 z-50 w-72 rounded-xl border border-line bg-surface p-2 shadow-2xl ${up ? 'bottom-full mb-2' : 'top-full mt-2'}`}>
          <p className="px-2 pt-1 pb-2 text-xs font-medium tracking-wide text-faint uppercase">{t('music.remote.devices')}</p>
          {[...(self ? [self] : []), ...others].map((device) => {
            const Icon = ICONS[device.kind];
            const active = device.id === activeId;
            const now = device.state?.track;
            return (
              <button
                key={device.id}
                type="button"
                role="menuitem"
                onClick={() => pick(device)}
                className={`flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-raised ${active ? 'text-accent' : ''}`}
              >
                <Icon className="size-5 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{device.self ? t('music.remote.thisDevice') : device.name}</span>
                  {!device.self && (
                    <span className="block truncate text-xs text-muted">{now ? `${now.title} · ${now.artist}` : t('music.remote.idle')}</span>
                  )}
                </span>
                {active && <Check className="size-4 shrink-0" aria-hidden />}
              </button>
            );
          })}
          {cast?.supported && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                player.toggleCast();
              }}
              className={`flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-raised ${cast.on ? 'text-accent' : ''}`}
            >
              <Cast className="size-5 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{cast.on ? (cast.device ?? 'Chromecast') : t('music.remote.chromecast')}</span>
                {cast.on && <span className="block truncate text-xs text-muted">{t('music.remote.castStop')}</span>}
              </span>
              {cast.on && <Check className="size-4 shrink-0" aria-hidden />}
            </button>
          )}
          {!others.length && <p className="px-2 py-2 text-xs text-muted">{t('music.remote.noOthers')}</p>}
        </div>
      )}
    </div>
  );
}
