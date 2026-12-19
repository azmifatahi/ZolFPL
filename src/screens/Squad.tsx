import { ArrowLeftRight, Bookmark, Check, ClipboardList, ExternalLink, FileCheck2, FolderOpen, Globe2, Info, Pencil, Plus, Search, Shirt, Star, Trash2, UsersRound, Wallet } from 'lucide-react';
import { useState } from 'react';
import { assignArmband, round1, squadLineup } from '../domain/analysis';
import { cost, findPlayer, findTeam, gameweek, money, positions, quotas, validateSquad, type Dataset, type Draft, type Player, type Pos, type Squad as SquadModel } from '../domain/model';
import { useLocale } from '../components/Locale';
import { Pitch } from '../components/Pitch';
import { PlayerDialog, PlayerPicker } from '../components/PlayerCards';
import { go, routeHref } from '../components/Shell';
import { Arrow, Badge, Button, Crest, Dialog, Empty, IconButton } from '../components/ui';
import { type Workspace } from '../services/storage';
import { openFinalFpl } from '../services/platform';
import { saveDraft } from '../services/workspace';

export type UpdateWork = (patch: (work: Workspace) => Workspace) => Promise<boolean>;
export function SquadTabs({ current, count, published }: { current: 'squad' | 'drafts' | 'players' | 'published'; count: number; published?: boolean }) {
  const { t } = useLocale();
  return <nav className="squad-tabs" aria-label={t('خيارات التشكيلة', 'Squad sections')}>
    <a href={routeHref('squad')} aria-current={current === 'squad' ? 'page' : undefined}><Shirt size={16} />{t('منشئ التشكيلة', 'Squad builder')}</a>
    {published && <a href={routeHref('published')} aria-current={current === 'published' ? 'page' : undefined}><Globe2 size={16} />{t('التشكيلة المنشورة', 'Published squad')}</a>}
    <a href={routeHref('drafts')} aria-current={current === 'drafts' ? 'page' : undefined}><FolderOpen size={16} />{t('المسودات', 'Drafts')}<span>{count}</span></a>
    <a href={routeHref('players')} aria-current={current === 'players' ? 'page' : undefined}><Search size={16} />{t('دليل اللاعبين', 'Player explorer')}</a>
  </nav>;
}
function DraftCompare({ data, draft, baseline, round, close }: { data: Dataset; draft: SquadModel; baseline: SquadModel; round: number; close: () => void }) {
  const { t, player } = useLocale();
  const added = draft.ids.filter(id => !baseline.ids.includes(id));
  const removed = baseline.ids.filter(id => !draft.ids.includes(id));
  const show = (ids: number[]) => ids.map(id => findPlayer(data, id)).filter((p): p is Player => !!p);
  const old = squadLineup(data, baseline, round), next = squadLineup(data, draft, round);
  const metrics = [
    [t('قيمة السوق', 'Market value'), money(cost(baseline, data.players)), money(cost(draft, data.players))],
    [t('المتبقي', 'Bank'), money(baseline.budget - cost(baseline, data.players)), money(draft.budget - cost(draft, data.players))],
    [t('نقاط أساسية متوقعة', 'Projected XI points'), old.xi.length ? round1(old.points) : '—', next.xi.length ? round1(next.points) : '—'],
    [t('الكابتن', 'Captain'), player(old.captain), player(next.captain)],
  ];
  return <Dialog title={t('المسودة مقابل مرجع المقارنة', 'Draft vs comparison reference')} subtitle={t('المقارنة بسعر السوق وتوقعات الجولة، بدون خصم نقاط التبديل.', 'Compare market value and projections before any transfer hits.')} close={close} wide>
    <table className="comparison-table"><thead><tr><th>{t('المقياس', 'Metric')}</th><th>{t('المرجع', 'Reference')}</th><th>{t('المسودة', 'Draft')}</th></tr></thead>
      <tbody>{metrics.map(([label, before, after]) => <tr key={label}><th scope="row">{label}</th><td><bdi>{before}</bdi></td><td><bdi>{after}</bdi></td></tr>)}</tbody></table>
    <div className="compare-diffs">{([[t('إضافات', 'Incoming'), added, 'mint'], [t('مغادرون', 'Outgoing'), removed, 'red']] as const).map(([label, list, tone]) => <div key={label}>
      <Badge tone={tone}>{label} · {list.length}</Badge>{show(list).map(p => <div className="diff-player" key={p.id}><Crest club={findTeam(data, p.club)} size={23} /><strong>{player(p)}</strong><bdi>{money(p.price)}</bdi></div>)}{!list.length && <p className="muted">{t('لا تغييرات', 'No changes')}</p>}</div>)}</div>
  </Dialog>;
}

export function Squad({ data, round, work, update, notify, published, draftsMode = false }: {
  data: Dataset; round: number; work: Workspace; update: UpdateWork; notify: (text: string) => void; draftsMode?: boolean; published?: boolean;
}) {
  const { t, lang, player, team, position, issue, fmt } = useLocale();
  const squad = work.working;
  const drafts = work.drafts.filter(d => !d.deleted).sort((a, b) => b.updated - a.updated);
  const active = drafts.find(d => d.id === work.active);
  const current = cost(squad, data.players);
  const bank = squad.budget - current;
  const [picker, setPicker] = useState<{ pos?: Pos; out?: Player } | null>(null);
  const [writing, setWriting] = useState(false);
  const persist = async (patch: Parameters<UpdateWork>[0]) => {
    if (writing) return false;
    setWriting(true);
    try { return await update(patch); } finally { setWriting(false); }
  };
  const [editing, setEditing] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false), [name, setName] = useState('');
  const [compare, setCompare] = useState<SquadModel | null>(null);
  const [reviewPlan, setReviewPlan] = useState<Draft | null>(null);
  const [del, setDelete] = useState<Draft | null>(null);
  const [reset, setReset] = useState(false), [budget, setBudget] = useState(false), [budgetInput, setBudgetInput] = useState('');
  const [confirmBaseline, setConfirmBaseline] = useState(false);
  const inEdit = editing ? findPlayer(data, editing) : undefined;
  const patchSquad = (s: SquadModel) => persist(w => ({ ...w, working: s }));
  const pickerOpen = (pos?: Pos, out?: Player) => { setError(''); setPicker({ pos, out }); };
  const add = async (p: Player) => {
    if (!picker) return;
    const old = picker.out?.id;
    const next = { ...squad, ids: old ? squad.ids.map(id => id === old ? p.id : id) : [...squad.ids, p.id],
      captain: squad.captain === old ? undefined : squad.captain, vice: squad.vice === old ? undefined : squad.vice };
    const problem = validateSquad(next, data);
    if (problem) return setError(issue(problem));
    if (!await patchSquad(next)) return;
    setPicker(null); setError(''); notify(t('تم تعديل تشكيلتك.', 'Squad updated.'));
  };
  const save = async (replace: string | null) => {
    if (!name.trim() || !squad.ids.length) return;
    const problem = validateSquad(squad, data);
    if (problem) return setError(issue(problem));
    if (!replace && work.drafts.length >= 75) return setError(t('وصلت حدّ المسودات لهذا الموسم. حدّث مسودة موجودة.', 'Draft limit for this season reached. Update an existing draft.'));
    if (!await persist(w => saveDraft(w, squad, name, round, 'manual', replace))) return;
    setSaving(false); notify(t('مسودتك اتحفظت يا زول.', 'Draft saved.'));
  };
  const chooseCap = async (id: number, role: 'captain' | 'vice') => {
    const next = assignArmband(data, squad, round, id, role);
    if (!next) { notify(t('اختَر نائباً مختلفاً من الأساسيين.', 'Choose a different starter for vice captain.')); return; }
    if (!await patchSquad(next)) return;
    setEditing(null);
    notify(t('تم حفظ الاختيار.', 'Selection saved.'));
  };
  const baselineProblem = validateSquad(squad, data, true);
  return <div className="page-flow">
    <header className="page-title"><div><div className="eyebrow"><Shirt size={15} />{t('غرفة التشكيلة', 'THE SQUAD ROOM')}</div>
      <h1>{draftsMode ? t('المسودات', 'Drafts') : t('التشكيلة', 'Squad builder')}</h1>
      <p>{draftsMode ? t('خططك محفوظة، ارجع ليها في أي وقت وقارن قبل القرار.', 'Your plans are saved. Revisit and compare before committing.') : t('ابنِ قائمة الـ15 لاعب واحفظ خطتك للجولة الجاية.', 'Build your 15-player squad and save your gameweek plan.')}</p></div>
      {draftsMode ? <Button onClick={() => go('squad')}><Plus size={18} />{t('منشئ التشكيلة', 'Squad builder')}</Button>
        : <Button disabled={!squad.ids.length} onClick={() => { setName(active?.name ?? gameweek(round, lang)); setError(''); setSaving(true); }}><Bookmark size={18} />{t('احفظ مسودة', 'Save draft')}</Button>}</header>
    <SquadTabs current={draftsMode ? 'drafts' : 'squad'} count={drafts.length} published={published} />
    {draftsMode ? <section className="card drafts-card">
      <div className="card-heading"><div className="heading-glyph"><FolderOpen size={21} /></div><div><h2>{t('خططي المحفوظة', 'Saved plans')}</h2><p>{drafts.length} {t('مسودة', 'drafts')} · {t('محفوظة على الجهاز', 'Saved on this device')}</p></div></div>
      {drafts.length ? <div className="draft-list">{drafts.map(d => <div className="draft-row" key={d.id}><div className="icon-tile tone-mint"><ClipboardList size={21} /></div>
        <div className="draft-name"><h3>{d.name}</h3><p>{d.round ? gameweek(d.round, lang) + ' · ' : ''}{fmt(d.updated, { dateStyle: 'medium' })} · <bdi>{d.ids.length}/15</bdi></p></div>
        <div className="draft-actions"><Button variant="outline" disabled={writing || data.mode === 'offline'} onClick={async () => { if (await persist(w => ({ ...w, active: d.id, working: { ids: d.ids, budget: d.budget, captain: d.captain, vice: d.vice } }))) go('squad'); }}><Pencil size={15} />{t('تعديل', 'Edit')}</Button>
          {d.plan && <IconButton label={t('خطوات الخطة', 'Plan checklist')} onClick={() => setReviewPlan(d)}><FileCheck2 size={17} /></IconButton>}
          <IconButton label={t('قارن بمرجع التشكيلة', 'Compare with squad reference')} disabled={!work.baseline || data.mode === 'offline'} onClick={() => setCompare(d)}><ArrowLeftRight size={17} /></IconButton>
          <IconButton label={t('احذف المسودة', 'Delete draft')} onClick={() => setDelete(d)}><Trash2 size={17} /></IconButton></div></div>)}</div>
        : <Empty icon={<FolderOpen size={27} />} title={t('لسّه ما في مسودات', 'No drafts yet')} detail={t('جهّز أول تشكيلة واحفظها، أو خذ خطة من مساعد زول.', 'Save a squad from the builder or start with a Zol Assistant plan.')} action={<Button variant="outline" onClick={() => go('squad')}>{t('جهّز تشكيلتك', 'Build a squad')}<Arrow /></Button>} />}
    </section> : <>
      <div className="squad-metrics">
        <div className="card budget-stat"><div className="icon-tile tone-mint"><UsersRound size={21} /></div><div><span>{t('اللاعبون', 'Players')}</span><strong dir="ltr">{squad.ids.length}/15</strong></div></div>
        <div className="card budget-stat"><div className="icon-tile tone-gold"><Wallet size={21} /></div><div><span>{t('قيمة التشكيلة', 'Squad value')}</span><strong dir="ltr">{money(current)}</strong></div></div>
        <div className="card budget-stat"><div className="icon-tile tone-mint"><Wallet size={21} /></div><div><span>{t('المتبقي', 'Bank')}</span><strong className={bank < 0 ? 'ink-error' : ''} dir="ltr">{money(bank)}</strong></div><IconButton label={t('تعديل الميزانية', 'Edit budget')} onClick={() => { setBudgetInput((squad.budget / 10).toFixed(1)); setBudget(true); }}><Pencil size={16} /></IconButton></div>
      </div>
      <div className="squad-layout">
        <Pitch data={data} round={round} squad={squad} onPlayer={setEditing} onAdd={p => pickerOpen(p)} />
        <section className="card squad-roster">
          <div className="card-heading"><div className="heading-glyph"><ClipboardList size={20} /></div><div><h2>{t('قائمة الفريق', 'Squad list')}</h2><p>{active?.name ?? t('التشكيلة المحلية قيد العمل', 'Local working squad')}</p></div><IconButton className="card-link" label={t('أضف لاعباً', 'Add a player')} onClick={() => pickerOpen()} disabled={squad.ids.length >= 15}><Plus size={20} /></IconButton></div>
          <div className="roster-groups">{positions.map(pos => {
            const list = squad.ids.map(id => findPlayer(data, id)).filter((p): p is Player => p?.pos === pos);
            return <div className="roster-group" key={pos}><div className="roster-label"><strong>{position(pos)}</strong><span dir="ltr">{list.length}/{quotas[pos]}</span></div>
              {list.map(p => <button type="button" className="roster-player" key={p.id} onClick={() => setEditing(p.id)}><Crest size={21} club={findTeam(data, p.club)} /><div><strong>{player(p)}</strong><small>{team(findTeam(data, p.club))}</small></div><bdi>{money(p.price)}</bdi></button>)}
              {list.length < quotas[pos] && <button type="button" className="roster-add text-link" onClick={() => pickerOpen(pos)}><Plus size={15} />{t('أضف لاعباً', 'Add player')}</button>}</div>;
          })}</div>
          <div className="roster-footer">
            <Button variant="outline" disabled={!work.baseline || data.mode === 'offline'} onClick={() => setCompare(squad)}><ArrowLeftRight size={16} />{t('قارن بالمرجع', 'Compare with reference')}</Button>
            <Button variant="ghost" disabled={!!baselineProblem} onClick={() => setConfirmBaseline(true)}><Check size={16} />{t('ثبّت كمرجع', 'Set as reference')}</Button>
          </div>
          <div className="roster-tail"><span>{work.baselineName ? <>{t('المرجع:', 'Reference:')} <bdi>{work.baselineName}</bdi></> : t('سعر السوق', 'Market prices')}</span><button type="button" className="text-link" disabled={!squad.ids.length} onClick={() => setReset(true)}>{t('ابدأ من الصفر', 'Start over')}</button></div>
        </section>
      </div>
    </>}
    {picker && <PlayerPicker data={data} only={picker.pos} selected={picker.out} exclude={squad.ids} error={error} add={add} close={() => { setPicker(null); setError(''); }} />}
    {inEdit && <PlayerDialog data={data} p={inEdit} round={round} close={() => setEditing(null)} actions={<>
      <Button onClick={() => { setEditing(null); pickerOpen(inEdit.pos, inEdit); }}><ArrowLeftRight size={16} />{t('استبدال', 'Replace')}</Button>
      <Button variant="outline" disabled={!!baselineProblem} onClick={() => chooseCap(inEdit.id, 'captain')}><Star size={16} />{t('كابتن', 'Captain')}</Button>
      <Button variant="outline" disabled={!!baselineProblem} onClick={() => chooseCap(inEdit.id, 'vice')}>{t('نائب', 'Vice captain')}</Button>
      <Button variant="danger" onClick={async () => { if (await patchSquad({ ...squad, ids: squad.ids.filter(id => id !== inEdit.id), captain: squad.captain === inEdit.id ? undefined : squad.captain, vice: squad.vice === inEdit.id ? undefined : squad.vice })) setEditing(null); }}><Trash2 size={16} />{t('إزالة', 'Remove')}</Button>
    </>} />}
    {saving && <Dialog title={t('احفظ تشكيلتك كمسودة', 'Save squad as a draft')} subtitle={t('لن تتغيّر تشكيلتك على حساب FPL.', 'This does not change your official FPL squad.')} close={() => setSaving(false)}>
      <form onSubmit={e => { e.preventDefault(); save(active?.id ?? null); }}><label className="field">{t('اسم المسودة', 'Draft name')}<input required maxLength={72} value={name} onChange={e => setName(e.target.value)} /></label>
        {error && <p className="ink-error" role="alert">{error}</p>}
        <div className="dialog-actions"><Button type="submit" disabled={writing}><Bookmark size={17} />{active ? t('حدّث المسودة', 'Update draft') : t('احفظ', 'Save')}</Button>{active && <Button variant="outline" disabled={writing} onClick={() => save(null)}>{t('احفظ كنسخة جديدة', 'Save a new copy')}</Button>}</div>
      </form>
    </Dialog>}
    {compare && work.baseline && <DraftCompare data={data} draft={compare} baseline={work.baseline} round={round} close={() => setCompare(null)} />}
    {reviewPlan?.plan && <Dialog title={t('خطوات الخطة المحفوظة', 'Saved plan checklist')} subtitle={reviewPlan.name} close={() => setReviewPlan(null)}>
      <div className="info-block"><Info size={18} /><div><strong>{t('الخطة لم تُرسل إلى FPL', 'This plan was not sent to FPL')}</strong><p>{t('راجع الجاهزية وأسعار البيع الحالية قبل تطبيقها في الموقع الرسمي.', 'Check current availability and selling prices before applying changes on FPL.')}</p></div></div>
      {reviewPlan.plan.transfers.map(change => <div className="detail-row" key={change.out}><strong>{player(findPlayer(data, change.out))} → {player(findPlayer(data, change.in))}</strong><Badge tone={change.hit ? 'sand' : 'mint'}>{change.hit ? '−4' : t('حر', 'Free')}</Badge></div>)}
      {!reviewPlan.plan.transfers.length && <p>{t('الخطة لا تقترح تبديلات.', 'No transfers were suggested.')}</p>}
      <div className="detail-row"><span>{t('الكابتن / النائب', 'Captain / vice captain')}</span><strong>{player(findPlayer(data, reviewPlan.captain ?? 0))} / {player(findPlayer(data, reviewPlan.vice ?? 0))}</strong></div>
      <div className="dialog-actions"><Button variant="outline" onClick={() => openFinalFpl(!!reviewPlan.plan?.transfers.length)}>{t('افتح FPL للتنفيذ', 'Open FPL to apply')}<ExternalLink size={16} /></Button></div>
    </Dialog>}
    {del && <Dialog title={t('حذف المسودة؟', 'Delete this draft?')} subtitle={del.name} close={() => setDelete(null)}>
      <p>{t('ستُحذف الخطة من قائمة المسودات، وتبقى تشكيلتك قيد العمل كما هي.', 'This removes the draft, not your working squad.')}</p>
      <div className="dialog-actions"><Button variant="danger" disabled={writing} onClick={async () => { if (await persist(w => ({ ...w, active: w.active === del.id ? null : w.active, drafts: w.drafts.map(d => d.id === del.id ? { ...d, updated: Math.max(Date.now(), d.updated + 1), deleted: true } : d) }))) { setDelete(null); notify(t('تم حذف المسودة.', 'Draft deleted.')); } }}>{t('احذف المسودة', 'Delete draft')}</Button><Button variant="ghost" onClick={() => setDelete(null)}>{t('إلغاء', 'Cancel')}</Button></div>
    </Dialog>}
    {reset && <Dialog title={t('تشكيلة جديدة من الصفر؟', 'Start an empty squad?')} subtitle={t('المسودات والمرجع الحالي لن يتغيّرا.', 'Your drafts and comparison reference will stay saved.')} close={() => setReset(false)}>
      <div className="dialog-actions"><Button variant="danger" disabled={writing} onClick={async () => { if (await persist(w => ({ ...w, active: null, working: { ids: [], budget: w.working.budget } }))) setReset(false); }}>{t('ابدأ من الصفر', 'Start over')}</Button><Button variant="ghost" onClick={() => setReset(false)}>{t('إلغاء', 'Cancel')}</Button></div>
    </Dialog>}
    {budget && <Dialog title={t('ميزانية التشكيلة', 'Squad budget')} subtitle={t('أدخل القيمة الإجمالية المتاحة بالملايين، وليس رصيد البنك فقط.', 'Enter the total available value in millions, not just the money in the bank.')} close={() => setBudget(false)}>
      <form onSubmit={async e => { e.preventDefault(); const n = Math.round(Number(budgetInput) * 10); if (Number.isFinite(n) && n >= 100 && n <= 3000 && await patchSquad({ ...squad, budget: n })) setBudget(false); }}>
        <label className="field">{t('الميزانية (£m)', 'Budget (£m)')}<input type="number" dir="ltr" min="10" max="300" step="0.1" required value={budgetInput} onChange={e => setBudgetInput(e.target.value)} /></label><div className="dialog-actions"><Button type="submit">{t('حفظ الميزانية', 'Save budget')}</Button></div>
      </form>
    </Dialog>}
    {confirmBaseline && <Dialog title={t('ثبّت مرجع المقارنة؟', 'Set your comparison reference?')} subtitle={t('سيُستخدم هذا الفريق عند مقارنة المسودات. هذا لا يرسل أي تغيير إلى FPL.', 'Draft comparisons will use this squad. Nothing is sent to FPL.')} close={() => setConfirmBaseline(false)}>
      <div className="dialog-actions"><Button disabled={writing} onClick={async () => { if (await persist(w => ({ ...w, baseline: { ...squad, ids: [...squad.ids] }, baselineName: t('المرجع المحلي', 'Local reference') }))) { setConfirmBaseline(false); notify(t('تم تثبيت مرجع المقارنة.', 'Comparison reference saved.')); } }}>{t('ثبّت المرجع', 'Set reference')}</Button></div>
    </Dialog>}
  </div>;
}
