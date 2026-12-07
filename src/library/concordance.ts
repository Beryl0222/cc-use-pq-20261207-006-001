import {digest} from '../fingerprint.js';
import type {Desk,Check,Source,Attestation} from '../model.js';
import {distinct,fields,integer,ordered,ref,requireValue,selected,vector} from '../value.js';
import {assignments} from '../review/desk.js';
import {year} from '../project.js';

type Assignment=ReturnType<typeof assignments>[number];
const views=['approved','contested','all'] as const;

function search(desk:Desk,raw:unknown){
  const d=fields(raw,['documents'],['from','through','view','cursor','limit']);
  const bank=new Map(desk.work.sources.map(row=>[row.id,row]));
  const documents=distinct(vector(d.documents,1,50,r=>ref(r,'文献编号')),r=>r).sort(ordered);
  requireValue(documents.every(v=>bank.has(v)),'concordance-doc','查询引用了未入库文献');
  const from=year(d.from??1);
  const through=year(d.through??9999);
  requireValue(through>=from,'concordance-years','纪年起止有误');
  const view=selected(d.view??'all',views,'审阅范围');
  const limit=integer(d.limit??25,1,100,'页长');
  return {bank,query:{documents,from,through,view},cursor:d.cursor,limit};
}
function rangeRecord(a:Attestation,src:Source){
  return {attestation:a.id,span:a.span,edition:src.edition,kind:src.kind,
    chapter:src.credit,year:a.year,polarity:a.polarity};
}
function evidence(row:Check,chosen:Set<string>){
  return [...row.support,...row.contrary,...row.background].filter(r=>chosen.has(r.document));
}
function shown(row:Assignment,view:typeof views[number]){
  if (view==='all') return true;
  if (view==='approved') return row.stage==='cleared';
  return row.check.state==='contested';
}
function dependent(row:Assignment){
  const a=row.check.assertion;
  return {id:a.id,scene:a.scene,cue:a.cue,context:a.span,predicate:a.kind,stance:a.view,
    year:a.year,stage:row.stage};
}
function gather(desk:Desk,input:ReturnType<typeof search>){
  const {bank,query}=input;
  const chosen=new Set(query.documents);
  const refs=new Map<string,{document:string;record:ReturnType<typeof rangeRecord>;
    captions:ReturnType<typeof dependent>[]}>();
  if (query.view==='all'){
    for (const item of desk.work.attestations){
      if (chosen.has(item.document)&&item.year>=query.from&&item.year<=query.through){
        const source=bank.get(item.document)!;
        refs.set(item.id,{document:source.id,record:rangeRecord(item,source),captions:[]});
      }
    }
  }
  for (const row of assignments(desk)){
    if (!shown(row,query.view)) continue;
    for (const item of evidence(row.check,chosen)){
      if (item.year<query.from||item.year>query.through) continue;
      const src=bank.get(item.document)!;
      const link=refs.get(item.id)??{document:item.document,record:rangeRecord(item,src),captions:[]};
      link.captions.push(dependent(row));
      refs.set(item.id,link);
    }
  }
  return [...refs.values()].sort((a,b)=>ordered(a.document,b.document)||a.record.span.start-b.record.span.start||
    ordered(a.record.attestation,b.record.attestation));
}
function begin(raw:unknown,signature:string,rows:ReturnType<typeof gather>){
  if (raw===undefined) return 0;
  const value=fields(raw,['signature','after']);
  requireValue(value.signature===signature,'concordance-edition','游标所属台账或查询已变化');
  const end=rows.findIndex(row=>row.record.attestation===value.after);
  requireValue(end>=0,'concordance-position','找不到上次文献引证');
  return end+1;
}
export function concordance(desk:Desk,raw:unknown){
  const request=search(desk,raw);
  const signature=digest({snapshot:desk.fingerprint,reviews:desk.reviews,query:request.query});
  const rows=gather(desk,request);
  const start=begin(request.cursor,signature,rows);
  const page=rows.slice(start,start+request.limit);
  return {query:request.query,signature,total:rows.length,page,
    cursor:start+page.length<rows.length?{signature,after:page.at(-1)!.record.attestation}:null};
}
