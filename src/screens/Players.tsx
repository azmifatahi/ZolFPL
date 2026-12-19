import { ChartNoAxesColumnIncreasing, ChevronDown, Crosshair, Search, SlidersHorizontal, UsersRound, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { findTeam, money, positions, type Dataset, type Player, type Pos } from '../domain/model';
import { CompareDialog, FormBadge, searchMatch } from '../components/PlayerCards';
import { useLocale } from '../components/Locale';
import { Button, Crest, Empty, IconButton } from '../components/ui';
import { SquadTabs } from './Squad';

type Sort = 'points' | 'price' | 'form' | 'ownership' | 'xg' | 'xa';
export function Players({ data, round, draftCount, published, onPlayer }: { data: Dataset; round?: number; draftCount: number; published?: boolean; onPlayer: (id: number) => void }) {
  const { t, player, team, position } = useLocale();
  const [search, setSearch] = useState(''), [sort, setSort] = useState<Sort>('points'), [pos, setPos] = useState<'all' | Pos>('all');
  const [pick, setPick] = useState<number[]>([]), [comparison, setComparison] = useState(false), [limit, setLimit] = useState(25);
  const compare = pick.map(id => data.players.find(p => p.id === id)).filter((p): p is Player => !!p);
  const filtered = useMemo(() => data.players.filter(p => (pos === 'all' || p.pos === pos) && searchMatch(data, p, search))
    .sort((a, b) => (b[sort] ?? -1) - (a[sort] ?? -1) || a.id - b.id), [data, pos, search, sort]);
  const add = (id: number) => setPick(p => p.includes(id) ? p.filter(x => x !== id) : p.length < 4 ? [...p, id] : p);
  return <div className="page-flow">
    <header className="page-title"><div><div className="eyebrow"><Crosshair size={15} />{t('استكشف الأرقام', 'BEYOND THE SCORE')}</div><h1>{t('دليل اللاعبين', 'Player explorer')}</h1><p>{t('قارن الأرقام، شوف الجاهزية، واختَر بذكاء.', 'Compare the numbers, check availability and make your call.')}</p></div>
      <Button disabled={compare.length < 2} onClick={() => setComparison(true)}><ChartNoAxesColumnIncreasing size={18} />{t('قارن اللاعبين', 'Compare players')} <bdi>{compare.length}/4</bdi></Button></header>
    <SquadTabs current="players" count={draftCount} published={published} />
    <section className="card player-directory">
      <div className="player-toolbar"><div className="search-control"><Search size={18} /><input aria-label={t('البحث عن لاعب', 'Search for a player')} placeholder={t('ابحث عن لاعب أو نادٍ…', 'Search players or clubs…')} value={search} onChange={e => { setSearch(e.target.value); setLimit(25); }} />
        {!!search && <IconButton label={t('مسح البحث', 'Clear search')} onClick={() => setSearch('')}><X size={16} /></IconButton>}</div>
      <div className="select-wrap sort-players"><SlidersHorizontal size={16} /><select aria-label={t('ترتيب النتائج', 'Sort results')} value={sort} onChange={e => { setSort(e.target.value as Sort); setLimit(25); }}>
        <option value="points">{t('مجموع النقاط', 'Total points')}</option><option value="price">{t('السعر', 'Price')}</option><option value="form">{t('الفورم', 'Form')}</option>
        <option value="ownership">{t('الامتلاك', 'Ownership')}</option><option value="xg">xG</option><option value="xa">xA</option>
      </select><ChevronDown size={15} /></div></div>
      <div className="tab-filters"><button type="button" className={pos === 'all' ? 'selected' : ''} onClick={() => { setPos('all'); setLimit(25); }}>{t('كل المراكز', 'All positions')}</button>
        {positions.map(id => <button key={id} type="button" className={id === pos ? 'selected' : ''} onClick={() => { setPos(id); setLimit(25); }}>{position(id)}</button>)}</div>
      {compare.length > 0 && <div className="compare-chips">{compare.map(p => <button type="button" onClick={() => add(p.id)} key={p.id} aria-label={`${t('أزل', 'Remove')} ${player(p)}`}><Crest club={findTeam(data, p.club)} size={15} />{player(p)}<X size={14} /></button>)}</div>}
      {filtered.length === 0 ? <Empty icon={<UsersRound size={25} />} title={t('ما لقينا لاعبين', 'No players found')} detail={t('غيّر عبارة البحث أو فلتر المركز.', 'Change the search or position filter.')} /> : <div className="table-scroll"><table className="players-table"><thead><tr>
        <th scope="col">{t('قارن', 'Compare')}</th><th scope="col">{t('اللاعب', 'Player')}</th><th scope="col">{t('السعر', 'Price')}</th><th scope="col">{t('النقاط', 'Pts')}</th>
        <th scope="col" className="extra-col">{t('الفورم', 'Form')}</th><th scope="col" className="extra-col">{t('الامتلاك', 'Own.')}</th><th scope="col" className="extra-col">xG</th><th scope="col" className="extra-col">xA</th>
      </tr></thead><tbody>{filtered.slice(0, limit).map(p => <tr key={p.id} className={pick.includes(p.id) ? 'picked' : ''}>
        <td><input type="checkbox" checked={pick.includes(p.id)} disabled={pick.length >= 4 && !pick.includes(p.id)} aria-label={`${t('قارن', 'Compare')} ${player(p)}`} onChange={() => add(p.id)} /></td>
        <td><button type="button" className="table-player" onClick={() => onPlayer(p.id)}><Crest size={27} club={findTeam(data, p.club)} /><span><strong>{player(p)}</strong><small>{team(findTeam(data, p.club))} · {position(p.pos)}</small></span></button></td>
        <td><bdi>{money(p.price)}</bdi></td><td><bdi>{p.points}</bdi></td><td className="extra-col"><FormBadge value={p.form} /></td><td className="extra-col"><bdi>{p.ownership}%</bdi></td>
        <td className="extra-col"><bdi>{p.xg?.toFixed(2) ?? '—'}</bdi></td><td className="extra-col"><bdi>{p.xa?.toFixed(2) ?? '—'}</bdi></td>
      </tr>)}</tbody></table></div>}
      <div className="table-footer"><span>{Math.min(limit, filtered.length)} / {filtered.length} {t('لاعب', 'players')}</span>{filtered.length > limit && <Button variant="outline" onClick={() => setLimit(l => l + 25)}>{t('المزيد من اللاعبين', 'More players')}</Button>}</div>
    </section>
    {comparison && <CompareDialog data={data} players={compare} round={round} close={() => setComparison(false)} />}
  </div>;
}
