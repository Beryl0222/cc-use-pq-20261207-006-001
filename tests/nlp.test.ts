import test from 'node:test';
import assert from 'node:assert/strict';
import {deskWith,cue,fixture} from './fixture.js';
import {prepare} from '../src/review/desk.js';
import {segment} from '../src/nlp/discourse.js';
import {align} from '../src/nlp/alignment.js';
import {Fault} from '../src/value.js';

test('括号、连套引号中的标点不割裂外句，输出保留原字符',()=>{
  const body='  编剧记「转述『并无此事？』罢了」；　下一段。';
  const parts=segment(body);
  assert.equal(parts.length,2);
  assert.equal(parts[0].separator,'；');
  assert.equal(parts[0].span.quote,'编剧记「转述『并无此事？』罢了」');
  assert.equal(parts[0].nested[0].quote,'「转述『并无此事？』罢了」');
  assert.equal(parts[1].span.quote,'下一段');
  for (const part of parts){
    assert.equal(body.slice(part.span.start,part.span.end),part.span.quote);
  }
});

test('全角年份和句中原文坐标以输入为准',()=>{
  const desk=deskWith('　公元８２０年，阮岑担任校历使。');
  const claim=desk.checks[0].assertion;
  assert.equal(claim.year,820);
  assert.equal(claim.yearEvidence?.span.quote,'公元８２０年');
  assert.equal(claim.subjectEvidence.span.quote,'阮岑');
  assert.equal(claim.objectEvidence.span.quote,'校历使');
  assert.equal(claim.predicate.quote,'担任');
  assert.equal(claim.view,'asserted');
  assert.equal(desk.alerts.length,0);
});

test('同一称谓在交接年份关联不同人物',()=>{
  const desk=deskWith('青曦三年，阮馆主到访榆渡。青曦四年，阮馆主到访榆渡。');
  assert.deepEqual(desk.checks.map(row=>row.assertion.subject),['ruan','qiao']);
  assert.deepEqual(desk.checks.map(row=>row.assertion.year),[822,823]);
  assert.equal(desk.checks[0].assertion.subjectEvidence.span.quote,'阮馆主');
});

test('相对连接词只在原字幕内继承，换字幕后应提醒',()=>{
  const desk=deskWith('',{cues:[
    cue('same','阮岑担任校历使；随后携带青纹筹。',100),
    cue('next','随后抵达榆渡。',2000)
  ]});
  assert.equal(desk.checks.length,2);
  const second=desk.checks[1].assertion;
  assert.equal(second.subject,'ruan');
  assert.equal(second.subjectEvidence.cue,'same');
  assert.equal(second.object,'rod');
  assert.deepEqual(desk.alerts.map(row=>[row.cue,row.kind]),[['next','ambiguous-subject']]);
});

test('同句多动作、纪年越界、难以选择的物品均单独给出提示',()=>{
  const outcomes=[
    ['阮岑担任校历使并使用青纹筹','mixed-predicate'],
    ['青曦二十九年，阮岑抵达榆渡','unknown-year'],
    ['阮岑携带蓝布','ambiguous-object'],
    ['阮岑到访「榆渡','unclosed-delimiter']
  ] as const;
  for (const [caption,code] of outcomes){
    const desk=deskWith(caption);
    assert.equal(desk.checks.length,0);
    assert.equal(desk.alerts[0].kind,code);
    assert.equal(desk.alerts[0].span.quote,caption);
  }
});

test('公众说明里内引的事实关系留下核对提示',()=>{
  const desk=deskWith('札记写道：“阮岑抵达榆渡”。');
  assert.equal(desk.checks.length,0);
  assert.equal(desk.alerts.length,1);
  assert.equal(desk.alerts[0].kind,'unparsed-relation');
  assert.match(desk.alerts[0].span.quote,/抵达榆渡/);
});

test('疑问、传闻、否定均不成为已证实的事实',()=>{
  const options=[
    ['阮岑抵达榆渡？','question'],
    ['传闻阮岑到访榆渡','hypothesis'],
    ['阮岑从未抵达榆渡','negated']
  ] as const;
  for (const [caption,view] of options){
    const desk=deskWith(caption);
    assert.equal(desk.checks.length,1);
    assert.equal(desk.checks[0].assertion.view,view);
    assert.equal(desk.checks[0].state,'nonassertion');
  }
});

test('相交的字幕及与引用不符的史料输入会拒绝导入',()=>{
  const overlaid=fixture();
  overlaid.scenes[0].cues[1].at=900;
  assert.throws(()=>prepare(overlaid),(error:Fault)=>error.code==='cue-overlap');
  const altered=fixture();
  altered.attestations[0].span.quote='错误引文';
  assert.throws(()=>prepare(altered),(error:Fault)=>error.code==='quote');
});

test('原文对齐不会把数字之后的汉字全当作一个词元',()=>{
  const left=deskWith('８２０年阮岑到访榆渡');
  const right=deskWith('820年阮岑抵达榆渡');
  const value=align(left,right,{before:{scene:'one',cue:'clip'},after:{scene:'one',cue:'clip'}});
  assert.equal(value.tokens.before,8);
  assert.equal(value.tokens.after,8);
  assert.equal(value.tokens.shared,6);
  assert.equal(value.changes[0].left[0].quote,'８２０');
  assert.equal(value.affectedBefore[0].span.quote,'８２０年阮岑到访榆渡');
  assert.equal(value.affectedAfter[0].span.quote,'820年阮岑抵达榆渡');
});
