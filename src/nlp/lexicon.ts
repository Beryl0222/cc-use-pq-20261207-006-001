import type {Alias,Cue,Entity,EntityKind,Span,YearRule} from '../model.js';
import {fold} from './discourse.js';
import {span} from '../project.js';

export interface NameHit {
  span:Span;
  names:Array<{id:string;alias:Alias}>;
}
export function lexicon(entities:Entity[]){
  const map=new Map<string,Array<{id:string;kind:EntityKind;alias:Alias}>>();
  for (const e of entities){
    for (const alias of [{word:e.name,from:null,through:null},...e.aliases]){
      const term=fold(alias.word);
      const list=map.get(term)??[];
      if (!list.some(x=>x.id===e.id&&x.alias.from===alias.from&&x.alias.through===alias.through)){
        list.push({id:e.id,kind:e.kind,alias});
      }
      map.set(term,list);
    }
  }
  const terms=[...map.keys()].sort((a,b)=>b.length-a.length);
  return {map,terms};
}
export function names(index:ReturnType<typeof lexicon>,cue:Cue,local:number,text:string,kind:EntityKind){
  const result:NameHit[]=[];
  for (let start=0;start<text.length;){
    const term=index.terms.find(word=>text.startsWith(word,start));
    if (!term){
      start++;
      continue;
    }
    const hits=index.map.get(term)!.filter(hit=>hit.kind===kind);
    if (hits.length){
      result.push({span:span(cue.text,local+start,local+start+term.length),names:hits});
    }
    start+=term.length;
  }
  return result;
}
export function eligible(hit:NameHit,on:number){
  return [...new Set(hit.names.filter(({alias})=>(alias.from===null||alias.from<=on)&&
    (alias.through===null||on<=alias.through)).map(n=>n.id))];
}

function numeral(value:string){
  if (value==='元') return 1;
  if (/^[0-9]{1,4}$/.test(value)) return Number(value);
  const digits='〇一二三四五六七八九';
  if (/^[〇一二三四五六七八九]{1,4}$/.test(value)){
    return Number([...value].map(x=>digits.indexOf(x)).join(''));
  }
  const match=/^([一二三四五六七八九])?十([一二三四五六七八九])?$/.exec(value);
  return match?10*(match[1]?digits.indexOf(match[1]):1)+(match[2]?digits.indexOf(match[2]):0):null;
}

export interface YearHit {
  value:number|null;
  span:Span;
}
export function dates(cue:Cue,text:string,offset:number,eras:YearRule[]):YearHit[]{
  const result:YearHit[]=[];
  for (const m of text.matchAll(/(?:公元\s*)?([0-9]{3,4})年/g)){
    const value=Number(m[1]);
    result.push({value:value||null,span:span(cue.text,offset+m.index!,offset+m.index!+m[0].length)});
  }
  for (const rule of eras){
    const re=new RegExp(rule.name+'([0-9〇一二三四五六七八九十元]{1,4})年','g');
    for (const m of text.matchAll(re)){
      const n=numeral(m[1]);
      const derived=n?rule.first+n-1:null;
      const value=derived&&derived<=rule.last?derived:null;
      result.push({value,span:span(cue.text,offset+m.index!,offset+m.index!+m[0].length)});
    }
  }
  return result.sort((a,b)=>a.span.start-b.span.start||a.span.end-b.span.end);
}
