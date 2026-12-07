import type {Desk,Source,Span} from '../model.js';
import {digest} from '../fingerprint.js';
import {span} from '../project.js';
import {fields,integer,ordered,ref,requireValue,selected,text,vector,distinct} from '../value.js';
import {fold} from '../nlp/discourse.js';

function copy(body:string){
  const original:number[]=[];
  const normalized:string[]=[];
  let space=false;
  for (let i=0;i<body.length;i++){
    const char=fold(body[i]).toLowerCase();
    if (/\s/.test(char)){
      if (space) continue;
      space=true;
      normalized.push(' ');
      original.push(i);
    } else {
      space=false;
      for (let k=0;k<char.length;k++){
        normalized.push(char[k]);
        original.push(i);
      }
    }
  }
  original.push(body.length);
  return {text:normalized.join(''),original};
}
function hits(raw:Source,query:string,variant:'exact'|'spacing',limit:number){
  const prepared=variant==='exact'?null:copy(raw.text);
  const searchable=prepared?.text??raw.text;
  const needle=prepared?copy(query).text:query;
  const result:Span[]=[];
  for (let start=0;start<searchable.length;){
    const at=searchable.indexOf(needle,start);
    if (at<0) break;
    const from=prepared?.original[at]??at;
    const to=prepared?prepared.original[at+needle.length-1]+1:at+needle.length;
    result.push(span(raw.text,from,to));
    if (result.length===limit) break;
    start=at+1;
  }
  return result;
}

export function librarySearch(desk:Desk,raw:unknown){
  const query=fields(raw,['terms'],['mode','documents','limit']);
  const terms=distinct(vector(query.terms,1,8,v=>text(v,'检索词',90).trim()),v=>v);
  const mode=selected(query.mode??'exact',['exact','spacing'],'匹配规则');
  const docs=distinct(vector(query.documents??[],0,100,v=>ref(v,'文献编号')),v=>v);
  const limit=integer(query.limit??20,1,80,'单文献返回条数');
  requireValue(docs.every(id=>desk.work.sources.some(src=>src.id===id)),'library-source','搜索条件含未登记文献');
  const list=desk.work.sources.filter(s=>!docs.length||docs.includes(s.id));
  return {
    terms,mode,
    matches:list.map(source=>({
      document:source.id,edition:source.edition,credit:source.credit,kind:source.kind,
      hits:terms.flatMap(term=>hits(source,term,mode,limit).map(span=>({term,span})))
        .sort((a,b)=>a.span.start-b.span.start||ordered(a.term,b.term)).slice(0,limit)
    })).filter(x=>x.hits.length)
  };
}

export function docket(desk:Desk,raw:unknown){
  const data=fields(raw,['document'],['radius']);
  const id=ref(data.document,'文献');
  const document=desk.work.sources.find(doc=>doc.id===id);
  requireValue(document,'library-source','找不到原文',404);
  const radius=integer(data.radius??30,0,250,'上下文长度');
  const depending=new Map<string,Array<{claim:string;scene:string;stage:string}>>();
  for (const check of desk.checks){
    for (const c of [...check.support,...check.contrary,...check.background]){
      if (c.document!==id) continue;
      const group=depending.get(c.id)??[];
      group.push({claim:check.assertion.id,scene:check.assertion.scene,stage:check.state});
      depending.set(c.id,group);
    }
  }
  const items=desk.work.attestations.filter(row=>row.document===id).map(row=>{
    const {start,end}=row.span;
    return {
      ...row,
      context:span(document.text,Math.max(0,start-radius),Math.min(document.text.length,end+radius)),
      depends:depending.get(row.id)??[]
    };
  }).sort((a,b)=>a.span.start-b.span.start||ordered(a.id,b.id));
  return {document,sha256:digest(document),items};
}
