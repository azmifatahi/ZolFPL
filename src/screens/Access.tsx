import { ArrowUpRight, CalendarDays, Download, Globe2, Hash, LockKeyhole, Moon, RefreshCw, ShieldCheck, Shirt, Sparkles, Sun } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Brand } from '../components/Shell';
import { useLocale } from '../components/Locale';
import { Arrow, Badge, Button, IconButton } from '../components/ui';
import { UpdateDialog } from '../components/UpdateDialog';
import { gameweek, type Dataset } from '../domain/model';
import { isAndroid, OFFICIAL_TEAM, openOfficialTeam } from '../services/platform';
import { hasPublishedFeed, parseEntryId, publishedRounds, PublicTeamError, readPublishedTeam, type PublishedTeam } from '../services/publicTeam';
import type { UpdateModel } from '../services/updates';

export function Access({ data, refreshing, refresh, dark, toggleTheme, toggleLanguage, enterGuest, enterTeam, update }: {
  data: Dataset; refreshing: boolean; refresh: () => void; dark: boolean; toggleTheme: () => void; toggleLanguage: () => void;
  enterGuest: () => void; enterTeam: (team: PublishedTeam) => void; update: UpdateModel;
}) {
  const { t, lang } = useLocale();
  const [entry, setEntry] = useState(''), [round, setRound] = useState<number>();
  const [lookup, setLookup] = useState(false), [issue, setIssue] = useState<PublicTeamError | null>(null);
  const [retryUntil, setRetryUntil] = useState(0), [clock, setClock] = useState(Date.now);
  const [handoff, setHandoff] = useState<'idle' | 'opened' | 'failed'>('idle');
  const [updateOpen, setUpdateOpen] = useState(false);
  const updateLabel = t('تحديث متاح', 'Update available');
  const request = useRef<AbortController | null>(null), field = useRef<HTMLInputElement>(null);
  useEffect(() => () => { request.current?.abort(); request.current = null; }, []);
  const rounds = publishedRounds(data);
  const selected = rounds.some(item => item.id === round) ? round : undefined;
  const available = rounds.length > 0, wait = Math.max(0, Math.ceil((retryUntil - clock) / 1000));
  useEffect(() => {
    if (retryUntil === 0) return;
    const tick = () => {
      const now = Date.now();
      setClock(now);
      if (now >= retryUntil) setRetryUntil(0);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [retryUntil]);
  const official = async (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isAndroid) { setHandoff('opened'); return; }
    event.preventDefault();
    try { await openOfficialTeam(); setHandoff('opened'); }
    catch { setHandoff('failed'); }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (request.current || wait) return;
    const id = parseEntryId(entry);
    if (id == null) { setIssue(new PublicTeamError('entry')); field.current?.focus(); return; }
    const liveRequest = new AbortController();
    request.current = liveRequest;
    setLookup(true); setIssue(null);
    try {
      const team = await readPublishedTeam(data, id, selected, { signal: liveRequest.signal });
      if (!liveRequest.signal.aborted) enterTeam(team);
    } catch (error) {
      if (liveRequest.signal.aborted) return;
      const parsed = error instanceof PublicTeamError ? error : new PublicTeamError('network');
      setIssue(parsed); setClock(Date.now());
      if (parsed.retryMs > 0) setRetryUntil(Date.now() + parsed.retryMs);
    } finally {
      if (request.current === liveRequest) { request.current = null; setLookup(false); }
    }
  };
  const errorCopy = issue && {
    entry: t('أدخل رقم فريق صحيح من رابط صفحة نقاطك.', 'Enter a valid entry ID from your FPL points page.'),
    feed: t('نحتاج بيانات الموسم لعرض التشكيلة. أعد مزامنة FPL أو تابع كضيف.', 'Season data is needed to show the squad. Retry sync or continue as a guest.'),
    round: t('ما في جولة منشورة متاحة حالياً.', 'No gameweek is available to look up yet.'),
    unpublished: t('التشكيلة ما اتنشرت للجولة دي، أو الرقم غير صحيح. راجع الرقم أو اختَر جولة أقدم.', 'Picks weren’t published for this entry and gameweek. Check the ID or choose an earlier round.'),
    restricted: t('FPL رفض طلب العرض العام (401 أو 403). لو ظهرت صفحة تحقق، أكملها في الموقع الرسمي. ما بنطلب كلمة مرورك هنا.', 'FPL denied this public read (401 or 403). Complete any security checks on the official site. Do not enter your password here.'),
    limited: t('FPL طلب الانتظار بسبب كثرة الطلبات. جرّب بعد انتهاء المهلة.', 'FPL has rate-limited requests. Retry after the cooldown.'),
    changed: t('التشكيلة لا تطابق بيانات الموسم الحالية. أعد المزامنة ثم جرّب مرة ثانية.', 'The published picks don’t match the current season data. Retry sync and try again.'),
    network: t('ما قدرنا نجيب التشكيلة المنشورة. تحقّق من الاتصال أو تابع كضيف.', 'Couldn’t load the published squad. Check your connection or continue as a guest.'),
  }[issue.issue];

  return <div className="access-shell">
    <header className="access-header">
      <Brand link={false} />
      <div className="top-actions">
        {update.release && <Button variant="outline" className="access-update" aria-label={updateLabel} title={updateLabel} onClick={() => setUpdateOpen(true)}><Download size={15} /><span>{updateLabel}</span></Button>}
        <button type="button" className="language-button access-language" onClick={toggleLanguage} aria-label={t('Switch to English', 'التبديل للعربية')}><Globe2 size={14} /><span>{t('EN', 'عربي')}</span></button>
        <IconButton label={dark ? t('الوضع الفاتح', 'Light mode') : t('الوضع الداكن', 'Dark mode')} onClick={toggleTheme}>{dark ? <Sun size={18} /> : <Moon size={18} />}</IconButton>
      </div>
    </header>
    <main className="access-stage" id="main-content" tabIndex={-1}>
      <div className="access-grid">
        <aside className="access-hero">
          <div className="access-hero-kicker"><i />{t('مساحتك للفانتازي', 'YOUR FANTASY CLUBHOUSE')}</div>
          <div className="access-hero-copy"><div className="access-hero-mark"><img src="/icons/brand.svg" alt="" width="76" height="76" /></div>
            <p className="access-display" aria-hidden="true">{t('الملعب جاهز.', 'The pitch is yours.')}<br /><span>{t('ابدأ يا زول!', 'Make your move.')}</span></p>
            <p className="access-hero-sub">{t('تابع المباريات، جهّز تشكيلتك، وخلي القرار الأخير ليك.', 'Follow every fixture, study your squad and make the final call.')}</p>
          </div>
          <div className="access-hero-features"><span><CalendarDays size={17} />{t('المباريات', 'Fixtures')}</span><span><Shirt size={17} />{t('التشكيلة', 'Squad')}</span><span><Sparkles size={17} />{t('التحليل', 'Insights')}</span></div>
        </aside>
        <section className="access-panel" aria-labelledby="access-title">
          <div className="access-title"><Badge tone="mint" dot>{t('تسجيل الدخول', 'GET STARTED')}</Badge><h1 id="access-title">{t('أهلاً يا زول!', 'Welcome, Zol!')}</h1><p>{t('اختَر كيف تدخل على مساحة تشكيلتك.', 'Choose how to open your fantasy workspace.')}</p></div>
          <div className="access-official">
            <div className="access-option-heading"><span className="access-option-icon"><ShieldCheck size={21} /></span><div><h2>{t('حساب Fantasy Premier League', 'Fantasy Premier League account')}</h2><p>{t('سجّل دخولك في الموقع الرسمي. حسابك لا يرتبط بالتطبيق.', 'Sign in on the official site. Your account is not linked to ZolFPL.')}</p></div></div>
            <a className="button button-primary access-cta" href={OFFICIAL_TEAM} target="_blank" rel="noopener noreferrer" onClick={official}>
              {t('سجّل الدخول عبر FPL', 'Sign in on official FPL')}<ArrowUpRight size={17} />
            </a>
            <div className="access-trust" dir="ltr"><LockKeyhole size={13} /><bdi>fantasy.premierleague.com</bdi></div>
            {handoff !== 'idle' && <div className={`access-handoff ${handoff === 'failed' ? 'access-error' : ''}`} role="status">
              <strong>{handoff === 'failed' ? t('تعذّر فتح تبويب FPL.', 'The FPL tab could not be opened.') : t('كمّل تسجيل الدخول في FPL', 'Finish signing in on FPL')}</strong>
              <p>{t('إذا انتهت الجلسة أو ظهر تحقق مثل CAPTCHA أو 2FA، أعد فتح الموقع وأكمل التحقق هناك. التطبيق لا يستطيع تأكيد جلسة المتصفح. بعد الرجوع يمكنك العرض برقم الفريق.', 'If sign-in fails, expires or asks for CAPTCHA or 2FA, reopen the official site and finish there. ZolFPL cannot verify your browser session. Use your entry ID to view published picks here.')}</p>
            </div>}
          </div>
          <div className="access-divider"><span>{t('أو للعرض السريع', 'OR QUICK VIEW')}</span></div>
          <form className="access-entry" onSubmit={submit} aria-busy={lookup} noValidate>
            <div className="access-option-heading"><span className="access-option-icon access-option-id"><Hash size={21} /></span><div><h2>{t('الدخول برقم الفريق', 'Continue with an entry ID')}</h2><p>{t('شوف التشكيلة المنشورة وحلّلها، بدون تسجيل دخول.', 'View and analyze published picks without signing in.')}</p></div></div>
            <label className="sr-only" htmlFor="entry-id">{t('رقم فريق FPL', 'FPL entry ID')}</label>
            <div className="access-input-row">
              <div className="access-input-wrap"><Hash size={16} /><input id="entry-id" ref={field} type="text" inputMode="numeric" autoComplete="off" placeholder="1234567" dir="ltr" value={entry} onChange={e => { setEntry(e.target.value); setIssue(null); }} aria-describedby="entry-help" aria-invalid={issue?.issue === 'entry'} disabled={lookup} maxLength={24} /></div>
              <Button type="submit" disabled={lookup || !available || wait > 0}>{lookup ? t('بنجيب…', 'Loading…') : t('اعرض الفريق', 'View team')}{lookup ? <RefreshCw size={15} className="spinning" /> : <Arrow size={16} />}</Button>
            </div>
            <p id="entry-help" className="access-help">{t('تلقاه في رابط صفحة نقاط الفريق بعد /entry/.', 'Find it after /entry/ in your FPL points-page URL.')}</p>
            {available ? <details className="access-rounds"><summary>{t('اختيار الجولة', 'Choose a gameweek')}</summary>
              <label className="field"><span className="sr-only">{t('الجولة المنشورة', 'Published gameweek')}</span><select value={selected ?? ''} disabled={lookup} onChange={e => { setRound(e.target.value ? Number(e.target.value) : undefined); setIssue(null); }}>
                <option value="">{t('أحدث تشكيلة منشورة', 'Latest published picks')}</option>{rounds.map(item => <option key={item.id} value={item.id}>{gameweek(item.id, lang)}</option>)}
              </select></label></details> : <div className="access-feed" role="status"><span>{refreshing ? t('بنجيب بيانات الموسم…', 'Loading season data…') : !hasPublishedFeed(data) ? t('لا تتوفر بيانات حديثة للموسم.', 'Recent season data is unavailable.') : t('ما في جولة منشورة حتى الآن.', 'No gameweek has opened for published picks yet.')}</span>
              {!refreshing && <button type="button" className="text-link" onClick={refresh}><RefreshCw size={13} />{t('أعد المزامنة', 'Retry sync')}</button>}</div>}
            {issue && <p className="access-error" role="alert">{errorCopy}</p>}
            {issue?.issue === 'changed' && <button type="button" className="text-link access-retry" disabled={refreshing} onClick={refresh}><RefreshCw size={13} />{refreshing ? t('بنزامن…', 'Syncing…') : t('أعد مزامنة الموسم', 'Retry season sync')}</button>}
            {wait > 0 && <p className="access-help">{t('أعد المحاولة بعد', 'Retry in')} {wait} {t('ثانية.', 'seconds.')}</p>}
          </form>
          <div className="access-guest"><button type="button" className="text-link" onClick={() => { request.current?.abort(); enterGuest(); }}>{t('تابع كضيف', 'Continue as a guest')}<Arrow size={16} /></button></div>
        </section>
      </div>
      <footer className="access-footer"><span><LockKeyhole size={14} />{t('ZolFPL لا يستلم كلمات المرور أو جلسات FPL.', 'ZolFPL never receives FPL passwords or browser sessions.')}</span><div className="access-footer-actions"><button type="button" className="text-link" onClick={() => { setUpdateOpen(true); if (update.state !== 'available') void update.check(); }}><RefreshCw size={13} />{t('تحديثات التطبيق', 'App updates')}</button><bdi>ZolFPL {update.version}</bdi></div></footer>
    </main>
    {updateOpen && <UpdateDialog update={update} close={() => setUpdateOpen(false)} />}
  </div>;
}
