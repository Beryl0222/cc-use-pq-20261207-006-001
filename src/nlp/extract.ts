import type {Alert,Candidate,ClaimKind,Cue,Piece,Scene,Span,Work} from '../model.js';
import {digest} from '../fingerprint.js';
import {span} from '../project.js';
import {fold,mask,predicateHits,predicates,segment,viewpoint,warn,type Clause} from './discourse.js';
import {dates,eligible,lexicon,names,type NameHit} from './lexicon.js';
import {isDirectConfirmationFrame} from './layers.js';

const objects={appointment:'office',presence:'place',use:'object'} as const;
interface Context {
  year:number|null;
  yearEvidence:Piece|null;
  subject:string|null;
  subjectEvidence:Piece|null;
}
function piece(scene:Scene,cue:Cue,span:Span):Piece{
  return {id:[scene.id,cue.id,span.start,span.end].join('/'),scene:scene.id,cue:cue.id,span};
}
function choice(values:NameHit[],on:number){
  const options=values.flatMap(hit=>eligible(hit,on).map(id=>({id,span:hit.span})));
  return new Set(options.map(x=>x.id)).size===1?options.at(-1)!:null;
}

function classifyClause(scene:Scene,cue:Cue,clause:Clause,ctx:Context,index:ReturnType<typeof lexicon>,work:Work){
  const output:Candidate[]=[];
  const alerts:Alert[]=[];
  const add=(kind:Alert['kind'],detail:string)=>alerts.push(warn(scene,cue,clause.span,kind,detail));
  if (clause.malformed){
    add('unclosed-delimiter','引号或括号边界有误');
    ctx.subject=null;
    ctx.subjectEvidence=null;
    return {output,alerts};
  }
  const visible=mask(cue.text,clause);
  const seen=dates(cue,visible,clause.span.start,work.years);
  if (seen.length){
    const values=new Set(seen.map(r=>r.value));
    ctx.year=values.size===1?seen[0].value:null;
    ctx.yearEvidence=ctx.year===null?null:piece(scene,cue,seen[0].span);
  }
  const hits=predicates(cue,clause,visible);
  if (scene.style==='explanation'){
    for (const area of clause.nested){
      if (!predicates(cue,{...clause,span:area},fold(area.quote)).length) continue;
      const prefix=cue.text.slice(clause.span.start,area.start);
      if (isDirectConfirmationFrame(prefix)){
        output.push(...classifyDirectQuote(scene,cue,area,ctx,index,work));
      } else {
        add('unparsed-relation','内层引文出现历史关系，不能替代对引文中陈述的核对');
      }
    }
  }
  if (!hits.length) return {output,alerts};
  if (hits.length>1){
    add('mixed-predicate','同句包含多条关系，需要确认各动作的范围');
    return {output,alerts};
  }
  const action=hits[0];
  const before=visible.slice(0,action.at);
  const after=visible.slice(action.end);
  const view=viewpoint(scene,cue,visible,before,clause.separator);
  if (ctx.year===null){
    add('unknown-year','这句没有可以采用的具体年份');
    return {output,alerts};
  }
  const possible=names(index,cue,clause.span.start,before,'person');
  const person=choice(possible,ctx.year);
  if (person){
    ctx.subject=person.id;
    ctx.subjectEvidence=piece(scene,cue,person.span);
  } else if (possible.length||!/^(?:接着|后来|随后|同年|此后|其后)/.test(before)){
    ctx.subject=null;
    ctx.subjectEvidence=null;
  }
  if (!ctx.subject||!ctx.subjectEvidence){
    add('ambiguous-subject','关系发出者缺失或有多个可行人物');
    return {output,alerts};
  }
  const place=choice(names(index,cue,clause.span.start+action.end,after,objects[action.kind]),ctx.year);
  if (!place){
    add('ambiguous-object','关系对应的官职、物品或地点无法唯一判定');
    return {output,alerts};
  }
  const ref=piece(scene,cue,clause.span);
  const body={
    ...ref,kind:action.kind as ClaimKind,subject:ctx.subject,object:place.id,year:ctx.year,view,
    yearEvidence:ctx.yearEvidence,subjectEvidence:ctx.subjectEvidence,objectEvidence:piece(scene,cue,place.span),
    predicate:action.span,audience:scene.style,speaker:cue.speaker
  };
  output.push({...body,id:digest(body).slice(0,30)});
  return {output,alerts};
}

/**
 * 内层引文若属于「当事人在原信等一手载体中直接确认」帧，
 * 则把引文内部的关系提升为可核对候选；两层转引/内层质疑仍只留核对提示。
 */
function classifyDirectQuote(scene:Scene,cue:Cue,area:Span,ctx:Context,
    index:ReturnType<typeof lexicon>,work:Work):Candidate[]{
  const inner=span(cue.text,area.start+1,area.end-1);
  const text=fold(inner.quote);
  const hits=predicateHits(cue,inner.start,text);
  if (hits.length!==1) return [];
  const action=hits[0];
  const before=text.slice(0,action.at);
  const after=text.slice(action.end);
  const seenYear=dates(cue,text,inner.start,work.years);
  let year=ctx.year;
  let yearEvidence=ctx.yearEvidence;
  if (seenYear.length===1){year=seenYear[0].value;yearEvidence=piece(scene,cue,seenYear[0].span);}
  if (year===null) return [];
  const personOptions=names(index,cue,inner.start,before,'person');
  const personChoice=choice(personOptions,year);
  if (!personChoice) return [];
  const placeOptions=names(index,cue,action.span.end,after,objects[action.kind]);
  const placeChoice=choice(placeOptions,year);
  if (!placeChoice) return [];
  const prefix=cue.text.slice(0,area.start);
  const document=work.sources.find(s=>(s.labels??[]).some(word=>prefix.includes(word)))?.id??null;
  const ref=piece(scene,cue,inner);
  const body={
    ...ref,kind:action.kind as ClaimKind,subject:personChoice.id,object:placeChoice.id,year,view:'asserted' as const,
    yearEvidence,subjectEvidence:piece(scene,cue,personChoice.span),objectEvidence:piece(scene,cue,placeChoice.span),
    predicate:action.span,audience:scene.style,speaker:cue.speaker,
    layer:{kind:'direct-confirmation' as const,speaker:null,document}
  };
  return [{...body,id:digest(body).slice(0,30)}];
}

export function extract(work:Work){
  const index=lexicon(work.entities);
  const assertions:Candidate[]=[];
  const alerts:Alert[]=[];
  for (const scene of work.scenes){
    for (const cue of scene.cues){
      const ctx:Context={year:scene.anchorYear,yearEvidence:null,subject:null,subjectEvidence:null};
      for (const clause of segment(cue.text)){
        const r=classifyClause(scene,cue,clause,ctx,index,work);
        assertions.push(...r.output);
        alerts.push(...r.alerts);
      }
    }
  }
  return {assertions,alerts};
}
