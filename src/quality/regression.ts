import type {Desk} from '../model.js';
import {fields,integer,ordered,ref,requireValue,distinct,vector} from '../value.js';
import {digest} from '../fingerprint.js';
import {measure} from './measure.js';
import {annotations,type Label} from './labels.js';

type Result=ReturnType<typeof measure>;
type Annotation=ReturnType<typeof annotations>;
type Pair={before:string;after:string};

function key(row:Label){
  return [row.kind,row.subject,row.object,row.year,row.view].join('/');
}

function pairsFor(before:Annotation,after:Annotation,raw:unknown){
  const former=new Map(before.labels.map(row=>[row.id,row]));
  const current=new Map(after.labels.map(row=>[row.id,row]));
  const pairs=distinct(vector(raw,1,4000,pair=>{
    const d=fields(pair,['before','after']);
    const left=ref(d.before,'旧版标注');
    const right=ref(d.after,'新版标注');
    const first=former.get(left);
    const second=current.get(right);
    requireValue(first&&second,'regression-label','回归配对引用了未录入的标注');
    requireValue(key(first)===key(second),'regression-pair','只有相同历史关系才可直接对比');
    return {before:left,after:right};
  }),row=>row.before);
  return distinct(pairs,row=>row.after).sort((a,b)=>ordered(a.before,b.before));
}

function resultIndex(result:Result){
  const paired=new Map(result.scores.all.pair.map(row=>[row.label,row.prediction]));
  const missed=new Map(result.scores.all.misses.map(row=>[row.label,row.possible]));
  return {paired,missed};
}
function pairOutcomes(pairs:Pair[],before:Result,after:Result){
  const left=resultIndex(before);
  const right=resultIndex(after);
  return pairs.map(row=>{
    const previous=left.paired.get(row.before)??null;
    const current=right.paired.get(row.after)??null;
    const state:'retained'|'regressed'|'improved'|'still-missing'=previous?(current?'retained':'regressed'):(current?'improved':'still-missing');
    return {...row,state,previous,current,
      beforeCandidates:left.missed.get(row.before)??[],afterCandidates:right.missed.get(row.after)??[]};
  });
}

function scope(result:Result,book:Annotation,covered:Set<string>){
  return {
    labels:result.labels,
    source:result.source,
    unpairedLabels:book.labels.filter(row=>!covered.has(row.id)).map(row=>row.id),
    extraPredictions:result.scores.all.extras,
    partialPredictions:result.partial,
    outsideCoverage:result.unreviewed
  };
}

export function regression(before:Desk,after:Desk,oldLabels:unknown,newLabels:unknown,raw:unknown){
  requireValue(before.work.id===after.work.id,'regression-work','回归比较必须来自同一作品');
  const input=fields(raw,['pairs'],['maxRegressions','minimumPairs']);
  const max=integer(input.maxRegressions??0,0,4000,'最多可退步项数');
  const minimum=integer(input.minimumPairs??1,1,4000,'最少配对数');
  const left=annotations(before,oldLabels);
  const right=annotations(after,newLabels);
  const pairs=pairsFor(left,right,input.pairs);
  const first=measure(before,oldLabels);
  const second=measure(after,newLabels);
  const outcomes=pairOutcomes(pairs,first,second);
  const counts={retained:0,regressed:0,improved:0,'still-missing':0};
  for (const row of outcomes) counts[row.state]++;
  const findings:string[]=[];
  if (outcomes.length<minimum) findings.push('样本配对数不足');
  if (counts.regressed>max) findings.push('退步的历史关系超过上限');
  if (first.partial.length||second.partial.length) findings.push('有预测跨越人工核验边界');
  const body={
    work:before.work.id,counts,findings,passed:!findings.length,
    matchedDenominator:outcomes.length,
    matchedBefore:(counts.retained+counts.regressed)/outcomes.length,
    matchedAfter:(counts.retained+counts.improved)/outcomes.length,
    before:scope(first,left,new Set(pairs.map(row=>row.before))),
    after:scope(second,right,new Set(pairs.map(row=>row.after))),
    outcomes
  };
  return {...body,fingerprint:digest(body)};
}
