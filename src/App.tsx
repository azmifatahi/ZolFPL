import { useCallback, useEffect, useRef, useState } from 'react';
import { deadlineRound, findPlayer, gameweek, visibleRound, type DraftPlan, type Rules, type Squad } from './domain/model';
import { type Plan } from './domain/analysis';
import { LocaleProvider, useLocale } from './components/Locale';
import { FplSync } from './components/FplSync';
import { PlayerDialog } from './components/PlayerCards';
import { Shell, useRoute } from './components/Shell';
import { Toast } from './components/ui';
import { Assistant } from './screens/Assistant';
import { Matches } from './screens/Matches';
import { Overview } from './screens/Overview';
import { Players } from './screens/Players';
import { Settings } from './screens/Settings';
import { Squad as SquadScreen, type UpdateWork } from './screens/Squad';
import { mergeVault, type Vault } from './services/cloud';
import { useReminders } from './services/reminders';
import { currentWorkspace, defaults, emptyWorkspace, restorePreferences, useStored, type Preferences, type Workspaces } from './services/storage';
import { useDataset } from './services/useDataset';
import { useUpdates } from './services/updates';
import { prepareLocalDraft, saveDraft } from './services/workspace';

const recordPlan = (plan: Plan): DraftPlan => ({ net: plan.net, transfers: plan.transfers.map(change => ({ in: change.in.id, out: change.out.id, hit: change.hit ? 4 : 0 })) });

export default function App() {
  const [prefs, setPrefs] = useStored<Preferences>('prefs', defaults, restorePreferences);
  useEffect(() => {
    document.documentElement.dir = prefs.lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = prefs.lang;
    document.documentElement.dataset.theme = prefs.theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', prefs.theme === 'dark' ? '#141e19' : '#f5f7f3');
    document.title = prefs.lang === 'ar' ? 'ZolFPL — جولتك تبدأ هنا' : 'ZolFPL — Your gameweek starts here';
  }, [prefs.lang, prefs.theme]);
  return <LocaleProvider lang={prefs.lang}><WorkspaceApp prefs={prefs} setPrefs={setPrefs} /></LocaleProvider>;
}
function WorkspaceApp({ prefs, setPrefs }: { prefs: Preferences; setPrefs: (p: Preferences) => void }) {
  const { t, lang } = useLocale();
  const { data, snapshot, demo, setDemo, refresh, refreshing, failed } = useDataset();
  const updates = useUpdates();
  const route = useRoute();
  const [all, setAll] = useStored<Workspaces>('workspaces', {});
  const [clock, setClock] = useState(Date.now);
  const work = currentWorkspace(all, data.season);
  const next = deadlineRound(data, clock), round = visibleRound(data, clock);
  const number = round?.id ?? 1;
  const [peek, setPeek] = useState<number | null>(null);
  const modalPlayer = peek == null ? undefined : findPlayer(data, peek);
  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'warn' } | null>(null);
  const timeout = useRef<number | undefined>(undefined);
  const notify = useCallback((text: string, tone: 'success' | 'warn' = 'success') => {
    if (timeout.current) window.clearTimeout(timeout.current);
    setToast({ text, tone }); timeout.current = window.setTimeout(() => setToast(null), 4800);
  }, []);
  useEffect(() => () => window.clearTimeout(timeout.current), []);
  useEffect(() => {
    const tick = () => setClock(Date.now());
    const timer = window.setInterval(tick, 20000);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, []);
  useEffect(() => { setPeek(null); }, [data.season, route]);
  useReminders(snapshot, prefs, notify, () => notify(t('تعذّرت جدولة التذكيرات. راجع إذن الإشعارات.', 'Could not schedule reminders. Check notification permission.'), 'warn'));
  const updateWork: UpdateWork = useCallback(patch => {
    const ok = setAll(current => {
      const previous = currentWorkspace(current, data.season), next = patch(previous);
      return previous === next ? current : { ...current, [data.season]: next };
    });
    if (!ok) notify(lang === 'ar' ? 'لم تُحفظ التغييرات؛ تخزين الجهاز غير متاح.' : 'Changes were not saved: device storage is unavailable.', 'warn');
    return ok;
  }, [setAll, data.season, notify, lang]);
  const newDraftName = `${t('خطة زول', 'Zol plan')} · ${gameweek(number, lang)}`;
  const prepId = next ? `${data.season}:${next.id}` : undefined;
  const lastAttempt = useRef<string | null>(null);
  const rules = prefs.rules;
  useEffect(() => {
    if (!prepId || lastAttempt.current === prepId) return;
    const planned = prepareLocalDraft(data, work, rules, clock, document.visibilityState === 'visible', newDraftName);
    if (planned === work) return;
    lastAttempt.current = prepId;
    if (updateWork(w => w === work || (w.working === work.working && w.drafts === work.drafts) ? planned : w)) {
      notify(t('تشكيلتك جاهزة يا زول! المسودة بانتظار مراجعتك.', 'Your gameweek draft is ready for review.'));
    }
  }, [prepId, clock, data, rules, work, notify, t, updateWork, newDraftName]);
  const approve = (plan: Plan) => {
    if (work.drafts.length >= 75) { notify(t('وصلت حدّ المسودات لهذا الموسم.', 'The draft limit for this season was reached.'), 'warn'); return false; }
    if (!updateWork(w => saveDraft(w, plan.squad, newDraftName, number, 'assistant', null, recordPlan(plan)))) return false;
    notify(t('خطة الجولة اتحفظت في المسودات.', 'Gameweek plan saved to drafts.'));
    return true;
  };
  const importSquad = (squad: Squad, label: string) => updateWork(w => ({ ...w, baseline: squad, baselineName: label, working: w.working.ids.length ? w.working : squad }));
  const merge = (cloud: Vault) => setAll(old => {
    const local = Object.fromEntries(Object.entries(old).map(([s, w]) => [s, w.drafts]));
    const joined = mergeVault(local, cloud);
    return { ...old, ...Object.fromEntries(Object.entries(joined).map(([season, drafts]) => [season, { ...(old[season] ?? emptyWorkspace(season)), drafts }])) };
  });
  const setRules = (nextRules: Rules) => setPrefs({ ...prefs, rules: nextRules });
  const draftCount = work.drafts.filter(d => !d.deleted).length;
  return <Shell route={route} dark={prefs.theme === 'dark'} round={next} reminders={prefs.reminders} availableUpdate={updates.state === 'available'}
    onTheme={() => setPrefs({ ...prefs, theme: prefs.theme === 'dark' ? 'light' : 'dark' })}
    onLanguage={() => setPrefs({ ...prefs, lang: prefs.lang === 'ar' ? 'en' : 'ar' })}>
    <FplSync data={data} demo={demo} busy={refreshing} failed={failed} refresh={() => void refresh(true)} setDemo={setDemo} />
    {route === 'home' && <Overview data={data} round={round} nextDeadline={next} squad={work.working} rules={rules} onPlayer={setPeek} />}
    {route === 'matches' && <Matches data={data} round={round} loading={refreshing} refresh={() => void refresh(true)} />}
    {(route === 'squad' || route === 'drafts') && <SquadScreen key={`${route}:${data.season}`} data={data} round={number} work={work} update={updateWork} notify={notify} draftsMode={route === 'drafts'} />}
    {route === 'players' && <Players key={data.season} data={data} round={round?.id} draftCount={draftCount} onPlayer={setPeek} />}
    {route === 'assistant' && <Assistant data={data} round={round} squad={work.working} rules={rules} setRules={setRules} approve={approve} onPlayer={setPeek} prepared={!!prepId && prepId === work.prepared} />}
    {route === 'settings' && <Settings data={data} round={round} prefs={prefs} setPrefs={setPrefs} squad={work.working} workspaces={all} onSync={merge} onImport={importSquad} update={updates} notify={notify} />}
    {modalPlayer && <PlayerDialog data={data} p={modalPlayer} round={round?.id} close={() => setPeek(null)} />}
    {toast && <Toast message={toast.text} tone={toast.tone} onDismiss={() => setToast(null)} />}
  </Shell>;
}
