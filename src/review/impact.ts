import {digest} from '../fingerprint.js';
import type {Check,Desk,Scene} from '../model.js';
import {distinct,fields,integer,ordered,present,ref,requireValue,selected,vector} from '../value.js';
import {assignments} from './desk.js';

type Assignment=ReturnType<typeof assignments>[number];
function chart(rows:Assignment[]){
  const stages=new Map<string,number>();
  for (const r of rows) stages.set(r.stage,(stages.get(r.stage)??0)+1);
  return Object.fromEntries([...stages].sort(([a],[b])=>ordered(a,b)));
}
function unpack(check:Check){
  const group=(values:Check['support'])=>values.map(p=>p.document+'#'+p.id);
  return {positive:group(check.support),negative:group(check.contrary),context:group(check.background)};
}
function look(result:Assignment){
  const a=result.check.assertion;
  return {id:a.id,span:a.span,year:a.year,subject:a.subject,object:a.object,kind:a.kind,view:a.view,
    refs:unpack(result.check),decision:result.stage,
    review:result.records.map(r=>({role:r.role,reviewer:r.reviewer,disposition:r.disposition,note:r.note}))};
}

export function auditScene(desk:Desk,raw:unknown){
  const data=fields(raw,['scene'],['severity']);
  const name=ref(data.scene,'场景');
  const selectedScene=desk.work.scenes.find(scene=>scene.id===name);
  requireValue(selectedScene,'scene','未找到场景',404);
  const severity=selected(data.severity??'all',['all','blocking'],'列出范围');
  const rows=assignments(desk).filter(r=>r.check.assertion.scene===name);
  const blocked=(r:Assignment)=>!['dramatic','cleared','not-a-claim'].includes(r.stage);
  const result=selectedScene.cues.flatMap(cue=>{
    const issues=desk.alerts.filter(r=>r.cue===cue.id&&r.scene===name);
    const claims=rows.filter(r=>r.check.assertion.cue===cue.id);
    const fatal=selectedScene.style==='explanation'&&(issues.length>0||claims.some(blocked));
    if (severity==='blocking'&&!fatal) return [];
    return [{cue:cue.id,time:[cue.at,cue.ends],text:cue.text,issues,
      blocking:fatal,claims:claims.filter(r=>severity==='all'||blocked(r)).map(look)}];
  });
  return {scene:name,title:selectedScene.title,style:selectedScene.style,
    totals:{cues:selectedScene.cues.length,covered:rows.length,states:chart(rows)},result};
}

export function compareScope(desk:Desk,raw:unknown){
  const input=fields(raw,['scenes'],['onlyBlocking']);
  requireValue(input.onlyBlocking===undefined||typeof input.onlyBlocking==='boolean','report-option','过滤条件必须为布尔值');
  const scenes=distinct(vector(input.scenes,1,50,v=>ref(v,'场景')),v=>v);
  const result=scenes.map(scene=>auditScene(desk,{scene,severity:input.onlyBlocking?'blocking':'all'}));
  const distinctSources=new Set<string>();
  const negative=new Set<string>();
  for (const scene of result){
    for (const cue of scene.result){
      for (const item of cue.claims){
        for (const ref of item.refs.positive) distinctSources.add(ref);
        for (const ref of item.refs.negative) negative.add(ref);
      }
    }
  }
  return {source:desk.fingerprint,result,distinctSources:[...distinctSources].sort(ordered),contrary:[...negative].sort(ordered)};
}

export function impact(desk:Desk,raw:unknown){
  const data=fields(raw,['documents'],['limit','start']);
  const changed=distinct(vector(data.documents,1,100,v=>ref(v,'文献')),v=>v);
  const sources=new Map(desk.work.sources.map(source=>[source.id,source]));
  const filter=new Set(changed);
  const max=integer(data.limit??30,1,150,'每页结果数');
  const start=integer(data.start??0,0,100000,'查询游标');
  const on=changed.map(id=>present(sources,id));
  const rows=assignments(desk).flatMap(row=>{
    const direct=row.check.support.filter(p=>filter.has(p.document));
    const contrary=row.check.contrary.filter(p=>filter.has(p.document));
    const context=row.check.background.filter(p=>filter.has(p.document));
    if (!direct.length&&!contrary.length&&!context.length) return [];
    const a=row.check.assertion;
    return [{
      ...look(row),scene:a.scene,cue:a.cue,primaryLost:direct.length>0&&direct.length===row.check.support.length,
      touches:{supports:direct.map(x=>x.id),contradicts:contrary.map(x=>x.id),background:context.map(x=>x.id)}
    }];
  }).sort((a,b)=>ordered(a.scene,b.scene)||ordered(a.cue,b.cue)||ordered(a.id,b.id));
  const items=rows.slice(start,start+max);
  return {source:desk.fingerprint,references:on.map(r=>({id:r.id,edition:r.edition,hash:digest(r.text)})),
    total:rows.length,start,next:start+max<rows.length?start+max:null,items};
}

function detailTime(scene:Scene){
  const first=scene.cues[0].at;
  const last=scene.cues.at(-1)!.ends;
  const active=scene.cues.reduce((total,cue)=>total+cue.ends-cue.at,0);
  return {first,last,active,gaps:last-first-active};
}
export function readiness(desk:Desk){
  const rows=assignments(desk);
  const summary=desk.work.scenes.map(scene=>{
    const assigned=rows.filter(r=>r.check.assertion.scene===scene.id);
    const uncertified=new Set(assigned.filter(r=>!['dramatic','cleared','not-a-claim'].includes(r.stage)).map(r=>r.check.assertion.cue));
    for (const issue of desk.alerts.filter(note=>note.scene===scene.id)) uncertified.add(issue.cue);
    const canRelease=scene.style==='drama'||uncertified.size===0;
    return {id:scene.id,title:scene.title,style:scene.style,cues:scene.cues.length,
      ...detailTime(scene),claimStages:chart(assigned),canRelease,unsettledCues:[...uncertified].sort(ordered)};
  });
  return {work:desk.work.id,snapshot:desk.fingerprint,ready:summary.filter(s=>s.canRelease).length,
    total:summary.length,summary};
}
