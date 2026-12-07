import {digest} from '../fingerprint.js';
import type {Desk} from '../model.js';
import {day,distinct,fields,integer,label,ordered,pattern,ref,requireValue,vector} from '../value.js';
import {publication} from './publish.js';

type Cut=ReturnType<typeof publication>;
type PublicChapter=Cut['chapters'][number];
type PublicCue=PublicChapter['cues'][number];
type CutEntry={id:string;day:string;title:string;work:string;desk:string;cut:string;
  sceneIds:string[];cues:Array<{scene:string;cue:string;hash:string;sourceCount:number}>};
const hash=(raw:unknown)=>pattern(raw,/^[0-9a-f]{64}$/,'内容摘要');

function visible(scene:PublicChapter,row:PublicCue){
  return {
    scene:scene.scene,cue:row.cue,hash:digest(row),
    sourceCount:new Set(row.claims.flatMap(v=>v.evidence.map(q=>q.document))).size
  };
}
function readCue(raw:unknown):CutEntry['cues'][number]{
  const d=fields(raw,['scene','cue','hash','sourceCount']);
  return {scene:ref(d.scene,'场景'),cue:ref(d.cue,'字幕'),hash:hash(d.hash),
    sourceCount:integer(d.sourceCount,0,200,'有效文献数量')};
}
function readEntry(raw:unknown):CutEntry{
  const d=fields(raw,['id','day','title','work','desk','cut','sceneIds','cues']);
  const sceneIds=distinct(vector(d.sceneIds,0,200,v=>ref(v,'场景')),v=>v);
  const cues=distinct(vector(d.cues,0,32000,readCue),v=>v.scene+'/'+v.cue);
  const set=new Set(sceneIds);
  requireValue(cues.every(row=>set.has(row.scene)),'register-scene','登记字幕未归入任何场景');
  return {id:ref(d.id,'版本'),day:day(d.day),title:label(d.title,'登记标题'),work:ref(d.work,'作品'),
    desk:hash(d.desk),cut:hash(d.cut),sceneIds,cues};
}

function readRegister(raw:unknown){
  const d=fields(raw,['schema','entries','digest']);
  requireValue(d.schema===1,'register-schema','不支持的登记格式');
  const entries=distinct(vector(d.entries,0,250,readEntry),v=>v.id);
  requireValue(digest({schema:1,entries})===d.digest,'register-integrity','登记内容与校验摘要不一致');
  return entries;
}
function shelf(entries:CutEntry[]){
  const body={schema:1,entries};
  return {...body,digest:digest(body)};
}
export function releaseRegister(desk:Desk,raw:unknown,changes:unknown){
  const entries=raw===null?[]:readRegister(raw);
  const d=fields(changes,['id','title','day'],['scene']);
  const id=ref(d.id,'交付版本');
  const title=label(d.title,'交付标题');
  const date=day(d.day);
  const cut=publication(desk,{release:id,mode:'companion',...(d.scene===undefined?{}:{scene:d.scene})});
  const cues=cut.chapters.flatMap(chapter=>chapter.cues.map(cue=>visible(chapter,cue)));
  requireValue(cues.length>0,'register-empty','历史说明没有可以登记的公开字幕');
  const record={id,day:date,title,work:desk.work.id,desk:desk.fingerprint,cut:cut.digest,
    sceneIds:cut.chapters.map(row=>row.scene),cues};
  const prior=entries.find(row=>row.id===id);
  requireValue(!prior||digest(record)===digest(prior),'register-conflict','同一版本编号对应了不同的发布内容',409);
  return prior?shelf(entries):shelf([...entries,record].sort((a,b)=>ordered(a.day,b.day)||ordered(a.id,b.id)));
}

function captions(entry:CutEntry){
  return new Map(entry.cues.map(row=>[row.scene+'/'+row.cue,row]));
}
function dateOrder(first:CutEntry,second:CutEntry){
  const order=ordered(first.day,second.day);
  return order||ordered(first.id,second.id);
}
export function releaseHistory(raw:unknown,request:unknown){
  const entries=readRegister(raw);
  const d=fields(request,['before','after']);
  const before=entries.find(row=>row.id===d.before);
  const after=entries.find(row=>row.id===d.after);
  requireValue(before&&after,'register-entry','找不到要求对比的版次',404);
  requireValue(before.work===after.work,'register-work','不同作品不能做发布对比');
  requireValue(dateOrder(before,after)<0,'register-order','旧版应先于新版');
  const left=captions(before);
  const right=captions(after);
  const removed=[...left.keys()].filter(key=>!right.has(key)).sort(ordered);
  const added=[...right.keys()].filter(key=>!left.has(key)).sort(ordered);
  const changed=[...left.keys()].filter(key=>{
    const next=right.get(key);
    return next&&left.get(key)!.hash!==next.hash;
  }).sort(ordered).map(key=>({key,before:left.get(key),after:right.get(key)}));
  return {work:before.work,before:before.id,after:after.id,oldCut:before.cut,nextCut:after.cut,
    removed,added,changed};
}
