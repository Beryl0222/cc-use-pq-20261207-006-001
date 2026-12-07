import {digest} from '../fingerprint.js';
import {ordered,fields,integer,ref,requireValue,selected} from '../value.js';
import type {Attestation,Check,Desk,Source} from '../model.js';
import {claimKinds} from '../model.js';

function inspected(desk:Desk){
  const id=new Map(desk.work.attestations.map(a=>[a.id,a]));
  const source=new Map(desk.work.sources.map(s=>[s.id,s]));
  const refs=new Map<string,Check[]>();
  for (const row of desk.checks){
    for (const item of [...row.support,...row.contrary,...row.background]){
      const collection=refs.get(item.id)??[];
      collection.push(row);
      refs.set(item.id,collection);
    }
  }
  return {id,source,refs};
}
function version(source:Source|undefined){
  return source?{id:source.id,edition:source.edition,digest:digest(source.text)}:null;
}
function account(attestation:Attestation|undefined){
  return attestation?{id:attestation.id,kind:attestation.kind,subject:attestation.subject,object:attestation.object,
    year:attestation.year,side:attestation.polarity,document:attestation.document,span:attestation.span}:null;
}

export function sourceDelta(before:Desk,after:Desk,raw:unknown){
  const query=fields(raw,[],['document','view']);
  const base=inspected(before);
  const next=inspected(after);
  const document=query.document===undefined?null:ref(query.document,'文献编号');
  if (document) requireValue(base.source.has(document)||next.source.has(document),'library-source','两版均无法找到指定文献');
  const activity=selected(query.view??'all',['all','cited'],'输出范围');
  const docs=[...new Set([...base.source.keys(),...next.source.keys()])].filter(v=>!document||v===document).sort(ordered);
  const originals=docs.map(id=>{
    const before=version(base.source.get(id));
    const after=version(next.source.get(id));
    const status=!before?'added':!after?'removed':digest(before)===digest(after)?'same':'changed';
    return {id,before,after,status};
  }).filter(row=>row.status!=='same');
  const keys=[...new Set([...base.id.keys(),...next.id.keys()])].sort(ordered);
  const notes=keys.flatMap(id=>{
    const previous=base.id.get(id);
    const current=next.id.get(id);
    if (document&&previous?.document!==document&&current?.document!==document) return [];
    const dependencyBefore=base.refs.get(id)??[];
    const dependencyAfter=next.refs.get(id)??[];
    if (activity==='cited'&&!dependencyBefore.length&&!dependencyAfter.length) return [];
    const before=account(previous);
    const after=account(current);
    const sourceChanged=originals.some(doc=>doc.id===previous?.document||doc.id===current?.document);
    const status=!before?'added':!after?'removed':digest(before)!==digest(after)?'relabelled':sourceChanged?'source-changed':'same';
    if (status==='same') return [];
    const depends=(list:Check[])=>list.map(r=>({claim:r.assertion.id,scene:r.assertion.scene,state:r.state}));
    return [{id,status,before,after,dependsBefore:depends(dependencyBefore),dependsAfter:depends(dependencyAfter)}];
  });
  return {before:before.fingerprint,after:after.fingerprint,originals,notes};
}

export function indexEntities(desk:Desk,raw:unknown){
  const query=fields(raw,['id'],['relation','page','limit']);
  const id=ref(query.id,'人物或对象');
  const entity=desk.work.entities.find(e=>e.id===id);
  requireValue(entity,'entity','找不到该实体',404);
  const kind=query.relation===undefined?null:selected(query.relation,claimKinds,'关系');
  const page=integer(query.page??1,1,10000,'页号');
  const limit=integer(query.limit??25,1,80,'每页记录量');
  const included=desk.checks.filter(row=>{
    const a=row.assertion;
    return (a.subject===id||a.object===id)&&(!kind||a.kind===kind);
  }).sort((a,b)=>a.assertion.year-b.assertion.year||ordered(a.assertion.id,b.assertion.id));
  const entries=included.slice((page-1)*limit,page*limit).map(row=>{
    const a=row.assertion;
    return {scene:a.scene,cue:a.cue,id:a.id,year:a.year,kind:a.kind,subject:a.subject,object:a.object,state:row.state,
      sources:row.support.map(p=>p.document),disagreement:row.contrary.map(p=>p.document),span:a.span};
  });
  return {entity,entries,total:included.length,page,limit};
}
