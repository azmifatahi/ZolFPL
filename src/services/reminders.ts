import { App } from '@capacitor/app';
import { useEffect, useRef } from 'react';
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications';
import { deadlineRound, gameweek, type Dataset, type Lang, type Round } from '../domain/model';
import type { Preferences } from './storage';
import { isAndroid, nativeTools } from './platform';

const first = 26000, last = 26399;
let pendingSequence = Promise.resolve();
let migrated = false;
export const exactReminderStatus = async () => !isAndroid || (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted';
export const requestExactReminders = async () => !isAndroid || (await LocalNotifications.changeExactNotificationSetting()).exact_alarm === 'granted';
export async function permitReminders() {
  if (!isAndroid) return true; // Foreground reminders in the browser do not need a permission prompt.
  try {
    const current = await LocalNotifications.checkPermissions();
    return (current.display === 'granted' ? current : await LocalNotifications.requestPermissions()).display === 'granted';
  } catch { return false; }
}
export function reminderCopy(lang: Lang, round: number, minutes: number, plan = false, demo = false) {
  const time = lang === 'ar' ? (minutes === 1440 ? '24 ساعة' : minutes === 180 ? '3 ساعات' : minutes === 60 ? 'ساعة' : '30 دقيقة')
    : (minutes === 1440 ? '24 hours' : minutes === 180 ? '3 hours' : minutes === 60 ? '1 hour' : '30 minutes');
  const body = lang === 'ar' ? `${gameweek(round, lang)} تقفل بعد ${time}. ${demo ? 'هذه جولة تجريبية.' : 'راجع تشكيلتك في الموقع الرسمي.'}`
    : `${gameweek(round, lang)} closes in ${time}. ${demo ? 'This is a demo round.' : 'Check your team on the official site.'}`;
  const title = plan ? (lang === 'ar' ? 'يا زول، وقت مراجعة الخطة' : 'Time to review your plan') : (lang === 'ar' ? 'يا زول، الديدلاين قرّب!' : 'Deadline approaching!');
  return { title, body };
}
export function scheduleItems(data: Dataset, prefs: Preferences, now = Date.now(), past = 0) {
  if (!prefs.reminders || data.mode === 'demo' || data.mode === 'offline') return [];
  const rounds = data.rounds.filter(r => !r.finished && Date.parse(r.deadline) > now).slice(0, 4);
  const result: (LocalNotificationSchema & { fire: number })[] = [];
  const add = (r: Round, offset: number, slot: number, plan = false) => {
    const fire = Date.parse(r.deadline) - offset * 60000;
    if (fire <= now - past) return;
    result.push({ id: first + r.id * 10 + slot, ...reminderCopy(prefs.lang, r.id, offset, plan, data.mode === 'demo'),
      channelId: 'zolfpl-deadline-v1', schedule: { at: new Date(fire), allowWhileIdle: true }, fire });
  };
  const next = deadlineRound(data, now);
  for (const r of rounds) [1440, 180, 30].forEach((offset, i) => {
    if (prefs.offsets.includes(offset) && !(r.id === next?.id && prefs.rules.mode === 'draft-auto' && offset === prefs.rules.lead)) add(r, offset, i);
  });
  if (next && prefs.rules.mode === 'draft-auto') add(next, prefs.rules.lead, 4, true);
  return result;
}
export function useReminders(data: Dataset, prefs: Preferences, notify: (message: string) => void, onError: () => void) {
  const callback = useRef(notify); callback.current = notify;
  const error = useRef(onError); error.current = onError;
  // Score changes don't recreate alarm timers. The native worker also checks for changed UTC deadlines.
  const config = JSON.stringify({ enabled: prefs.reminders, lang: prefs.lang, offsets: prefs.offsets,
    plan: prefs.rules.mode === 'draft-auto' ? prefs.rules.lead : 0, captured: data.updated,
    events: data.rounds.filter(r => !r.finished).map(r => ({ id: r.id, deadline: Date.parse(r.deadline) })) });
  useEffect(() => {
    if (isAndroid) {
      const sync = () => {
        pendingSequence = pendingSequence.then(async () => {
          if (!migrated) {
            // Remove only ZolFPL's v1 alarms before creating v2 alarms, to avoid duplicate alerts on upgrades.
            const { notifications } = await LocalNotifications.getPending();
            const legacy = notifications.filter(n => n.id >= first && n.id <= last).map(n => ({ id: n.id }));
            if (legacy.length) await LocalNotifications.cancel({ notifications: legacy });
            migrated = true;
          }
          await nativeTools.syncReminders(JSON.parse(config));
        }).catch(() => error.current());
      };
      sync();
      const listener = App.addListener('appStateChange', ({ isActive }) => { if (isActive) sync(); });
      return () => { void listener.then(handle => handle.remove()).catch(() => {}); };
    }
    if (!prefs.reminders) return;
    let lastCheck = Date.now();
    const tick = () => {
      const now = Date.now();
      const notifyItems = scheduleItems(data, prefs, now, Math.min(now - lastCheck + 1, 120_000)).filter(n => n.fire > lastCheck && n.fire <= now);
      lastCheck = now;
      if (notifyItems.length) callback.current(`${notifyItems[0].title} ${notifyItems[0].body}`);
    };
    const timer = window.setInterval(tick, 15000);
    return () => window.clearInterval(timer);
    // Recreate scheduling only when the set of deadlines or preferences changes, not on score refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config]);
}
