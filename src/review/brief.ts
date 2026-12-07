import type {Desk,Check,Source,Attestation} from '../model.js';
import {fields,requireValue,ref,integer,distinct,vector,selected} from '../value.js';
import {assignments} from './desk.js';
import {span} from '../project.js';
import {digest} from '../fingerprint.js';

type Assignment=ReturnType<typeof assignments>[number];
function excerpt(note:Attestation,source:Source,radius:number){
  return {attestation:note.id,source:source.id,edition:source.edition,credit:source.credit,
    kind:source.kind,exact:note.span,
    context:span(source.text,Math.max(0,note.span.start-radius),Math.min(source.text.length,note.span.end+radius))};
}

function sourceRows(check:Check,bank:Map<string,Source>,radius:number){
  const show=(notes:Attestation[])=>notes.map(note=>excerpt(note,bank.get(note.document)!,radius));
  return {support:show(check.support),contrary:show(check.contrary),background:show(check.background)};
}

function entry(desk:Desk,row:Assignment,bank:Map<string,Source>,radius:number){
  const a=row.check.assertion;
  const scene=desk.work.scenes.find(s=>s.id===a.scene)!;
  const cue=scene.cues.find(c=>c.id===a.cue)!;
  const entity=(id:string)=>desk.work.entities.find(item=>item.id===id)!.name;
  return {
    key:a.id,caption:{scene:a.scene,cue:a.cue,text:cue.text,range:a.span,time:[cue.at,cue.ends]},
    extracted:{year:a.year,kind:a.kind,subject:entity(a.subject),object:entity(a.object),view:a.view,
      subjectAt:a.subjectEvidence.span,yearAt:a.yearEvidence?.span??null,objectAt:a.objectEvidence.span,verb:a.predicate},
    sources:sourceRows(row.check,bank,radius),
    stage:row.stage,evidence:row.evidence,
    reviews:row.records.map(r=>({reviewer:r.reviewer,role:r.role,note:r.note,disposition:r.disposition}))
  };
}

export function briefing(desk:Desk,raw:unknown){
  const d=fields(raw,['id','scene'],['claims','radius','mode']);
  const id=ref(d.id,'简报');
  const scene=ref(d.scene,'场景');
  const radius=integer(d.radius??16,0,100,'证据上下文');
  const mode=selected(d.mode??'all',['all','actionable'],'核对范围');
  requireValue(desk.work.scenes.some(row=>row.id===scene),'brief-scene','找不到场景',404);
  const available=assignments(desk).filter(row=>row.check.assertion.scene===scene);
  const include=distinct(vector(d.claims??[],0,200,v=>ref(v,'关系')),v=>v);
  requireValue(include.every(id=>available.some(row=>row.check.assertion.id===id)),
    'brief-claim','所选关系不在该场景下');
  const bank=new Map(desk.work.sources.map(row=>[row.id,row]));
  const entries=available.filter(row=>!include.length||include.includes(row.check.assertion.id))
    .filter(row=>mode==='all'||['blocked','held','needs-research','needs-advisor'].includes(row.stage))
    .map(row=>entry(desk,row,bank,radius));
  const body={work:desk.work.id,id,scene,snapshot:desk.fingerprint,entries,
    parsingAlerts:desk.alerts.filter(row=>row.scene===scene)};
  return {...body,fingerprint:digest(body)};
}
