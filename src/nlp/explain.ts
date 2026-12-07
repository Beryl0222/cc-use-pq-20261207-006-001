import type {Desk} from '../model.js';
import {span} from '../project.js';
import {fields,integer,ordered,ref,requireValue} from '../value.js';
import {mask,predicates,segment} from './discourse.js';
import {dates,eligible,lexicon,names} from './lexicon.js';

export function explain(desk:Desk,raw:unknown){
  const fieldsOf=fields(raw,['scene','cue'],['clause']);
  const sceneId=ref(fieldsOf.scene,'场景');
  const cueId=ref(fieldsOf.cue,'字幕');
  const scene=desk.work.scenes.find(x=>x.id===sceneId);
  const cue=scene?.cues.find(x=>x.id===cueId);
  requireValue(scene&&cue,'caption','没有该字幕',404);
  const rows=segment(cue.text);
  const only=fieldsOf.clause===undefined?null:integer(fieldsOf.clause,1,rows.length,'分句序号');
  const index=lexicon(desk.work.entities);
  const result=rows.map((part,i)=>{
    const visible=mask(cue.text,part);
    const years=dates(cue,visible,part.span.start,desk.work.years);
    const when=years.length===1?years[0].value:years.length?null:scene.anchorYear;
    const hits=(['person','place','office','object'] as const).flatMap(kind=>{
      return names(index,cue,part.span.start,visible,kind).map(h=>({
        kind,span:h.span,candidates:h.names.map(r=>r.id),
        matching:when===null?[]:eligible(h,when)
      }));
    }).sort((a,b)=>a.span.start-b.span.start||ordered(a.kind,b.kind));
    const checks=desk.checks.filter(row=>row.assertion.scene===sceneId&&row.assertion.cue===cueId&&
      row.assertion.span.start===part.span.start);
    const alerts=desk.alerts.filter(row=>row.scene===sceneId&&row.cue===cueId&&row.span.start===part.span.start);
    return {index:i+1,range:part.span,separator:part.separator,ignored:part.nested,invalid:part.malformed,
      explicitYears:years,approximateContext:when,predicates:predicates(cue,part,visible),names:hits,
      alerts:alerts.map(r=>r.id),accepted:checks.map(r=>r.assertion.id)};
  });
  return {scene:sceneId,cue:cueId,original:span(cue.text,0,cue.text.length),
    clauses:result.filter(r=>only===null||r.index===only)};
}
