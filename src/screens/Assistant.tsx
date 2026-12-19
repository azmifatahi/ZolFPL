import { ArrowLeftRight, BadgeCheck, Bot, Check, ChevronDown, Crown, Dices, ExternalLink, FileCheck2, Info, LockKeyhole, ShieldCheck, Sparkles, Timer, WandSparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { availability, chipWindows, clubMatches, fdr, makePlan, otherClub, round1, type ChipWindow, type Plan } from '../domain/analysis';
import { findPlayer, findTeam, gameweek, validateSquad, type Dataset, type Round, type Rules, type Squad } from '../domain/model';
import { Pitch } from '../components/Pitch';
import { useLocale } from '../components/Locale';
import { go } from '../components/Shell';
import { Arrow, Badge, Button, Crest, Dialog, Empty } from '../components/ui';
import { openFinalFpl } from '../services/platform';

export function RulesFields({ data, squad, rules, set }: { data: Dataset; squad: Squad; rules: Rules; set: (r: Rules) => void }) {
  const { t, player } = useLocale();
  return <div className="rules-fields">
    <div className="mode-options" aria-label={t('وضع التشغيل', 'Planning mode')}>
      <button type="button" aria-pressed={rules.mode === 'review'} onClick={() => set({ ...rules, mode: 'review' })}><ShieldCheck size={18} /><div><strong>{t('مراجعة يدوية', 'Manual review')}</strong><small>{t('أنت تعتمد الخطة', 'You approve the plan')}</small></div>{rules.mode === 'review' && <Check size={16} />}</button>
      <button type="button" aria-pressed={rules.mode === 'draft-auto'} onClick={() => set({ ...rules, mode: 'draft-auto' })}><Timer size={18} /><div><strong>{t('مسودة تلقائية', 'Auto-draft')}</strong><small>{t('بدون تنفيذ في FPL', 'No external account changes')}</small></div>{rules.mode === 'draft-auto' && <Check size={16} />}</button>
    </div>
    <div className="fields-grid">
      <label className="field">{t('التبديلات المجانية', 'Free transfers')}<select value={rules.free} onChange={e => set({ ...rules, free: +e.target.value })}>{[0,1,2,3,4,5].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
      <label className="field">{t('سقف التبديلات المقترحة', 'Maximum suggested transfers')}<select value={rules.maxTransfers} onChange={e => set({ ...rules, maxTransfers: +e.target.value })}>{[0,1,2,3].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
      <label className="field">{t('قواعد خصم النقاط', 'Points-hit policy')}<select value={rules.hits} onChange={e => set({ ...rules, hits: e.target.value as Rules['hits'] })}>
        <option value="never">{t('بدون سالب', 'Never take a hit')}</option><option value="injured">{t('فقط عند إصابة أساسي', 'Injured starter only')}</option><option value="allow">{t('إذا كان العائد الصافي موجباً', 'Only if projected net gain is positive')}</option></select></label>
      <label className="field">{t('ثبّت الكابتن', 'Lock captain')}<select value={rules.captainSeason && rules.captainSeason !== data.season ? '' : rules.lockCaptain ?? ''} onChange={e => set({ ...rules, captainSeason: data.season, lockCaptain: e.target.value ? +e.target.value : null })}>
        <option value="">{t('اختيار المساعد', 'Assistant pick')}</option>{squad.ids.map(id => findPlayer(data, id)).filter(p => !!p).map(p => <option key={p.id} value={p.id}>{player(p)}</option>)}
      </select></label>
      {rules.mode === 'draft-auto' && <label className="field">{t('جهّز المسودة قبل الديدلاين بـ', 'Prepare draft before deadline')}<select value={rules.lead} onChange={e => set({ ...rules, lead: +e.target.value as Rules['lead'] })}>
        <option value="30">{t('30 دقيقة', '30 minutes')}</option><option value="60">{t('ساعة', '1 hour')}</option><option value="180">{t('3 ساعات', '3 hours')}</option>
      </select></label>}
    </div>
    <p className="help-text">{rules.mode === 'draft-auto' ? t('عند فتح التطبيق خلال النافذة المحددة، تُحفظ مسودة واحدة للجولة. لا يعمل التحليل في الخلفية ولا تُنفّذ تغييرات في حسابك الرسمي.', 'When the app is open in the chosen window, one local draft is saved per round. Planning does not run in the background or change your official account.') : t('المساعد لا ينفّذ أي تبديل في حساب FPL. راجع الخطّة ثم افتح FPL لتطبيقها.', 'The assistant never submits FPL transfers. Review the plan, then apply it on FPL.')}</p>
  </div>;
}

export function Assistant({ data, round, squad, rules, setRules, approve, onPlayer, prepared }: {
  data: Dataset; round: Round | null; squad: Squad; rules: Rules; setRules: (rules: Rules) => void;
  approve: (plan: Plan) => Promise<boolean>; onPlayer: (id: number) => void; prepared: boolean;
}) {
  const { t, lang, team, player, issue } = useLocale();
  const [review, setReview] = useState(false);
  const [settings, setSettings] = useState(false);
  const [approved, setApproved] = useState(false);
  const [saving, setSaving] = useState(false);
  const validation = validateSquad(squad, data, true);
  const plan = useMemo(() => round ? makePlan(data, squad, round.id, rules) : null, [data, squad, round, rules]);
  const chips = useMemo(() => round && !validation ? chipWindows(data, squad, round.id) : [], [data, squad, round, validation]);
  const captain = plan?.lineup.captain;
  const opponents = captain && round ? clubMatches(data, captain.club, round.id) : [];
  const chipLabels = { TC: 'Triple Captain', BB: 'Bench Boost', FH: 'Free Hit', WC: 'Wildcard' };
  const chipDetail = (window: ChipWindow) => window.signal === 'wait' ? t('ما في نافذة قوية في الجولات الست القريبة.', 'No strong window in the next six rounds.') : ({
    double: t('جولة مزدوجة وكابتن بتوقع قوي.', 'A double gameweek with a strong captain projection.'),
    bench: t('أربعة بدلاء بتوقع نقاط قابل للاستفادة.', 'Four bench players with useful projected points.'),
    blank: t('الفريق ينقصه عدة لاعبين في جولة فارغة.', 'Several squad members blank in this gameweek.'),
    rebuild: t('عدة مراكز فيها غيابات أو فورم ضعيف.', 'Several slots are flagged or out of form.'),
  })[window.signal];
  return <div className="page-flow">
    <header className="page-title"><div><div className="eyebrow"><Sparkles size={16} />{t('زاوية التحليل', 'ZOL INTELLIGENCE')}</div><h1>{t('مساعد زول', 'Zol Assistant')}</h1><p>{t('اقتراحات واضحة، والقرار الأخير ليك يا زول.', 'Clear recommendations. The final call is yours.')}</p></div>
      <Button variant="outline" onClick={() => setSettings(v => !v)}><LockKeyhole size={17} />{t('قواعد الخطة', 'Plan rules')}<ChevronDown size={15} /></Button></header>
    <section className="assistant-banner"><div className="assistant-banner-icon"><Bot size={28} /></div><div><div className="hero-kicker-copy">{round ? gameweek(round.id, lang) : t('محرك تحليل ZolFPL', 'ZolFPL analysis engine')}</div>
      <h2>{t('خطّة الجولة', 'Gameweek plan')}</h2><p>{t('الفورم، صعوبة الخصم، الجاهزية والميزانية — في توصية واحدة.', 'Form, fixture difficulty, availability and budget in one recommendation.')}</p></div><Badge tone="sand" dot>{rules.mode === 'review' ? t('مراجعة يدوية', 'Manual review') : t('مسودة تلقائية', 'Auto-draft')}</Badge></section>
    <div className="inline-actions"><Button variant="outline" onClick={() => openFinalFpl(data.mode !== 'demo' && !!plan?.transfers.length)}>{t('افتح FPL للاعتماد النهائي', 'Open FPL to finalize')}<ExternalLink size={16} /></Button></div>
    {settings && <section className="card settings-card"><div className="card-heading"><div className="heading-glyph"><ShieldCheck size={20} /></div><div><h2>{t('اضبط قواعد مساعد زول', 'Configure Zol Assistant')}</h2><p>{t('التغييرات تُحفظ مباشرة.', 'Your changes are saved immediately.')}</p></div></div><RulesFields data={data} squad={squad} rules={rules} set={setRules} /></section>}
    {(data.mode === 'stale' || data.mode === 'demo') && <div className="notice"><Info size={18} /><p>{data.mode === 'demo' ? t('هذه التوصيات مبنية على بيانات تجريبية للشرح.', 'These recommendations use illustrative demo data.') : t('التوصيات مبنية على آخر نسخة مخزّنة؛ راجع أحدث الجاهزية قبل القرار.', 'Recommendations use a cached snapshot. Check the latest availability before acting.')}</p></div>}
    {prepared && <div className="notice"><BadgeCheck size={19} /><div><strong>{t('تشكيلتك جاهزة للمراجعة', 'Your draft is ready to review')}</strong><p>{t('المسودة التلقائية متاحة في قائمة المسودات.', 'The automatic draft is available under Drafts.')}</p></div><Button variant="outline" onClick={() => go('drafts')}>{t('المسودات', 'Drafts')}</Button></div>}
    {!plan || !round ? <section className="card"><Empty icon={<WandSparkles size={26} />} title={t('خلّينا نجهّز الخطة', 'Let’s get your plan ready')} detail={validation ? issue(validation) : t('نحتاج بيانات مباريات الجولة قبل التحليل.', 'The assistant needs the gameweek fixtures before planning.')} action={<Button onClick={() => go('squad')}>{t('افتح التشكيلة', 'Open squad')}<Arrow /></Button>} /></section> : <>
      <div className="analysis-metrics">
        <div className="card budget-stat"><div className="icon-tile tone-gold"><Crown size={19} /></div><div><span>{t('الكابتن', 'Captain')}</span><button type="button" className="inline-player" disabled={!captain} onClick={() => captain && onPlayer(captain.id)}>{player(captain)}</button></div></div>
        <div className="card budget-stat"><div className="icon-tile tone-mint"><Sparkles size={19} /></div><div><span>{t('النقاط المتوقعة', 'Projected points')}</span><strong dir="ltr">{round1(plan.lineup.points - plan.hit)}</strong></div></div>
        <div className="card budget-stat"><div className="icon-tile tone-lavender"><ArrowLeftRight size={19} /></div><div><span>{t('خصم التبديلات', 'Transfer hit')}</span><strong dir="ltr">{plan.hit ? `−${plan.hit}` : '0'}</strong></div></div>
      </div>
      <div className="squad-layout analysis-layout">
        <Pitch data={data} squad={plan.squad} round={round.id} onPlayer={onPlayer} lineup={plan.lineup} />
        <div className="analysis-stack">
          <section className="card plan-card"><div className="card-heading"><div className="heading-glyph"><ArrowLeftRight size={21} /></div><div><h2>{t('التبديلات المقترحة', 'Suggested transfers')}</h2><p>{t('الأثر الصافي المتوقع بعد أي خصم', 'Expected net gain after any hit')}</p></div><Badge tone="mint">{plan.net > 0 ? '+' : ''}{round1(plan.net)} {t('نقطة', 'pts')}</Badge></div>
            {plan.transfers.length ? <div className="transfers-list">{plan.transfers.map(tr => <div className="transfer-row" key={tr.out.id}>
              <div><Crest club={findTeam(data, tr.out.club)} size={26} /><span><small>{t('خروج', 'OUT')}</small><strong>{player(tr.out)}</strong></span></div><Arrow size={16} />
              <div><Crest club={findTeam(data, tr.in.club)} size={26} /><span><small>{t('دخول', 'IN')}</small><strong>{player(tr.in)}</strong></span></div><Badge tone={tr.hit ? 'sand' : 'mint'}>{tr.hit ? '−4' : t('حر', 'Free')}</Badge>
              {tr.hit > 0 && <p>{t('السالب يستاهل في هذا التقدير: مكسب صافٍ', 'Worth the hit in this estimate: net gain')} <bdi>+{round1(tr.net)}</bdi></p>}</div>)}</div>
              : <Empty icon={<ShieldCheck size={24} />} title={t('خلّي التشكيلة زي ما هي', 'Roll with this squad')} detail={t('ما في تبديل يستاهل ضمن الحدود الحالية.', 'No swap is worth making within the current limits.')} />}
            {plan.holdReason && <p className="help-text">{plan.holdReason === 'rule' ? t('توقّفنا عند الحد المجاني؛ القواعد لا تسمح بالسالب.', 'Stopped at the free-transfer limit. Your policy forbids hits.') : t('لم نجد تبديلات إضافية بمكسب يتجاوز التكلفة والهامش.', 'No additional transfer beats its cost and the uncertainty margin.')}</p>}
            <Button onClick={() => { setApproved(false); setReview(true); }}><FileCheck2 size={17} />{t('راجع واعتمد كمسودة', 'Review and approve draft')}<Arrow /></Button>
          </section>
          <section className="card plan-card captain-reason"><div className="card-heading"><div className="heading-glyph"><Crown size={20} /></div><div><h2>{t('شارة الكابتن', 'Captain’s armband')}</h2><p>{t('التوقع قبل مضاعفة الشارة', 'Projection before the captain multiplier')}</p></div></div>
            <div className="detail-row"><strong>{player(captain)}</strong><Badge tone="sand">{captain ? round1(plan.lineup.scores[captain.id]) : '—'} {t('نقطة', 'pts')}</Badge></div>
            <div className="detail-row"><span>{t('نائب الكابتن', 'Vice captain')}</span><strong>{player(plan.lineup.vice)}</strong></div>
            <p className="help-text">{captain && t(`فورم ${round1(captain.form)} · جاهزية مقدّرة ${Math.round(availability(captain) * 100)}%`, `Form ${round1(captain.form)} · estimated availability ${Math.round(availability(captain) * 100)}%`)}</p>
            <div className="inline-badges">{captain && opponents.map(m => <Badge key={m.id} tone={fdr(m, captain.club) > 3 ? 'sand' : 'mint'}>{team(findTeam(data, otherClub(m, captain.club)))} · FDR {fdr(m, captain.club)}</Badge>)}</div>
          </section>
        </div>
      </div>
      <section className="card chip-panel"><div className="card-heading"><div className="heading-glyph"><Dices size={21} /></div><div><h2>{t('نوافذ الخواص', 'Chip windows')}</h2><p>{t('ترشيحات للجولات الست المقبلة، حسب الجدول المنشور.', 'Recommendations for the next six rounds based on published fixtures.')}</p></div></div>
        <div className="chip-grid">{chips.map(ch => <div className="chip-window" key={ch.chip}><span className="chip-mark" dir="ltr">{ch.chip}</span><h3 dir="ltr">{chipLabels[ch.chip]}</h3>
          <Badge tone={ch.round ? 'mint' : 'neutral'}>{ch.round ? gameweek(ch.round, lang) : t('انتظر', 'Hold')}</Badge><p>{chipDetail(ch)}</p></div>)}</div>
        <p className="help-text">{t('راعِ توفّر الخاصية وقواعد الموسم في حسابك الرسمي. التوقعات تقريبية وليست ضماناً، وتستخدم سعر السوق كبديل لسعر البيع.', 'Check chip availability and season rules in your official account. Projections are approximate and use market price as a selling-price proxy.')}</p>
      </section>
    </>}
    {round && plan && review && <Dialog title={approved ? t('تشكيلتك جاهزة يا زول!', 'Your draft is ready!') : t('اعتماد خطة الجولة', 'Approve the gameweek plan')} subtitle={gameweek(round.id, lang)} close={() => setReview(false)}>
      <div className="info-block"><Info size={20} /><div><strong>{t('اعتماد محلي فقط', 'Local approval only')}</strong><p>{t('نحفظ التشكيلة والتبديلات هنا. طبّق الخطة في موقع FPL قبل الديدلاين. التطبيق لا يغيّر حسابك.', 'The squad and plan stay here. Apply any changes yourself on FPL before the deadline.')}</p></div></div>
      <div className="detail-row"><span>{t('التبديلات', 'Transfers')}</span><strong>{plan.transfers.length}</strong></div><div className="detail-row"><span>{t('الكابتن', 'Captain')}</span><strong>{player(plan.lineup.captain)}</strong></div>
      <div className="dialog-actions">{approved ? <><Button onClick={() => { setReview(false); go('drafts'); }}>{t('شوف المسودة', 'View draft')}<Arrow /></Button><Button variant="outline" onClick={() => openFinalFpl(!!plan?.transfers.length)}>{t('افتح FPL للتنفيذ', 'Open FPL to apply')}<ExternalLink size={16} /></Button></>
        : <Button disabled={saving} onClick={async () => { setSaving(true); try { if (await approve(plan)) setApproved(true); } finally { setSaving(false); } }}><Check size={17} />{t('اعتمد واحفظ المسودة', 'Approve and save draft')}</Button>}</div>
    </Dialog>}
  </div>;
}
