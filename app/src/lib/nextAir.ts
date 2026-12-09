/**
 * When a series' next episode airs, short: "today", "tomorrow", within a week the day ("Wed 9 Dec"),
 * further away the date ("14 Jan"). Nothing when no date is known or it has passed (the show page
 * gets a fresh date when it is opened). Same file in app/; own names instead of Intl, so phone, TV
 * and website show exactly the same.
 */
type Lang = 'en' | 'nl';

const NAMES: Record<Lang, { days: string[]; months: string[]; today: string; tomorrow: string }> = {
  en: {
    days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    today: 'today',
    tomorrow: 'tomorrow',
  },
  nl: {
    days: ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'],
    months: ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'],
    today: 'vandaag',
    tomorrow: 'morgen',
  },
};

export function nextAirDay(date: string | null | undefined, lang: Lang, now: Date = new Date()): string | null {
  const m = date ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) : null;
  if (!m) return null;
  const day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(day.getTime())) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  if (days < 0) return null;
  const n = NAMES[lang] ?? NAMES.en;
  if (days === 0) return n.today;
  if (days === 1) return n.tomorrow;
  const date_ = `${day.getDate()} ${n.months[day.getMonth()]}`;
  if (days < 7) return `${n.days[day.getDay()]} ${date_}`;
  return days >= 300 ? `${date_} ${day.getFullYear()}` : date_;
}
