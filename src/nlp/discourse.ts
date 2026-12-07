import type {Alert,ClaimKind,Cue,Scene,Span,View} from '../model.js';
import {span} from '../project.js';

const pairs=new Map([['“','”'],['‘','’'],['「','」'],['『','』'],['（','）'],['(',')'],['《','》']]);
const closing=new Set(pairs.values());
const stop=new Set(['。','；',';','！','!','？','?']);
const verbs:ReadonlyArray<readonly [ClaimKind,RegExp]>=[
  ['appointment',/出任|担任|任命为|受命任|升任/g],
  ['presence',/到访|抵达|迁入|驻在/g],
  ['use',/使用|携带|佩用|手持/g]
];
export function predicateHits(cue:Cue,offset:number,visible:string){
  return verbs.flatMap(([kind,query])=>[...visible.matchAll(query)].map(m=>({
    kind,at:m.index!,end:m.index!+m[0].length,
    span:span(cue.text,offset+m.index!,offset+m.index!+m[0].length)
  }))).sort((a,b)=>a.at-b.at);
}
export interface Clause {
  span:Span;
  separator:string;
  nested:Span[];
  malformed:boolean;
}
export function fold(raw:string){
  return raw.replace(/[！-～]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248)).replaceAll('　',' ');
}
export function segment(body:string){
  const result:Clause[]=[];
  let start=0;
  let broken=false;
  let interiors:Span[]=[];
  const stack:Array<{mark:string;start:number}>=[];
  function emit(at:number,separator:string){
    let left=start;
    let ending=at;
    while (left<ending&&/\s/.test(body[left])) left++;
    while (ending>left&&/\s/.test(body[ending-1])) ending--;
    if (ending>left) result.push({span:span(body,left,ending),separator,nested:interiors,malformed:broken||stack.length>0});
    start=at+separator.length;
    interiors=[];
    broken=false;
  }
  for (let i=0;i<body.length;i++){
    const mark=body[i];
    const prior=stack.at(-1);
    if (prior&&pairs.get(prior.mark)===mark){
      stack.pop();
      if (!stack.length) interiors.push(span(body,prior.start,i+1));
    } else if (pairs.has(mark)){
      stack.push({mark,start:i});
    } else if (closing.has(mark)){
      broken=true;
    } else if (!stack.length&&stop.has(mark)){
      emit(i,mark);
    }
  }
  emit(body.length,'');
  return result;
}
export function mask(body:string,part:Clause){
  const letters=fold(part.span.quote).split('');
  for (const area of part.nested) letters.fill(' ',area.start-part.span.start,area.end-part.span.start);
  return letters.join('');
}
export function predicates(cue:Cue,clause:Clause,visible:string){
  return predicateHits(cue,clause.span.start,visible);
}

export function viewpoint(scene:Scene,cue:Cue,visible:string,before:string,separator:string):View{
  if (/虚构|剧情设定|戏说/.test(visible)||scene.style==='drama') return 'fiction';
  if (/[？?]/.test(separator)||/(?:是否|难道|当真)/.test(visible)) return 'question';
  if (/如果|假设|倘若|可能|传闻/.test(visible)) return 'hypothesis';
  if (/(?:未|不曾|从未|没有)\s*$/.test(before)) return 'negated';
  return cue.form==='dialogue'?'hypothesis':'asserted';
}

export function warn(scene:Scene,cue:Cue,part:Span,kind:Alert['kind'],detail:string):Alert{
  return {id:[scene.id,cue.id,part.start,kind].join('-'),kind,scene:scene.id,cue:cue.id,span:part,detail};
}
