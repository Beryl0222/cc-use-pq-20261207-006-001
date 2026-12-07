import {digest} from '../fingerprint.js';
import type {Desk,Review} from '../model.js';
import {distinct,fields,integer,label,present,ref,requireValue,selected,vector} from '../value.js';
import {assignments,reviewed} from './desk.js';

const roles=['researcher','advisor'] as const;
interface Dispatch {
  schema:1;
  desk:string;
  kind:Review['role'];
  ticket:string;
  rows:Array<{assertion:string;evidence:string;scene:string;cue:string;caption:string;year:number}>;
  fingerprint:string;
}

function eligible(desk:Desk,kind:Review['role'],scope:string|null){
  return assignments(desk).filter(entry=>{
    const {assertion}=entry.check;
    if (scope&&scope!==assertion.scene) return false;
    return kind==='researcher'?entry.stage==='needs-research':entry.stage==='needs-advisor';
  });
}
function dispatchBody(sheet:Omit<Dispatch,'fingerprint'>){
  return {...sheet,fingerprint:digest(sheet)};
}

function line(value:ReturnType<typeof assignments>[number]):Dispatch['rows'][number]{
  const {assertion}=value.check;
  return {assertion:assertion.id,evidence:value.evidence,scene:assertion.scene,cue:assertion.cue,
    caption:assertion.span.quote,year:assertion.year};
}
export function dispatch(desk:Desk,raw:unknown):Dispatch{
  const input=fields(raw,['kind','ticket'],['scene','capacity']);
  const kind=selected(input.kind,roles,'审阅岗位');
  const ticket=ref(input.ticket,'核对单');
  const scope=input.scene===undefined?null:ref(input.scene,'场景');
  if (scope) requireValue(desk.work.scenes.some(scene=>scene.id===scope),'scene','找不到场景',404);
  const amount=integer(input.capacity??100,1,500,'条目数');
  const rows=eligible(desk,kind,scope).slice(0,amount).map(line);
  return dispatchBody({schema:1,desk:desk.fingerprint,kind,ticket,rows});
}

function readDispatch(desk:Desk,raw:unknown):Dispatch{
  const data=fields(raw,['schema','desk','kind','ticket','rows','fingerprint']);
  requireValue(data.schema===1&&data.desk===desk.fingerprint,'dispatch-edition','核对单与当前台账不同版');
  const kind=selected(data.kind,roles,'审阅岗位');
  const index=new Map(assignments(desk).map(entry=>[entry.check.assertion.id,entry]));
  const rows=distinct(vector(data.rows,0,500,raw=>{
    const v=fields(raw,['assertion','evidence','scene','cue','caption','year']);
    const expected=line(present(index,ref(v.assertion,'事实')));
    requireValue(digest(v)===digest(expected),'dispatch-evidence','原核对单条目发生变化');
    return expected;
  }),r=>r.assertion);
  const sheet=dispatchBody({schema:1,desk:desk.fingerprint,ticket:ref(data.ticket,'核对单'),kind,rows});
  requireValue(sheet.fingerprint===data.fingerprint,'dispatch-fingerprint','核对单摘要不匹配');
  return sheet;
}

export function receive(desk:Desk,rawSheet:unknown,rawReturn:unknown){
  const sheet=readDispatch(desk,rawSheet);
  const form=fields(rawReturn,['ticket','fingerprint','reviewer','answers']);
  requireValue(form.ticket===sheet.ticket&&form.fingerprint===sheet.fingerprint,'return-binding','回单不属于此核对单');
  const reviewer=ref(form.reviewer,'审阅人');
  const targets=new Map(sheet.rows.map(x=>[x.assertion,x]));
  const rows=distinct(vector(form.answers,0,sheet.rows.length,raw=>{
    const line=fields(raw,['assertion','disposition','note']);
    const item=present(targets,ref(line.assertion,'核对事实'));
    return {
      assertion:item.assertion,fingerprint:item.evidence,role:sheet.kind,reviewer,
      disposition:selected(line.disposition,['approve','hold'],'核对结论'),
      note:label(line.note,'核对说明',700)
    };
  }),r=>r.assertion);
  const next=reviewed(desk,rows);
  const seen=new Set(rows.map(r=>r.assertion));
  return {desk:next,receipt:{ticket:sheet.ticket,accepted:rows.length,added:next.reviews.length-desk.reviews.length,
    pending:sheet.rows.filter(r=>!seen.has(r.assertion)).map(r=>r.assertion)}};
}
