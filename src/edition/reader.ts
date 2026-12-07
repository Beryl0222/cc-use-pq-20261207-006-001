import {digest} from '../fingerprint.js';
import type {Desk,Span} from '../model.js';
import {fields,ref,integer,requireValue,distinct,vector,ordered} from '../value.js';
import {span} from '../project.js';
import {publication} from './publish.js';
import {auditScene} from '../review/impact.js';

type PublicCut=ReturnType<typeof publication>;
type PublicCaption=PublicCut['chapters'][number]['cues'][number];
type Reference=PublicCaption['claims'][number]['evidence'][number];
type CaptionAddress={scene:string;cue:string};

function addressOf(raw:unknown):CaptionAddress{
  const value=fields(raw,['scene','cue']);
  return {scene:ref(value.scene,'场景'),cue:ref(value.cue,'字幕')};
}

function linksIn(cue:PublicCaption){
  const refs=new Map<string,{reference:Reference;claims:string[]}>();
  for (const claim of cue.claims){
    for (const reference of claim.evidence){
      const key=[reference.document,reference.edition,reference.span.start,reference.span.end].join('/');
      const generation=refs.get(key)??{reference,claims:[]};
      generation.claims.push(claim.id);
      refs.set(key,generation);
    }
  }
  return refs;
}

function collect(desk:Desk,cut:PublicCut,selection:CaptionAddress[],radius:number){
  const bank=new Map(desk.work.sources.map(source=>[source.id,source]));
  const byScene=new Map(cut.chapters.map(chapter=>[chapter.scene,chapter]));
  const evidence=new Map<string,{reference:Reference;passage:Span;captionIds:string[]}>();
  const withheld:CaptionAddress[]=[];
  const captions=[];
  for (const row of selection){
    const chapter=byScene.get(row.scene);
    const caption=chapter?.cues.find(c=>c.cue===row.cue);
    if (!caption){
      withheld.push(row);
      continue;
    }
    const captionId=row.scene+'/'+row.cue;
    const references=[];
    for (const [key,item] of linksIn(caption)){
      const source=bank.get(item.reference.document)!;
      const {start,end}=item.reference.span;
      const range=span(source.text,Math.max(0,start-radius),Math.min(source.text.length,end+radius));
      const entry=evidence.get(key)??{reference:item.reference,passage:range,captionIds:[]};
      entry.captionIds.push(captionId);
      evidence.set(key,entry);
      references.push({key,claims:item.claims});
    }
    captions.push({
      scene:row.scene,
      cue:row.cue,
      start:caption.at,
      end:caption.ends,
      text:caption.text,
      references
    });
  }
  return {captions,withheld,evidence:[...evidence].sort(([,a],[,b])=>ordered(a.reference.document,b.reference.document)||
    ordered(a.reference.edition,b.reference.edition)||a.reference.span.start-b.reference.span.start||
    a.reference.span.end-b.reference.span.end)
    .map(([key,entry])=>({key,...entry}))};
}

export function reader(desk:Desk,raw:unknown){
  const input=fields(raw,['release','captions'],['radius']);
  const release=ref(input.release,'资料包编号');
  const target=distinct(vector(input.captions,1,200,addressOf),row=>row.scene+'/'+row.cue);
  const radius=integer(input.radius??0,0,120,'前后文长度');
  for (const {scene,cue} of target){
    const group=desk.work.scenes.find(item=>item.id===scene);
    requireValue(group?.style==='explanation','reader-view','资料包只能引用历史说明字幕');
    requireValue(group.cues.some(item=>item.id===cue),'reader-cue','找不到所选的历史说明字幕',404);
  }
  const cut=publication(desk,{release,mode:'companion'});
  const {captions,withheld,evidence}=collect(desk,cut,target,radius);
  const body={work:desk.work.id,release,cut:cut.digest,captions,evidence,withheld};
  return {...body,fingerprint:digest(body)};
}

export function editorialOverview(desk:Desk){
  const released=publication(desk,{release:'overview',mode:'companion'});
  const notes=[];
  for (const scene of desk.work.scenes){
    if (scene.style!=='explanation') continue;
    const chapter=released.chapters.find(item=>item.scene===scene.id)!;
    const issues=auditScene(desk,{scene:scene.id,severity:'blocking'});
    const withSources=chapter.cues.filter(row=>row.claims.length>0);
    const publicReferences=new Set(withSources.flatMap(row=>row.claims.flatMap(claim=>claim.evidence.map(v=>v.document))));
    notes.push({
      scene:scene.id,title:scene.title,
      captions:{total:scene.cues.length,public:chapter.cues.length,withSources:withSources.length,
        pending:issues.result.length},
      uniquePublicSources:[...publicReferences].sort(ordered),
      held:issues.result.map(row=>({cue:row.cue,alerts:row.issues.map(issue=>issue.kind),
        pendingFacts:row.claims.map(claim=>claim.decision)}))
    });
  }
  return {work:desk.work.id,desk:desk.fingerprint,notes};
}
