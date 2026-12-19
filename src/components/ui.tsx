import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronRight, CircleAlert, X } from 'lucide-react';
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import type { Team } from '../domain/model';
import { useLocale } from './Locale';

export function Arrow({ size = 16, ...props }: { size?: number; className?: string }) {
  const { lang } = useLocale();
  return lang === 'ar' ? <ArrowLeft size={size} {...props} /> : <ArrowRight size={size} {...props} />;
}
export function Next({ size = 17 }: { size?: number }) { const { lang } = useLocale(); return lang === 'ar' ? <ChevronLeft size={size} /> : <ChevronRight size={size} />; }
export function Prev({ size = 17 }: { size?: number }) { const { lang } = useLocale(); return lang === 'ar' ? <ChevronRight size={size} /> : <ChevronLeft size={size} />; }
export function Button({ variant = 'primary', className = '', type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'gold' | 'outline' | 'ghost' | 'danger' }) {
  return <button type={type} className={`button button-${variant} ${className}`} {...props} />;
}
export function IconButton({ label, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" className={`icon-button ${className}`} aria-label={label} title={label} {...props} />;
}
export function Badge({ children, tone = 'mint', dot = false }: { children: ReactNode; tone?: 'mint' | 'sand' | 'neutral' | 'red'; dot?: boolean }) {
  return <span className={`badge badge-${tone}`}>{dot && <span className="badge-dot" aria-hidden="true" />}{children}</span>;
}
export function Empty({ icon, title, detail, action }: { icon?: ReactNode; title: string; detail?: string; action?: ReactNode }) {
  return <div className="empty"><div className="empty-icon">{icon ?? <CircleAlert size={23} />}</div><h3>{title}</h3>{detail && <p>{detail}</p>}{action}</div>;
}
export function Toggle({ checked, set, label, disabled }: { checked: boolean; set: (on: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" disabled={disabled} aria-checked={checked} aria-label={label} className="switch" onClick={() => set(!checked)}><span /></button>;
}
export function Dialog({ title, subtitle, children, close, wide = false }: { title: string; subtitle?: string; children: ReactNode; close: () => void; wide?: boolean }) {
  const { t } = useLocale(); const id = useId(); const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = ref.current; el?.showModal(); return () => { el?.close(); }; }, []);
  return <dialog ref={ref} aria-labelledby={id} className={`dialog ${wide ? 'dialog-wide' : ''}`}
    onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="dialog-inner">
      <header className="dialog-heading"><div><h2 id={id}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        <IconButton label={t('إغلاق', 'Close')} onClick={close}><X size={19} /></IconButton></header>
      {children}
    </div>
  </dialog>;
}
export function Crest({ club, size = 32 }: { club?: Team; size?: number }) {
  const color = club?.primary ?? '#56796a', accent = club?.accent ?? '#efd48d';
  const bright = ['MCI', 'TOT', 'FUL', 'LEE', 'WOL', 'COV', 'HUL'].includes(club?.short ?? '');
  return <svg viewBox="0 0 34 38" width={size} height={size * 1.1} aria-hidden="true" className="crest">
    <path d="M17 1.3 32 5.7v13c0 8-5.6 13.6-15 17.8C7.6 32.3 2 26.7 2 18.7v-13z" fill={color} />
    <path d="M17 3.9 29.5 7.5v11.2c0 6.8-4.8 11.8-12.5 15.1C9.3 30.5 4.5 25.5 4.5 18.7V7.5z" fill="none" stroke={accent} strokeWidth="1" />
    <path d="m17 7.5 2.2 3.9-2.2 1.7-2.2-1.7zM13 27l4 2.5 4-2.5" fill={accent} />
    <text x="17" y="23.2" textAnchor="middle" fill={bright ? accent : '#fff'} fontSize={club && club.short.length > 3 ? '7.8' : '9.3'} fontFamily="Arial, sans-serif" fontWeight="900">{club?.short ?? 'FPL'}</text>
  </svg>;
}
export function Jersey({ club, size = 45 }: { club?: Team; size?: number }) {
  return <svg viewBox="0 0 52 48" width={size} height={size * .92} aria-hidden="true" className="jersey" style={{ '--kit': club?.primary ?? '#528c79', '--kit-accent': club?.accent ?? '#bbe4d4' } as CSSProperties}>
    <path fill="var(--kit)" stroke="var(--kit-accent)" strokeWidth="1.2" d="M17.5 3 6 9 1.5 20l9.5 4.2 3.3-6.5V44h23.4V17.7l3.3 6.5 9.5-4.2L46 9 34.5 3c-2 3.5-5.1 5-8.5 5s-6.5-1.5-8.5-5Z" />
    <path d="M17.5 3c1.5 5 4.5 8 8.5 8s7-3 8.5-8M4 16.3l8.8 4M48 16.3l-8.8 4M14.4 40.2h23.2" fill="none" stroke="var(--kit-accent)" opacity=".8" strokeWidth="1.6" />
    <path d="M26 13v25M21 14v24M31 14v24" stroke="#fff" opacity=".16" strokeWidth="2" />
    <path d="m33 17 2.3 1.3v2.3L33 22l-2.3-1.4v-2.3Z" fill="var(--kit-accent)" />
  </svg>;
}
export function Toast({ message, onDismiss, tone = 'success' }: { message: string; onDismiss: () => void; tone?: 'success' | 'warn' }) {
  const { t } = useLocale();
  return <div className="toast" role="status">{tone === 'success' ? <Check size={18} /> : <CircleAlert size={18} />}<span>{message}</span>
    <IconButton label={t('إغلاق', 'Dismiss')} onClick={onDismiss}><X size={16} /></IconButton></div>;
}
