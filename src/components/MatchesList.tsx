import { CalendarDays, CircleDot, Clock3, MapPin } from 'lucide-react';
import { useState } from 'react';
import { findTeam, gameweek, matchSort, matchStatus, type Dataset, type Match } from '../domain/model';
import { useLocale } from './Locale';
import { Badge, Crest, Dialog, Empty } from './ui';

export function MatchStatus({ match, showLive }: { match: Match; showLive: boolean }) {
  const { t, fmt } = useLocale();
  const status = matchStatus(match);
  if (status === 'live') return showLive ? <Badge dot tone="red">{t('مباشر', 'Live')}</Badge> : <Badge tone="sand">{t('آخر نتيجة مسجَّلة', 'Last known score')}</Badge>;
  if (status === 'finished') return <Badge tone="neutral">{t('انتهت', 'FT')}</Badge>;
  if (!match.kickoff) return <Badge tone="sand">{t('لم يُحدد', 'TBD')}</Badge>;
  return <span className="fixture-time" dir="ltr">{fmt(match.kickoff, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</span>;
}
export function MatchDialog({ data, match, close }: { data: Dataset; match: Match; close: () => void }) {
  const { t, lang, team, fmt } = useLocale();
  const home = findTeam(data, match.home), away = findTeam(data, match.away);
  return <Dialog title={t('تفاصيل المباراة', 'Match details')} subtitle={gameweek(match.round, lang)} close={close}>
    <div className="match-detail">
      <div><Crest club={home} size={52} /><strong>{team(home)}</strong><small>{t('صاحب الأرض', 'Home')}</small></div>
      <div><MatchStatus match={match} showLive={data.mode === 'live'} />{match.homeScore != null && match.awayScore != null && <strong className="fixture-score">{match.homeScore} – {match.awayScore}</strong>}</div>
      <div><Crest club={away} size={52} /><strong>{team(away)}</strong><small>{t('الضيف', 'Away')}</small></div>
    </div>
    <div className="info-block"><Clock3 size={18} /><div><strong>{t('موعد المباراة', 'Kickoff')}</strong><p>{match.kickoff ? fmt(match.kickoff, { dateStyle: 'full', timeStyle: 'short' }) : t('لم يُحدد الموعد بعد.', 'Kickoff has not been set.')}</p></div></div>
    <div className="info-block"><CircleDot size={18} /><div><strong>{t('صعوبة المباراة (FDR)', 'Fixture Difficulty (FDR)')}</strong><p>{team(home)}: <b>{match.homeFdr}/5</b> · {team(away)}: <b>{match.awayFdr}/5</b></p></div></div>
    {data.mode === 'demo' && <p className="muted">{t('مباراة توضيحية ضمن الوضع التجريبي.', 'An illustrative fixture in demo mode.')}</p>}
  </Dialog>;
}
export function MatchesList({ data, matches, compact = false, groups = true }: { data: Dataset; matches: Match[]; compact?: boolean; groups?: boolean }) {
  const { t, team, fmt } = useLocale();
  const [selected, select] = useState<number | null>(null);
  const sorted = [...matches].sort(matchSort);
  const day = (m?: Match) => m?.kickoff ? fmt(m.kickoff, { weekday: 'long', month: 'long', day: 'numeric' }) : t('مواعيد غير محددة', 'Kickoff to be confirmed');
  const active = data.matches.find(m => m.id === selected);
  if (!sorted.length) return <Empty icon={<CalendarDays size={23} />} title={t('لا توجد مباريات هنا', 'No matches here')} detail={t('جرّب فلتر مختلف أو اختر جولة ثانية.', 'Try another filter or gameweek.')} />;
  return <div className={`fixtures-list ${compact ? 'compact-fixtures' : ''}`}>
    {sorted.map((m, i) => {
      const home = findTeam(data, m.home), away = findTeam(data, m.away);
      return <div className="fixture-wrap" key={m.id}>
        {groups && (i === 0 || day(m) !== day(sorted[i - 1])) && <div className="fixture-day"><CalendarDays size={13} />{day(m)}{!compact && <small><MapPin size={12} />{t('بتوقيتك المحلي', 'Local time')}</small>}</div>}
        <button type="button" className="fixture-row" onClick={() => select(m.id)} aria-label={`${team(home)} — ${team(away)}`}>
          <span className="fixture-club home"><Crest club={home} size={25} /><span>{team(home)}</span></span>
          <span className="fixture-center">{m.homeScore != null && m.awayScore != null && <strong className="fixture-score"><bdi>{m.homeScore}</bdi><span>–</span><bdi>{m.awayScore}</bdi></strong>}<MatchStatus match={m} showLive={data.mode === 'live'} /></span>
          <span className="fixture-club away"><Crest club={away} size={25} /><span>{team(away)}</span></span>
        </button>
      </div>;
    })}
    {active && <MatchDialog data={data} match={active} close={() => select(null)} />}
  </div>;
}
