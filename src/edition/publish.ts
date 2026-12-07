import {assignments} from '../review/desk.js';
import type {Desk,Scene} from '../model.js';
import {fields,ref,requireValue,selected} from '../value.js';
import {digest} from '../fingerprint.js';

const modes=['drama','companion'] as const;
export function audienceLabel(scene:Scene){
  return scene.style==='drama'?'虚构表演':'历史说明';
}
function indexDesk(desk:Desk){
  const cache=new Map<string,ReturnType<typeof assignments>>();
  for (const r of assignments(desk)){
    const key=r.check.assertion.scene+'/'+r.check.assertion.cue;
    const values=cache.get(key)??[];
    values.push(r);
    cache.set(key,values);
  }
  const sources=new Map(desk.work.sources.map(d=>[d.id,d]));
  return {cache,sources};
}

export function publication(desk:Desk,raw:unknown){
  const d=fields(raw,['release','mode'],['scene']);
  const edition=ref(d.release,'交付版本');
  const scope=d.scene===undefined?null:ref(d.scene,'场景');
  const mode=selected(d.mode,modes,'交付对象');
  if (scope) requireValue(desk.work.scenes.some(r=>r.id===scope),'scene','不存在该场景',404);
  const view=indexDesk(desk);
  const issues:Array<{scene:string;cue:string;id:string;reason:string}>=[];
  const rejected:Array<{scene:string;cue:string}>=[];
  const chapters=desk.work.scenes.filter(scene=>(!scope||scene.id===scope)&&
    (mode==='drama'?scene.style==='drama':scene.style==='explanation')).map(scene=>{
    const cues=scene.cues.flatMap(cue=>{
      const list=view.cache.get(scene.id+'/'+cue.id)??[];
      const alerts=desk.alerts.filter(row=>row.scene===scene.id&&row.cue===cue.id);
      for (const a of alerts) issues.push({scene:scene.id,cue:cue.id,id:a.id,reason:a.kind});
      const withheld=list.filter(r=>!['cleared','dramatic','not-a-claim'].includes(r.stage));
      for (const row of withheld) issues.push({scene:scene.id,cue:cue.id,id:row.check.assertion.id,reason:row.stage});
      if (scene.style==='explanation'&&(alerts.length||withheld.length)){
        rejected.push({scene:scene.id,cue:cue.id});
        return [];
      }
      const facts=list.filter(row=>row.stage==='cleared').map(row=>({
        id:row.check.assertion.id,range:row.check.assertion.span,
        evidence:row.check.support.map(a=>{
          const source=view.sources.get(a.document)!;
          return {document:a.document,edition:source.edition,credit:source.credit,span:a.span};
        })
      }));
      return [{cue:cue.id,at:cue.at,ends:cue.ends,label:audienceLabel(scene),text:cue.text,claims:facts}];
    });
    return {scene:scene.id,title:scene.title,cues};
  });
  const content={schema:1,edition,mode,source:desk.fingerprint,chapters,issues,rejected};
  return {...content,digest:digest(content)};
}
