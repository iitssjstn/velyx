import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { api } from '../lib/api';
import { imageUrl } from '../lib/format';
import { personTitleHref, socialLinks, type PersonDetails, type PersonTitle } from '../lib/person';
import { Artwork } from '../components/Artwork';
import { ErrorState, PageLoader } from '../components/States';
import { intlLocale, useT, type MessageKey } from '../i18n';
import { NotFoundPage } from './NotFound';

const DEPARTMENTS = ['Acting', 'Directing', 'Writing', 'Production', 'Sound', 'Camera', 'Editing', 'Creator'];

function longDate(d: string): string {
  const parsed = new Date(`${d}T12:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? d : parsed.toLocaleDateString(intlLocale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** A person from a cast: who they are, where they are from, their accounts, and what they played in. */
export function PersonPage() {
  const { t } = useT();
  const { id = '' } = useParams();
  const tmdbId = /^\d{1,10}$/.test(id) ? Number(id) : null;
  const [expanded, setExpanded] = useState(false);
  const q = useQuery({ queryKey: ['person', tmdbId], queryFn: () => api.get<PersonDetails>(`/api/people/${tmdbId}`), enabled: tmdbId !== null, staleTime: 10 * 60_000, retry: false });
  const seerr = useQuery({ queryKey: ['seerr', 'status'], queryFn: () => api.get<{ enabled: boolean }>('/api/seerr'), staleTime: 5 * 60_000 });
  const canRequest = Boolean(seerr.data?.enabled);

  if (tmdbId === null) return <NotFoundPage />;
  if (q.isLoading) return <PageLoader />;
  if (q.error) {
    if ((q.error as { status?: number }).status === 404) return <NotFoundPage />;
    return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  }
  const p = q.data!;
  const photo = imageUrl(p.profilePath, 'w500');
  const socials = socialLinks(p.socials);
  const department = p.knownFor && DEPARTMENTS.includes(p.knownFor) ? t(`person.departments.${p.knownFor}` as MessageKey) : p.knownFor;
  const bio = p.biography ?? '';
  const long = bio.length > 600;

  return (
    <div className="w-full px-4 pt-8 pb-16 sm:px-8">
      <div className="flex flex-col gap-8 md:flex-row">
        <div className="mx-auto w-48 shrink-0 md:mx-0 md:w-64">
          {photo ? (
            <img src={photo} alt="" className="aspect-[2/3] w-full rounded-[var(--radius-card)] bg-raised object-cover ring-1 ring-white/5" />
          ) : (
            <div className="grid aspect-[2/3] w-full place-items-center rounded-[var(--radius-card)] bg-raised font-display text-5xl text-muted" aria-hidden="true">
              {p.name.split(' ').map((n) => n[0]).slice(0, 2).join('')}
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">{p.name}</h1>
          <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            {department && (
              <>
                <dt className="text-muted">{t('person.knownFor')}</dt>
                <dd>{department}</dd>
              </>
            )}
            {p.birthday && (
              <>
                <dt className="text-muted">{t('person.born')}</dt>
                <dd>
                  {longDate(p.birthday)}
                  {p.age !== null && !p.deathday && <span className="text-muted"> ({t('person.age', { age: p.age })})</span>}
                </dd>
              </>
            )}
            {p.deathday && (
              <>
                <dt className="text-muted">{t('person.died')}</dt>
                <dd>
                  {longDate(p.deathday)}
                  {p.age !== null && <span className="text-muted"> ({t('person.ageAtDeath', { age: p.age })})</span>}
                </dd>
              </>
            )}
            {p.placeOfBirth && (
              <>
                <dt className="text-muted">{t('person.from')}</dt>
                <dd>{p.placeOfBirth}</dd>
              </>
            )}
          </dl>
          {socials.length > 0 && (
            <div className="mt-5" aria-label={t('person.socials')}>
              <ul className="flex flex-wrap gap-2">
                {socials.map((s) => (
                  <li key={s.key}>
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-outline px-3 py-1.5 text-sm transition hover:border-accent hover:text-accent focus-visible:outline-2 focus-visible:outline-accent">
                      {s.name}
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <section className="mt-6 max-w-3xl">
            <h2 className="mb-2 font-display text-lg font-semibold">{t('person.biography')}</h2>
            {bio ? (
              <>
                <p className={`whitespace-pre-line text-sm leading-relaxed text-muted ${long && !expanded ? 'line-clamp-6' : ''}`}>{bio}</p>
                {long && (
                  <button type="button" onClick={() => setExpanded((v) => !v)} className="mt-2 text-sm font-medium text-accent hover:underline">
                    {expanded ? t('person.showLess') : t('person.showMore')}
                  </button>
                )}
              </>
            ) : (
              <p className="text-sm text-faint">{t('person.noBiography')}</p>
            )}
          </section>
          {!p.complete && <p className="mt-4 text-sm text-amber">{t('person.incomplete')}</p>}
        </div>
      </div>

      {p.library.length > 0 && <TitleGrid title={t('person.inLibrary')} titles={p.library} canRequest={canRequest} />}
      {p.other.length > 0 && <TitleGrid title={t('person.other')} hint={canRequest ? t('person.otherHint') : t('person.otherNoRequests')} titles={p.other} canRequest={canRequest} />}
    </div>
  );
}

function TitleGrid({ title, hint, titles, canRequest }: { title: string; hint?: string; titles: PersonTitle[]; canRequest: boolean }) {
  return (
    <section className="mt-12">
      <h2 className="font-display text-xl font-semibold tracking-tight">{title}</h2>
      {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
      <ul className="mt-4 grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8">
        {titles.map((item) => {
          const href = personTitleHref(item, canRequest);
          const body = (
            <>
              <div className="overflow-hidden rounded-[var(--radius-card)] ring-1 ring-white/5 transition duration-300 group-hover:-translate-y-1 group-hover:shadow-lift group-hover:ring-accent/60 group-focus-visible:ring-2 group-focus-visible:ring-accent">
                <Artwork path={item.posterPath} title={item.title} />
              </div>
              <p className="mt-2 truncate text-sm font-medium">{item.title}</p>
              <p className="truncate text-xs text-faint">{[item.year, item.role].filter(Boolean).join(' · ')}</p>
            </>
          );
          return (
            <li key={`${item.type}-${item.tmdbId}-${item.id ?? ''}`}>
              {href ? (
                <Link to={href} className="group block focus-visible:outline-none">
                  {body}
                </Link>
              ) : (
                <div>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
