import {digest} from '../fingerprint.js';
import {claimKinds,type Desk,type Attestation,type Source} from '../model.js';
import {year} from '../project.js';
import {fields,integer,ordered,ref,requireValue,selected,distinct,vector} from '../value.js';
import {assignments} from '../review/desk.js';
import {relationship} from '../review/match.js';

type Assignment=ReturnType<typeof assignments>[number];
type Events={year:number;claims:Assignment[];references:Attestation[]};

function readQuery(desk:Desk,raw:unknown){
  const d=fields(raw,['person','from','through'],['kinds','pageSize','cursor']);
  const person=ref(d.person,'人物');
  requireValue(desk.work.entities.some(e=>e.id===person&&e.kind==='person'),
    'timeline-person','找不到该人物',404);
  const from=year(d.from);
  const through=year(d.through);
  requireValue(from<=through,'timeline-range','纪年起止次序有误');
  const kinds=distinct(vector(d.kinds??claimKinds,1,claimKinds.length,v=>selected(v,claimKinds,'关系')),v=>v).sort(ordered);
  const pageSize=integer(d.pageSize??20,1,100,'每页年份');
  return {person,from,through,kinds,pageSize,cursor:d.cursor};
}

function rowsFor(desk:Desk,q:ReturnType<typeof readQuery>){
  const map=new Map<number,Events>();
  function entry(on:number){
    const row=map.get(on)??{year:on,claims:[],references:[]};
    map.set(on,row);
    return row;
  }
  for (const ref of desk.work.attestations){
    if (ref.year>=q.from&&ref.year<=q.through&&ref.subject===q.person&&q.kinds.includes(ref.kind)){
      entry(ref.year).references.push(ref);
    }
  }
  for (const item of assignments(desk)){
    const claim=item.check.assertion;
    if (claim.year>=q.from&&claim.year<=q.through&&claim.subject===q.person&&q.kinds.includes(claim.kind)){
      entry(claim.year).claims.push(item);
    }
  }
  return [...map.values()].sort((a,b)=>a.year-b.year);
}

function attested(ref:Attestation,source:Source){
  return {id:ref.id,document:ref.document,edition:source.edition,kind:source.kind,
    credit:source.credit,span:ref.span};
}

function facts(events:Events,bank:Map<string,Source>){
  type Citation=ReturnType<typeof attested>;
  type Line={kind:Attestation['kind'];object:string;positive:Citation[];negative:Citation[];
    commentary:Citation[];captions:Array<{scene:string;cue:string;stage:string;span:Assignment['check']['assertion']['span']}>};
  const groups=new Map<string,Line>();
  function group(item:Pick<Attestation,'kind'|'object'|'subject'>){
    const key=relationship(item);
    const line=groups.get(key)??{kind:item.kind,object:item.object,positive:[],negative:[],commentary:[],captions:[]};
    groups.set(key,line);
    return line;
  }
  for (const reference of events.references){
    const row=group(reference);
    const source=bank.get(reference.document)!;
    const item=attested(reference,source);
    if (source.kind==='commentary') row.commentary.push(item);
    else if (reference.polarity==='supports') row.positive.push(item);
    else row.negative.push(item);
  }
  for (const result of events.claims){
    const a=result.check.assertion;
    group(a).captions.push({scene:a.scene,cue:a.cue,stage:result.stage,span:a.span});
  }
  return [...groups].sort(([a],[b])=>ordered(a,b)).map(([,row])=>{
    const status=row.negative.length?(row.positive.length?'disputed':'contrary'):
      row.positive.length?'attested':row.commentary.length?'commentary-only':'no-reference';
    return {...row,status};
  });
}

function startOf(raw:unknown,signature:string,result:Events[]){
  if (raw===undefined) return 0;
  const cursor=fields(raw,['signature','after']);
  requireValue(cursor.signature===signature,'timeline-stale','页面游标与台账或查询范围不一致');
  const lastYear=year(cursor.after);
  const i=result.findIndex(row=>row.year===lastYear);
  requireValue(i>=0,'timeline-page','找不到上一页的最后一年');
  return i+1;
}

export function timeline(desk:Desk,raw:unknown){
  const {cursor,pageSize,...query}=readQuery(desk,raw);
  const signature=digest({snapshot:desk.fingerprint,reviews:desk.reviews,query});
  const result=rowsFor(desk,{...query,pageSize,cursor});
  const start=startOf(cursor,signature,result);
  const page=result.slice(start,start+pageSize);
  const bank=new Map(desk.work.sources.map(source=>[source.id,source]));
  return {query,signature,total:result.length,
    years:page.map(row=>({year:row.year,relations:facts(row,bank)})),
    next:start+page.length<result.length?{signature,after:page.at(-1)!.year}:null};
}
