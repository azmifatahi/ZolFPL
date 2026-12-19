import { CalendarDays, ChevronDown, Clock3, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { gameweek, matchStatus, type Dataset, type Round } from '../domain/model';
import { Countdown } from '../components/Deadline';
import { useLocale } from '../components/Locale';
import { MatchesList } from '../components/MatchesList';
import { Badge, Button, IconButton, Next, Prev } from '../components/ui';

export function Matches({ data, round, refresh, loading }: { data: Dataset; round: Round | null; refresh: () => void; loading: boolean }) {
  const { t, lang, fmt } = useLocale();
  const [selected, select] = useState(round?.id ?? 1);
  const [filter, setFilter] = useState<'all' | 'upcoming' | 'live' | 'finished'>('all');
  useEffect(() => { select(round?.id ?? 1); }, [data.season, round?.id]);
  const active = data.rounds.find(r => r.id === selected);
  const fixtures = data.matches.filter(m => m.round === selected);
  const visible = filter === 'all' ? fixtures : fixtures.filter(m => matchStatus(m) === filter);
  const indexes = data.rounds.map(r => r.id);
  const index = indexes.indexOf(selected);
  const live = fixtures.filter(m => matchStatus(m) === 'live').length;
  return <div className="page-flow">
    <header className="page-title"><div><div className="eyebrow"><CalendarDays size={15} />{t('الدوري الإنجليزي الممتاز', 'PREMIER LEAGUE')}</div><h1>{t('المباريات', 'Matches')}</h1><p>{t('جدول الجولة والنتائج بتوقيتك المحلي.', 'Fixtures and scores in your local time.')}</p></div>
      <Button variant="outline" disabled={loading} onClick={refresh}><RefreshCw size={16} className={loading ? 'spinning' : ''} />{t('حدّث البيانات', 'Refresh data')}</Button></header>
    <div className="match-round-bar card">
      <div className="round-control">
        <IconButton disabled={index < 1} label={t('الجولة السابقة', 'Previous gameweek')} onClick={() => select(indexes[index - 1])}><Prev /></IconButton>
        <div className="select-wrap"><select aria-label={t('اختر الجولة', 'Choose gameweek')} value={selected} onChange={e => select(Number(e.target.value))}>{data.rounds.map(r => <option key={r.id} value={r.id}>{gameweek(r.id, lang)}</option>)}</select><ChevronDown size={15} /></div>
        <IconButton disabled={index < 0 || index === indexes.length - 1} label={t('الجولة التالية', 'Next gameweek')} onClick={() => select(indexes[index + 1])}><Next /></IconButton>
      </div>
      {active && <div className="round-deadline"><Clock3 size={17} /><div><strong>{t('ديدلاين الجولة', 'Gameweek deadline')}</strong><br /><span>{fmt(active.deadline, { dateStyle: 'medium', timeStyle: 'short' })}</span></div>
        {Date.parse(active.deadline) > Date.now() && <Countdown deadline={active.deadline} compact />}</div>}
    </div>
    <section className="card matches-page-card">
      <div className="card-heading"><div className="heading-glyph"><CalendarDays size={21} /></div><div><h2>{gameweek(selected, lang)}</h2><p>{fixtures.length} {t('مباراة', 'fixtures')}</p></div>{data.mode === 'live' && live > 0 && <div className="card-link"><Badge tone="red" dot>{live} {t('مباشر', 'live')}</Badge></div>}</div>
      <div className="tab-filters" aria-label={t('فلتر حالة المباراة', 'Filter match status')}>
        {([['all', t('الكل', 'All matches')], ['live', t('مباشر', 'Live')], ['upcoming', t('قادمة', 'Upcoming')], ['finished', t('منتهية', 'Finished')]] as const).map(([id, label]) => <button type="button" className={filter === id ? 'selected' : ''} key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>)}
      </div>
      <MatchesList data={data} matches={visible} />
    </section>
  </div>;
}
