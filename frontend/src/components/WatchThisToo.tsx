import { Play, X } from 'lucide-react';
import type { MovieSuggestion } from '../lib/types';
import { formatRuntime, imageUrl } from '../lib/format';
import { useT } from '../i18n';

/**
 * At the end of a movie (while the picture shrinks into a corner and the credits play there): a
 * movie to watch next, as the card of the next episode. *Play* starts it (never on its own: it is
 * another movie than the one chosen); *Watch credits* brings the picture back; ✕ goes back to the
 * movie's page. Without a suggestion only the buttons.
 */
export function WatchThisToo({ suggestion, onPlay, onStay, onBack }: { suggestion: MovieSuggestion | null; onPlay: () => void; onStay: () => void; onBack: () => void }) {
  const { t } = useT();
  const picture = suggestion ? imageUrl(suggestion.backdropPath ?? suggestion.posterPath, 'w780') : null;
  const facts = suggestion ? [t('player.watchThisToo'), suggestion.year, formatRuntime(suggestion.runtime)].filter(Boolean).join(' · ') : '';
  return (
    <div role="dialog" aria-label={t('player.watchThisToo')} onClick={(e) => e.stopPropagation()} className="absolute inset-x-4 bottom-6 z-20 animate-rise sm:inset-x-auto sm:right-10 sm:bottom-10 sm:w-[32rem]">
      {suggestion && (
        <div className="overflow-hidden rounded-xl bg-black/80 shadow-2xl ring-1 ring-white/10 backdrop-blur">
          {picture && (
            <button type="button" onClick={onPlay} aria-label={t('player.playName', { name: suggestion.title })} className="group relative block aspect-video w-full bg-raised [@media(max-height:500px)]:hidden">
              <img src={picture} alt="" className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]" />
              <span className="absolute inset-0 grid place-items-center bg-black/15 transition group-hover:bg-black/5">
                <span className="grid size-14 place-items-center rounded-full border-2 border-white bg-black/50 text-white shadow-lg transition group-hover:scale-110 sm:size-16">
                  <Play className="size-7 translate-x-0.5 fill-current" />
                </span>
              </span>
            </button>
          )}
          <div className="p-4">
            <p className="text-xs text-white/60">{facts}</p>
            <p className="truncate font-semibold sm:text-lg">{suggestion.title}</p>
            {suggestion.overview && <p className="mt-1 line-clamp-2 text-xs text-white/70 sm:line-clamp-3 sm:text-sm">{suggestion.overview}</p>}
          </div>
        </div>
      )}
      <div className="mt-3 flex gap-3">
        {suggestion && (
          <button type="button" onClick={onPlay} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-md bg-white text-sm font-semibold whitespace-nowrap text-black shadow-lg transition hover:bg-[#e6e6e6] sm:text-lg">
            <Play className="hidden size-5 fill-current sm:block" /> {t('player.play')}
          </button>
        )}
        <button type="button" onClick={onStay} className="h-12 flex-1 rounded-md bg-[#5a5a5a] px-3 text-sm font-semibold whitespace-nowrap text-white shadow-lg transition hover:bg-[#6a6a6a] sm:px-4 sm:text-lg">
          {t('player.watchCredits')}
        </button>
        <button type="button" onClick={onBack} className="grid h-12 w-12 shrink-0 place-items-center rounded-md bg-[#5a5a5a] text-white shadow-lg transition hover:bg-[#6a6a6a]" aria-label={t('player.backToMovie')} title={t('player.backToMovie')}>
          <X className="size-5" />
        </button>
      </div>
    </div>
  );
}
