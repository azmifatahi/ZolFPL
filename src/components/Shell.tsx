import { Bell, CalendarDays, CircleHelp, ExternalLink, LayoutGrid, Moon, Settings2, Shirt, Sparkles, Sun, X, Clock3, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { openFpl } from '../services/platform';
import { useLocale } from './Locale';
import { IconButton, Next } from './ui';
import { gameweek, type Round } from '../domain/model';

export type Route = 'home' | 'matches' | 'squad' | 'published' | 'drafts' | 'players' | 'assistant' | 'settings';
const paths: Record<Route, string> = { home: '/', matches: '/matches', squad: '/squad', published: '/squad/published', drafts: '/squad/drafts', players: '/players', assistant: '/assistant', settings: '/settings' };
export const routeHref = (route: Route) => `#${paths[route]}`;
export const go = (route: Route) => { if (location.hash === routeHref(route)) window.scrollTo(0, 0); else location.hash = paths[route]; };
const fromHash = () => (Object.keys(paths) as Route[]).find(key => routeHref(key) === location.hash) ?? 'home';
const subscribeToRoute = (notify: () => void) => {
  const change = () => { notify(); window.scrollTo(0, 0); };
  window.addEventListener('hashchange', change);
  return () => window.removeEventListener('hashchange', change);
};
export const useRoute = () => useSyncExternalStore(subscribeToRoute, fromHash);
export function Brand({ link = true }: { link?: boolean }) {
  const { t } = useLocale();
  const content = <><img src="/icons/brand.svg" alt="" width="44" height="44" />
    <span><strong dir="ltr">Zol<span>FPL</span><i>.</i></strong><small>{t('فانتازي بروح سودانية', 'Fantasy, the Sudanese way')}</small></span></>;
  return link ? <a className="brand" href={routeHref('home')} aria-label="ZolFPL">{content}</a> : <div className="brand">{content}</div>;
}
export function Shell({ route, children, dark, onTheme, onLanguage, round, reminders, availableUpdate }: {
  route: Route; children: ReactNode; dark: boolean; onTheme: () => void; onLanguage: () => void; round: Round | null; reminders: boolean; availableUpdate: boolean;
}) {
  const { t, lang, fmt } = useLocale();
  const [bell, setBell] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!bell) return;
    const click = (e: PointerEvent) => { if (!anchor.current?.contains(e.target as Node)) setBell(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setBell(false); };
    document.addEventListener('pointerdown', click); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', click); document.removeEventListener('keydown', key); };
  }, [bell]);
  useEffect(() => { setBell(false); }, [route]);
  const entries = [
    { id: 'home', icon: LayoutGrid, label: t('الرئيسية', 'Overview'), short: t('الرئيسية', 'Home') },
    { id: 'matches', icon: CalendarDays, label: t('المباريات', 'Matches'), short: t('المباريات', 'Matches') },
    { id: 'squad', icon: Shirt, label: t('التشكيلة والمسودات', 'Squad & Drafts'), short: t('التشكيلة', 'Squad') },
    { id: 'assistant', icon: Sparkles, label: t('مساعد زول', 'Zol Assistant'), short: t('مساعد زول', 'Assistant') },
    { id: 'settings', icon: Settings2, label: t('الإعدادات', 'Settings'), short: t('الإعدادات', 'Settings') },
  ] as const;
  const section = route === 'drafts' || route === 'players' || route === 'published' ? 'squad' : route;
  const links = (mobile = false) => entries.map(entry => <a key={entry.id} href={routeHref(entry.id)}
    className={`nav-item ${section === entry.id ? 'active' : ''}`} aria-current={section === entry.id ? 'page' : undefined}>
      <entry.icon size={20} strokeWidth={1.85} /><span>{mobile ? entry.short : entry.label}</span>
      {!mobile && entry.id === 'assistant' && <small className="nav-ai" dir="ltr">AI</small>}
      {entry.id === 'settings' && availableUpdate && <i className="nav-dot" />}
  </a>);
  return <div className="app-shell">
    <a className="skip-link" href="#main-content" onClick={e => { e.preventDefault(); document.getElementById('main-content')?.focus(); }}>{t('انتقل إلى المحتوى', 'Skip to content')}</a>
    <aside className="sidebar">
      <Brand />
      <div className="sidebar-content">
        <div className="nav-heading">{t('مساحة اللعب', 'PLAY SPACE')}</div>
        <nav aria-label={t('التنقل الرئيسي', 'Main navigation')}>{links()}</nav>
      </div>
      <div className="sidebar-footer">
        <button type="button" className="official-button" onClick={openFpl}><div className="official-icon"><ExternalLink size={16} /></div>
          <div><strong>{t('منصّة FPL الرسمية', 'Official FPL')}</strong><small>{t('افتح حسابك في المتصفح', 'Open in your browser')}</small></div><Next size={14} />
        </button>
        <div className="rail-footnote"><i />{t('صُنع لعشّاق البريميرليغ', 'Made for Premier League fans')}</div>
      </div>
    </aside>
    <div className="app-canvas">
      <header className="topbar">
        <div className="desktop-crumb"><span className="crumb-brand">{t('لوحة التحكم', 'Dashboard')}</span><Next size={13} /><strong>{entries.find(e => e.id === section)?.label}</strong></div>
        <div className="mobile-brand"><Brand /></div>
        <div className="top-actions">
          <button type="button" className="language-button" onClick={onLanguage} aria-label={t('Switch to English', 'التبديل للعربية')}><span>{t('EN', 'عربي')}</span><ChevronDown size={13} /></button>
          <IconButton label={dark ? t('الوضع الفاتح', 'Light mode') : t('الوضع الداكن', 'Dark mode')} onClick={onTheme}>{dark ? <Sun size={19} /> : <Moon size={18} />}</IconButton>
          <div className="notification-anchor" ref={anchor}>
            <IconButton label={t('الإشعارات', 'Notifications')} aria-expanded={bell} onClick={() => setBell(v => !v)}><Bell size={19} />{round && <i className="bell-dot" />}</IconButton>
            {bell && <section className="notification-menu" aria-label={t('الإشعارات', 'Notifications')}>
              <div className="notification-head"><strong>{t('الإشعارات', 'Notifications')}</strong><IconButton label={t('إغلاق', 'Close')} onClick={() => setBell(false)}><X size={16} /></IconButton></div>
              {round ? <div className="notification-item"><div className="icon-tile"><Clock3 size={18} /></div><div><strong>{t('الديدلاين الجاي', 'Next deadline')} · {gameweek(round.id, lang)}</strong>
                <p>{fmt(round.deadline, { weekday: 'long', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</p></div></div>
                : <div className="notification-item"><CircleHelp size={18} />{t('ما في ديدلاين قادم حالياً.', 'No upcoming deadline yet.')}</div>}
              <a href={routeHref('settings')} onClick={() => setBell(false)}>{reminders ? t('إدارة التذكيرات', 'Manage reminders') : t('فعّل تذكيرات الديدلاين', 'Enable deadline reminders')}<Next size={15} /></a>
            </section>}
          </div>
          <span className="top-divider" />
          <button className="profile-dot" type="button" onClick={() => go('settings')} title={t('الإعدادات', 'Settings')} aria-label={t('الإعدادات', 'Settings')}>Z</button>
        </div>
      </header>
      <main className="main-content" id="main-content" tabIndex={-1}>{children}</main>
    </div>
    <nav className="bottom-nav" aria-label={t('التنقل الرئيسي', 'Main navigation')}>{links(true)}</nav>
  </div>;
}
