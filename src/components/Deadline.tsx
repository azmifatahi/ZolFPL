import { useEffect, useState } from 'react';
import { CalendarClock, Clock3, MapPin } from 'lucide-react';
import { gameweek, type Round } from '../domain/model';
import { useLocale } from './Locale';
import { Arrow, Button } from './ui';
import { go } from './Shell';

export function Countdown({ deadline, compact = false }: { deadline: string; compact?: boolean }) {
  const { t } = useLocale();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [deadline]);
  const diff = Math.max(0, Math.floor((Date.parse(deadline) - now) / 1000));
  const units = [
    { value: Math.floor(diff / 86400), label: t('أيام', 'DAYS') }, { value: Math.floor(diff / 3600) % 24, label: t('ساعات', 'HRS') },
    { value: Math.floor(diff / 60) % 60, label: t('دقائق', 'MINS') }, { value: diff % 60, label: t('ثواني', 'SECS') },
  ];
  return <div className={`countdown ${compact ? 'countdown-compact' : ''}`} role="timer" aria-live="off" aria-label={t('الوقت المتبقي للديدلاين', 'Time until deadline')}>
    {units.map(({ value, label }, i) => <div className="timer-unit" key={label}>
      {i > 0 && <span className="timer-colon" aria-hidden="true">:</span>}
      <div className="timer-tile"><strong dir="ltr">{String(value).padStart(2, '0')}</strong><span>{label}</span></div>
    </div>)}
  </div>;
}
export function DeadlineHero({ round }: { round: Round | null }) {
  const { t, lang, fmt } = useLocale();
  return <section className="deadline-hero" aria-label={t('موعد الديدلاين', 'Gameweek deadline')}>
    <div className="hero-art" aria-hidden="true" />
    <div className="hero-content">
      <div className="hero-kicker"><span className="hero-round"><CalendarClock size={14} />{round ? gameweek(round.id, lang) : t('فانتازي الدوري الإنجليزي', 'Fantasy Premier League')}</span>
        <span className="hero-kicker-rule" /><span className="hero-kicker-copy">{t('العدّ التنازلي', 'DEADLINE COUNTDOWN')}</span></div>
      <h2>{round ? t('الديدلاين قرّب!', 'Deadline approaching!') : t('جاهز للجولة الجاية؟', 'Ready for the next round?')}</h2>
      <div className="hero-date"><Clock3 size={15} />{round ? fmt(round.deadline, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : t('بانتظار الإعلان عن الموعد القادم', 'Waiting for the next deadline to be announced')}
        {round && <span className="hero-local"><MapPin size={13} />{t('بتوقيتك المحلي', 'Local time')}</span>}</div>
      {round && <Countdown deadline={round.deadline} />}
    </div>
    <Button variant="gold" className="hero-cta" onClick={() => go('squad')}>{t('جهّز تشكيلتك', 'Build my squad')}<Arrow size={18} /></Button>
  </section>;
}
