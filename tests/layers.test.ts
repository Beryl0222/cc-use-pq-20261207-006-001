import test from 'node:test';
import assert from 'node:assert/strict';
import {layeredWork,quoteFixedWork,commaMovedWork} from './layered-fixture.js';
import {deskWith} from './fixture.js';
import {buildLedger,layerDelta,layerReport} from '../src/nlp/layers.js';
import {prepare} from '../src/review/desk.js';
import {dispatch,receive} from '../src/review/package.js';
import {pageGate} from '../src/review/page-gate.js';
import {table} from '../src/workspace.js';
import type {Desk} from '../src/model.js';

const ledgerOf=(work:ReturnType<typeof layeredWork>,cue:string)=>
  buildLedger(work,{cue}).scenes[0];
const node=(cueLedger:ReturnType<typeof ledgerOf>,suffix:string)=>
  cueLedger.utterances.find(u=>u.id.endsWith(suffix))!;

async function clearBothLevels():Promise<Desk>{
  let desk=prepare(layeredWork());
  const r1=dispatch(desk,{kind:'researcher',ticket:'t-r1'});
  const a1={ticket:r1.ticket,fingerprint:r1.fingerprint,reviewer:'clerk-lin',
    answers:r1.rows.map(r=>({assertion:r.assertion,disposition:'approve' as const,note:'逐字核对原句'}))};
  desk=receive(desk,r1,a1).desk;
  const r2=dispatch(desk,{kind:'advisor',ticket:'t-a1'});
  const a2={ticket:r2.ticket,fingerprint:r2.fingerprint,reviewer:'advisor-shen',
    answers:r2.rows.map(r=>({assertion:r.assertion,disposition:'approve' as const,note:'复核通过'}))};
  desk=receive(desk,r2,a2).desk;
  return desk;
}

test('两层转引清单分清转述链、到访提出者与待查声明者，立场互不污染',()=>{
  const l=ledgerOf(layeredWork(),'chain');
  const editor=l.utterances[0];
  assert.equal(editor.kind,'editor-voice');
  assert.equal(editor.speakerLabel,'编辑');
  assert.equal(editor.content.quote,'札记记载：史官引向导的话说‘阮岑到访榆渡’，随即声明这件事尚待查证。');
  const guide=node(l,'1.1.1');
  assert.equal(guide.content.quote,'阮岑到访榆渡');
  assert.equal(l.original.quote.slice(guide.content.start,guide.content.end),'阮岑到访榆渡');
  const carrier=l.utterances.find(u=>u.kind==='record-carrier')!;
  assert.ok(carrier,'札记记载层应有独立发言记录');
  assert.equal(carrier.speakerLabel,'札记');
  assert.equal(carrier.stance,'reported');
  assert.equal(carrier.content.quote,'史官引向导的话说‘阮岑到访榆渡’，随即声明这件事尚待查证');
  assert.equal(carrier.content.start,5);
  assert.equal(guide.speakerLabel,'向导');
  assert.equal(guide.speakerEntity,'guide');
  assert.equal(guide.role,'guide');
  assert.equal(guide.stance,'asserted');
  assert.equal(guide.relay?.label,'史官');
  assert.equal(guide.carrier?.label,'札记');
  assert.equal(guide.carrier?.sourceId,'zaji');
  assert.equal(guide.relation?.subject,'ruan');
  assert.equal(guide.relation?.object,'ferry');
  const doubt=node(l,'1.1.90');
  assert.equal(doubt.kind,'trailing-statement');
  assert.equal(doubt.content.quote,'这件事尚待查证');
  assert.equal(doubt.speakerLabel,'史官');
  assert.equal(doubt.stance,'doubt');
  assert.equal(doubt.stanceMarkers[0].quote,'尚待查证');
  // 向导原话仍是肯定立场，没有被后一句的存疑改写
  assert.equal(guide.stance,'asserted');
  assert.ok(guide.citations.every(c=>c.exact));
});

test('直接确认帧提升为带分层标记的 matched 候选，支持证据只取一手 direct 引证',()=>{
  const desk=prepare(layeredWork());
  const direct=desk.checks.find(c=>c.assertion.cue==='direct')!;
  assert.equal(direct.state,'matched');
  assert.equal(direct.assertion.layer?.kind,'direct-confirmation');
  assert.deepEqual(direct.support.map(a=>a.id),['letter-confirm']);
  assert.ok(direct.background.some(a=>a.id==='zaji-guide'),'同关系的转引引证降为背景');
  const l=ledgerOf(layeredWork(),'direct');
  const u=node(l,'1.1.1');
  assert.equal(u.role,'letter');
  assert.equal(u.medium?.sourceId,'letter');
  assert.equal(u.speakerEntity,'historian');
  assert.equal(u.stance,'asserted');
  assert.ok(u.citations.some(c=>c.attestation==='letter-confirm'&&c.link==='exact-equal'&&c.exact));
  // 同一姓名在内外两层各有坐标
  const ruan=l.occurrences.filter(o=>o.word==='阮岑');
  assert.ok(ruan.some(o=>o.placement==='topic'&&o.span.start===2&&o.span.end===4));
  assert.ok(ruan.some(o=>o.placement==='content'&&o.span.quote==='阮岑'));
});

test('内层质疑拆成疑问与存疑两层，同句未转引的阮峤事项独立提取并核对',()=>{
  const desk=prepare(layeredWork());
  const qiao=desk.checks.find(c=>c.assertion.cue==='doubt'&&c.assertion.subject==='qiao')!;
  assert.equal(qiao.state,'matched');
  assert.deepEqual(qiao.support.map(a=>a.id),['zaji-qiao']);
  const l=ledgerOf(layeredWork(),'doubt');
  assert.equal(node(l,'1.1.1').stance,'question');
  assert.equal(node(l,'1.1.1').content.quote,'阮岑到访榆渡');
  assert.equal(node(l,'1.1.2').stance,'doubt');
  assert.equal(node(l,'1.1.2').content.quote,'此事尚待查证');
  const independent=node(l,'1.1.91');
  assert.equal(independent.kind,'flat-statement');
  assert.equal(independent.role,'editor');
  assert.equal(independent.relation?.subject,'qiao');
  assert.equal(independent.relation?.object,'ferry');
  assert.equal(independent.citations[0].attestation,'zaji-qiao');
  assert.equal(independent.citations[0].exact,true);
  // 内层引语仍留下核对提示，但不再产生歧义主语告警
  assert.ok(desk.alerts.some(a=>a.cue==='doubt'&&a.kind==='unparsed-relation'));
  assert.ok(!desk.alerts.some(a=>a.cue==='doubt'&&a.kind==='ambiguous-subject'));
});

test('缺半边引号整层退回；补闭引号后 delta 能定位新绑定的引证',()=>{
  const before=prepare(layeredWork());
  const l=ledgerOf(layeredWork(),'missing');
  assert.equal(l.malformed,true);
  assert.equal(l.returns.length,1);
  assert.match(l.returns[0].reason,/引号/);
  assert.ok(l.utterances.some(u=>u.status==='malformed'));
  const delta=layerDelta(before,prepare(quoteFixedWork()));
  const added=delta.citationChanges.filter(c=>c.state==='added'&&c.attestation==='zaji-guide');
  assert.equal(added.length,1);
  assert.equal(added[0].after?.span.quote,'阮岑到访榆渡');
  assert.ok(delta.utteranceChanges.some(u=>u.state==='removed'&&u.key.endsWith('missing/1')));
});

test('移动逗号改变引号覆盖边界，delta 指出同一引证的匹配关系变化',()=>{
  const delta=layerDelta(prepare(layeredWork()),prepare(commaMovedWork()));
  const change=delta.citationChanges.find(c=>c.attestation==='zaji-guide')!;
  assert.equal(change.state,'quote-changed');
  assert.equal(change.before?.link,'exact-equal');
  assert.equal(change.after?.link,'content-contains-citation');
  const act=delta.utteranceChanges.find(u=>u.key.endsWith('chain/1.1.1'))!;
  assert.equal(act.state,'changed');
  assert.deepEqual(act.fields,['content']);
  assert.equal(act.after?.content.quote,'阮岑到访榆渡，');
});

test('发言者不清楚时把相应层交还编辑，不影响同句其他层',()=>{
  const l=ledgerOf(layeredWork(),'unclear');
  const quote=l.utterances.find(u=>u.id.endsWith('1.1.1'))!;
  assert.equal(quote.status,'return-editor');
  assert.match(quote.returnReason??'',/出声人/);
  assert.equal(l.returns.length,1);
  // 同 cue 的编辑备注层仍正常
  assert.ok(l.utterances.some(u=>u.id==='unclear#1.1.91'&&u.stance==='doubt'));
  // 「某人」式不明称呼在任意作品中都触发退回
  const desk=deskWith('札记记载：史官引某人的话说‘阮岑到访榆渡’。');
  const rep=buildLedger(desk.work,{cue:'clip'});
  const u=rep.scenes[0].utterances.find(x=>x.kind==='quoted-utterance')!;
  assert.equal(u.status,'return-editor');
  assert.equal(u.speakerResolved,false);
});

test('两级核对后 page-check 只放行编辑确认且有逐字一手支持的两条关系',async()=>{
  const reviewed=await clearBothLevels();
  const gate=pageGate(reviewed,{});
  assert.equal(gate.verdict.pass,true);
  const keys=gate.shown.map(r=>`${r.relation.subject}/${r.relation.object}@${r.cue}`).sort();
  assert.deepEqual(keys,['qiao/ferry@doubt','ruan/ferry@direct']);
  for (const r of gate.shown){
    assert.equal(r.reviewers.length,2);
    assert.equal(new Set(r.reviewers.map(x=>x.reviewer)).size,2);
    assert.ok(r.evidence.every(e=>e.exact&&(e.span.quote==='阮岑到访榆渡'||e.span.quote==='阮峤抵达榆渡')));
  }
  const reasons=new Set(gate.withheld.map(w=>w.reason));
  for (const code of ['nested-relay-hearsay','inner-stance-question','inner-stance-doubt',
    'malformed-quote','speaker-unresolved-return-editor']) assert.ok(reasons.has(code),`缺少扣留原因 ${code}`);
  // 未完成两级时页面闸门不放行
  const plain=pageGate(prepare(layeredWork()),{});
  assert.equal(plain.shown.length,0);
});

test('layers/layer-delta/page-check 已注册为 CLI 命令且报告带摘要',()=>{
  assert.equal(typeof table.layers.use,'function');
  assert.equal(typeof table['layer-delta'].use,'function');
  assert.equal(typeof table['page-check'].use,'function');
  const report=layerReport(prepare(layeredWork()),{});
  assert.equal(report.summary.cues,5);
  assert.ok(report.digest.length===64);
});
