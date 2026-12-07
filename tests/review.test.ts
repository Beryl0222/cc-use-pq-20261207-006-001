import test from 'node:test';
import assert from 'node:assert/strict';
import {assignments,prepare,readDesk,reviewed} from '../src/review/desk.js';
import {dispatch,receive} from '../src/review/package.js';
import {reconcile} from '../src/review/reconcile.js';
import {briefing} from '../src/review/brief.js';
import {impact,readiness} from '../src/review/impact.js';
import {decisions,fixture,marked,texts} from './fixture.js';
import {Fault} from '../src/value.js';

const desk=()=>prepare(fixture());

test('同年一手史料存在反证时，即使有支持内容也保留争议',()=>{
  const table=desk();
  const visit=table.checks.find(row=>row.assertion.cue==='visit')!;
  assert.equal(visit.state,'contested');
  assert.deepEqual(visit.support.map(row=>row.id),['ferry-record']);
  assert.deepEqual(visit.contrary.map(row=>row.id),['ferry-contrary']);
  assert.equal(visit.contrary[0].span.quote,'阮岑未抵榆渡');
  const object=table.checks.find(row=>row.assertion.cue==='rod')!;
  assert.equal(object.state,'matched');
  assert.deepEqual(object.background.map(row=>row.id),['rod-note']);
  const story=table.checks.find(row=>row.assertion.cue==='story-one')!;
  assert.equal(story.state,'fiction');
});

test('研究与复审通过核对单和回单交接，重复导回是幂等的',()=>{
  const initial=desk();
  const form=dispatch(initial,{kind:'researcher',ticket:'q1',scene:'annotation'});
  assert.equal(form.rows.length,1);
  const first=form.rows[0];
  assert.equal(first.caption,texts.office);
  const reply={ticket:'q1',fingerprint:form.fingerprint,reviewer:'reader-a',
    answers:[{assertion:first.assertion,disposition:'approve',note:'来源甲页'}]};
  const received=receive(initial,form,reply);
  assert.equal(received.receipt.added,1);
  assert.deepEqual(received.receipt.pending,[]);
  assert.equal(receive(received.desk,form,reply).receipt.added,0);
  const nextForm=dispatch(received.desk,{kind:'advisor',ticket:'q2',scene:'annotation'});
  assert.equal(nextForm.rows[0].assertion,first.assertion);
  const nextReply={ticket:'q2',fingerprint:nextForm.fingerprint,reviewer:'reader-b',answers:reply.answers};
  const complete=receive(received.desk,nextForm,nextReply).desk;
  assert.equal(assignments(complete).find(entry=>entry.check.assertion.id===first.assertion)?.stage,'cleared');
  assert.equal(complete.fingerprint,initial.fingerprint);
});

test('错误回单、修改原引文后的旧回单和同一人两级核阅均拒绝',()=>{
  const first=desk();
  const form=dispatch(first,{kind:'researcher',ticket:'safe',scene:'annotation'});
  const response={ticket:'different',fingerprint:form.fingerprint,reviewer:'checker',answers:[]};
  assert.throws(()=>receive(first,form,response),(e:Fault)=>e.code==='return-binding');
  const changed=fixture();
  changed.sources[0].edition='copy-two';
  assert.throws(()=>receive(prepare(changed),form,response),(e:Fault)=>e.code==='dispatch-edition');
  const office=assignments(first).find(row=>row.check.assertion.cue==='office')!;
  const [research,advise]=decisions(office);
  assert.throws(()=>reviewed(first,[research,{...advise,reviewer:research.reviewer}]),
    (e:Fault)=>e.code==='review-separation');
});

test('争议关系不能通过直接录入审阅而成为通过状态',()=>{
  const first=desk();
  const disputed=assignments(first).find(row=>row.check.assertion.cue==='visit')!;
  const entries=decisions(disputed);
  assert.throws(()=>reviewed(first,entries),(e:Fault)=>e.code==='approval-scope');
  const hold={...entries[0],disposition:'hold'};
  const updated=reviewed(first,[hold]);
  assert.equal(updated.reviews[0].note,entries[0].note);
  assert.equal(assignments(updated).find(row=>row.check.assertion.cue==='visit')?.stage,'blocked');
});

test('同一台账的两份核对结果可合并，冲突不造成部分写入',()=>{
  const initial=desk();
  const [one,two]=decisions(assignments(initial).find(row=>row.check.assertion.cue==='office')!);
  const left=reviewed(initial,[one]);
  const right=reviewed(initial,[two]);
  const args={batch:'combine-one',expected:initial.fingerprint};
  const joint=reconcile(left,right,args);
  assert.equal(joint.applied,true);
  assert.equal(joint.ready[0].cue,'office');
  assert.equal(joint.desk.reviews.length,2);
  const conflict=reviewed(initial,[{...one,note:'改用了另一条批注'}]);
  const stopped=reconcile(left,conflict,args);
  assert.equal(stopped.applied,false);
  assert.equal(stopped.conflicts[0].left.note,one.note);
  assert.deepEqual(stopped.desk.reviews,left.reviews);
});

test('引用影响查询能分页并给出是否失去唯一一手支持',()=>{
  const report=impact(desk(),{documents:['journal'],limit:1});
  assert.ok(report.total>1);
  assert.equal(report.items.length,1);
  assert.equal(report.next,1);
  assert.equal(report.items[0].primaryLost,true);
  assert.equal(report.items[0].touches.supports[0],'office-record');
  const next=impact(desk(),{documents:['journal'],limit:1,start:report.next});
  assert.notEqual(next.items[0].id,report.items[0].id);
});

test('简报保留来源的准确前后文，未过关的字幕仍在内审视图',()=>{
  const table=marked(desk());
  const packet=briefing(table,{id:'research-view',scene:'annotation',mode:'actionable',radius:4});
  const scenes=readiness(table);
  assert.deepEqual(packet.entries.map(row=>row.caption.cue),['visit','held']);
  assert.equal(packet.entries[0].sources.contrary[0].exact.quote,'阮岑未抵榆渡');
  assert.match(packet.entries[0].sources.contrary[0].context.quote,/舟阻/);
  assert.equal(scenes.summary.find(row=>row.id==='prop')?.canRelease,true);
  assert.deepEqual(scenes.summary.find(row=>row.id==='annotation')?.unsettledCues,['held','visit']);
});

test('台账改动派生字段或审阅摘要时重读失败',()=>{
  const table=marked(desk());
  const wrong=structuredClone(table);
  wrong.checks[0].assertion.year=825;
  assert.throws(()=>readDesk(wrong),(e:Fault)=>e.code==='desk-integrity');
  const badReview=structuredClone(table);
  badReview.reviews[0].fingerprint='0'.repeat(64);
  assert.throws(()=>readDesk(badReview),(e:Fault)=>e.code==='stale-evidence');
  assert.deepEqual(readDesk(table),table);
});
