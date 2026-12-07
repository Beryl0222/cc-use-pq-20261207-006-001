import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,marked,texts} from './fixture.js';
import {prepare} from '../src/review/desk.js';
import {librarySearch,docket} from '../src/library/citations.js';
import {timeline} from '../src/library/timeline.js';
import {concordance} from '../src/library/concordance.js';
import {measure,gate} from '../src/quality/measure.js';
import {regression} from '../src/quality/regression.js';
import {Fault} from '../src/value.js';
import {span} from '../src/project.js';

function labels(caption=texts.office){
  const range={scene:'annotation',cue:'office',span:span(caption,0,caption.length)};
  const rangeTwo={scene:'story',cue:'story-one',span:span(texts.invented,0,texts.invented.length)};
  return {
    work:'green-watch',coverage:[range,rangeTwo],
    labels:[
      {id:'approved',caption:range,kind:'appointment',subject:'ruan',object:'office',year:820,view:'asserted'},
      {id:'imaginary',caption:rangeTwo,kind:'use',subject:'ruan',object:'rod',year:820,view:'fiction'}
    ]
  };
}

test('折叠空白检索仍返回原片段，精确模式不混用折叠规则',()=>{
  const table=prepare(fixture());
  const literal=librarySearch(table,{terms:['K2 标示'],mode:'exact'});
  const near=librarySearch(table,{terms:['k2 标示'],mode:'spacing'});
  assert.deepEqual(literal.matches,[]);
  assert.equal(near.matches.length,1);
  assert.equal(near.matches[0].document,'lecture');
  assert.equal(near.matches[0].hits[0].span.quote,'K2  标示');
  const source=table.work.sources.find(row=>row.id==='lecture')!;
  const {start,end}=near.matches[0].hits[0].span;
  assert.equal(source.text.slice(start,end),'K2  标示');
  assert.ok(docket(table,{document:'journal',radius:2}).items[0].depends.length);
});

test('按年查询区分反证、转述及剧中使用，换台账后不沿用游标',()=>{
  const plain=prepare(fixture());
  const query={person:'ruan',from:820,through:821,pageSize:1};
  const page=timeline(plain,query);
  assert.equal(page.total,2);
  assert.equal(page.years[0].year,820);
  const item=page.years[0].relations.find(row=>row.kind==='use')!;
  assert.equal(item.status,'attested');
  assert.deepEqual(item.positive.map(row=>row.id),['rod-record']);
  assert.deepEqual(item.commentary.map(row=>row.id),['rod-note']);
  assert.ok(item.captions.some(row=>row.stage==='dramatic'));
  const next=timeline(plain,{...query,cursor:page.next});
  assert.equal(next.years[0].relations[0].status,'disputed');
  assert.equal(next.next,null);
  assert.throws(()=>timeline(marked(plain),{...query,cursor:page.next}),(e:Fault)=>e.code==='timeline-stale');
});

test('引证反查可查看争议引用，依据公开台账状态过滤后无泄漏',()=>{
  const blank=prepare(fixture());
  const contested=concordance(blank,{documents:['memo','journal'],view:'contested',limit:1});
  assert.equal(contested.total,2);
  assert.equal(contested.page[0].record.attestation,'ferry-record');
  const next=concordance(blank,{documents:['journal','memo'],view:'contested',cursor:contested.cursor,limit:1});
  assert.equal(next.page[0].record.attestation,'ferry-contrary');
  assert.equal(next.page[0].captions[0].cue,'visit');
  const cleared=concordance(marked(blank),{documents:['memo','journal'],view:'approved'});
  assert.deepEqual(cleared.page.map(row=>row.record.attestation),['office-record','rod-record']);
  assert.ok(!JSON.stringify(cleared).includes('ferry-contrary'));
});

test('只在已标注覆盖内衡量精确率，不把未检查样本算作错误',()=>{
  const desk=prepare(fixture());
  const report=measure(desk,labels());
  assert.equal(report.scores.all.stats.total,2);
  assert.equal(report.scores.all.stats.paired,2);
  assert.equal(report.scores.all.stats.precision,1);
  assert.equal(report.scores.all.stats.recall,1);
  assert.equal(report.scores.explanation.stats.total,1);
  assert.equal(report.unreviewed,desk.checks.length-2);
});

test('标注边界切过预测时暴露局部覆盖并阻止质量放行',()=>{
  const desk=prepare(fixture());
  const book=labels();
  book.coverage[0].span=span(texts.office,0,4);
  book.labels.shift();
  const policy={id:'release-check',minimum:1,explanationRecall:.8,dramaPrecision:1,overallRecall:1};
  const checked=gate(desk,book,policy);
  assert.equal(checked.passed,false);
  assert.equal(checked.result.partial[0].span.quote,texts.office);
  assert.ok(checked.findings.some(row=>row.reason==='no-samples'));
  assert.ok(checked.findings.some(row=>row.reason==='partial-claim'));
});

test('回归比较使用等量的已对应事实，并保留位置正确但判断不同的候选原因',()=>{
  const plain=prepare(fixture());
  const data=fixture();
  const newText='青曦元年，阮岑担任校历一职';
  data.scenes[0].cues[0].text=newText;
  const edition=prepare(data);
  const desired={pairs:[{before:'approved',after:'approved'},{before:'imaginary',after:'imaginary'}]};
  const report=regression(plain,edition,labels(),labels(newText),desired);
  assert.equal(report.matchedDenominator,2);
  assert.equal(report.matchedBefore,1);
  assert.equal(report.matchedAfter,.5);
  assert.deepEqual(report.counts,{retained:1,regressed:1,improved:0,'still-missing':0});
  assert.equal(report.passed,false);
  assert.equal(report.outcomes[0].state,'regressed');
  assert.deepEqual(report.outcomes[0].afterCandidates,[]);
});

test('回归配对不能用不同性质的同位置标注互相替代',()=>{
  const plain=prepare(fixture());
  const substituted=labels();
  substituted.labels[0].year=821;
  assert.throws(()=>regression(plain,plain,labels(),substituted,{pairs:[{before:'approved',after:'approved'}]}),
    (e:Fault)=>e.code==='regression-pair');
});
