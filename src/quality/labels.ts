import {precise,year} from '../project.js';
import type {Desk,Span} from '../model.js';
import {claimKinds,views,type ClaimKind,type View} from '../model.js';
import {distinct,fields,ordered,present,ref,requireValue,selected,vector} from '../value.js';

export interface CaptionRange {
  scene:string;
  cue:string;
  span:Span;
}
export interface Label extends CaptionRange {
  id:string;
  kind:ClaimKind;
  subject:string;
  object:string;
  year:number;
  view:View;
}
function caption(raw:unknown,desk:Desk):CaptionRange{
  const d=fields(raw,['scene','cue','span']);
  const scene=ref(d.scene,'场景');
  const cue=ref(d.cue,'字幕');
  const target=desk.work.scenes.find(s=>s.id===scene)?.cues.find(c=>c.id===cue);
  requireValue(target,'caption','无法找到标注关联的字幕');
  return {scene,cue,span:precise(d.span,target.text)};
}
export function within(container:CaptionRange,value:CaptionRange){
  return container.scene===value.scene&&container.cue===value.cue&&container.span.start<=value.span.start&&
    container.span.end>=value.span.end;
}
export function intersects(left:CaptionRange,right:CaptionRange){
  return left.scene===right.scene&&left.cue===right.cue&&left.span.start<right.span.end&&right.span.start<left.span.end;
}
function label(raw:unknown,desk:Desk):Label{
  const d=fields(raw,['id','caption','kind','subject','object','year','view']);
  const entities=new Map(desk.work.entities.map(x=>[x.id,x]));
  const subject=present(entities,ref(d.subject,'标注主体'));
  const object=present(entities,ref(d.object,'标注对象'));
  const kind=selected(d.kind,claimKinds,'关系');
  const expected={appointment:'office',presence:'place',use:'object'} as const;
  requireValue(subject.kind==='person'&&object.kind===expected[kind],'label-role','标注的关系对象与类型不匹配');
  return {id:ref(d.id,'标注'),...caption(d.caption,desk),kind,subject:subject.id,object:object.id,
    year:year(d.year),view:selected(d.view,views,'事实性质')};
}

export function annotations(desk:Desk,raw:unknown){
  const d=fields(raw,['work','coverage','labels']);
  requireValue(d.work===desk.work.id,'label-work','标注不属于此作品');
  const coverage=distinct(vector(d.coverage,1,2500,row=>caption(row,desk)),
    v=>[v.scene,v.cue,v.span.start,v.span.end].join('/'))
    .sort((a,b)=>ordered(a.scene,b.scene)||ordered(a.cue,b.cue)||a.span.start-b.span.start);
  for (let i=1;i<coverage.length;i++){
    requireValue(!intersects(coverage[i-1],coverage[i]),'coverage-overlap','已审段落不可重叠');
  }
  const labels=distinct(vector(d.labels,0,4000,raw=>label(raw,desk)),v=>v.id);
  requireValue(labels.every(row=>coverage.some(range=>within(range,row))),'coverage-target','标注句超出已检查范围');
  const grouped=new Map<string,Label[]>();
  for (const row of labels){
    const key=[row.scene,row.cue,row.span.start,row.span.end,row.kind,row.subject,row.object,row.year,row.view].join('/');
    const prior=grouped.get(key)??[];
    requireValue(!prior.length,'duplicate-label','同一事实在相同范围不可重复标注');
    grouped.set(key,[row]);
  }
  return {work:desk.work.id,coverage,labels:labels.sort((a,b)=>ordered(a.id,b.id))};
}
