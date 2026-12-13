import { useState } from 'react';
import { Heart } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useT } from '../../i18n';
import { musicApi } from '../../lib/music';
import { toast } from '../Toast';

/** The heart on an album, artist or track: changes at once, goes back when the server says no. */
export function FavoriteToggle({ kind, id, favorite, className = '' }: { kind: 'track' | 'album' | 'artist'; id: number; favorite: boolean; className?: string }) {
  const { t } = useT();
  const client = useQueryClient();
  const [on, setOn] = useState(favorite);
  const [shown, setShown] = useState(favorite);
  if (shown !== favorite) {
    setShown(favorite);
    setOn(favorite);
  }
  const flip = async () => {
    const next = !on;
    setOn(next);
    try {
      await musicApi.favorite(kind, id, next);
      void client.invalidateQueries({ queryKey: ['music'] });
    } catch (err) {
      setOn(!next);
      toast.error(err);
    }
  };
  const label = on ? t('music.unfavorite') : t('music.favorite');
  return (
    <button type="button" onClick={() => void flip()} aria-pressed={on} aria-label={label} title={label} className={`grid size-9 shrink-0 place-items-center rounded-full transition-colors hover:bg-raised ${on ? 'text-accent' : 'text-muted hover:text-ink'} ${className}`}>
      <Heart className="size-[1.1rem]" fill={on ? 'currentColor' : 'none'} />
    </button>
  );
}
