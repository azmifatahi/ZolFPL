import { Database, RefreshCw, WifiOff } from 'lucide-react';
import type { Dataset } from '../domain/model';
import { useLocale } from './Locale';
import { Button } from './ui';

export function FplSync({ data, demo, busy, failed, refresh, setDemo }: { data: Dataset; demo: boolean; busy: boolean; failed: boolean; refresh: () => void; setDemo: (on: boolean) => void }) {
  const { t, fmt } = useLocale();
  if (!demo && data.mode === 'live') return null;
  const cached = data.mode === 'stale';
  const timestamp = cached ? fmt(data.updated, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }) : '';
  const title = demo ? t('أنت في العرض التجريبي', 'You’re viewing the demo') : cached ? t('آخر مزامنة ناجحة', 'Last successful sync') + `: ${timestamp}`
    : busy ? t('بنجيب بيانات FPL…', 'Syncing FPL data…') : t('بيانات FPL غير متاحة حالياً', 'FPL data is unavailable');
  return <div className="notice fpl-sync">
    {cached || demo ? <Database size={18} /> : busy ? <RefreshCw size={18} className="spinning" /> : <WifiOff size={18} />}
    <div role="status"><strong>{title}</strong><p>{demo ? t('هذه أمثلة وليست نتائج حية.', 'These are examples, not live results.') : cached
      ? data.source === 'github' ? t('نسخة عامة محفوظة على GitHub؛ النتيجة قد لا تكون لحظية.', 'Public GitHub snapshot; scores may not be current.')
        : t('نعرض البيانات المحفوظة إلى أن ينجح الاتصال بالمصدر.', 'Showing the saved data until a fresh read succeeds.')
      : failed ? t('لا توجد مزامنة ناجحة على هذا الجهاز بعد. مسوداتك محفوظة.', 'No successful sync on this device yet. Your drafts are kept.')
        : t('باقي أقسام التطبيق تظل متاحة أثناء الاتصال.', 'You can keep using the app while it connects.')}</p></div>
    <div className="inline-actions">
      {!demo && <Button variant="outline" disabled={busy} onClick={refresh}>{t('أعد المحاولة', 'Retry sync')}</Button>}
      {(demo || data.mode === 'offline') && <Button variant={demo ? 'outline' : 'ghost'} onClick={() => setDemo(!demo)}>{demo ? t('ارجع للبيانات الحقيقية', 'Return to real data') : t('جرّب العرض التجريبي', 'Try demo')}</Button>}
    </div>
  </div>;
}
