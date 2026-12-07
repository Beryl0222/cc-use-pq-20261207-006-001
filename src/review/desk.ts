import {digest} from '../fingerprint.js';
import type {Check,Desk,Review} from '../model.js';
import {extract} from '../nlp/extract.js';
import {work} from '../project.js';
import {distinct,fields,label,ordered,pattern,present,ref,requireValue,selected,vector} from '../value.js';
import {checkIdentity,match} from './match.js';

function reviewTarget(raw:unknown):Review{
  const d=fields(raw,['assertion','role','reviewer','disposition','fingerprint','note']);
  return {
    assertion:ref(d.assertion,'断言'),
    role:selected(d.role,['researcher','advisor'],'审阅角色'),
    reviewer:ref(d.reviewer,'审阅人'),
    disposition:selected(d.disposition,['approve','hold'],'审阅结果'),
    fingerprint:pattern(d.fingerprint,/^[0-9a-f]{64}$/,'证据摘要'),
    note:label(d.note,'审阅意见',700)
  };
}
const key=(r:Review)=>r.assertion+'/'+r.role;

function apply( desk:Desk,raw:unknown){
  const list=distinct(vector(raw,0,5000,reviewTarget),key);
  const bank=new Map(desk.checks.map(r=>[r.assertion.id,r]));
  const result=new Map(desk.reviews.map(r=>[key(r),r]));
  for (const review of list){
    const r=present(bank,review.assertion);
    requireValue(review.fingerprint===checkIdentity(desk.work,r),'stale-evidence','审阅引用的史料已变化');
    const older=result.get(key(review));
    requireValue(!older||digest(older)===digest(review),'review-conflict','同一职责已有不同的结论',409);
    requireValue(r.state==='matched'||review.disposition==='hold','approval-scope','仅有明确史料且无相反记载的断言可以确认');
    result.set(key(review),review);
  }
  const approvals=new Map<string,Review>();
  for (const entry of result.values()){
    const counterpart=approvals.get(entry.assertion);
    requireValue(!counterpart||counterpart.reviewer!==entry.reviewer,'review-separation','两级审阅必须由不同人员作出');
    approvals.set(entry.assertion,entry);
  }
  return {...desk,reviews:[...result.values()].sort((a,b)=>ordered(key(a),key(b)))};
}

export function prepare(raw:unknown):Desk{
  const current=work(raw);
  const {assertions,alerts}=extract(current);
  const checks=match(assertions,current);
  const snapshot={schema:1 as const,work:current,checks,alerts};
  return {...snapshot,fingerprint:digest(snapshot),reviews:[]};
}

export function readDesk(raw:unknown){
  const data=fields(raw,['schema','work','checks','alerts','fingerprint','reviews']);
  requireValue(data.schema===1,'desk-schema','台账文件版本不受支持');
  const desk=prepare(data.work);
  requireValue(desk.fingerprint===data.fingerprint&&digest(desk.checks)===digest(data.checks)&&
    digest(desk.alerts)===digest(data.alerts),'desk-integrity','台账与作品或史料原文计算结果不符');
  return apply(desk,data.reviews);
}

export function reviewed(desk:Desk,raw:unknown){
  return apply(desk,raw);
}

export function level(check:Check,records:Review[]){
  if (check.state==='fiction') return 'dramatic';
  if (check.state==='nonassertion') return 'not-a-claim';
  if (check.state!=='matched') return 'blocked';
  if (records.some(r=>r.disposition==='hold')) return 'held';
  const researcher=records.find(r=>r.role==='researcher');
  const advisor=records.find(r=>r.role==='advisor');
  if (!researcher) return 'needs-research';
  return advisor?'cleared':'needs-advisor';
}

export function assignments(desk:Desk){
  const reviews=new Map<string,Review[]>();
  for (const r of desk.reviews){
    const current=reviews.get(r.assertion)??[];
    current.push(r);
    reviews.set(r.assertion,current);
  }
  return desk.checks.map(check=>{
    const records=reviews.get(check.assertion.id)??[];
    return {check,records,stage:level(check,records),evidence:checkIdentity(desk.work,check)};
  });
}

export function reviewQueue(desk:Desk,raw:unknown){
  const input=fields(raw,[],['scene','stage','researcher']);
  const scene=input.scene===undefined?null:ref(input.scene,'场景');
  const stage=input.stage===undefined?null:selected(input.stage,
    ['dramatic','not-a-claim','blocked','held','needs-research','cleared','needs-advisor'],'审阅阶段');
  if (scene) requireValue(desk.work.scenes.some(s=>s.id===scene),'scene','找不到场景',404);
  const researcher=input.researcher===undefined?null:ref(input.researcher,'审阅人');
  const queue=assignments(desk).filter(entry=>{
    return (!scene||entry.check.assertion.scene===scene)&&(!stage||entry.stage===stage)&&
      (!researcher||entry.records.some(r=>r.reviewer===researcher));
  });
  return {
    snapshot:desk.fingerprint,
    alerts:desk.alerts.filter(a=>!scene||a.scene===scene),
    total:queue.length,
    queue
  };
}
