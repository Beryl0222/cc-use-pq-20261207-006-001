import test from 'node:test';
import assert from 'node:assert/strict';
import {prepare} from '../src/review/desk.js';
import {publication} from '../src/edition/publish.js';
import {subtitles} from '../src/edition/subtitles.js';
import {reader,editorialOverview} from '../src/edition/reader.js';
import {broadcast,castDiff} from '../src/edition/broadcast.js';
import {releaseRegister,releaseHistory} from '../src/edition/register.js';
import {Fault} from '../src/value.js';
import {fixture,marked,texts} from './fixture.js';

test('戏剧台词与公开历史说明分开，争议和未确认事实不会出现在说明',()=>{
  const desk=marked(prepare(fixture()));
  const drama=publication(desk,{release:'cut-one',mode:'drama'});
  const publicNotes=publication(desk,{release:'cut-one',mode:'companion'});
  assert.deepEqual(drama.chapters.map(row=>row.scene),['story']);
  assert.equal(drama.chapters[0].cues[0].label,'虚构表演');
  assert.deepEqual(drama.chapters[0].cues[0].claims,[]);
  assert.deepEqual(publicNotes.chapters.map(row=>row.scene),['annotation','prop']);
  const cues=publicNotes.chapters[0].cues;
  assert.deepEqual(cues.map(row=>row.cue),['office','plain']);
  assert.equal(cues[0].claims[0].evidence[0].span.quote,'阮岑列校历使');
  assert.deepEqual(publicNotes.rejected.map(row=>row.cue),['visit','held']);
  assert.ok(!JSON.stringify(cues).includes(texts.visit));
});

test('公开资料选取在同一文件同时给出可读来源及未发条目编号',()=>{
  const table=marked(prepare(fixture()));
  const chosen=[{scene:'annotation',cue:'office'},{scene:'annotation',cue:'visit'},{scene:'prop',cue:'rod'}];
  const packet=reader(table,{release:'public-sheet',radius:3,captions:chosen});
  assert.deepEqual(packet.captions.map(row=>row.cue),['office','rod']);
  assert.deepEqual(packet.withheld,[chosen[1]]);
  assert.equal(packet.evidence.length,2);
  assert.equal(packet.evidence[0].reference.edition,'copy-one');
  assert.equal(packet.evidence[0].reference.span.quote,'阮岑列校历使');
  assert.notEqual(packet.evidence[0].reference.span.quote,packet.evidence[0].passage.quote);
  assert.ok(!JSON.stringify(packet).includes('阮岑未抵榆渡'));
  assert.throws(()=>reader(table,{release:'public-sheet',captions:[{scene:'story',cue:'story-one'}]}),
    (e:Fault)=>e.code==='reader-view');
  const report=editorialOverview(table);
  assert.deepEqual(report.notes[0].captions,{total:4,public:2,withSources:1,pending:2});
});

test('裁剪后可出 SRT 或 VTT，时轴不会吞并被暂扣字幕',()=>{
  const table=marked(prepare(fixture()));
  const params={release:'video',scene:'annotation',from:100,through:7200,shift:500};
  const file=subtitles(table,{...params,format:'srt'});
  assert.match(file.output,/1\n00:00:00,500 --> 00:00:01,700\n\[历史说明\]/);
  assert.deepEqual(file.manifest.withheld.map(row=>row.cue),['visit','held']);
  assert.equal(file.manifest.rows[1].start,6400);
  assert.match(subtitles(table,{...params,format:'vtt'}).output,/^WEBVTT\n\noffice\n00:00:00\.500/);
  assert.throws(()=>subtitles(table,{...params,from:600,format:'vtt'}),(e:Fault)=>e.code==='partial-caption');
  assert.throws(()=>subtitles(table,{...params,shift:-600,format:'vtt'}),(e:Fault)=>e.code==='shift-range');
});

test('播出计划错开片段并可比对移动和字幕文本变化',()=>{
  const table=prepare(fixture());
  const plan={id:'cut',title:'播出样片',slots:[
    {id:'late',scene:'story',from:2500,through:3700,start:3000},
    {id:'early',scene:'story',from:500,through:1700,start:100}
  ]};
  const output=broadcast(table,plan);
  assert.deepEqual(output.sections.map(row=>row.slot),['early','late']);
  assert.deepEqual(output.sections[0].position,[100,1300]);
  assert.equal(output.duration,4200);
  const revised=fixture();
  revised.scenes[2].cues[0].text='本段为虚构片段';
  const next=structuredClone(plan);
  next.slots[0].start=4000;
  const delta=castDiff(table,prepare(revised),plan,next);
  assert.deepEqual(delta.changed.map(row=>[row.movement,row.rewrite]),[[false,true],[true,false]]);
  next.slots[0].start=900;
  assert.throws(()=>broadcast(table,next),(e:Fault)=>e.code==='cast-slot');
});

test('已登记的公开版次允许幂等重放，新引文进入新版以后才能出现在对照',()=>{
  const plain=prepare(fixture());
  const a={id:'day-one',title:'初版',day:'2026-12-07'};
  const b={id:'day-two',title:'再版',day:'2026-12-08'};
  const first=releaseRegister(plain,null,a);
  const fixed=marked(plain);
  const next=releaseRegister(fixed,first,b);
  assert.deepEqual(first,releaseRegister(plain,first,a));
  assert.throws(()=>releaseRegister(fixed,first,a),(e:Fault)=>e.code==='register-conflict');
  const report=releaseHistory(next,{before:a.id,after:b.id});
  assert.deepEqual(report.added,['annotation/office','prop/rod']);
  assert.deepEqual(report.removed,[]);
  assert.deepEqual(report.changed,[]);
  assert.equal(next.entries[1].cues.find(row=>row.cue==='rod')?.sourceCount,1);
});

test('登记中破坏指纹后拒绝读取',()=>{
  const table=marked(prepare(fixture()));
  const register=releaseRegister(table,null,{id:'ref',title:'说明',day:'2026-12-08'});
  register.entries[0].cues[0].sourceCount=3;
  assert.throws(()=>releaseHistory(register,{before:'ref',after:'any'}),(e:Fault)=>e.code==='register-integrity');
});
