import {digest} from '../fingerprint.js';
import type {Candidate,Desk} from '../model.js';
import {fields,integer,ref,requireValue} from '../value.js';
import {annotations,intersects,within,type Label} from './labels.js';

function mismatch(row:Label,other:Candidate){
  const exact=row.span.start===other.span.start&&row.span.end===other.span.end;
  if (row.kind!==other.kind) return 'relation';
  if (row.subject!==other.subject) return 'subject';
  if (row.object!==other.object) return 'object';
  if (row.year!==other.year) return 'year';
  if (row.view!==other.view) return 'stance';
  return exact?null:'span';
}

function summary(total:number,predicted:number,paired:number){
  const precision=predicted?paired/predicted:null;
  const recall=total?paired/total:null;
  const f1=precision===null||recall===null?null:precision+recall?2*precision*recall/(precision+recall):0;
  return {total,predicted,paired,precision,recall,f1};
}

function assess(labels:Label[],candidates:Candidate[]){
  const used=new Set<string>();
  const pair:Array<{label:string;prediction:string}>=[];
  const misses:Array<{label:string;possible:Array<{id:string;reason:string}>}>=[];
  for (const row of labels){
    const possible=candidates.filter(p=>intersects(row,p));
    const found=possible.find(p=>!used.has(p.id)&&mismatch(row,p)===null);
    if (found){
      used.add(found.id);
      pair.push({label:row.id,prediction:found.id});
    } else {
      misses.push({label:row.id,possible:possible.map(p=>({id:p.id,reason:mismatch(row,p)??'taken'}))});
    }
  }
  return {stats:summary(labels.length,candidates.length,pair.length),pair,misses,
    extras:candidates.filter(p=>!used.has(p.id)).map(p=>p.id)};
}

export function measure(desk:Desk,raw:unknown){
  const book=annotations(desk,raw);
  const subsets={
    all:book.labels,
    explanation:book.labels.filter(row=>desk.work.scenes.find(s=>s.id===row.scene)!.style==='explanation'),
    drama:book.labels.filter(row=>desk.work.scenes.find(s=>s.id===row.scene)!.style==='drama')
  };
  const predictions=desk.checks.map(c=>c.assertion);
  const scope:Candidate[]=[];
  const partial:Candidate[]=[];
  let unreviewed=0;
  for (const row of predictions){
    if (book.coverage.some(v=>within(v,row))) scope.push(row);
    else if (book.coverage.some(v=>intersects(v,row))) partial.push(row);
    else unreviewed++;
  }
  const scores={
    all:assess(subsets.all,scope),
    explanation:assess(subsets.explanation,scope.filter(p=>p.audience==='explanation')),
    drama:assess(subsets.drama,scope.filter(p=>p.audience==='drama'))
  };
  return {work:desk.work.id,source:desk.fingerprint,labels:digest(book),
    coverage:book.coverage,scores,
    partial:partial.map(v=>({id:v.id,scene:v.scene,cue:v.cue,span:v.span})),
    unreviewed};
}
function threshold(value:unknown){
  requireValue(typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1,'metric','指标阈值须在 0 和 1 之间');
  return value;
}
function readGate(raw:unknown){
  const d=fields(raw,['id','minimum','explanationRecall','dramaPrecision','overallRecall']);
  return {id:ref(d.id,'指标编号'),minimum:integer(d.minimum,1,4000,'最少标注数'),
    explanationRecall:threshold(d.explanationRecall),dramaPrecision:threshold(d.dramaPrecision),overallRecall:threshold(d.overallRecall)};
}
export function gate(desk:Desk,book:unknown,raw:unknown){
  const policy=readGate(raw);
  const result=measure(desk,book);
  const findings=[];
  const metrics=[
    {key:'explanationRecall',threshold:policy.explanationRecall,actual:result.scores.explanation.stats.recall},
    {key:'dramaPrecision',threshold:policy.dramaPrecision,actual:result.scores.drama.stats.precision},
    {key:'overallRecall',threshold:policy.overallRecall,actual:result.scores.all.stats.recall}
  ];
  for (const metric of metrics){
    if (metric.actual===null||metric.actual<metric.threshold) findings.push({...metric,reason:metric.actual===null?'no-samples':'below-limit'});
  }
  if (result.scores.all.stats.total<policy.minimum) findings.push({
    key:'minimum',threshold:policy.minimum,actual:result.scores.all.stats.total,reason:'too-few-labels'
  });
  if (result.partial.length) findings.push({key:'coverage',threshold:0,actual:result.partial.length,reason:'partial-claim'});
  return {policy:policy.id,policyFingerprint:digest(policy),passed:findings.length===0,metrics,findings,result};
}
