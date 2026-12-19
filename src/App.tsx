import { useCallback, useEffect, useRef, useState } from 'react';
import { deadlineRound, findPlayer, gameweek, validateSquad, visibleRound, type DraftPlan, type Rules } from './domain/model';
import { type Plan } from './domain/analysis';
import { LocaleProvider, useLocale } from './components/Locale';
import { FplSync } from './components/FplSync';
import { PlayerDialog } from './components/PlayerCards';
import { UpdateDialog } from './components/UpdateDialog';
import { go, Shell, useRoute } from './components/Shell';
import { Button, Toast } from './components/ui';
import { Access } from './screens/Access';
import { Assistant } from './screens/Assistant';
import { Matches } from './screens/Matches';
import { Overview } from './screens/Overview';
import { Players } from './screens/Players';
import { PublishedSquad } from './screens/PublishedSquad';
import { Settings } from './screens/Settings';
import { Squad as SquadScreen, type UpdateWork } from './screens/Squad';
import { mergeVault, type Vault } from './services/cloud';
import type { PublishedTeam } from './services/publicTeam';
import { useReminders } from './services/reminders';
import { currentWorkspace, defaults, emptyWorkspace, restorePreferences, useStored, type Preferences } from './services/storage';
import { useDataset } from './services/useDataset';
import { useUpdates } from './services/updates';
import { useWorkspaces } from './services/useWorkspaces';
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
  const [updatePromptOpen, setUpdatePromptOpen] = useState(false);
  const promptedRelease = useRef<string | null>(null);
  useEffect(() => {
    const version = updates.state === 'available' ? updates.release?.version : null;
    if (version && promptedRelease.current !== version) {
      promptedRelease.current = version;
      setUpdatePromptOpen(true);
    }
  }, [updates.state, updates.release]);
  const route = useRoute();
  // This is navigation state only. Neither a browser handoff nor an entry lookup creates an FPL session.
  const [access, setAccess] = useState<{ published: PublishedTeam | null } | null>(null);
  const inWorkspace = access !== null;
  const lastView = useRef(inWorkspace);
  useEffect(() => {
    if (lastView.current === inWorkspace) return;
    lastView.current = inWorkspace;
    window.scrollTo(0, 0);
    document.getElementById('main-content')?.focus({ preventScroll: true });
  }, [inWorkspace]);
  const { all, commit, status: storageStatus, retry: retryStorage } = useWorkspaces();
  const [clock, setClock] = useState(Date.now);
  const workspaceSeason = data.mode === 'offline' ? Object.keys(all).filter(season => /^20\d{2}$/.test(season)).sort().at(-1) ?? 'offline' : data.season;
  const work = currentWorkspace(all, workspaceSeason);
  const next = deadlineRound(data, clock), round = visibleRound(data, clock);
  const number = next?.id ?? round?.id ?? 1;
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
  const updateWork: UpdateWork = useCallback(async patch => {
    const ok = await commit(current => {
      const previous = currentWorkspace(current, workspaceSeason), next = patch(previous);
      return previous === next ? current : { ...current, [workspaceSeason]: next };
    });
    if (!ok) notify(lang === 'ar' ? 'لم يُحفظ التغيير. أعد المحاولة بعد فتح التخزين المشفّر.' : 'The change was not saved. Open encrypted storage and retry.', 'warn');
    return ok;
  }, [commit, workspaceSeason, notify, lang]);
  const newDraftName = `${t('خطة زول', 'Zol plan')} · ${gameweek(number, lang)}`;
  const prepId = next ? `${data.season}:${next.id}` : undefined;
  const lastAttempt = useRef<string | null>(null);
  const rules = prefs.rules;
  useEffect(() => {
    if (!inWorkspace || storageStatus !== 'ready' || !prepId || lastAttempt.current === prepId) return;
    if (prepareLocalDraft(data, work, rules, clock, document.visibilityState === 'visible', newDraftName) === work) return;
    lastAttempt.current = prepId;
    let created = false;
    void updateWork(w => {
      const planned = prepareLocalDraft(data, w, rules, Date.now(), document.visibilityState === 'visible', newDraftName);
      created = planned !== w;
      return planned;
    }).then(ok => {
      if (ok && created) notify(t('تشكيلتك جاهزة يا زول! المسودة بانتظار مراجعتك.', 'Your gameweek draft is ready for review.'));
    });
  }, [inWorkspace, storageStatus, prepId, clock, data, rules, work, notify, t, updateWork, newDraftName]);
  const approve = async (plan: Plan) => {
    let saved = false;
    if (!await updateWork(w => {
      if (w.drafts.length >= 75) return w;
      saved = true;
      return saveDraft(w, plan.squad, newDraftName, number, 'assistant', null, recordPlan(plan));
    })) return false;
    if (!saved) { notify(t('وصلت حدّ المسودات لهذا الموسم.', 'The draft limit for this season was reached.'), 'warn'); return false; }
    notify(t('خطة الجولة اتحفظت في المسودات.', 'Gameweek plan saved to drafts.'));
    return true;
  };
  const savePublished = async (result: PublishedTeam, seed: boolean) => {
    if (storageStatus !== 'ready' || result.season !== workspaceSeason || data.mode === 'offline' || data.mode === 'demo') return false;
    const { squad } = result;
    const label = `${t('منشورة', 'Published')} · ${gameweek(result.round, lang)} · #${result.entry}`;
    const validSeed = seed && !validateSquad(squad, data, true);
    const saved = await updateWork(w => ({ ...w, baseline: squad, baselineName: label,
      working: validSeed && !w.working.ids.length ? squad : w.working }));
    if (saved) notify(t('اتحفظ الفريق المنشور كمرجع للمقارنة.', 'Published squad saved as your comparison reference.'));
    return saved;
  };
  const merge = (cloud: Vault) => commit(old => {
    const local = Object.fromEntries(Object.entries(old).map(([s, w]) => [s, w.drafts]));
    const joined = mergeVault(local, cloud);
    return { ...old, ...Object.fromEntries(Object.entries(joined).map(([season, drafts]) => [season, { ...(old[season] ?? emptyWorkspace(season)), drafts }])) };
  });
  const setRules = (nextRules: Rules) => setPrefs({ ...prefs, rules: nextRules });
  const draftCount = work.drafts.filter(d => !d.deleted).length;
  const toggleTheme = () => setPrefs({ ...prefs, theme: prefs.theme === 'dark' ? 'light' : 'dark' });
  const toggleLanguage = () => setPrefs({ ...prefs, lang: prefs.lang === 'ar' ? 'en' : 'ar' });
  const leave = () => { setAccess(null); setDemo(false); setPeek(null); setToast(null); go('home'); };
  if (!access) return <>
    <Access data={snapshot} refreshing={refreshing} refresh={() => void refresh(true)} dark={prefs.theme === 'dark'}
      toggleTheme={toggleTheme} toggleLanguage={toggleLanguage} update={updates}
      enterGuest={() => { if (route === 'published') go('home'); setAccess({ published: null }); }}
      enterTeam={published => { go('published'); setAccess({ published }); }} />
    {updatePromptOpen && <UpdateDialog update={updates} close={() => setUpdatePromptOpen(false)} />}
    {toast && <Toast message={toast.text} tone={toast.tone} onDismiss={() => setToast(null)} />}
  </>;
  return <Shell route={route} dark={prefs.theme === 'dark'} round={next} reminders={prefs.reminders} availableUpdate={updates.state === 'available'}
    onTheme={toggleTheme} onLanguage={toggleLanguage}>
    {storageStatus !== 'ready' && <div className="notice fpl-sync" role="status">
      <div><strong>{storageStatus === 'loading' ? t('بنفتح المسودات المشفّرة…', 'Opening encrypted drafts…') : t('تعذّر فتح المسودات المشفّرة', 'Encrypted drafts could not be opened')}</strong>
      <p>{t('بيانات المباريات تظل متاحة. لن نكتب فوق المسودات الموجودة.', 'Match data stays available. Existing drafts won’t be overwritten.')}</p></div>
      {storageStatus === 'error' && <Button variant="outline" onClick={retryStorage}>{t('أعد فتح التخزين', 'Retry storage')}</Button>}
    </div>}
    <FplSync data={data} demo={demo} busy={refreshing} failed={failed} refresh={() => void refresh(true)} setDemo={setDemo} />
    {route === 'home' && <Overview data={data} round={round} nextDeadline={next} squad={work.working} rules={rules} onPlayer={setPeek} />}
    {route === 'matches' && <Matches data={data} round={round} loading={refreshing} refresh={() => void refresh(true)} />}
    {storageStatus === 'ready' && (route === 'squad' || route === 'drafts') && <SquadScreen key={`${route}:${workspaceSeason}`} data={data} round={number} work={work} update={updateWork} notify={notify} published={!!access.published} draftsMode={route === 'drafts'} />}
    {route === 'published' && <PublishedSquad data={data} result={access.published} draftCount={draftCount} canSave={storageStatus === 'ready'} builderEmpty={!work.working.ids.length} onSave={savePublished} changeEntry={leave} onPlayer={setPeek} />}
    {route === 'players' && <Players key={data.season} data={data} round={round?.id} draftCount={draftCount} published={!!access.published} onPlayer={setPeek} />}
    {storageStatus === 'ready' && route === 'assistant' && <Assistant key={workspaceSeason} data={data} round={next} squad={work.working} rules={rules} setRules={setRules} approve={approve} onPlayer={setPeek} prepared={!!prepId && prepId === work.prepared} />}
    {route === 'settings' && <Settings data={data} prefs={prefs} setPrefs={setPrefs} squad={work.working} workspaces={all} workspaceReady={storageStatus === 'ready'} onSync={merge} leave={leave} update={updates} notify={notify} />}
    {modalPlayer && <PlayerDialog data={data} p={modalPlayer} round={round?.id} close={() => setPeek(null)} />}
    {updatePromptOpen && <UpdateDialog update={updates} close={() => setUpdatePromptOpen(false)} />}
    {toast && <Toast message={toast.text} tone={toast.tone} onDismiss={() => setToast(null)} />}
  </Shell>;
}
