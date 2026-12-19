import { Plus } from 'lucide-react';
import { findPlayer, findTeam, positions, quotas, type Dataset, type Player, type Pos, type Squad } from '../domain/model';
import { type LineupSelection, squadLineup } from '../domain/analysis';
import { useLocale } from './Locale';
import { Jersey } from './ui';

export function Pitch({ data, squad, round, onPlayer, onAdd, lineup: supplied }: {
  data: Dataset; squad: Squad; round: number; onPlayer: (id: number) => void; onAdd?: (pos: Pos) => void; lineup?: LineupSelection;
}) {
  const { t, player, position } = useLocale();
  const lineup = supplied ?? squadLineup(data, squad, round);
  const all = squad.ids.map(id => findPlayer(data, id)).filter((p): p is Player => !!p);
  const complete = lineup.xi.length === 11 && all.length === 15;
  const field = complete ? lineup.xi : all;
  const item = (p: Player) => <button type="button" className="pitch-player" onClick={() => onPlayer(p.id)} key={p.id}>
    <span className="pitch-kit"><Jersey club={findTeam(data, p.club)} size={43} />
      {lineup.captain?.id === p.id && <i className="captain-flag" aria-label={t('كابتن', 'Captain')}>C</i>}{lineup.vice?.id === p.id && <i className="captain-flag vice-flag" aria-label={t('نائب', 'Vice captain')}>V</i>}
      {p.chance != null && p.chance < 100 && <i className="risk-flag" aria-label={t('خطر غياب', 'Injury risk')}>!</i>}</span>
    <strong>{player(p)}</strong><small dir="ltr">{findTeam(data, p.club)?.short}</small>
  </button>;
  return <div className="pitch-frame">
    <div className="pitch-header"><span>{t('الملعب', 'THE PITCH')}</span><strong dir="ltr">{complete ? lineup.formation : `${all.length}/15`}</strong></div>
    <div className="pitch">
      <svg className="pitch-lines" viewBox="0 0 490 480" preserveAspectRatio="none" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.4">
        <rect x="11" y="10" width="468" height="460" rx="5" /><path d="M11 240h468M150 10v86h190V10M201 10v34h88V10M150 470v-86h190v86M201 470v-34h88v34M195 96a57 57 0 0 0 100 0M195 384a57 57 0 0 1 100 0" /><circle cx="245" cy="240" r="53" /><circle cx="245" cy="240" r="3" fill="currentColor" />
      </g></svg>
      {positions.map(pos => <div className="pitch-row" aria-label={position(pos)} key={pos}>{field.filter(p => p.pos === pos).map(item)}
        {!complete && onAdd && all.filter(p => p.pos === pos).length < quotas[pos] && <button type="button" className="pitch-empty" aria-label={`${t('أضف', 'Add')} ${position(pos)}`} onClick={() => onAdd(pos)}><span><Plus size={20} /></span><small>{position(pos)}</small></button>}
      </div>)}
    </div>
    {complete && <div className="bench"><div className="bench-label">{t('دكة البدلاء', 'BENCH')}</div><div className="bench-players">{lineup.bench.map(item)}</div></div>}
  </div>;
}
