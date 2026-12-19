import { Bookmark, ClipboardList, Globe2, Info, Star, Wallet } from 'lucide-react';
import { useState } from 'react';
import { cost, findTeam, gameweek, money, validateSquad, type Dataset, type Player } from '../domain/model';
import { useLocale } from '../components/Locale';
import { Pitch } from '../components/Pitch';
import { go } from '../components/Shell';
import { Arrow, Badge, Button, Crest, Dialog, Empty } from '../components/ui';
import { publishedLineup, type PublishedTeam } from '../services/publicTeam';
import { SquadTabs } from './Squad';

export function PublishedSquad({ data, result, draftCount, canSave, builderEmpty, onSave, changeEntry, onPlayer }: {
  data: Dataset; result: PublishedTeam | null; draftCount: number; canSave: boolean; builderEmpty: boolean;
  onSave: (result: PublishedTeam, seed: boolean) => Promise<boolean>; changeEntry: () => void; onPlayer: (id: number) => void;
}) {
  const { t, lang, player, team } = useLocale();
  const [confirm, setConfirm] = useState(false), [seed, setSeed] = useState(false), [saving, setSaving] = useState(false);
  const lineup = result && publishedLineup(data, result);
  const roster = (label: string, players: Player[]) => <div className="roster-group">
    <div className="roster-label"><strong>{label}</strong><span>{players.length}</span></div>
    {players.map(p => <button className="roster-player" key={p.id} type="button" onClick={() => onPlayer(p.id)}>
      <Crest club={findTeam(data, p.club)} size={21} /><div><strong>{player(p)}</strong><small>{team(findTeam(data, p.club))}</small></div><bdi>{money(p.price)}</bdi></button>)}
  </div>;
  return <div className="page-flow">
    <header className="page-title"><div><div className="eyebrow"><Globe2 size={16} />{t('عرض عام · قراءة فقط', 'PUBLIC VIEW · READ ONLY')}</div>
      <h1>{t('التشكيلة المنشورة', 'Published squad')}</h1>
      {result && <p><bdi>#{result.entry}</bdi> · {gameweek(result.round, lang)} · {t('موسم', 'Season')} <bdi>{result.season}</bdi></p>}</div>
      <Button variant="outline" onClick={changeEntry}>{t('غيّر رقم الفريق', 'Change entry ID')}<Arrow /></Button>
    </header>
    <SquadTabs current="published" count={draftCount} published />
    {lineup && result ? <>
      <div className="notice published-note"><Info size={17} /><p>{t('هذه اختيارات منشورة بعد الديدلاين، وليست تشكيلتك الخاصة الحالية. الأسعار والإحصاءات من أحدث بيانات الموسم المتاحة.', 'These are published gameweek picks, not your private current squad. Prices and stats are from the latest available season data.')}</p></div>
      <div className="squad-metrics">{[
        { Icon: ClipboardList, label: t('التشكيل', 'Formation'), value: lineup.formation },
        { Icon: Wallet, label: t('القيمة بسعر السوق', 'Market value'), value: money(cost(result.squad, data.players)) },
        { Icon: Star, label: t('رصيد الجولة المنشور', 'Published bank'), value: result.bank == null ? '—' : money(result.bank) },
      ].map(({ Icon, label, value }, i) => <div className="card budget-stat" key={label}><div className={`icon-tile ${i === 1 ? 'tone-gold' : ''}`}><Icon size={20} /></div>
        <div><span>{label}</span><strong dir="ltr">{value}</strong></div></div>)}</div>
      <div className="squad-layout">
        <Pitch data={data} squad={result.squad} round={result.round} lineup={lineup} onPlayer={onPlayer} />
        <section className="card squad-roster published-roster">
          <div className="card-heading"><div className="heading-glyph"><ClipboardList size={20} /></div><div><h2>{t('اللاعبون', 'Players')}</h2><p>{t('اضغط على لاعب لعرض تحليله وإحصاءاته.', 'Select a player for their stats and analysis.')}</p></div><Badge tone="mint">15</Badge></div>
          <div className="published-groups">{roster(t('الأساسيون', 'Starting XI'), lineup.xi)}{roster(t('دكة البدلاء', 'Bench'), lineup.bench)}</div>
          <div className="roster-footer"><Button variant="outline" disabled={!canSave} onClick={() => { setSeed(false); setConfirm(true); }}><Bookmark size={16} />{t('احفظ كمرجع للمقارنة', 'Save comparison reference')}</Button></div>
        </section>
      </div>
      {confirm && <Dialog title={t('احفظ الاختيارات كمرجع محلي؟', 'Save picks as a local reference?')} subtitle={t('يستبدل مرجع المقارنة لهذا الموسم فقط. مسوداتك محفوظة ولن يُرسل أي تغيير إلى FPL.', 'This replaces only this season’s comparison reference. Your saved drafts are kept and nothing is sent to FPL.')} close={() => { if (!saving) setConfirm(false); }}>
        {builderEmpty && !validateSquad(result.squad, data, true) && <label className="published-copy"><input type="checkbox" checked={seed} onChange={e => setSeed(e.target.checked)} disabled={saving} />{t('انسخ أيضاً إلى منشئ التشكيلة الفارغ بميزانية تقديرية للتحليل.', 'Also copy to the empty squad builder for analysis, with an estimated budget.')}</label>}
        <div className="dialog-actions"><Button disabled={saving || !canSave} onClick={async () => {
          setSaving(true);
          try { if (await onSave(result, seed)) setConfirm(false); }
          finally { setSaving(false); }
        }}><Bookmark size={16} />{saving ? t('بنحفظ…', 'Saving…') : t('احفظ المرجع', 'Save reference')}</Button><Button variant="ghost" disabled={saving} onClick={() => setConfirm(false)}>{t('إلغاء', 'Cancel')}</Button></div>
      </Dialog>}
    </> : <section className="card"><Empty icon={<Info size={23} />} title={t('ما في تشكيلة منشورة مفتوحة', 'No published squad is open')}
      detail={t('اختر رقم الفريق والجولة من جديد، أو افتح منشئ تشكيلتك المحلية.', 'Look up an entry and gameweek again, or open your local squad builder.')}
      action={<Button variant="outline" onClick={() => result ? changeEntry() : go('squad')}>{result ? t('أعد البحث', 'Look up picks again') : t('منشئ التشكيلة', 'Squad builder')}</Button>} /></section>}
  </div>;
}
