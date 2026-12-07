import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {commaMovedWork,layerCases,layeredWork,parseSrt,quoteFixedWork,toSrt} from './layered-fixture.js';
import type {LayerReport,LayerDelta} from '../src/nlp/layers.js';
import type {PageGateReport} from '../src/review/page-gate.js';

interface Publication {chapters:Array<{cues:Array<{cue:string}>}>;rejected:Array<{scene:string;cue:string}>}
interface VerificationReport {
  citationVerification:Array<{attestation:string;exact:boolean}>;
  bindingCount:number;
  srtRoundtrip:{rows:unknown[]};
}

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const exampleDir=join(root,'examples','layered');
const genDir=join(exampleDir,'generated');
// 生成物全部可由本脚本重建；先清空，避免 publishJson 的异内容保护拦截重跑
rmSync(genDir,{recursive:true,force:true});
mkdirSync(genDir,{recursive:true});

const cli=join(root,'dist','src','cli.js');
const read=(name:string)=>JSON.parse(readFileSync(join(genDir,name),'utf8')) as unknown;
const writeJson=(path:string,body:unknown)=>writeFileSync(path,JSON.stringify(body,null,2)+'\n','utf8');
const gen=(name:string,body:unknown)=>writeJson(join(genDir,name),body);
const run=(command:string,args:string[],out?:string)=>{
  const full=[cli,command,...args];
  if (out) full.push('--out',join(genDir,out));
  return execFileSync(process.execPath,full,{cwd:genDir,encoding:'utf8'});
};
const expect=(cond:unknown,message:string)=>{if(!cond) throw new Error('演示断言失败：'+message);};

const ROLE_ZH:Record<string,string>={editor:'编辑（最外层转述）',notebook:'札记/文献层',historian:'史官',guide:'向导',letter:'史官原信层',unknown:'出声人不明'};
const STANCE_ZH:Record<string,string>={asserted:'肯定陈述',doubt:'存疑/待查',question:'疑问',negated:'否定',hypothesis:'传闻假设',reported:'转述报告',fiction:'演绎虚构',unknown:'立场未明'};
const KIND_ZH:Record<string,string>={ 'editor-voice':'整句外层声音','record-carrier':'札记记载层','quoted-utterance':'引号内发言','trailing-statement':'引号后声明','flat-statement':'独立叙述' };
const LINK_ZH:Record<string,string>={ 'exact-equal':'逐字等同','content-contains-citation':'字幕句含引证原文','citation-contains-content':'引证含字幕句','fold-equal':'折叠空白后相同','key-only':'仅关系键匹配' };
function esc(s:string|null|undefined){return (s??'').replaceAll('|','\\|').replaceAll('\n',' ');}

/* 1. 落盘本地字幕与三份作品（主版 + 补引号 + 移逗号） */
const work=layeredWork();
writeJson(join(exampleDir,'work.json'),work);
writeJson(join(exampleDir,'work-quote-fixed.json'),quoteFixedWork());
writeJson(join(exampleDir,'work-comma-moved.json'),commaMovedWork());
writeFileSync(join(exampleDir,'local-subtitles.srt'),toSrt(),'utf8');

/* 2. SRT 往返核对：本地字幕文本/时轴必须与作品字幕一致 */
const srt=parseSrt(readFileSync(join(exampleDir,'local-subtitles.srt'),'utf8'));
expect(srt.length===layerCases.length,'SRT 条目数');
for (const row of srt){
  const c=layerCases.find(x=>x.id===layerCases[row.index-1]?.id);
  const expected=layerCases[row.index-1];
  expect(expected&&row.text===expected.text,`SRT 第 ${row.index} 条文本与字幕数据一致`);
  expect(row.start===expected.at&&row.end===expected.ends,`SRT 第 ${row.index} 条时轴一致`);
}
const srtRoundtrip={ok:true,rows:srt.map(r=>({index:r.index,start:r.start,end:r.end,text:r.text}))};

/* 3. 导入主台账并出分层核对单 */
run('import',[join(exampleDir,'work.json')],'desk.json');
gen('layers-query.json',{});
run('layers',['desk.json','layers-query.json'],'layer-checklist.json');
const checklist=read('layer-checklist.json') as LayerReport;

/* 4. 两级核对：研究员 → 顾问，不同人员 */
gen('research-plan.json',{kind:'researcher',ticket:'layer-research-1'});
run('dispatch',['desk.json','research-plan.json'],'research-form.json');
const researchForm=read('research-form.json') as {ticket:string;fingerprint:string;rows:Array<{assertion:string;cue:string;caption:string}>};
expect(researchForm.rows.length===2,`初核单应有 2 条可核对关系，实际 ${researchForm.rows.length}`);
const noteByCue:Record<string,string>={
  direct:'逐字核对史官《北行原信》甲本坐标，确认系沈晦本人原信措辞',
  doubt:'独立事项阮峤抵达榆渡核对《榆渡札记》叙述叶；内层引语另列分层核对'
};
gen('research-answer.json',{ticket:researchForm.ticket,fingerprint:researchForm.fingerprint,reviewer:'clerk-lin',
  answers:researchForm.rows.map(r=>({assertion:r.assertion,disposition:'approve',note:noteByCue[r.cue]??'已核对原句坐标'}))});
run('receive',['desk.json','research-form.json','research-answer.json'],'research-reviewed.json');

gen('advisor-plan.json',{kind:'advisor',ticket:'layer-advisor-1'});
run('dispatch',['research-reviewed.json','advisor-plan.json'],'advisor-form.json');
const advisorForm=read('advisor-form.json') as {ticket:string;fingerprint:string;rows:Array<{assertion:string;evidence:string}>};
expect(advisorForm.rows.length===2,'复审单仅列初核通过的 2 条');
gen('advisor-answer.json',{ticket:advisorForm.ticket,fingerprint:advisorForm.fingerprint,reviewer:'advisor-shen',
  answers:advisorForm.rows.map(r=>({assertion:r.assertion,disposition:'approve',note:'两层引文边界与一手坐标复核无误，同意上科普页'}))});
run('receive',['research-reviewed.json','advisor-form.json','advisor-answer.json'],'fully-reviewed.json');

/* 5. 科普页闸门 + 既有发布命令 */
gen('page-query.json',{});
run('page-check',['fully-reviewed.json','page-query.json'],'science-page-audit.json');
const page=read('science-page-audit.json') as PageGateReport;

gen('publish-plan.json',{release:'layer-demo-20261207',mode:'companion'});
run('publish',['fully-reviewed.json','publish-plan.json'],'history-notes.json');
const publication=read('history-notes.json') as Publication;

/* 6. 两种标点编辑的引证变更 */
run('import',[join(exampleDir,'work-quote-fixed.json')],'desk-quote-fixed.json');
run('import',[join(exampleDir,'work-comma-moved.json')],'desk-comma-moved.json');
run('layer-delta',['desk.json','desk-quote-fixed.json'],'layer-delta-quote.json');
run('layer-delta',['desk.json','desk-comma-moved.json'],'layer-delta-comma.json');
const deltaQuote=read('layer-delta-quote.json') as LayerDelta;
const deltaComma=read('layer-delta-comma.json') as LayerDelta;

/* 7. 逐条断言四种情形与关键隔离规则 */
const ledgerOf=(cue:string)=>checklist.scenes.flatMap(l=>l.cue===cue?[l]:[])[0];
const node=(cue:string,idSuffix:string)=>ledgerOf(cue)!.utterances.find(u=>u.id.endsWith(idSuffix))!;
const scenarioChecks:Record<string,unknown>={};

// 直接确认
const direct=node('direct','1.1.1');
expect(direct.stance==='asserted'&&direct.speakerLabel?.includes('沈晦')&&direct.role==='letter','直接确认层：史官原信、肯定立场');
expect(direct.citations.some(c=>c.attestation==='letter-confirm'&&c.exact&&c.link==='exact-equal'),'直接确认绑定 letter-confirm 逐字引证');
const directOcc=checklist.scenes[0].occurrences.filter(o=>o.word==='阮岑');
expect(directOcc.some(o=>o.placement==='topic'&&o.span.quote==='阮岑')&&directOcc.some(o=>o.placement==='content'),'阮岑在内外两层各有覆盖坐标');
const reviewedDesk=read('fully-reviewed.json') as {checks:Array<{assertion:{cue:string;layer?:{kind:string}};support:Array<{id:string}>}>};
const directCheck=reviewedDesk.checks.find(c=>c.assertion.cue==='direct')!;
expect(directCheck.assertion.layer?.kind==='direct-confirmation','直接候选带 direct-confirmation 标记');
expect(directCheck.support.map(a=>a.id).join()==='letter-confirm','直接候选的支持证据只有原信，转引同文不作支持');
scenarioChecks.direct={speaker:direct.speakerLabel,role:direct.role,stance:direct.stance,citations:direct.citations.map(c=>c.attestation)};

// 两层转引
const guide=node('chain','1.1.1');
expect(guide.speakerLabel==='向导'&&guide.speakerEntity==='guide'&&guide.stance==='asserted','两层转引：提出到访的是向导，其立场为肯定');
expect(guide.relay?.label==='史官'&&guide.carrier?.label==='札记'&&guide.carrier?.sourceId==='zaji','转述链：编辑→札记→史官引述→向导');
const doubtTail=node('chain','1.1.90');
expect(doubtTail.stance==='doubt'&&doubtTail.content.quote==='这件事尚待查证'&&doubtTail.speakerLabel==='史官','仍待查由史官声明，立场 doubt，且不回改向导原话');
scenarioChecks.chain={guide:{text:guide.content.quote,speaker:guide.speakerLabel,stance:guide.stance},
  doubt:{text:doubtTail.content.quote,speaker:doubtTail.speakerLabel,stance:doubtTail.stance},
  chain:[guide.carrier?.label,guide.relay?.label,guide.speakerLabel]};

// 内层质疑 + 同句独立事项
const q1=node('doubt','1.1.1'),q2=node('doubt','1.1.2'),indep=node('doubt','1.1.91');
expect(q1.stance==='question'&&q1.content.quote==='阮岑到访榆渡','内层质疑第一句为疑问');
expect(q2.stance==='doubt'&&q2.content.quote==='此事尚待查证','内层质疑第二句为存疑');
expect(indep.relation?.subject==='qiao'&&indep.relation?.object==='ferry'&&indep.stance==='asserted','同句后段未转引事项独立提取为阮峤抵达榆渡');
expect(indep.citations.some(c=>c.attestation==='zaji-qiao'&&c.exact),'独立事项绑定 zaji-qiao 逐字引证');
scenarioChecks.innerDoubt={question:q1.content.quote,doubt:q2.content.quote,independent:indep.content.quote,relation:indep.relation};

// 缺半边引号
const missing=ledgerOf('missing')!;
expect(missing.malformed&&missing.returns.length===1&&missing.returns[0].reason.includes('引号'),'缺引号：标记 malformed 并退回编辑');
expect(missing.utterances.some(u=>u.status==='malformed'),'缺引号层状态 malformed');
scenarioChecks.missingQuote={malformed:missing.malformed,returnReason:missing.returns[0]?.reason};

// 发言者不清楚
const unclear=ledgerOf('unclear')!;
const unclearQuote=unclear.utterances.find(u=>u.id.endsWith('1.1.1'))!;
expect(unclearQuote.status==='return-editor'&&unclearQuote.returnReason?.includes('出声人'),'无主引文层交还编辑');
scenarioChecks.unclearSpeaker={status:unclearQuote.status,reason:unclearQuote.returnReason};

/* 8. 科普页闸门结论 */
const shownKeys=page.shown.map(r=>`${r.relation.kind}/${r.relation.subject}/${r.relation.object}/${r.relation.year}@${r.cue}`).sort();
expect(JSON.stringify(shownKeys)===JSON.stringify(['presence/qiao/ferry/822@doubt','presence/ruan/ferry/822@direct'].sort()),
  '科普页只含 direct 原信确认与 doubt 句中独立事项两条');
expect(page.verdict.pass===true,'页面闸门通过');
for (const r of page.shown){
  expect(r.reviewers.length===2&&new Set(r.reviewers.map(x=>x.reviewer)).size===2,`${r.cue} 两级不同人员`);
  expect(r.evidence.length>0&&r.evidence.every(e=>e.exact&&e.document===(r.cue==='direct'?'letter':'zaji')),`${r.cue} 证据逐字且来源正确`);
}
const reasons=new Set(page.withheld.map(w=>w.reason));
for (const code of ['nested-relay-hearsay','inner-stance-question','inner-stance-doubt','malformed-quote','speaker-unresolved-return-editor'])
  expect(reasons.has(code),`扣留原因包含 ${code}`);
const publishedCues=publication.chapters.flatMap(c=>c.cues.map(q=>q.cue)).sort();
expect(JSON.stringify(publishedCues)===JSON.stringify(['direct']),'既有发布命令保守地只放行无内层告警的 direct 字幕');
expect(publication.rejected.map(r=>r.cue).sort().join(',')==='chain,doubt,missing,unclear','发布 rejected 覆盖四种情形字幕');
scenarioChecks.pageGate={shown:shownKeys,verdict:page.verdict,withholdReasons:[...reasons]};
scenarioChecks.publish={publishedCues,rejected:publication.rejected.map(r=>r.cue)};

/* 9. 引证实际切片核对（所有绑定 + 所有登记引证） */
const sourceText=new Map(work.sources.map(s=>[s.id,s.text]));
const citationVerification=work.attestations.map(a=>({attestation:a.id,document:a.document,
  quote:a.span.quote,slice:sourceText.get(a.document)!.slice(a.span.start,a.span.end),
  exact:sourceText.get(a.document)!.slice(a.span.start,a.span.end)===a.span.quote,layer:a.layer??null}));
expect(citationVerification.every(c=>c.exact),'全部登记引证与原文坐标逐字相符');
const bindingVerification=checklist.scenes.flatMap(l=>l.utterances).flatMap(u=>u.citations.map(c=>({
  utterance:u.id,attestation:c.attestation,document:c.document,quote:c.span.quote,
  slice:sourceText.get(c.document)!.slice(c.span.start,c.span.end),exact:c.exact,link:c.link,layer:c.layer})));
expect(bindingVerification.every(c=>c.exact),'核对单内每条引证绑定都逐字命中原文');

/* 10. 变更核对断言 */
const quoteAdded=deltaQuote.citationChanges.filter(c=>c.state==='added'&&c.attestation==='zaji-guide');
expect(quoteAdded.length===1&&quoteAdded[0].after?.span.quote==='阮岑到访榆渡','补闭引号后可查到 zaji-guide 引证新绑定');
const commaChanged=deltaComma.citationChanges.find(c=>c.attestation==='zaji-guide');
expect(commaChanged&&commaChanged.state==='quote-changed'&&commaChanged.before?.link==='exact-equal'&&commaChanged.after?.link==='content-contains-citation',
  '移动逗号后可查到 zaji-guide 引证覆盖关系变化');

const verification={ok:true,generatedAt:undefined,srtRoundtrip,citationVerification,bindingCount:bindingVerification.length,
  scenarioChecks,page:{verdict:page.verdict,shown:page.shown.map(r=>({cue:r.cue,key:shownKeys.find(k=>k.endsWith('@'+r.cue)),reviewers:r.reviewers,evidence:r.evidence.map(e=>e.attestation)}))},
  deltas:{quote:{summary:deltaQuote.summary,citationChanges:deltaQuote.citationChanges.map(c=>({attestation:c.attestation,state:c.state,linkBefore:c.before?.link??null,linkAfter:c.after?.link??null}))},
    comma:{summary:deltaComma.summary,citationChanges:deltaComma.citationChanges.map(c=>({attestation:c.attestation,state:c.state,linkBefore:c.before?.link??null,linkAfter:c.after?.link??null}))}}};
gen('citation-verification.json',verification);

/* 11. 渲染给核对同事的 Markdown 清单与科普页清单 */
writeFileSync(join(exampleDir,'分层核对清单.md'),renderChecklist(checklist,work),'utf8');
writeFileSync(join(exampleDir,'科普页关系清单.md'),renderPageSheet(page,work),'utf8');
writeFileSync(join(exampleDir,'核对演示报告.md'),renderReport(verification,deltaQuote,deltaComma,checklist,page,publication),'utf8');
gen('demo-summary.json',{ok:true,
  scenarios:Object.keys(scenarioChecks),
  pageShown:page.shown.map(r=>`${r.cue}:${r.relation.kind}/${r.relation.subject}->${r.relation.object}`),
  deltaQuoteCitations:deltaQuote.citationChanges.length,deltaCommaCitations:deltaComma.citationChanges.length});
console.log(JSON.stringify({ok:true,pageShown:page.shown.length,pagePass:page.verdict.pass,
  quoteDelta:deltaQuote.citationChanges.length,commaDelta:deltaComma.citationChanges.length,
  bindings:bindingVerification.length,srt:srt.length},null,2));

/* ---------------- Markdown 渲染 ---------------- */

function renderChecklist(report:LayerReport,w:typeof work):string{
  const cueTime=new Map(layerCases.map(c=>[c.id,`${c.at}–${c.ends}ms`]));
  const lines:string[]=['# 片尾史料说明 · 分层引述核对清单','',
    '> 每条发言给出字幕原文覆盖坐标（JavaScript UTF-16 半开区间）、出声人、立场与可点回的史料引证。',
    '> 坐标可直接在 `examples/layered/work.json` 与 `local-subtitles.srt` 中定位；引证坐标在对应文献原文中逐字校验。','',
    `台账指纹：\`${report.deskFingerprint??report.digest.slice(0,16)}\`　字幕 ${report.summary.cues} 条／发言层 ${report.summary.utterances} 个／退回 ${report.summary.returns} 层／引证绑定 ${report.summary.citations} 条。`,''];
  for (const l of report.scenes){
    const cue=w.scenes.flatMap(s=>s.cues).find(c=>c.id===l.cue)!;
    lines.push(`## 字幕 \`${l.cue}\`（${cueTime.get(l.cue)}）${l.malformed?'　⚠️ 引号边界异常':''}`,'',
      `原句：${cue.text}`,'');
    if (l.delimiterIssues.length) lines.push('**分隔符问题：**',...l.delimiterIssues.map(i=>`- ${i.detail}：\`${i.span.quote}\` @[${i.span.start},${i.span.end})`),'' );
    lines.push('| 发言层 | 覆盖文字（坐标） | 出声人 | 立场 | 帧语/转述链 | 关系与引证 | 状态 |',
      '| --- | --- | --- | --- | --- | --- | --- |');
    for (const u of l.utterances){
      const chain=[u.carrier?`载体=${u.carrier.label}`:null,u.relay?`引述=${u.relay.label}「${u.relay.frameText}」`:null,u.medium?`媒介=${u.medium.label}`:null].filter(Boolean).join('；');
      const rel=u.relation?`${u.relation.kind} ${u.relation.subject}→${u.relation.object} ${u.relation.year}（谓语「${u.relation.predicate.quote}」）`:'';
      const cits=u.citations.map(c=>`${c.attestation}@${c.document}[${c.span.start},${c.span.end})「${c.span.quote}」·${c.layer??'未分层'}·${LINK_ZH[c.link]??c.link}·${c.exact?'逐字✓':'不符✗'}`).join('<br>');
      const roleZh=ROLE_ZH[u.role]??u.role;
      const shortLabels=new Set(['编辑','史官','向导','札记']);
      const speakerText=[
        roleZh,
        u.speakerLabel&&!shortLabels.has(u.speakerLabel)?`：${u.speakerLabel}`:'',
        u.speakerEntity?`（实体 ${u.speakerEntity}）`:'',
        u.speakerResolved?'':'（**称呼不明**）'
      ].join('');
      const status=u.status==='mapped'?'可核对':u.status==='return-editor'?'**退回编辑**': '**边界损坏**';
      lines.push(`| ${u.path.join('.')} ${KIND_ZH[u.kind]??u.kind} | \`${esc(u.content.quote)}\` @[${u.content.start},${u.content.end}) | ${speakerText} | ${STANCE_ZH[u.stance]??u.stance}${u.stanceMarkers.length?`（标记：${u.stanceMarkers.map(m=>'「'+m.quote+'」').join('、')}）`:''} | ${esc(u.frame?.quote??'')}${chain?`<br>${esc(chain)}`:''} | ${esc(rel)}${cits?`<br>${cits}`:''} | ${status} |`);
      if (u.returnReason) lines.push(`| | | | | | ↳ 退回原因：${esc(u.returnReason)} | |`);
    }
    lines.push('');
    if (l.returns.length){
      lines.push('**交还编辑的层：**');
      for (const r of l.returns) lines.push(`- \`${r.utterance}\` 覆盖 \`${r.span.quote}\` @[${r.span.start},${r.span.end})：${r.reason}`);
      lines.push('');
    }
    const nameRows=l.occurrences.filter(o=>o.entityId).map(o=>`- 「${o.word}」@[${o.span.start},${o.span.end}) → 实体 \`${o.entityId}\`，层路径 ${o.path.join('.')}，位置 ${({content:'引语/叙述内部',frame:'帧语',topic:'外层话题'})[o.placement]}`);
    if (nameRows.length){lines.push('**姓名/人物在各层的出现（同名内外层分别定位）：**',...nameRows,'');}
  }
  return lines.join('\n');
}

function renderPageSheet(page:PageGateReport,w:typeof work):string{
  const lines:string[]=['# 科普页关系清单（两级核对 + 史料支持闸门）','',
    `规则：${page.rule}`,'',`结论：pass=${page.verdict.pass}；上页关系 ${page.verdict.shown} 条；扣留 ${page.verdict.withheld} 层；已两级通过 ${page.verdict.cleared} 条。`,'',
    '## 允许出现在科普页的关系（编辑确认且有逐字史料）',''];
  for (const r of page.shown){
    lines.push(`### ${r.relation.kind}：${r.relation.subject} → ${r.relation.object}（${r.relation.year}）　[字幕 ${r.cue}｜来源类型 ${r.origin}]`);
    lines.push(`- 字幕原句：${r.cueText}`);
    lines.push(`- 承载层：${r.layer.chain.join(' / ')}`);
    lines.push(`- 两级核对：${r.reviewers.map(x=>`${x.role}·${x.reviewer}`).join('、')}`);
    for (const e of r.evidence){
      const source=w.sources.find(s=>s.id===e.document)!;
      lines.push(`- 引证 \`${e.attestation}\`（文献 ${e.document}：${e.credit}；版本 ${e.edition}；${e.layer??'未分层'}）：原文 @[${e.span.start},${e.span.end}) \`${e.span.quote}\` —— ${e.exact?'逐字相符 ✓':'**坐标不符 ✗**'}`);
      lines.push(`  - 文献上下文：\`${source.text.slice(Math.max(0,e.span.start-12),Math.min(source.text.length,e.span.end+12))}\``);
    }
    lines.push('');
  }
  lines.push('## 扣留/退回的层（不得作为确定关系上页）','',
    '| 字幕 | 发言层 | 关系 | 原因 | 说明 |','| --- | --- | --- | --- | --- |');
  for (const w0 of page.withheld){
    lines.push(`| ${w0.cue} | ${w0.nodeId??'—'} | ${esc(w0.relation??'—')} | ${w0.reason} | ${esc(w0.detail)} |`);
  }
  lines.push('');
  return lines.join('\n');
}

function renderReport(v:VerificationReport, dq:LayerDelta, dc:LayerDelta, _report:LayerReport, page:PageGateReport, pub:Publication):string{
  const lines:string[]=['# 分层引述核对演示报告','',
    '使用 `examples/layered/local-subtitles.srt` 的五条本地字幕（四种指定情形 + 一条说话人不明），',
    '经 `import → dispatch(researcher) → receive → dispatch(advisor) → receive → page-check/publish/layer-delta` 实际命令完成。','',
    '## 四种情形结论','',
    '| 情形 | 字幕 | 核对单结论 |','| --- | --- | --- |',
    '| 直接确认 | `direct` | 史官沈晦在《北行原信》中确认「阮岑到访榆渡」；内层确认被提升为候选，两级通过，证据仅 `letter-confirm` 逐字命中 |',
    '| 两层转引 | `chain` | 编辑转述札记；札记载史官引向导原话——提出到访者为**向导**（肯定立场）；「尚待查证」由**史官**另句声明（doubt），不回改向导原话 |',
    '| 内层质疑 | `doubt` | 史官引语内部拆为疑问「阮岑到访榆渡？」与存疑「此事尚待查证」；同句后段「阮峤抵达榆渡」作为未转引独立事项单独提取并绑定 `zaji-qiao` |',
    '| 缺半边引号 | `missing` | 扫描到未闭合 `‘`，该层标记 malformed 并退回编辑；补闭引号后 delta 显示 `zaji-guide`/`letter-confirm` 引证新绑定 |','',
    '另有 `unclear` 演示无主引文：引号内关系虽可按同名关系检索引证，但出声人不明，该层 `return-editor`。','',
    '## 标点编辑后的引证变更（layer-delta）','',
    '### 补闭引号（desk.json → desk-quote-fixed.json）',
    ...dq.citationChanges.map(c=>`- 引证 \`${c.attestation}\`（层 ${c.utterance}）：**${c.state}**，引文「${c.after?.span.quote??c.before?.span.quote}」`),
    `- 发言层变更：${dq.utteranceChanges.map(u=>`${u.key}(${u.state}${u.fields.length?':'+u.fields.join(','):''})`).join('；')}`,'',
    '### 移动一个逗号（chain 句：逗号由闭引号外移到闭引号内）',
    (()=>{
      const act=dc.utteranceChanges.find(u=>u.key.endsWith('chain/1.1.1'));
      return act?`- 向导原话覆盖文字：「${act.before?.content.quote}」@[${act.before?.content.start},${act.before?.content.end}) → 「${act.after?.content.quote}」@[${act.after?.content.start},${act.after?.content.end})（逗号进入引号，覆盖边界平移）`:'- 未找到 chain 发言层变更';
    })(),
    ...dc.citationChanges.map(c=>`- 引证 \`${c.attestation}\`（史料原文仍为「${c.after?.span.quote??c.before?.span.quote}」@[${c.after?.span.start??c.before?.span.start},${c.after?.span.end??c.before?.span.end})）：**${c.state}**，与字幕覆盖的匹配由「${LINK_ZH[c.before?.link??'']??c.before?.link}」变为「${LINK_ZH[c.after?.link??'']??c.after?.link}」——核对单据此指出该引证的逐字边界已被标点移动改变`),
    `- 发言层变更：${dc.utteranceChanges.map(u=>`${u.key}(${u.state}:${u.fields.join(',')})`).join('；')}`,'',
    '## 两级核对与科普页闸门','',
    `- 研究员 \`clerk-lin\`（核对员林澈）与顾问 \`advisor-shen\`（复审员沈审）为不同人员，两条关系均 approve。`,
    `- \`page-check\` verdict.pass=${page.verdict.pass}，上页 ${page.shown.length} 条：${page.shown.map(r=>`\`${r.cue}\` ${r.relation.kind}/${r.relation.subject}→${r.relation.object}`).join('、')}。`,
    `- 既有 \`publish\`（companion）输出收录字幕：${pub.chapters.flatMap(c=>c.cues.map(q=>'`'+q.cue+'`')).join('、')||'无'}；整句带内层告警的字幕保守拒绝：${pub.rejected.map(r=>'`'+r.cue+'`').join('、')}。关系级隔离以 \`page-check\` 与《科普页关系清单.md》为准。`,'',
    '## 实际引文核对','',
    `- 登记引证 ${v.citationVerification.length} 条，逐字相符 ${v.citationVerification.filter((c:any)=>c.exact).length} 条。`,
    `- 核对单引证绑定 ${v.bindingCount} 条，全部回切文献原文坐标成功。`,
    `- SRT 往返 ${v.srtRoundtrip.rows.length} 条，文本与时轴与 work.json 完全一致。`,'',
    `完整机器结果见 \`generated/citation-verification.json\`、\`generated/layer-checklist.json\`、\`generated/science-page-audit.json\`。`,''];
  return lines.join('\n');
}
