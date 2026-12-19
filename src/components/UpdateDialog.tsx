import { Download, RefreshCw } from 'lucide-react';
import { isAndroid } from '../services/platform';
import type { UpdateModel } from '../services/updates';
import { useLocale } from './Locale';
import { Button, Dialog } from './ui';

export function useUpdateStatus(update: UpdateModel) {
  const { t } = useLocale();
  const updateCopy = {
    idle: t('تحقّق من أحدث إصدار عند الحاجة.', 'Check for the most recent release.'), checking: t('بنفحص أحدث إصدار على GitHub…', 'Checking the latest release on GitHub…'),
    current: t('نسختك محدثة.', 'You’re up to date.'), 'no-release': t('ما في إصدار APK موقّع منشور حتى الآن.', 'No signed APK release has been published yet.'),
    available: t('في إصدار جديد جاهز.', 'A new release is available.'), error: t('تعذّر التحقّق من الإصدار. حاول مرة ثانية.', 'The release could not be verified. Try again.'),
  }[update.state];
  return updateCopy;
}

export function UpdateDialog({ update, close }: { update: UpdateModel; close: () => void }) {
  const { t } = useLocale();
  const summary = useUpdateStatus(update);
  if (!update.release) return <Dialog title={t('تحديثات التطبيق', 'App updates')} subtitle={`ZolFPL ${update.version}`} close={close}>
    <p className="settings-copy" role="status">{summary}</p>
    <div className="dialog-actions"><Button variant="outline" disabled={update.state === 'checking'} onClick={() => void update.check()}><RefreshCw size={16} className={update.state === 'checking' ? 'spinning' : ''} />{t('افحص التحديثات', 'Check for updates')}</Button></div>
  </Dialog>;
  const installCopy: Record<string, string> = {
    INSTALL_PERMISSION: t('اسمح لـ ZolFPL بتثبيت التطبيقات من إعدادات أندرويد، ثم اضغط التحديث مجدداً.', 'Allow ZolFPL to install unknown apps in Android Settings, then retry.'),
    UPDATE_NETWORK: t('انقطع الاتصال أثناء التنزيل. حُذف الملف الناقص؛ جرّب بعد عودة الشبكة.', 'The connection dropped. The incomplete download was deleted; retry when online.'),
    UPDATE_TIMEOUT: t('انتهت مهلة تنزيل الحزمة. جرّب شبكة أكثر استقراراً.', 'The APK download timed out. Try a more reliable connection.'),
    UPDATE_DOWNLOAD: t('ملف الإصدار غير متاح على GitHub الآن. حاول مرة أخرى لاحقاً.', 'The release file is unavailable on GitHub. Try again later.'),
    UPDATE_STORAGE: t('لا توجد مساحة كافية لحفظ الحزمة. حرّر بعض المساحة ثم جرّب مجدداً.', 'There is not enough room to stage the APK. Free some space and retry.'),
    UPDATE_VERSION: t('الإصدار المثبت مساوٍ لهذا التحديث أو أحدث منه.', 'The installed version is already as new as this update.'),
    UPDATE_SIGNATURE: t('توقيع الإصدار لا يطابق النسخة المثبتة. لم نفتح المثبّت؛ لا تحذف التطبيق.', 'The release signature does not match this installation. The installer was not opened; do not uninstall.'),
    UPDATE_INTEGRITY: t('بيانات الحزمة أو بصمتها لا تطابق الإصدار المنشور. أوقفنا التثبيت.', 'The APK identity or checksum did not match. Installation was blocked.'),
    INVALID_UPDATE: t('أعد فحص الإصدارات قبل محاولة التثبيت.', 'Check for releases again before trying to install.'),
    INSTALLER_UNAVAILABLE: t('تعذّر تشغيل مثبّت أندرويد. تحقق من سياسة الجهاز وأذونات التثبيت.', 'Android could not open the installer. Check device policy and install permissions.'),
  };
  return <Dialog title={t('إصدار جديد من ZolFPL', 'A new ZolFPL release')} subtitle={`v${update.release.version} · ${(update.release.size / (1024 * 1024)).toFixed(1)} MB`} close={close}>
      <h3>{t('سجل التغييرات', 'Changelog')}</h3><div className="changelog" dir="auto">{update.release.changelog || t('لا توجد ملاحظات إصدار مضافة.', 'There are no release notes.')}</div>
      <p className="help-text">{t('على أندرويد، ثبّت فوق نسختك الحالية بدون حذفها. يلزم نفس التوقيع ومعرّف الحزمة. وافق على مثبّت أندرويد عند الطلب.', 'On Android, install over the existing app without uninstalling. The signing key and package ID must match. Confirm the system installer when prompted.')}</p>
      {update.installing && <div className="update-progress"><progress value={update.progress} max={100} /><span dir="ltr">{update.progress}%</span></div>}
      {update.installError && <p className="ink-error" role="alert">{installCopy[update.installError] ?? t('تعذّر تجهيز التحديث. لم تتغير بياناتك المحلية.', 'The update could not be prepared. Your local data has not changed.')}</p>}
      {update.handedOff && <p role="status">{t('اتّبع خطوات التثبيت في نافذة النظام.', 'Finish in the Android system installer.')}</p>}
      <div className="dialog-actions"><Button disabled={update.installing} onClick={() => void update.install()}><Download size={16} />{isAndroid ? t('حدّث الآن', 'Update now') : t('حمّل APK', 'Download APK')}</Button></div>
    </Dialog>;
}
