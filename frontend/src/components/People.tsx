import { Link } from 'react-router-dom';
import type { Person } from '../lib/types';
import { imageUrl } from '../lib/format';
import { personHref } from '../lib/person';
import { useT } from '../i18n';
import { Shelf } from './Shelf';

export function CastRow({ cast }: { cast: Person[] }) {
  const { t } = useT();
  if (!cast.length) return null;
  return (
    // A shelf like the ones on Home: with scroll buttons, since the row has no visible scroll bar.
    <div className="mt-12">
      <Shelf title={t('library.cast')}>
        {cast.map((p) => {
          const src = imageUrl(p.profilePath, 'w185');
          const href = personHref(p.tmdbId);
          const body = (
            <>
              {src ? (
                <img src={src} alt="" loading="lazy" className="aspect-square w-28 rounded-full bg-raised object-cover ring-1 ring-white/5 transition duration-300 group-hover:-translate-y-1 group-hover:shadow-lift group-hover:ring-accent/60 group-focus-visible:ring-2 group-focus-visible:ring-accent" />
              ) : (
                <div className="grid aspect-square w-28 place-items-center rounded-full bg-raised font-display text-2xl text-muted ring-1 ring-white/5 transition duration-300 group-hover:-translate-y-1 group-hover:ring-accent/60 group-focus-visible:ring-2 group-focus-visible:ring-accent" aria-hidden="true">
                  {p.name
                    .split(' ')
                    .map((n) => n[0])
                    .slice(0, 2)
                    .join('')}
                </div>
              )}
              <p className="mt-2 truncate text-center text-sm font-medium">{p.name}</p>
              {p.role && <p className="truncate text-center text-xs text-faint">{p.role}</p>}
            </>
          );
          return href ? (
            <Link key={`${p.id}-${p.role}`} to={href} aria-label={t('person.open', { name: p.name })} className="group block w-28 shrink-0 snap-start focus-visible:outline-none">
              {body}
            </Link>
          ) : (
            <div key={`${p.id}-${p.role}`} className="w-28 shrink-0 snap-start">
              {body}
            </div>
          );
        })}
      </Shelf>
    </div>
  );
}
