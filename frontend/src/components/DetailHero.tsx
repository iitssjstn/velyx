import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Layers } from 'lucide-react';
import type { CollectionRef } from '../lib/types';
import { imageUrl } from '../lib/format';
import { Artwork } from './Artwork';
import { useT } from '../i18n';
import { previewOf, type PreviewKind } from '../lib/preview';
import { DetailSkeleton } from './States';

/**
 * Signature layout for detail pages: a wide backdrop that fades into the page with the poster
 * overlapping its lower edge.
 */
export function DetailHero({ backdropPath, posterPath, title, children }: { backdropPath: string | null; posterPath: string | null; title: string; children: ReactNode }) {
  const src = imageUrl(backdropPath, 'w1280');
  return (
    <section className="relative">
      <div className="absolute inset-x-0 top-0 h-[26rem] overflow-hidden sm:h-[32rem]">
        {src ? (
          <img src={src} alt="" className="h-full w-full object-cover object-top opacity-60" />
        ) : (
          <div className="h-full w-full bg-[radial-gradient(80%_100%_at_70%_0%,color-mix(in_oklab,var(--color-accent)_25%,transparent),transparent_70%)]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/60 to-bg/10" />
        <div className="absolute inset-0 bg-gradient-to-r from-bg/80 via-transparent to-transparent" />
      </div>
      <div className="relative flex flex-col gap-6 px-4 pt-40 sm:flex-row sm:items-end sm:gap-10 sm:px-8 sm:pt-56">
        <div className="w-36 shrink-0 overflow-hidden rounded-[var(--radius-card)] shadow-[0_24px_60px_-20px_rgba(0,0,0,0.8)] ring-1 ring-white/10 sm:w-56">
          <Artwork path={posterPath} size="w342" title={title} eager />
        </div>
        <div className="min-w-0 flex-1 pb-1">{children}</div>
      </div>
    </section>
  );
}

export function MetaList({ items }: { items: Array<ReactNode | null | undefined | false> }) {
  const list = items.filter(Boolean);
  if (!list.length) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
      {list.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

/** "AL" for all ages, otherwise "12+": the same on every title, whatever country the rating came from. */
export function ageLabel(minAge: number | null | undefined): string | null {
  if (minAge === null || minAge === undefined) return null;
  return minAge === 0 ? 'AL' : `${minAge}+`;
}

/** The age rating as a small outlined label; the rating as TMDB gives it ("US PG-13") on hover. */
export function AgeRating({ minAge, certification }: { minAge: number | null | undefined; certification?: string | null }) {
  const { t } = useT();
  const label = ageLabel(minAge);
  if (!label) return null;
  return (
    <span className="rounded border border-line px-1.5 py-px text-xs font-semibold text-ink/80" title={certification ?? undefined} aria-label={t('library.ageRating', { rating: label })}>
      {label}
    </span>
  );
}

/** "Part of …" links to the collections an item belongs to. */
export function CollectionLinks({ collections }: { collections: CollectionRef[] }) {
  const { t } = useT();
  if (!collections.length) return null;
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
      <Layers className="size-4" aria-hidden />
      {t('library.partOf')}
      {collections.map((c, i) => (
        <span key={c.id}>
          <Link to={`/collections/${c.id}`} className="text-ink/90 underline decoration-line underline-offset-4 hover:decoration-accent">
            {c.name}
          </Link>
          {i < collections.length - 1 && ','}
        </span>
      ))}
    </p>
  );
}

/**
 * A movie's or show's page while it loads: what the card it was opened from already showed (title,
 * poster, backdrop) stands there at once; without that, the grey shape of the page.
 */
export function DetailLoading({ kind, id }: { kind: PreviewKind; id: number }) {
  const { t } = useT();
  const preview = previewOf(kind, id);
  if (!preview) return <DetailSkeleton />;
  return (
    <div role="status" aria-label={t('common.loading')} aria-busy="true">
      <DetailHero backdropPath={preview.backdropPath} posterPath={preview.posterPath} title={preview.title}>
        <h1 className="font-display text-4xl leading-[1.05] font-semibold tracking-tight sm:text-5xl">{preview.title}</h1>
        <div className="mt-4 h-4 w-1/2 max-w-xs animate-pulse rounded-lg bg-raised/70" />
        <div className="mt-6 flex gap-3">
          <div className="h-12 w-40 animate-pulse rounded-full bg-raised/70" />
          <div className="size-12 animate-pulse rounded-full bg-raised/70" />
          <div className="size-12 animate-pulse rounded-full bg-raised/70" />
        </div>
      </DetailHero>
    </div>
  );
}
