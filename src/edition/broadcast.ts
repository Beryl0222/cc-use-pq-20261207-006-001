import type {Desk} from '../model.js';
import {digest} from '../fingerprint.js';
import {distinct,fields,integer,label,ref,requireValue,vector} from '../value.js';
import {publication} from './publish.js';

type Place={slot:string;scene:string;from:number;through:number;start:number};
type Cut=ReturnType<typeof publication>;
type Cue=Cut['chapters'][number]['cues'][number];

function readSlot(raw:unknown):Place{
  const row=fields(raw,['id','scene','from','through','start']);
  const from=integer(row.from,0,86399999,'原场景起点');
  return {
    slot:ref(row.id,'片段编号'),
    scene:ref(row.scene,'场景编号'),
    from,
    through:integer(row.through,from+1,86400000,'原场景结束点'),
    start:integer(row.start,0,86399999,'播出版起点')
  };
}

function cueIn(slot:Place,cue:Cue){
  return slot.from<=cue.at&&cue.ends<=slot.through;
}
function shift(slot:Place,cue:Cue){
  return {
    slot:slot.slot,
    scene:slot.scene,
    cue:cue.cue,
    at:cue.at-slot.from+slot.start,
    ends:cue.ends-slot.from+slot.start,
    label:cue.label,
    text:cue.text,
    sourceAt:cue.at,
    claimIds:cue.claims.map(claim=>claim.id)
  };
}

function transformSlot(desk:Desk,slot:Place,source:Cut){
  const scene=desk.work.scenes.find(v=>v.id===slot.scene);
  requireValue(scene?.style==='drama','cast-style','播出时间表只能使用戏剧情景');
  const section=source.chapters.find(v=>v.scene===slot.scene)!;
  requireValue(slot.through<=scene.cues.at(-1)!.ends,'cast-range','取材超过场景末尾');
  for (const cue of scene.cues){
    const {from,through}=slot;
    requireValue(!(cue.at<from&&from<cue.ends)&&!(cue.at<through&&through<cue.ends),
      'cast-cut','播出片段边界切开了完整字幕');
  }
  const rows=section.cues.filter(cue=>cueIn(slot,cue)).map(cue=>shift(slot,cue));
  return {slot:slot.slot,scene:slot.scene,position:[slot.start,slot.start+slot.through-slot.from],rows};
}

export function broadcast(desk:Desk,raw:unknown){
  const input=fields(raw,['id','title','slots']);
  const id=ref(input.id,'播出版');
  const title=label(input.title,'播出版名称');
  const slots=distinct(vector(input.slots,1,150,readSlot),v=>v.slot).sort((a,b)=>a.start-b.start);
  let cursor=0;
  for (const item of slots){
    const length=item.through-item.from;
    requireValue(item.start>=cursor,'cast-slot','两个播出片段占用同一时间');
    cursor=item.start+length;
    requireValue(cursor<=86400000,'cast-limit','时间表不得超过一整天');
  }
  const source=publication(desk,{release:id,mode:'drama'});
  const sections=slots.map(slot=>transformSlot(desk,slot,source));
  const result={work:desk.work.id,id,title,duration:cursor,source:source.digest,sections};
  return {...result,fingerprint:digest(result)};
}

function key(row:ReturnType<typeof shift>){
  return row.slot+'/'+row.scene+'/'+row.cue;
}
export function castDiff(before:Desk,after:Desk,oldPlan:unknown,newPlan:unknown){
  requireValue(before.work.id===after.work.id,'cast-work','播出版对照需来自同一作品');
  const oldCut=broadcast(before,oldPlan);
  const newCut=broadcast(after,newPlan);
  const oldRows=new Map(oldCut.sections.flatMap(v=>v.rows).map(row=>[key(row),row]));
  const newRows=new Map(newCut.sections.flatMap(v=>v.rows).map(row=>[key(row),row]));
  const changed=[];
  for (const [address,row] of oldRows){
    const next=newRows.get(address);
    if (!next){
      changed.push({address,action:'removed',text:row.text,old:[row.at,row.ends]});
      continue;
    }
    const movement=row.at!==next.at||row.ends!==next.ends;
    const rewrite=row.text!==next.text;
    if (movement||rewrite){
      changed.push({address,action:'changed',movement,rewrite,old:[row.at,row.ends],
        current:[next.at,next.ends],before:row.text,after:next.text});
    }
  }
  for (const [address,row] of newRows){
    if (!oldRows.has(address)) changed.push({address,action:'added',text:row.text,current:[row.at,row.ends]});
  }
  return {work:before.work.id,before:oldCut.fingerprint,after:newCut.fingerprint,changed,
    duration:{before:oldCut.duration,after:newCut.duration}};
}
