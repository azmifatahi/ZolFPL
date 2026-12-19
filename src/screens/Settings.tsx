import { App } from '@capacitor/app';
import { Bell, BellRing, ChevronDown, Cloud, CloudDownload, Copy, Download, ExternalLink, Github, Globe2, KeyRound, LockKeyhole, LogOut, Moon, RefreshCw, Settings2, ShieldCheck, Sparkles, Sun } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { Dataset, Squad } from '../domain/model';
import { useLocale } from '../components/Locale';
import { Badge, Button, Dialog, Toggle } from '../components/ui';
import { api } from '../services/api';
import { UpdateDialog, useUpdateStatus } from '../components/UpdateDialog';
import { fromWorkspaces, makeVaultKey, syncCloud, validVaultKey, type Vault } from '../services/cloud';
import { isAndroid, nativeTools, openExternal, openFpl, RELEASES } from '../services/platform';
import { exactReminderStatus, permitReminders, requestExactReminders } from '../services/reminders';
import type { Preferences, Workspaces } from '../services/storage';
import type { UpdateModel } from '../services/updates';
import { RulesFields } from './Assistant';

const Head = ({ icon, title, sub, trailing }: { icon: ReactNode; title: string; sub?: string; trailing?: ReactNode }) => <div className="card-heading"><div className="heading-glyph">{icon}</div><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>{trailing && <div className="card-link">{trailing}</div>}</div>;
const Setting = ({ icon, label, detail, action }: { icon: ReactNode; label: string; detail?: string; action: ReactNode }) => <div className="setting-row"><span className="setting-icon">{icon}</span><div><strong>{label}</strong>{detail && <p>{detail}</p>}</div>{action}</div>;

export function Settings({ data, prefs, setPrefs, squad, workspaces, workspaceReady, onSync, leave, update, notify }: {
  data: Dataset; prefs: Preferences; setPrefs: (val: Preferences) => void; squad: Squad; workspaces: Workspaces; workspaceReady: boolean;
  onSync: (val: Vault) => Promise<boolean>; leave: () => void; update: UpdateModel; notify: (msg: string, tone?: 'success' | 'warn') => void;
}) {
  const { t } = useLocale();
  const [permissionBusy, setPermissionBusy] = useState(false);
  const [exact, setExact] = useState<boolean | null>(null);
  useEffect(() => {
    if (!isAndroid || !prefs.reminders) return;
    const refresh = () => void exactReminderStatus().then(setExact).catch(() => setExact(false));
    refresh();
    const listener = App.addListener('appStateChange', ({ isActive }) => { if (isActive) refresh(); });
    return () => { void listener.then(handle => handle.remove()).catch(() => {}); };
  }, [prefs.reminders]);
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const reminders = async (on: boolean) => {
    if (!on) { setPrefs({ ...prefs, reminders: false }); return; }
    setPermissionBusy(true);
    const yes = await permitReminders();
    setPermissionBusy(false);
    if (!yes) { notify(t('اسمح بإشعارات ZolFPL من إعدادات أندرويد.', 'Allow ZolFPL notifications in Android settings.'), 'warn'); return; }
    setPrefs({ ...prefs, reminders: true }); notify(t('تذكيرات الديدلاين اتفعّلت.', 'Deadline reminders enabled.'));
  };
  const updateCopy = useUpdateStatus(update);
  return <div className="page-flow">
    <header className="page-title"><div><div className="eyebrow"><Settings2 size={15} />{t('خلّيها بطريقتك', 'MAKE IT YOURS')}</div><h1>{t('الإعدادات', 'Settings')}</h1><p>{t('اللغة، الإشعارات، الحساب والتحديثات.', 'Language, reminders, account and updates.')}</p></div><Badge tone="mint"><span dir="ltr">ZolFPL {update.version}</span></Badge></header>
    <div className="settings-grid">
      <div className="settings-column">
        <section className="card settings-card"><Head icon={<Settings2 size={21} />} title={t('المظهر واللغة', 'Appearance & language')} />
          <Setting icon={<Globe2 size={18} />} label={t('لغة التطبيق', 'App language')} detail={t('العربية بلمسة سودانية', 'Arabic with a Sudanese touch')} action={<div className="select-wrap"><select aria-label={t('لغة التطبيق', 'App language')} value={prefs.lang} onChange={e => setPrefs({ ...prefs, lang: e.target.value as Preferences['lang'] })}><option value="ar">العربية</option><option value="en">English</option></select><ChevronDown size={14} /></div>} />
          <Setting icon={prefs.theme === 'dark' ? <Moon size={18} /> : <Sun size={18} />} label={t('الوضع الداكن', 'Dark mode')} detail={t('تفضيلك محفوظ على الجهاز', 'Your preference stays on this device')} action={<Toggle label={t('الوضع الداكن', 'Dark mode')} checked={prefs.theme === 'dark'} set={dark => setPrefs({ ...prefs, theme: dark ? 'dark' : 'light' })} />} />
        </section>
        <section className="card settings-card"><Head icon={<BellRing size={21} />} title={t('تذكيرات الديدلاين', 'Deadline reminders')} />
          <Setting icon={<Bell size={18} />} label={t('ذكّرني قبل قفل الجولة', 'Remind me before the deadline')} detail={isAndroid ? t('تنبيهات محلية على أندرويد', 'Local Android notifications') : t('تظهر التنبيهات والمتصفح مفتوح', 'Reminders appear while the app is open')} action={<Toggle disabled={permissionBusy} label={t('فعّل التذكيرات', 'Enable reminders')} checked={prefs.reminders} set={val => void reminders(val)} />} />
          <div className="offset-list">{[[1440, t('24 ساعة', '24 hours')], [180, t('3 ساعات', '3 hours')], [30, t('30 دقيقة', '30 minutes')]].map(([value, label]) => <label key={value}><input type="checkbox" disabled={!prefs.reminders} checked={prefs.offsets.includes(Number(value))} onChange={e => setPrefs({ ...prefs, offsets: e.target.checked ? [...prefs.offsets, Number(value)] : prefs.offsets.filter(n => n !== value) })} />{label}</label>)}</div>
          <p className="help-text">{t('التوقيت حسب جهازك؛ قد يؤخر نظام أندرويد التنبيه لتوفير البطارية.', 'Times follow your device. Android battery management can delay delivery.')}</p>
          {isAndroid && prefs.reminders && exact === false && <div className="notice"><Bell size={16} /><div><strong>{t('التنبيهات التقريبية مفعّلة', 'Approximate reminders are enabled')}</strong><p>{t('اسمح بجدولة التنبيهات الدقيقة إذا أردت التذكير أقرب للموعد.', 'Allow exact alarms to get reminders closer to the scheduled time.')}</p></div>
            <Button variant="outline" onClick={() => void requestExactReminders().then(setExact).catch(() => setExact(false))}>{t('السماح بالدقة', 'Allow exact alarms')}</Button></div>}
        </section>
        <section className="card settings-card"><Head icon={<Sparkles size={21} />} title={t('قواعد مساعد زول', 'Zol Assistant rules')} sub={t('خطة على شروطك', 'A plan that follows your limits')} />
          <RulesFields data={data} squad={squad} rules={prefs.rules} set={rules => setPrefs({ ...prefs, rules })} />
        </section>
      </div>
      <div className="settings-column">
        <section className="card settings-card"><Head icon={<ShieldCheck size={21} />} title={t('حساب FPL الرسمي', 'Official FPL account')} sub={t('لا نخزّن كلمة مرورك أو كوكيز الدخول', 'We do not store passwords or login cookies')} />
          <p className="settings-copy">{t('سجّل الدخول أو اخرج من حساب FPL في المتصفح. للعرض العام برقم الفريق، ارجع لشاشة الدخول. مسوداتك وإعداداتك ستبقى محفوظة.', 'Sign in or out of FPL in the browser. To view published picks by entry ID, go back to sign-in. Your local drafts and settings will stay saved.')}</p>
          <div className="inline-actions"><Button onClick={openFpl}>{t('افتح FPL الرسمي', 'Open official FPL')}<ExternalLink size={15} /></Button><Button variant="outline" onClick={leave}><LogOut size={16} />{t('العودة لشاشة الدخول', 'Back to sign-in')}</Button></div>
        </section>
        <CloudSettings ready={workspaceReady} workspaces={workspaces} onSync={onSync} notify={notify} />
        <section className="card settings-card"><Head icon={<CloudDownload size={21} />} title={t('تحديثات التطبيق', 'App updates')} sub={t('إصدارات موقّعة من GitHub', 'Signed GitHub releases')} trailing={<Badge tone="neutral" ><span dir="ltr">v{update.version}</span></Badge>} />
          <p className="settings-copy" role="status">{updateCopy}</p>
          <div className="inline-actions">
            {update.release && <Button onClick={() => setUpdatesOpen(true)}><Download size={16} />{t('تفاصيل التحديث', 'Update details')}</Button>}
            <Button variant="outline" disabled={update.state === 'checking'} onClick={() => void update.check()}><RefreshCw size={16} className={update.state === 'checking' ? 'spinning' : ''} />{t('افحص التحديثات', 'Check for updates')}</Button>
            <button className="text-link" type="button" onClick={() => void openExternal(RELEASES)}><Github size={16} />{t('الإصدارات', 'Releases')}</button>
          </div>
        </section>
      </div>
    </div>
    {updatesOpen && <UpdateDialog update={update} close={() => setUpdatesOpen(false)} />}
  </div>;
}

function CloudSettings({ ready, workspaces, notify, onSync }: { ready: boolean; workspaces: Workspaces; notify: (msg: string, tone?: 'success' | 'warn') => void; onSync: (val: Vault) => Promise<boolean> }) {
  const { t } = useLocale();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [response, setResponse] = useState('');
  useEffect(() => { void api<{ cloud: boolean }>('status').then(v => setAvailable(v.cloud)).catch(() => setAvailable(false)); }, []);
  useEffect(() => { if (isAndroid) void nativeTools.readVaultKey().then(v => { if (v.key) setKey(old => old || v.key!); }).catch(() => {}); }, []);
  const sync = async () => {
    if (!validVaultKey(key.trim())) { setResponse(t('المفتاح غير صالح. الصق مفتاح ZolFPL كاملاً.', 'Paste the complete ZolFPL recovery key.')); return; }
    setBusy(true); setResponse('');
    try {
      const result = await syncCloud(key.trim(), fromWorkspaces(workspaces));
      if (!await onSync(result)) {
        setResponse(t('تم تحديث النسخة السحابية، لكن لم تُحفظ على الجهاز. أعد المزامنة بعد فتح التخزين المشفّر.', 'Cloud sync completed, but the device save failed. Open encrypted storage and sync again.'));
        return;
      }
      if (isAndroid) await nativeTools.storeVaultKey({ key: key.trim() }).catch(() => notify(t('تمت المزامنة، لكن لم نتمكن من حفظ المفتاح في مخزن أندرويد.', 'Synced, but the key could not be saved in Android secure storage.'), 'warn'));
      setOpen(false); notify(t('تمت مزامنة المسودات المشفّرة.', 'Encrypted drafts synced.'));
    } catch { setResponse(t('فشلت المزامنة. تأكّد من المفتاح واتصال الخادم، وحاول مرة ثانية.', 'Sync failed. Check the key and server connection, then retry.')); }
    finally { setBusy(false); }
  };
  const forget = async () => {
    if (isAndroid) {
      try { await nativeTools.forgetVaultKey(); } catch { setResponse(t('لم نستطع نسيان المفتاح في أندرويد.', 'Could not remove the key from Android.')); return; }
    }
    setKey(''); setResponse(t('تم نسيان المفتاح على الجهاز. النسخة السحابية لم تُحذف.', 'Key forgotten on this device. The cloud backup was not deleted.'));
  };
  return <section className="card settings-card"><Head icon={<Cloud size={21} />} title={t('مزامنة المسودات', 'Draft sync')} sub={t('نسخ احتياطي مشفّر من طرف لطرف', 'End-to-end encrypted backups')} trailing={<Badge tone={available ? 'mint' : 'neutral'} dot>{available ? t('متاحة', 'Available') : available == null ? t('فحص', 'Checking') : t('محلي فقط', 'Local only')}</Badge>} />
    <p className="settings-copy">{available ? t('استخدم مفتاح الاسترداد نفسه على أجهزتك لمزامنة المسودات يدوياً؛ الخادم لا يرى أسماءها أو محتواها.', 'Use the same recovery key on your devices to sync manually. The server cannot read draft names or contents.')
      : t('المسودات محفوظة محلياً. يلزم خادم ZolFPL مهيأ لتفعيل النسخ السحابي.', 'Your drafts are saved locally. Configure a ZolFPL server to enable cloud backups.')}</p>
    <Button variant="outline" disabled={!available || !ready} onClick={() => { setResponse(''); setOpen(true); }}><LockKeyhole size={16} />{t('إدارة المزامنة', 'Manage sync')}</Button>
    {open && <Dialog title={t('مزامنة المسودات المشفّرة', 'Encrypted draft sync')} subtitle={t('احتفظ بمفتاح الاسترداد خارج التطبيق. لا يمكن استرجاعه إذا ضاع.', 'Keep your recovery key somewhere safe. It cannot be reset if lost.')} close={() => !busy && setOpen(false)}>
      <label className="field">{t('مفتاح الاسترداد', 'Recovery key')}<input dir="ltr" type="password" value={key} autoComplete="off" maxLength={64} onChange={e => setKey(e.target.value)} placeholder={t('الصق مفتاحك أو أنشئ واحداً', 'Paste your key or generate one')} /></label>
      <div className="inline-actions cloud-key-actions">
        <Button variant="outline" disabled={busy || !!key.trim()} onClick={() => { if (window.isSecureContext) { setKey(makeVaultKey()); setResponse(t('تم إنشاء المفتاح، انسخه واحفظه قبل المزامنة.', 'Key generated. Copy and keep it before syncing.')); } else setResponse(t('المزامنة تحتاج HTTPS.', 'Sync requires HTTPS.')); }}><KeyRound size={16} />{t('أنشئ مفتاحاً', 'Generate key')}</Button>
        <Button variant="ghost" disabled={!key || busy} onClick={() => void navigator.clipboard?.writeText(key.trim()).then(() => setResponse(t('تم نسخ المفتاح.', 'Key copied.'))).catch(() => setResponse(t('لا يمكن للمتصفح الوصول إلى الحافظة.', 'The browser couldn’t access the clipboard.')))}><Copy size={15} />{t('انسخ المفتاح', 'Copy key')}</Button>
        <Button variant="ghost" disabled={!key || busy} onClick={() => void forget()}>{t('انسَ المفتاح', 'Forget key')}</Button>
      </div>
      {response && <p className="help-text" role="status">{response}</p>}
      <div className="dialog-actions"><Button disabled={!key || busy} onClick={() => void sync()}><Cloud size={17} />{busy ? t('بنزامن…', 'Syncing…') : t('زامن الآن', 'Sync now')}</Button></div>
    </Dialog>}
  </section>;
}
