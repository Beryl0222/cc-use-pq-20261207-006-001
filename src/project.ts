import {claimKinds,entityKinds,forms,sources,styles,type Alias,type Attestation,type Cue,type Entity,
  type Scene,type Source,type Span,type Work,type YearRule} from './model.js';
import {distinct,fields,integer,label,ordered,pattern,present,ref,requireValue,selected,text,vector} from './value.js';

export function year(raw:unknown){
  return integer(raw,1,9999,'纪年');
}
function nullableYear(raw:unknown){
  return raw===null?null:year(raw);
}
function alias(raw:unknown):Alias{
  const d=fields(raw,['word','from','through']);
  const from=nullableYear(d.from);
  const through=nullableYear(d.through);
  requireValue(from===null||through===null||from<=through,'alias-period','别名起止次序有误');
  return {word:label(d.word,'别名',32),from,through};
}
function entity(raw:unknown):Entity{
  const d=fields(raw,['id','kind','name','aliases']);
  return {
    id:ref(d.id,'实体'),
    kind:selected(d.kind,entityKinds,'实体类型'),
    name:label(d.name,'指代名称',32),
    aliases:distinct(vector(d.aliases,0,20,alias),a=>[a.word,a.from,a.through].join('/'))
  };
}
function era(raw:unknown):YearRule{
  const d=fields(raw,['name','first','last']);
  const first=year(d.first);
  const last=year(d.last);
  requireValue(first<=last&&last-first<=150,'era-range','纪年区间不合理');
  return {name:pattern(d.name,/^[\u3400-\u9fff]{2,12}$/,'年号'),first,last};
}
function source(raw:unknown):Source{
  const d=fields(raw,['id','edition','credit','kind','text'],['labels']);
  const labels=d.labels===undefined?undefined:distinct(vector(d.labels,1,12,v=>label(v,'文献称呼',24)),v=>v);
  return {id:ref(d.id,'文献编号'),edition:ref(d.edition,'版本'),
    credit:label(d.credit,'出处',200),kind:selected(d.kind,sources,'文献来源性质'),text:text(d.text,'文献正文'),
    ...(labels?{labels}:{})};
}
export function span(text:string,start:number,end:number):Span{
  requireValue(0<=start&&start<end&&end<=text.length,'span','引文坐标超出原文');
  return {start,end,quote:text.slice(start,end)};
}
export function precise(raw:unknown,body:string):Span{
  const d=fields(raw,['start','end','quote']);
  const range=span(body,integer(d.start,0,body.length,'起点'),integer(d.end,0,body.length,'终点'));
  requireValue(range.quote===d.quote,'quote','引文必须与原文位置逐字相符');
  return range;
}

function cue(raw:unknown):Cue{
  const d=fields(raw,['id','at','ends','form','speaker','text']);
  const at=integer(d.at,0,86_400_000,'字幕开始时刻');
  const form=selected(d.form,forms,'台词载体');
  const speaker=d.speaker===null?null:ref(d.speaker,'说话人');
  requireValue((form==='dialogue')===(speaker!==null),'cue-speaker','对白应标注角色，其他字幕不使用角色字段');
  return {id:ref(d.id,'字幕'),at,ends:integer(d.ends,at+1,86_400_000,'字幕结束时刻'),
    form,speaker,text:text(d.text,'字幕正文',4000)};
}

function scene(raw:unknown):Scene{
  const d=fields(raw,['id','title','style','anchorYear','cues']);
  const cues=distinct(vector(d.cues,1,160,cue),x=>x.id).sort((a,b)=>a.at-b.at||ordered(a.id,b.id));
  for (let i=1;i<cues.length;i++){
    requireValue(cues[i-1].ends<=cues[i].at,'cue-overlap','同一画面字幕时间重叠');
  }
  return {id:ref(d.id,'场景'),title:label(d.title,'场景标题'),style:selected(d.style,styles,'播出用途'),
    anchorYear:nullableYear(d.anchorYear),cues};
}

const signatures={appointment:['person','office'],presence:['person','place'],use:['person','object']} as const;
export function attestation(raw:unknown,documents:Map<string,Source>,entities:Map<string,Entity>):Attestation{
  const d=fields(raw,['id','kind','subject','object','year','polarity','document','span'],['layer']);
  const kind=selected(d.kind,claimKinds,'断言类别');
  const subject=present(entities,ref(d.subject,'主体'));
  const object=present(entities,ref(d.object,'对象'));
  requireValue(subject.kind===signatures[kind][0]&&object.kind===signatures[kind][1],
    'relation','原文证据与事实对象类型不匹配');
  const document=present(documents,ref(d.document,'文献'));
  const layer=d.layer===undefined?undefined:selected(d.layer,['direct','hearsay','narrative'] as const,'引证层级');
  return {id:ref(d.id,'证据编号'),kind,subject:subject.id,object:object.id,year:year(d.year),
    polarity:selected(d.polarity,['supports','contradicts'],'来源立场'),
    document:document.id,span:precise(d.span,document.text),...(layer?{layer}:{})};
}

export function work(raw:unknown):Work{
  const d=fields(raw,['id','entities','years','sources','attestations','scenes']);
  const domains=distinct(vector(d.entities,1,600,entity),x=>x.id);
  const documents=distinct(vector(d.sources,1,200,source),x=>x.id);
  const eras=distinct(vector(d.years,0,100,era),x=>x.name);
  const scenes=distinct(vector(d.scenes,1,200,scene),x=>x.id);
  const lookup=new Map(domains.map(e=>[e.id,e]));
  for (const s of scenes){
    for (const c of s.cues){
      if (c.speaker) requireValue(present(lookup,c.speaker).kind==='person','cue-speaker','说话人必须是人物');
      requireValue(c.form!=='note'||s.style==='explanation','cue-style','科普注解应放入独立科普场景');
    }
  }
  const sourceMap=new Map(documents.map(s=>[s.id,s]));
  const cited=distinct(vector(d.attestations,0,3500,v=>attestation(v,sourceMap,lookup)),a=>a.id);
  const byId=<T extends {id:string}>(a:T,b:T)=>ordered(a.id,b.id);
  return {id:ref(d.id,'作品'),entities:domains.sort(byId),years:eras.sort((a,b)=>ordered(a.name,b.name)),
    sources:documents.sort(byId),attestations:cited.sort(byId),scenes};
}
