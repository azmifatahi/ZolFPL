import { createContext, useContext, type ReactNode } from 'react';
import type { Lang, Player, Pos, SquadIssue, Team } from '../domain/model';

const Locale = createContext<Lang>('ar');
export function LocaleProvider({ lang, children }: { lang: Lang; children: ReactNode }) { return <Locale.Provider value={lang}>{children}</Locale.Provider>; }
export function useLocale() {
  const lang = useContext(Locale);
  const t = (ar: string, en: string) => lang === 'ar' ? ar : en;
  const locale = lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
  const fmt = (date: string | number | Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, options).format(new Date(date));
  const team = (club?: Team) => club ? t(club.ar, club.name) : '—';
  const player = (p?: Player) => p ? t(p.ar, p.name) : '—';
  const position = (pos: Pos) => t(({ GK: 'حارس', DEF: 'دفاع', MID: 'وسط', FWD: 'هجوم' })[pos], ({ GK: 'Goalkeeper', DEF: 'Defender', MID: 'Midfielder', FWD: 'Forward' })[pos]);
  const issue = (error: SquadIssue | null) => error ? t({
    full: 'التشكيلة فيها 15 لاعباً بالفعل.', duplicate: 'اللاعب موجود في تشكيلتك.', unknown: 'في لاعبين غير متاحين في بيانات الموسم الحالي.',
    position: 'وصلت الحد الأقصى لهذا المركز.', club: 'المسموح 3 لاعبين فقط من نفس النادي.', budget: 'الإضافة تتجاوز ميزانيتك الحالية.', armband: 'اختَر كابتن ونائب مختلفين من فريقك.', incomplete: 'أكمل تشكيلتك إلى 15 لاعباً أولاً.',
  }[error], {
    full: 'The squad already contains 15 players.', duplicate: 'This player is already in your squad.', unknown: 'Some players are no longer available in this season.',
    position: 'There are no slots left in this position.', club: 'A maximum of three players per club is allowed.', budget: 'This goes over your budget.', armband: 'Choose a distinct captain and vice captain from your squad.', incomplete: 'Complete your 15-player squad first.',
  }[error]) : '';
  return { lang, t, fmt, team, player, position, issue };
}
