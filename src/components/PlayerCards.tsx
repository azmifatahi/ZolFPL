import { ArrowDownRight, ArrowUpRight, Check, Crosshair, Info, Newspaper, Plus, Search, TrendingUp, X } from 'lucide-react';
import { useMemo, useState, type CSSProperties } from 'react';
import { availability, clubMatches, estimate, expectedMinutes, fdr, otherClub, pricePressure, round1 } from '../domain/analysis';
import { findTeam, money, positions, type Dataset, type Player, type Pos } from '../domain/model';
import { NEWS, openExternal } from '../services/platform';
import { useLocale } from './Locale';
import { Badge, Button, Crest, Dialog, Empty, IconButton, Jersey } from './ui';

export const normalizeSearch = (value: string) => value.toLowerCase().normalize('NFKD').replace(/\p{Diacritic}/gu, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').trim();
export function searchMatch(data: Dataset, p: Player, query: string) {
  const club = findTeam(data, p.club);
  return normalizeSearch(`${p.name} ${p.ar} ${club?.name ?? ''} ${club?.ar ?? ''} ${club?.short ?? ''}`).includes(normalizeSearch(query));
}
export function FormBadge({ value }: { value: number }) { return <span className={`form-badge ${value >= 5 ? 'good' : value < 2.5 ? 'low' : ''}`} dir="ltr">{round1(value)}</span>; }
export function PriceTrend({ player }: { player: Player }) {
  const { t } = useLocale();
  const pressure = pricePressure(player);
  return pressure === 'up' ? <Badge><ArrowUpRight size={13} />{t('ضغط صعود', 'Upward pressure')}</Badge> : pressure === 'down'
    ? <Badge tone="red"><ArrowDownRight size={13} />{t('ضغط نزول', 'Downward pressure')}</Badge>
    : <Badge tone="neutral">{pressure === 'unknown' ? t('لا بيانات', 'No data') : t('مستقر تقريباً', 'Roughly steady')}</Badge>;
}
export function PlayerDialog({ data, p, round, close, actions }: { data: Dataset; p: Player; round?: number; close: () => void; actions?: React.ReactNode }) {
  const { t, lang, team, player, position, fmt } = useLocale();
  const club = findTeam(data, p.club), avail = availability(p), fixtures = round ? clubMatches(data, p.club, round) : [];
  const notes = data.press.filter(note => note.playerCode === p.code && Date.parse(note.publishedAt) <= Date.now() + 300_000).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const metrics = [
    [t('السعر', 'Price'), money(p.price)], [t('النقاط', 'Total points'), p.points], [t('الفورم', 'Form'), round1(p.form)],
    [t('الامتلاك', 'Ownership'), `${round1(p.ownership)}%`], ['xG', p.xg?.toFixed(2) ?? '—'], ['xA', p.xa?.toFixed(2) ?? '—'],
    [t('الدقائق المتوقعة', 'Expected mins'), round ? expectedMinutes(p, fixtures.filter(m => m.kickoff).length, round) : '—'],
    [t('نقاط متوقعة', 'Projected pts'), round ? round1(estimate(data, p, round)) : '—'],
  ];
  return <Dialog title={t('بطاقة اللاعب', 'Player profile')} close={close} wide>
    <div className="player-hero"><div className="player-hero-shirt"><Jersey club={club} size={62} /></div><div><h3>{player(p)}</h3><p>{team(club)} · {position(p.pos)}</p></div>
      <Badge tone={avail >= 0.9 ? 'mint' : avail >= 0.5 ? 'sand' : 'red'} dot>{avail >= 0.9 ? t('جاهز', 'Available') : avail >= 0.5 ? t('جاهزية مشكوك فيها', 'Doubtful') : t('غير جاهز', 'Unlikely')}</Badge></div>
    <div className="metric-grid">{metrics.map(([label, value]) => <div key={label}><span>{label}</span><strong dir="ltr">{value}</strong></div>)}</div>
    <div className="detail-row"><div><TrendingUp size={17} /><strong>{t('اتجاه السعر', 'Price trend')}</strong></div><PriceTrend player={p} /></div>
    <p className="help-text">{t('اتجاه السعر مبني على صافي انتقالات الجولة، لا يتنبأ بموعد أو قيمة تغيّر السعر. الدقائق والنقاط تقديرات وليست رسمية.', 'Transfer balance indicates price pressure, not a confirmed change or time. Minutes and points are estimates, not official figures.')}</p>
    {fixtures.length > 0 && <div className="detail-row"><div><Crosshair size={17} /><strong>{t('خصوم الجولة (FDR)', 'Gameweek opponents (FDR)')}</strong></div>
      <div className="inline-badges">{fixtures.map(m => <Badge key={m.id} tone={fdr(m, p.club) >= 4 ? 'sand' : 'mint'}>{team(findTeam(data, otherClub(m, p.club)))} · {fdr(m, p.club)}/5</Badge>)}</div></div>}
    <div className="news-box"><div className="detail-row"><div><Newspaper size={18} /><strong>{t('الجاهزية والمؤتمرات', 'Availability & press notes')}</strong></div>
      <span className="muted" dir="ltr">{p.chance == null ? '—' : `${p.chance}%`}</span></div>
      {p.news && <p className="player-news" dir="auto">{p.news} {p.newsAt && <small>· {fmt(p.newsAt, { dateStyle: 'medium' })}</small>}</p>}
      {notes.length > 0 ? notes.slice(0, 3).map(note => <p className="press-note" key={`${note.publishedAt}:${note.sourceUrl}`}>{note[lang]} <button type="button" className="text-link" onClick={() => void openExternal(note.sourceUrl)}>{t('المصدر', 'Source')}</button> <small>· {fmt(note.publishedAt, { dateStyle: 'medium' })}</small></p>)
        : <p>{t('لا يوجد ملخص صحفي موثّق لهذا اللاعب في التطبيق حالياً.', 'No verified press note for this player is available in the app yet.')}</p>}
      <button type="button" className="text-link" onClick={() => void openExternal(NEWS)}>{t('أخبار الدوري الرسمية', 'Official league news')}</button>
    </div>
    {actions && <div className="dialog-actions">{actions}</div>}
  </Dialog>;
}

const graphColors = ['var(--accent)', '#d39a26', '#7881cc', '#d06476'];
export function CompareDialog({ data, players, round, close }: { data: Dataset; players: Player[]; round?: number; close: () => void }) {
  const { t, player, team } = useLocale();
  const rows: { label: string; value: (p: Player) => number | null; format?: (n: number) => string }[] = [
    { label: t('سعر السوق', 'Market price'), value: p => p.price, format: money },
    { label: t('مجموع النقاط', 'Total points'), value: p => p.points, format: String },
    { label: t('الفورم', 'Form'), value: p => p.form }, { label: t('الامتلاك', 'Ownership'), value: p => p.ownership, format: n => `${round1(n)}%` },
    { label: 'xG', value: p => p.xg }, { label: 'xA', value: p => p.xa },
    { label: t('الدقائق المتوقعة', 'Expected minutes'), value: p => round ? expectedMinutes(p, clubMatches(data, p.club, round).filter(m => m.kickoff).length, round) : null, format: String },
    { label: t('نقاط الجولة المتوقعة', 'Projected points'), value: p => round ? estimate(data, p, round) : null },
  ];
  return <Dialog title={t('مقارنة اللاعبين', 'Compare players')} subtitle={t('القيم داخل كل مقياس على نفس المقياس البصري.', 'Bars are scaled independently for each metric.')} close={close} wide>
    <div className="compare-legend">{players.map((p, i) => <div key={p.id}><span style={{ background: graphColors[i] }} /><div><strong>{player(p)}</strong><small>{team(findTeam(data, p.club))}</small></div></div>)}</div>
    <div className="charts">{rows.map(({ label, value, format = round1 }) => {
      const largest = Math.max(0.0001, ...players.map(p => value(p) ?? 0));
      return <section className="chart-metric" key={label} aria-label={label}><h3>{label}</h3>{players.map((p, i) => {
        const n = value(p), display = n == null ? '—' : format(n);
        return <div className="chart-row" key={p.id} aria-label={`${player(p)}: ${display}`}><span className="chart-bar" style={{ '--bar': `${Math.max(0, (n ?? 0) * 100 / largest)}%`, '--bar-color': graphColors[i] } as CSSProperties}><i /></span><strong dir="ltr">{display}</strong></div>;
      })}</section>;
    })}</div>
  </Dialog>;
}

export function PlayerPicker({ data, close, only, exclude, add, error, selected }: {
  data: Dataset; close: () => void; only?: Pos; exclude: number[]; add: (p: Player) => void; error?: string; selected?: Player;
}) {
  const { t, player, team, position } = useLocale();
  const [search, setSearch] = useState('');
  const [pos, setPos] = useState<Pos | 'all'>(only ?? 'all');
  const [limit, setLimit] = useState(40);
  const matches = useMemo(() => data.players.filter(p => (pos === 'all' || pos === p.pos) && searchMatch(data, p, search)).sort((a, b) => b.points - a.points), [data, pos, search]);
  return <Dialog title={selected ? `${t('استبدال', 'Replace')} ${player(selected)}` : t('إضافة لاعب', 'Add a player')} subtitle={t('اختَر من اللاعبين المتاحين، وخلّي عينك على ميزانيتك.', 'Choose an available player and keep an eye on your budget.')} close={close} wide>
    <div className="search-control"><Search size={18} /><input value={search} onChange={e => { setSearch(e.target.value); setLimit(40); }} placeholder={t('ابحث باسم لاعب أو نادٍ…', 'Search for a player or club…')} aria-label={t('ابحث عن لاعب', 'Search players')} />
      {!!search && <IconButton label={t('مسح البحث', 'Clear search')} onClick={() => setSearch('')}><X size={16} /></IconButton>}</div>
    {!only && <div className="tab-filters"><button type="button" className={pos === 'all' ? 'selected' : ''} onClick={() => { setPos('all'); setLimit(40); }}>{t('الكل', 'All')}</button>
      {positions.map(id => <button key={id} type="button" className={pos === id ? 'selected' : ''} onClick={() => { setPos(id); setLimit(40); }}>{position(id)}</button>)}</div>}
    {error && <div className="notice error" role="alert"><Info size={17} />{error}</div>}
    <div className="picker-list">{matches.slice(0, limit).map(p => {
      const added = exclude.includes(p.id);
      return <div className="picker-row" key={p.id}><Crest club={findTeam(data, p.club)} size={29} /><div><strong>{player(p)}</strong><small>{team(findTeam(data, p.club))} · {position(p.pos)}</small></div>
        <span className="picker-value" dir="ltr">{money(p.price)}</span><IconButton disabled={added} label={added ? `${player(p)} ${t('موجود بالفعل', 'already added')}` : `${t('أضف', 'Add')} ${player(p)}`} onClick={() => add(p)}>{added ? <Check size={17} /> : <Plus size={19} />}</IconButton></div>;
    })}</div>
    {!matches.length && <Empty icon={<Search size={22} />} title={t('ما لقينا لاعب بهذا الاسم', 'No players found')} />}
    {matches.length > limit && <Button variant="outline" onClick={() => setLimit(l => l + 40)}>{t('اعرض المزيد', 'Show more')}</Button>}
  </Dialog>;
}
