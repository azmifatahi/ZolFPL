import { Activity, ArrowLeftRight, CalendarDays, ChevronUp, CircleCheck, Coins, Crown, Radar, Shirt, Sparkles, Wallet } from 'lucide-react';
import { useMemo } from 'react';
import { estimate, round1 } from '../domain/analysis';
import { cost, findTeam, gameweek, matchSort, money, type Dataset, type Round, type Rules, type Squad } from '../domain/model';
import { DeadlineHero } from '../components/Deadline';
import { useLocale } from '../components/Locale';
import { MatchesList } from '../components/MatchesList';
import { go, routeHref } from '../components/Shell';
import { Arrow, Badge, Button, Crest, Jersey, Next } from '../components/ui';

export function Overview({ data, round, nextDeadline, squad, rules, onPlayer }: {
  data: Dataset; round: Round | null; nextDeadline: Round | null; squad: Squad; rules: Rules; onPlayer: (id: number) => void;
}) {
  const { t, lang, fmt, player, team, position } = useLocale();
  const total = cost(squad, data.players);
  const captain = useMemo(() => {
    if (!round) return null;
    const full = data.players.filter(p => squad.ids.includes(p.id));
    const ranked = (full.length ? full : data.players).map(p => ({ p, score: estimate(data, p, round.id) })).sort((a, b) => b.score - a.score);
    const locked = !rules.captainSeason || rules.captainSeason === data.season ? ranked.find(r => r.p.id === rules.lockCaptain) : undefined;
    return locked ?? ranked[0] ?? null;
  }, [data, round, squad.ids, rules.lockCaptain, rules.captainSeason]);
  const matches = data.matches.filter(m => m.round === round?.id).sort(matchSort).slice(0, 3);
  const happening = data.matches.filter(m => m.started && !m.finished).length;
  const watch = useMemo(() => [...data.players].sort((a, b) => b.points - a.points).slice(0, 3), [data.players]);
  const cards = [
    { icon: Shirt, value: `${squad.ids.length}/15`, label: t('تشكيلتي', 'My squad'), note: squad.ids.length === 15 ? t('مكتملة', 'Complete') : t('لاعب', 'players'), tone: 'mint', route: 'squad' as const },
    { icon: Wallet, value: money(total), label: t('قيمة التشكيلة', 'Squad value'), note: t('سعر السوق', 'Market price'), tone: 'gold', route: 'squad' as const },
    { icon: Coins, value: money(squad.budget - total), label: t('المتبقي في البنك', 'Money in the bank'), note: t('الميزانية المحلية', 'Local budget'), tone: 'mint', route: 'squad' as const },
    { icon: ArrowLeftRight, value: String(rules.free), label: t('تبديلات مجانية', 'Free transfers'), note: t('حسب ضبطك', 'Your setting'), tone: 'lavender', route: 'assistant' as const },
  ];
  return <div className="dashboard page-flow">
    <section className="welcome">
      <div>
        <div className="eyebrow"><span className="eyebrow-mark"><Radar size={14} /></span>{t('مركز الفانتازي', 'FANTASY HQ')}</div>
        <h1>{t('أهلاً يا زول!', 'Hey, Zol!')} <span className="welcome-spark" aria-hidden="true"><Sparkles size={25} strokeWidth={1.65} /></span></h1>
        <p>{t('جولتك، تشكيلتك، وقراراتك الذكية — كلها في مكان واحد.', 'Your gameweek, squad and smartest calls — all in one place.')}</p>
      </div>
      <div className="welcome-status">
        <Badge tone={data.mode === 'live' ? 'mint' : 'sand'} dot>{data.mode === 'live' ? t('بيانات FPL', 'FPL data') : data.mode === 'stale' ? t('نسخة مخزّنة', 'Cached data') : data.mode === 'demo' ? t('وضع تجريبي', 'Demo mode') : t('بانتظار FPL', 'Awaiting FPL')}</Badge>
        {data.mode !== 'offline' && <span>{data.mode === 'demo' ? t('بيانات للعرض فقط', 'Illustrative data') : t('آخر مزامنة: ', 'Last synced: ') + fmt(data.updated, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</span>}
      </div>
    </section>
    <DeadlineHero round={nextDeadline} />
    <section className="quick-stats" aria-label={t('ملخص التشكيلة', 'Squad summary')}>
      {cards.map(({ icon: Icon, value, label, note, tone, route }) => <a key={label} className="quick-card" href={routeHref(route)}>
        <div className={`icon-tile tone-${tone}`}><Icon size={20} strokeWidth={1.85} /></div>
        <div className="quick-content"><span>{label}</span><strong dir="ltr">{value}</strong></div>
        <small>{route === 'squad' && squad.ids.length === 15 && label === cards[0].label && <CircleCheck size={12} />}{note}</small>
      </a>)}
    </section>
    <div className="dashboard-grid">
      <section className="card dashboard-matches">
        <div className="card-heading"><div className="heading-glyph"><CalendarDays size={21} /></div><div><h2>{t('مباريات الجولة', 'Gameweek fixtures')}</h2><p>{round ? gameweek(round.id, lang) : t('الدوري الإنجليزي', 'Premier League')}{happening > 0 && data.mode === 'live' ? ` · ${t(`${happening} مباشر`, `${happening} live`)}` : ` · ${t('الدوري الإنجليزي', 'Premier League')}`}</p></div>
          <a className="text-link card-link" href={routeHref('matches')}>{t('كل المباريات', 'All matches')} <Next size={16} /></a></div>
        <MatchesList data={data} matches={matches} compact />
      </section>
      <section className="card assistant-card">
        <div className="card-heading"><div className="heading-glyph ai-glyph"><Sparkles size={21} /></div><div><h2>{t('مساعد زول', 'Zol Assistant')}</h2><p>{t('قرارات أذكى لكل جولة', 'Smarter calls for every gameweek')}</p></div><span className="ai-tag" dir="ltr"><span /> ZOL AI</span></div>
        <div className="captain-feature">
          <div className="captain-shirt"><Jersey club={captain ? findTeam(data, captain.p.club) : undefined} size={42} /><span>C</span></div>
          <div className="captain-text"><small><Crown size={13} />{t('الكابتن المقترح', 'Captain pick')}</small>
            {captain ? <button type="button" className="inline-player" onClick={() => onPlayer(captain.p.id)}>{player(captain.p)}</button> : <strong>—</strong>}
            <span>{captain ? `${team(findTeam(data, captain.p.club))} · ${position(captain.p.pos)}` : t('بانتظار بيانات اللاعبين', 'Waiting for player data')}</span>
          </div>
          {captain && <div className="captain-points"><strong dir="ltr">{round1(captain.score)}</strong><small>{t('نقطة متوقعة', 'projected pts')}</small></div>}
        </div>
        <Button className="assistant-cta" onClick={() => go('assistant')}><Sparkles size={17} />{t('شوف خطة الجولة', 'View gameweek plan')}<Arrow size={17} /></Button>
      </section>
    </div>
    <section className="watch-section">
      <div className="section-title"><div className="heading-glyph"><Activity size={20} /></div><div><h2>{t('تحت الرادار', 'On the radar')}</h2><p>{t('الأعلى نقاطاً هذا الموسم', 'Top scorers this season')}</p></div>
        <a className="text-link card-link" href={routeHref('players')}>{t('دليل اللاعبين', 'Player explorer')}<Next size={16} /></a></div>
      <div className="watch-grid">{watch.map(p => <button className="watch-card card" key={p.id} type="button" onClick={() => onPlayer(p.id)}>
        <div className="watch-club"><Crest size={31} club={findTeam(data, p.club)} /></div><div><strong>{player(p)}</strong><span>{team(findTeam(data, p.club))} · {position(p.pos)}</span></div>
        <div className="watch-points"><strong dir="ltr">{p.points}</strong><span>{t('نقطة', 'pts')}</span></div><ChevronUp className="watch-arrow" size={16} />
      </button>)}</div>
    </section>
    <footer className="page-footer"><span dir="ltr">ZolFPL<span className="brand-period">.</span></span><small>{t('تطبيق مستقل، غير تابع للدوري الإنجليزي.', 'Independent and not affiliated with the Premier League.')}</small></footer>
  </div>;
}
