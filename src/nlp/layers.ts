import type {Attestation,ClaimKind,Cue,Desk,Scene,Span,Work} from '../model.js';
import {digest} from '../fingerprint.js';
import {fields,ref,requireValue} from '../value.js';
import {fold,predicateHits,segment} from './discourse.js';
import {dates,eligible,lexicon,names,type NameHit} from './lexicon.js';

/* ------------------------------------------------------------------ */
/* 类型                                                                */
/* ------------------------------------------------------------------ */

export type LayerStance='asserted'|'doubt'|'question'|'negated'|'hypothesis'|'reported'|'fiction'|'unknown';
export type LayerRole='editor'|'notebook'|'historian'|'guide'|'letter'|'unknown';
export type LayerStatus='mapped'|'return-editor'|'malformed';
export type UtteranceKind='editor-voice'|'record-carrier'|'quoted-utterance'|'trailing-statement'|'flat-statement';

export interface QuoteRegion {
  openMark:string; closeMark:string|null;
  openAt:number; closeAt:number|null;
  depth:number; closed:boolean;
}
export interface DelimiterIssue {
  kind:'unclosed-quote'|'stray-close';
  span:Span; detail:string;
}
export interface CitationBinding {
  attestation:string;
  document:string;
  edition:string;
  credit:string;
  layer:Attestation['layer']|null;
  polarity:Attestation['polarity'];
  span:Span;
  exact:boolean;
  link:'exact-equal'|'content-contains-citation'|'citation-contains-content'|'fold-equal'|'key-only';
  sourceDigest:string;
}
export interface LayerNameOccurrence {
  word:string;
  entityId:string|null;
  kind:string;
  span:Span;
  nodeId:string;
  path:number[];
  placement:'content'|'frame'|'topic';
}
export interface LayerRelation {
  kind:ClaimKind;
  subject:string|null;
  object:string|null;
  year:number|null;
  predicate:Span;
  subjectSpan:Span|null;
  objectSpan:Span|null;
  yearSpan:Span|null;
}
export interface LabelLink {
  label:string;
  entityId:string|null;
  role:LayerRole;
  span:Span;
  frameText:string;
  sourceId:string|null;
}
export interface LayerUtterance {
  id:string;
  scene:string;
  cue:string;
  path:number[];
  depth:number;
  kind:UtteranceKind;
  role:LayerRole;
  speakerLabel:string|null;
  speakerEntity:string|null;
  speakerSpan:Span|null;
  speakerResolved:boolean;
  frame:Span|null;
  frameVerb:string|null;
  content:Span;
  quoteFull:Span|null;
  quoteMarks:{open:string;close:string|null;openAt:number;closeAt:number|null}|null;
  stance:LayerStance;
  stanceMarkers:Span[];
  parent:string|null;
  children:string[];
  /** 紧邻的转引链：谁引了谁（如「史官引向导的话」中的史官） */
  relay:LabelLink|null;
  /** 外层载体（如「札记记载」中的札记） */
  carrier:LabelLink|null;
  /** 直接确认所依托的一手载体（如原信） */
  medium:LabelLink|null;
  relation:LayerRelation|null;
  names:LayerNameOccurrence[];
  citations:CitationBinding[];
  status:LayerStatus;
  returnReason:string|null;
  note:string|null;
}
export interface CueLedger {
  scene:string;
  cue:string;
  original:Span;
  malformed:boolean;
  delimiterIssues:DelimiterIssue[];
  utterances:LayerUtterance[];
  occurrences:LayerNameOccurrence[];
  returns:Array<{utterance:string;reason:string;span:Span}>;
}
export interface LayerReport {
  schema:1;
  deskFingerprint:string|null;
  scenes:CueLedger[];
  summary:{cues:number;utterances:number;returns:number;malformed:number;citations:number};
  digest:string;
}
export interface CitationChange {
  key:string;
  cue:string;
  utterance:string;
  attestation:string;
  state:'added'|'removed'|'span-moved'|'quote-changed';
  before:CitationBinding|null;
  after:CitationBinding|null;
}
export interface UtteranceChange {
  key:string;
  cue:string;
  state:'added'|'removed'|'changed';
  fields:string[];
  before:LayerUtterance|null;
  after:LayerUtterance|null;
}
export interface LayerDelta {
  schema:1;
  beforeFingerprint:string;
  afterFingerprint:string;
  utteranceChanges:UtteranceChange[];
  citationChanges:CitationChange[];
  summary:{utterancesBefore:number;utterancesAfter:number;changed:number;citationAdded:number;citationRemoved:number;citationChanged:number};
  digest:string;
}

/* ------------------------------------------------------------------ */
/* 引号扫描（只把言语引号当作发言边界；书名号/括号不切发言）              */
/* ------------------------------------------------------------------ */

const speechPairs=new Map([['“','”'],['‘','’'],['「','」'],['『','』']]);
const speechClosing=new Set([...speechPairs.values()]);

export function mkSpan(text:string,start:number,end:number):Span{
  return {start,end,quote:text.slice(start,end)};
}

export function scanQuotes(text:string):{regions:QuoteRegion[];issues:DelimiterIssue[]}{
  const regions:QuoteRegion[]=[];
  const issues:DelimiterIssue[]=[];
  const stack:Array<{mark:string;start:number;depth:number}>=[];
  for (let i=0;i<text.length;i++){
    const mark=text[i];
    const top=stack.at(-1);
    if (top&&speechPairs.get(top.mark)===mark){
      stack.pop();
      regions.push({openMark:top.mark,closeMark:mark,openAt:top.start,closeAt:i,depth:top.depth,closed:true});
    } else if (speechPairs.has(mark)){
      stack.push({mark,start:i,depth:stack.length+1});
    } else if (speechClosing.has(mark)){
      issues.push({kind:'stray-close',span:mkSpan(text,i,i+1),detail:'出现没有对应开引号的闭引号'});
    }
  }
  for (const open of stack){
    regions.push({openMark:open.mark,closeMark:null,openAt:open.start,closeAt:null,depth:open.depth,closed:false});
    issues.push({kind:'unclosed-quote',span:mkSpan(text,open.start,text.length),
      detail:`开引号「${open.mark}」后缺少闭引号「${speechPairs.get(open.mark)}」`});
  }
  regions.sort((a,b)=>a.openAt-b.openAt);
  return {regions,issues};
}

/** 直接确认帧：作者/当事人在原信等一手载体中自己确认，而非「A 引 B 的话」式转引 */
const DIRECT_MARKER=/原信|原函|书信|来信|手书|亲笔|原档|档案|原文|确认|证实|认定|亲口|亲书/;
const RELAY_MARKER=/引(?:用|述|转|自)?|转述|转引/;
export function isDirectConfirmationFrame(frameText:string):boolean{
  return DIRECT_MARKER.test(frameText)&&!RELAY_MARKER.test(frameText);
}

/* ------------------------------------------------------------------ */
/* 说话人/文献称呼解析                                                  */
/* ------------------------------------------------------------------ */

const UNKNOWN_MARKER=/无主|不可考|不明|佚名|不详|某人|有人|未知/;
const ROLE_BY_WORD:Array<[RegExp,LayerRole]>=[
  [/编辑|编者|剪辑|编导/, 'editor'],
  [/向导|引路人|引路者/, 'guide'],
  [/史官|太史|史臣/, 'historian'],
  [/原信|原函|书信|来信|手书/, 'letter'],
  [/札记|笔记|札记本|旧录/, 'notebook']
];

interface LabelResolution {role:LayerRole;entityId:string|null;sourceId:string|null;resolved:boolean}

function resolveLabel(label:string,work:Work,index:ReturnType<typeof lexicon>):LabelResolution{
  const trimmed=label.trim();
  if (!trimmed||UNKNOWN_MARKER.test(trimmed)){
    return {role:'unknown',entityId:null,sourceId:null,resolved:false};
  }
  const folded=fold(trimmed);
  for (const source of work.sources){
    for (const word of source.labels??[]){
      const w=fold(word);
      if (folded===w||folded.includes(w)||w.includes(folded)){
        const role:LayerRole=/原信|原函|书信|来信|手书/.test(word)||source.id.includes('letter')?'letter':'notebook';
        return {role,entityId:null,sourceId:source.id,resolved:true};
      }
    }
    if (folded.length>=2&&fold(source.credit).includes(folded)){
      return {role:'notebook',entityId:null,sourceId:source.id,resolved:true};
    }
  }
  const personHits=index.map.get(folded)?.filter(h=>h.kind==='person')??[];
  if (personHits.length===1){
    return {role:roleOfWord(trimmed),entityId:personHits[0].id,sourceId:null,resolved:true};
  }
  const contained:Array<{id:string;word:string}> =[];
  for (const entity of work.entities.filter(e=>e.kind==='person')){
    for (const word of [entity.name,...entity.aliases.map(a=>a.word)]){
      const w=fold(word);
      if (w.length>=2&&folded.includes(w)) contained.push({id:entity.id,word});
    }
  }
  const uniqueEntities=new Set(contained.map(x=>x.id));
  if (uniqueEntities.size===1&&contained.length){
    return {role:roleOfWord(contained.sort((a,b)=>b.word.length-a.word.length)[0].word),
      entityId:[...uniqueEntities][0],sourceId:null,resolved:true};
  }
  const role=roleOfWord(trimmed);
  if (role!=='unknown') return {role,entityId:null,sourceId:null,resolved:true};
  return {role:'unknown',entityId:null,sourceId:null,resolved:false};
}
function roleOfWord(word:string):LayerRole{
  for (const [re,role] of ROLE_BY_WORD) if (re.test(word)) return role;
  return 'unknown';
}

/* ------------------------------------------------------------------ */
/* 立场与关系提取                                                       */
/* ------------------------------------------------------------------ */

const DOUBT_RE=/尚待查证|待查证|待考|存疑|未敢定论|不敢定论|尚无定论|不可考|未能证实|未证实|未必/;
const QUESTION_RE=/[？?]|是否|难道|当真|焉知/;
const NEG_RE=/(?:未|不曾|从未|没有)\s*[一-鿿]{0,8}(?:到访|抵达|迁入|驻在|出任|担任|使用|携带)/;
const HYP_RE=/如果|假设|倘若|可能|也许|传闻|据说/;

function stanceOf(text:string,offset:number,cue:Cue,separator=''):{stance:LayerStance;markers:Span[]}{
  const markers:Span[]=[];
  const push=(re:RegExp)=>{for (const m of text.matchAll(new RegExp(re.source,re.flags.includes('g')?re.flags:re.flags+'g'))){
    markers.push(mkSpan(cue.text,offset+m.index!,offset+m.index!+m[0].length));
  }};
  if (DOUBT_RE.test(text)){push(DOUBT_RE);return {stance:'doubt',markers};}
  if (separator==='？'||separator==='?'||QUESTION_RE.test(text)){push(QUESTION_RE);return {stance:'question',markers};}
  if (NEG_RE.test(text)){push(NEG_RE);return {stance:'negated',markers};}
  if (HYP_RE.test(text)){push(HYP_RE);return {stance:'hypothesis',markers};}
  if (predicateHits(cue,offset,fold(text)).length) return {stance:'asserted',markers};
  return {stance:'unknown',markers};
}

interface RelationInSpan {relation:LayerRelation;occurrences:LayerNameOccurrence[]}

function relationInSpan(work:Work,scene:Scene,cue:Cue,area:Span,text:string,year:number|null,
    nodeId:string,path:number[],placement:'content'|'frame'|'topic'):RelationInSpan|null{
  const index=lexicon(work.entities);
  const visible=fold(text);
  const hits=predicateHits(cue,area.start,visible);
  if (hits.length!==1) return null;
  const action=hits[0];
  const before=visible.slice(0,action.at);
  const after=visible.slice(action.end);
  const yearHits=dates(cue,visible,area.start,work.years);
  const yearValue=yearHits.length===1?yearHits[0].value:year;
  const personHits=names(index,cue,area.start,before,'person');
  const objectKind={appointment:'office',presence:'place',use:'object'}[action.kind] as 'office'|'place'|'object';
  const objectHits=names(index,cue,action.span.end,after,objectKind);
  const personChoice=chooseEntity(personHits,yearValue);
  const objectChoice=chooseEntity(objectHits,yearValue);
  const occurrences:LayerNameOccurrence[]=[];
  for (const h of personHits) occurrences.push(...toOccurrences(h,nodeId,path,placement));
  for (const h of objectHits) occurrences.push(...toOccurrences(h,nodeId,path,placement));
  if (!personChoice||!objectChoice) return null;
  const personFloor=yearValue??scene.anchorYear??0;
  const subjectHit=personHits.find(h=>eligible(h,personFloor).includes(personChoice))??personHits[0]??null;
  const objectHit=objectHits.find(h=>eligible(h,personFloor).includes(objectChoice))??objectHits[0]??null;
  return {
    relation:{
      kind:action.kind,subject:personChoice,object:objectChoice,year:yearValue,
      predicate:action.span,
      subjectSpan:subjectHit?.span??null,objectSpan:objectHit?.span??null,
      yearSpan:yearHits.length===1?yearHits[0].span:null
    },
    occurrences
  };
}
function chooseEntity(hits:NameHit[],year:number|null):string|null{
  const options=hits.flatMap(h=>eligible(h,year??0).map(id=>({id})));
  const ids=new Set(options.map(o=>o.id));
  return ids.size===1?options.at(-1)!.id:null;
}
function toOccurrences(hit:NameHit,nodeId:string,path:number[],placement:LayerNameOccurrence['placement']):LayerNameOccurrence[]{
  const entityIds=[...new Set(hit.names.map(n=>n.id))];
  return entityIds.map(id=>({word:hit.span.quote,entityId:id,kind:'entity',span:hit.span,nodeId,path,placement}));
}

function bindCitations(work:Work,relation:LayerRelation):CitationBinding[]{
  const docs=new Map(work.sources.map(s=>[s.id,s]));
  return work.attestations
    .filter(a=>a.kind===relation.kind&&a.subject===relation.subject&&a.object===relation.object&&
      (relation.year===null||a.year===relation.year))
    .map(a=>{
      const source=docs.get(a.document)!;
      const exact=source.text.slice(a.span.start,a.span.end)===a.span.quote;
      return {attestation:a.id,document:a.document,edition:source.edition,credit:source.credit,
        layer:a.layer??null,polarity:a.polarity,span:a.span,exact,
        link:'key-only' as const,sourceDigest:digest(source.text)};
    })
    .sort((a,b)=>a.span.start-b.span.start||a.attestation.localeCompare(b.attestation));
}
function linkOf(contentQuote:string,citationQuote:string):CitationBinding['link']{
  if (contentQuote===citationQuote) return 'exact-equal';
  if (contentQuote.includes(citationQuote)) return 'content-contains-citation';
  if (citationQuote.includes(contentQuote)) return 'citation-contains-content';
  if (fold(contentQuote)===fold(citationQuote)) return 'fold-equal';
  return 'key-only';
}

/* ------------------------------------------------------------------ */
/* 帧语匹配                                                             */
/* ------------------------------------------------------------------ */

const HAN='[\\u3400-\\u9fff]';
interface FrameMatch {
  kind:'chain'|'direct'|'generic';
  start:number; end:number;
  text:string;
  speakerLabel:string|null; speakerSpan:Span|null;
  quoterLabel:string|null; quoterSpan:Span|null;
  carrierLabel:string|null; carrierSpan:Span|null; carrierText:string|null;
  verb:string|null;
  mediumLabel:string|null; mediumSpan:Span|null;
}
function groupSpan(m:RegExpMatchArray,name:string,input:string):Span|null{
  const idx=(m as unknown as {indices?:{groups?:Record<string,[number,number]>}}).indices?.groups?.[name];
  if (!idx) return null;
  return {start:idx[0],end:idx[1],quote:input.slice(idx[0],idx[1])};
}
function matchFrame(leadIn:string):FrameMatch|null{
  const chain=new RegExp(`(?<quoter>${HAN}{1,8}?)引(?<source>${HAN}{1,8}?)(?:的)?(?:话|言|语|说法)(?<say>说|道|云|称)?\\s*[：:]?$`,'d');
  const cm=chain.exec(leadIn);
  if (cm&&cm.groups){
    const carrier=findCarrier(leadIn);
    return {kind:'chain',start:cm.index!,end:cm.index!+cm[0].length,text:cm[0],
      speakerLabel:cm.groups.source,speakerSpan:groupSpan(cm,'source',leadIn),
      quoterLabel:cm.groups.quoter,quoterSpan:groupSpan(cm,'quoter',leadIn),
      carrierLabel:carrier?.label??null,carrierSpan:carrier?.span??null,carrierText:carrier?.text??null,
      verb:'引述',mediumLabel:null,mediumSpan:null};
  }
  const direct=new RegExp(`(?<speaker>${HAN}{2,10}?)(?:在)?(?<medium>原信|原函|书信|来信|手书|亲笔信|信中|书信中|原档|档案|原文)(?:中|里|上)?(?<verb>确认|证实|认定|写明|写道|说|称|记载)?\\s*[：:]?$`,'d');
  const dm=direct.exec(leadIn);
  if (dm&&dm.groups&&isDirectConfirmationFrame(leadIn)){
    return {kind:'direct',start:dm.index!,end:dm.index!+dm[0].length,text:dm[0],
      speakerLabel:dm.groups.speaker,speakerSpan:groupSpan(dm,'speaker',leadIn),
      quoterLabel:null,quoterSpan:null,carrierLabel:null,carrierSpan:null,carrierText:null,
      verb:dm.groups.verb??'确认',
      mediumLabel:dm.groups.medium,mediumSpan:groupSpan(dm,'medium',leadIn)};
  }
  const generic=new RegExp(`(?<speaker>${HAN}{1,8}?)(?<verb>说|道|称|表示|认为|指出|写道|云|曰)\\s*[：:]?$`,'d');
  const gm=generic.exec(leadIn);
  if (gm&&gm.groups){
    const carrier=findCarrier(leadIn);
    return {kind:'generic',start:gm.index!,end:gm.index!+gm[0].length,text:gm[0],
      speakerLabel:gm.groups.speaker,speakerSpan:groupSpan(gm,'speaker',leadIn),
      quoterLabel:null,quoterSpan:null,
      carrierLabel:carrier?.label??null,carrierSpan:carrier?.span??null,carrierText:carrier?.text??null,
      verb:gm.groups.verb??null,mediumLabel:null,mediumSpan:null};
  }
  const carrier=findCarrier(leadIn);
  if (carrier){
    return {kind:'generic',start:carrier.span.start,end:carrier.span.end,text:carrier.text,
      speakerLabel:null,speakerSpan:null,quoterLabel:null,quoterSpan:null,
      carrierLabel:carrier.label,carrierSpan:carrier.span,carrierText:carrier.text,
      verb:carrier.verb,mediumLabel:null,mediumSpan:null};
  }
  return null;
}
function findCarrier(leadIn:string):{label:string;span:Span;text:string;verb:string}|null{
  const re=new RegExp(`(?<label>${HAN}{1,10}?)(?<verb>记载|记录|记述|写道|记曰|所载|所录|录有|载有|记载道)\\s*[：:]?`,'d');
  const m=re.exec(leadIn);
  if (!m||!m.groups) return null;
  return {label:m.groups.label,span:groupSpan(m,'label',leadIn)!,text:m[0],verb:m.groups.verb};
}

/* ------------------------------------------------------------------ */
/* 台账构建                                                             */
/* ------------------------------------------------------------------ */

export interface BuildOptions {scene?:string;cue?:string}

export function buildLedger(work:Work,options:BuildOptions={}):LayerReport{
  const scenes=work.scenes.filter(s=>(!options.scene||s.id===options.scene)&&
    (!options.cue||s.cues.some(c=>c.id===options.cue)));
  const ledgers:CueLedger[]=[];
  let utteranceCount=0,citationCount=0,returnCount=0,malformedCount=0;
  for (const scene of scenes){
    for (const cue of scene.cues){
      if (options.cue&&cue.id!==options.cue) continue;
      const ledger=parseCue(work,scene,cue);
      ledgers.push(ledger);
      utteranceCount+=ledger.utterances.length;
      returnCount+=ledger.returns.length;
      malformedCount+=ledger.malformed?1:0;
      citationCount+=ledger.utterances.reduce((n,u)=>n+u.citations.length,0);
    }
  }
  const body={schema:1 as const,deskFingerprint:null as string|null,scenes:ledgers,
    summary:{cues:ledgers.length,utterances:utteranceCount,returns:returnCount,malformed:malformedCount,citations:citationCount}};
  return {...body,digest:digest(body)};
}

function absSpan(offset:number,rel:Span):Span{
  return {start:offset+rel.start,end:offset+rel.end,quote:rel.quote};
}
function makeLink(label:string,span:Span|null,work:Work,index:ReturnType<typeof lexicon>,frameText:string):LabelLink|null{
  if (!label||!span) return null;
  const res=resolveLabel(label,work,index);
  return {label,entityId:res.entityId,role:res.role,span,frameText,sourceId:res.sourceId};
}

function parseCue(work:Work,scene:Scene,cue:Cue):CueLedger{
  const index=lexicon(work.entities);
  const allScanned=scanQuotes(cue.text);
  const segments=segment(cue.text);
  const utterances:LayerUtterance[]=[];
  const occurrences:LayerNameOccurrence[]=[];
  const returns:CueLedger['returns']=[];
  const editorId=`${cue.id}#0`;
  const editorStance:LayerStance=scene.style==='drama'?'fiction':
    segments.some(c=>/[？?]/.test(c.separator))?'question':'reported';
  const editorNode:LayerUtterance={
    id:editorId,scene:scene.id,cue:cue.id,path:[0],depth:1,kind:'editor-voice',role:'editor',
    speakerLabel:'编辑',speakerEntity:null,speakerSpan:null,speakerResolved:true,
    frame:null,frameVerb:null,content:mkSpan(cue.text,0,cue.text.length),quoteFull:null,quoteMarks:null,
    stance:editorStance,stanceMarkers:[],parent:null,children:[],relay:null,carrier:null,medium:null,
    relation:null,names:[],citations:[],status:'mapped',returnReason:null,
    note:scene.style==='explanation'?'片尾史料说明的撰写者，是整句转述最外层的声音':'戏剧字幕的呈现声音'
  };
  utterances.push(editorNode);

  const yearOfClause=(clauseText:string,offset:number)=>{
    const hits=dates(cue,clauseText,offset,work.years);
    if (hits.length===1) return hits[0].value;
    if (hits.length>1){const values=new Set(hits.map(h=>h.value));if(values.size===1)return [...values][0];}
    return scene.anchorYear;
  };

  segments.forEach((clause,ci)=>{
    const clauseText=clause.span.quote;
    const offset=clause.span.start;
    if (clause.malformed){
      const path=[ci+1];
      const id=`${cue.id}#${path.join('.')}`;
      const issue=allScanned.issues.find(i=>i.span.start>=clause.span.start&&i.span.end<=clause.span.end+1)??
        {kind:'unclosed-quote' as const,span:clause.span,detail:'引号或括号边界有误'};
      const reason='引号未闭合或闭引号多余，该层边界无法确定，退回编辑补引号';
      const node:LayerUtterance={
        id,scene:scene.id,cue:cue.id,path,depth:path.length,kind:'flat-statement',role:'unknown',
        speakerLabel:null,speakerEntity:null,speakerSpan:null,speakerResolved:false,
        frame:null,frameVerb:null,content:clause.span,quoteFull:null,quoteMarks:null,
        stance:'unknown',stanceMarkers:[],parent:editorId,children:[],relay:null,carrier:null,medium:null,
        relation:null,names:[],citations:[],status:'malformed',returnReason:reason,note:issue.detail
      };
      utterances.push(node);editorNode.children.push(id);
      returns.push({utterance:id,reason,span:clause.span});
      return;
    }
    const scanned=scanQuotes(clauseText);
    const outerRegions=scanned.regions.filter(r=>r.depth===1&&r.closed);
    let cursorRel=0;
    outerRegions.forEach((q,qi)=>{
      const leadIn=clauseText.slice(cursorRel,q.openAt);
      const leadOffset=offset+cursorRel;
      const frame=matchFrame(leadIn);
      const qFull=mkSpan(cue.text,offset+q.openAt,offset+(q.closeAt!+1));
      const inner=mkSpan(cue.text,qFull.start+1,qFull.end-1);
      const year=yearOfClause(clauseText,offset);
      const basePath=[ci+1,qi+1];
      const quoteId=`${cue.id}#${basePath.join('.')}`;

      // 帧语中的说话人/载体/媒介称呼与引导语中的话题实体
      const frameOcc=(label:string|null,rel:Span|null,kind:string)=>{
        if (!label||!rel) return;
        const abs=absSpan(leadOffset,rel);
        const res=resolveLabel(label,work,index);
        occurrences.push({word:abs.quote,entityId:res.entityId,kind,span:abs,nodeId:quoteId,
          path:basePath,placement:'frame'});
      };
      frameOcc(frame?.speakerLabel??null,frame?.speakerSpan??null,'speaker');
      frameOcc(frame?.quoterLabel??null,frame?.quoterSpan??null,'speaker');
      frameOcc(frame?.carrierLabel??null,frame?.carrierSpan??null,'document');
      for (const kind of ['person','place','office','object'] as const){
        for (const h of names(index,cue,leadOffset,leadIn,kind)){
          const ids=[...new Set(h.names.map(n=>n.id))];
          for (const id of ids) occurrences.push({word:h.span.quote,entityId:id,kind,span:h.span,nodeId:quoteId,
            path:basePath,placement:'topic'});
        }
      }

      let speakerLabel:string|null=null, speakerEntity:string|null=null, speakerRole:LayerRole='unknown';
      let speakerSpan:Span|null=null, speakerResolved=false;
      let relay:LabelLink|null=null, carrier:LabelLink|null=null, medium:LabelLink|null=null;
      let frameSpanAbs:Span|null=null;
      const frameVerb=frame?.verb??null;
      if (frame){
        frameSpanAbs=mkSpan(cue.text,leadOffset+frame.start,leadOffset+frame.end);
        if (frame.kind==='chain'&&frame.speakerLabel&&frame.speakerSpan){
          const res=resolveLabel(frame.speakerLabel,work,index);
          speakerLabel=frame.speakerLabel;speakerEntity=res.entityId;speakerRole=res.role;speakerResolved=res.resolved;
          speakerSpan=absSpan(leadOffset,frame.speakerSpan);
          if (frame.quoterLabel&&frame.quoterSpan){
            relay=makeLink(frame.quoterLabel,absSpan(leadOffset,frame.quoterSpan),work,index,frame.text);
          }
          if (frame.carrierLabel&&frame.carrierSpan){
            carrier=makeLink(frame.carrierLabel,absSpan(leadOffset,frame.carrierSpan),work,index,frame.carrierText??frame.text);
          }
        } else if (frame.kind==='direct'&&frame.speakerLabel&&frame.speakerSpan){
          const res=resolveLabel(frame.speakerLabel,work,index);
          speakerLabel=frame.speakerLabel;speakerEntity=res.entityId;
          speakerRole=res.role==='unknown'?'historian':res.role;
          speakerResolved=res.resolved;speakerSpan=absSpan(leadOffset,frame.speakerSpan);
          if (frame.mediumLabel&&frame.mediumSpan){
            medium=makeLink(frame.mediumLabel,absSpan(leadOffset,frame.mediumSpan),work,index,frame.text);
            if (medium?.role==='letter') speakerRole='letter';
          }
        } else if (frame.kind==='generic'&&frame.speakerLabel&&frame.speakerSpan){
          const res=resolveLabel(frame.speakerLabel,work,index);
          speakerLabel=frame.speakerLabel;speakerEntity=res.entityId;speakerRole=res.role;speakerResolved=res.resolved;
          speakerSpan=absSpan(leadOffset,frame.speakerSpan);
          if (frame.carrierLabel&&frame.carrierSpan) carrier=makeLink(frame.carrierLabel,absSpan(leadOffset,frame.carrierSpan),work,index,frame.carrierText??frame.text);
        } else if (frame.carrierLabel&&frame.carrierSpan){
          carrier=makeLink(frame.carrierLabel,absSpan(leadOffset,frame.carrierSpan),work,index,frame.carrierText??frame.text);
          const res=resolveLabel(frame.carrierLabel,work,index);
          speakerLabel=frame.carrierLabel;speakerEntity=res.entityId;speakerRole=res.role;speakerResolved=res.resolved;
          speakerSpan=absSpan(leadOffset,frame.carrierSpan);
        }
      }
      if (!frame) speakerResolved=false;
      const unknownInClause=UNKNOWN_MARKER.test(clauseText);
      if (unknownInClause) speakerResolved=false;

      // 独立的「札记记载：」载体层：给出札记这一次记录所覆盖的整段文字
      if (carrier&&/[：:]/.test(carrier.frameText)){
        const carrierPath=[...basePath,0];
        const carrierId=`${cue.id}#${carrierPath.join('.')}`;
        const carrierContentStart=carrier.span.start+carrier.frameText.length;
        const carrierContent=mkSpan(cue.text,carrierContentStart,clause.span.end);
        const carrierNode:LayerUtterance={
          id:carrierId,scene:scene.id,cue:cue.id,path:carrierPath,depth:carrierPath.length,
          kind:'record-carrier',role:carrier.role,
          speakerLabel:carrier.label,speakerEntity:carrier.entityId,speakerSpan:carrier.span,speakerResolved:true,
          frame:mkSpan(cue.text,carrier.span.start,carrierContentStart),frameVerb:'记载',
          content:carrierContent,quoteFull:null,quoteMarks:null,stance:'reported',stanceMarkers:[],
          parent:editorId,children:[],relay:null,carrier:null,medium:null,relation:null,names:[],citations:[],
          status:'mapped',returnReason:null,
          note:'札记的记载层；编辑逐句转述的对象，其内部再引史官与向导的话'
        };
        utterances.push(carrierNode);editorNode.children.push(carrierId);
      }

      // 引号内部按句切分为一次次发言
      const innerSegments=segment(inner.quote);
      const acts=innerSegments.filter(s=>s.span.quote.trim().length>0);
      acts.forEach((act,ai)=>{
        const nodePath=[...basePath,ai+1];
        const nodeId=`${cue.id}#${nodePath.join('.')}`;
        const actContent=mkSpan(cue.text,inner.start+act.span.start,inner.start+act.span.end);
        const actText=act.span.quote;
        const stance=stanceOf(actText,actContent.start,cue,act.separator);
        const extracted=relationInSpan(work,scene,cue,actContent,actText,year,nodeId,nodePath,'content');
        const citations=extracted?bindCitations(work,extracted.relation)
          .map(b=>({...b,link:linkOf(actContent.quote,b.span.quote)})):[];
        const status:LayerStatus=speakerResolved?'mapped':'return-editor';
        const reason=speakerResolved?null:'引号内发言找不到可确认的出声人（无归属帧或称呼不明），该层退回编辑补明说话人';
        const node:LayerUtterance={
          id:nodeId,scene:scene.id,cue:cue.id,path:nodePath,depth:nodePath.length,
          kind:'quoted-utterance',role:speakerRole,
          speakerLabel,speakerEntity,speakerSpan,speakerResolved,
          frame:frameSpanAbs,frameVerb,content:actContent,
          quoteFull:qFull,quoteMarks:{open:q.openMark,close:q.closeMark,openAt:qFull.start,closeAt:qFull.end-1},
          stance:stance.stance,stanceMarkers:stance.markers,parent:editorId,children:[],
          relay,carrier,medium,relation:extracted?.relation??null,
          names:extracted?.occurrences??[],citations,status,returnReason:reason,note:null
        };
        utterances.push(node);editorNode.children.push(nodeId);
        for (const occ of node.names) occurrences.push(occ);
        if (status==='return-editor') returns.push({utterance:nodeId,reason:reason!,span:actContent});
      });

      // 引号之后同句尾部：陈述帧（继承说话人）或未被转引的独立叙述
      const tailRel=clauseText.slice(q.closeAt!+1);
      const tail=tailRel.trim();
      const leadWs=tailRel.match(/^\s*/)?.[0].length??0;
      const tailAbsStart=offset+q.closeAt!+1+leadWs;
      if (tail.length>0){
        const speechTail=/^[，,、\s]*(?:随即|随后|接着|继而|又|并)?\s*(声明|宣布|表示|认为|质疑|怀疑|否认|承认|确认|指出|强调|说道|说(?!话)|道(?!理)|称|曰|云)/.exec(tail);
        if (speechTail&&speechTail.index===0){
          const frameAbs=mkSpan(cue.text,tailAbsStart,speechTail[0].length+tailAbsStart);
          const verb=speechTail[1];
          const rest=tail.slice(speechTail[0].length);
          const punct=/^[：:，,\s]+/.exec(rest);
          const contentLead=punct?punct[0].length:0;
          const contentText=rest.slice(contentLead);
          const contentStart=tailAbsStart+speechTail[0].length+contentLead;
          const contentSpan=mkSpan(cue.text,contentStart,contentStart+contentText.length);
          const stance=stanceOf(contentText,contentSpan.start,cue);
          const inherited:LabelLink|null=relay??(carrier?{...carrier}:null);
          const nodePath=[...basePath,90];
          const nodeId=`${cue.id}#${nodePath.join('.')}`;
          const node:LayerUtterance={
            id:nodeId,scene:scene.id,cue:cue.id,path:nodePath,depth:nodePath.length,
            kind:'trailing-statement',role:inherited?.role??'unknown',
            speakerLabel:inherited?.label??null,speakerEntity:inherited?.entityId??null,
            speakerSpan:inherited?.span??null,speakerResolved:Boolean(inherited),
            frame:frameAbs,frameVerb:verb,content:contentSpan,quoteFull:null,quoteMarks:null,
            stance:stance.stance,stanceMarkers:stance.markers,parent:editorId,children:[],
            relay,carrier,medium:null,relation:null,names:[],citations:[],
            status:inherited?'mapped':'return-editor',
            returnReason:inherited?null:'尾部声明找不到可继承的说话人，该层退回编辑',
            note:'引号后的同句声明，立场只归属声明者，不回改引号内原话的立场'
          };
          utterances.push(node);editorNode.children.push(nodeId);
          occurrences.push({word:node.speakerLabel??frameAbs.quote,entityId:node.speakerEntity,kind:'speaker',
            span:node.speakerSpan??frameAbs,nodeId,path:nodePath,placement:'frame'});
          if (node.status==='return-editor') returns.push({utterance:nodeId,reason:node.returnReason!,span:contentSpan});
        } else {
          const tailBody=tail.replace(/^[，,、：:\s]+/,'');
          const tailLead=tail.length-tailBody.length;
          const contentSpan=mkSpan(cue.text,tailAbsStart+tailLead,tailAbsStart+tailLead+tailBody.length);
          const extracted=relationInSpan(work,scene,cue,contentSpan,tailBody,year,
            `${cue.id}#${[...basePath,91].join('.')}`,[...basePath,91],'content');
          const stance=stanceOf(tailBody,contentSpan.start,cue);
          const nodePath=[...basePath,91];
          const nodeId=`${cue.id}#${nodePath.join('.')}`;
          const citations=extracted?bindCitations(work,extracted.relation)
            .map(b=>({...b,link:linkOf(tailBody,b.span.quote)})):[];
          const node:LayerUtterance={
            id:nodeId,scene:scene.id,cue:cue.id,path:nodePath,depth:nodePath.length,
            kind:'flat-statement',role:'editor',speakerLabel:'编辑',speakerEntity:null,speakerSpan:null,
            speakerResolved:true,frame:null,frameVerb:null,content:contentSpan,quoteFull:null,quoteMarks:null,
            stance:extracted?('asserted' as LayerStance):stance.stance,
            stanceMarkers:stance.markers,parent:editorId,children:[],relay:null,carrier:null,medium:null,
            relation:extracted?.relation??null,names:extracted?.occurrences??[],citations,
            status:'mapped',returnReason:null,
            note:'同句中未被转引的独立事项，与内层引语分开核对'
          };
          utterances.push(node);editorNode.children.push(nodeId);
          for (const occ of node.names) occurrences.push(occ);
        }
      }
      cursorRel=q.closeAt!+1;
    });
  });

  const seenOcc=new Set<string>();
  const dedupOcc=occurrences.filter(o=>{
    // 同一坐标、同一实体、同一层路径只保留一条（帧语登记先于话题扫描，优先保留 frame）
    const k=[o.word,o.span.start,o.span.end,o.entityId,o.path.join('.')].join('|');
    if (seenOcc.has(k)) return false;
    seenOcc.add(k);return true;
  });
  const malformed=allScanned.issues.some(i=>i.kind==='unclosed-quote')||segments.some(c=>c.malformed);
  return {scene:scene.id,cue:cue.id,original:mkSpan(cue.text,0,cue.text.length),
    malformed,delimiterIssues:allScanned.issues,
    utterances,occurrences:dedupOcc,returns};
}

/* ------------------------------------------------------------------ */
/* CLI 入口                                                             */
/* ------------------------------------------------------------------ */

export function layerReport(desk:Desk,raw:unknown):LayerReport{
  const d=fields(raw,[],['scene','cue']);
  const scene=d.scene===undefined?undefined:ref(d.scene,'场景');
  const cue=d.cue===undefined?undefined:ref(d.cue,'字幕');
  if (scene) requireValue(desk.work.scenes.some(s=>s.id===scene),'scene','找不到场景',404);
  if (cue) requireValue(desk.work.scenes.some(s=>s.cues.some(c=>c.id===cue)),'cue','找不到字幕',404);
  const report=buildLedger(desk.work,{scene,cue});
  const rest={...report,deskFingerprint:desk.fingerprint};
  return {...rest,digest:digest(rest)};
}

/* ------------------------------------------------------------------ */
/* 两版核对单之间的引证变更                                             */
/* ------------------------------------------------------------------ */

function indexLedger(desk:Desk){
  const report=buildLedger(desk.work);
  const byKey=new Map<string,LayerUtterance>();
  const citationKeys=new Map<string,CitationBinding>();
  for (const l of report.scenes) for (const u of l.utterances){
    const key=`${u.scene}/${u.cue}/${u.path.join('.')}`;
    byKey.set(key,u);
    for (const c of u.citations) citationKeys.set(`${key}#${c.attestation}`,c);
  }
  return {report,byKey,citationKeys};
}
function splitCitationKey(key:string):[string,string]{
  const at=key.lastIndexOf('#');
  return [key.slice(0,at),key.slice(at+1)];
}
export function layerDelta(before:Desk,after:Desk):LayerDelta{
  const left=indexLedger(before), right=indexLedger(after);
  const keys=[...new Set([...left.byKey.keys(),...right.byKey.keys()])].sort();
  const utteranceChanges:UtteranceChange[]=[];
  for (const key of keys){
    const b=left.byKey.get(key)??null, a=right.byKey.get(key)??null;
    if (!b||!a){
      utteranceChanges.push({key,cue:(b??a)!.cue,state:!b?'added':'removed',fields:[],before:b,after:a});
      continue;
    }
    const fields:string[]=[];
    const probes:Array<[string,unknown,unknown]>=[
      ['content',[b.content.start,b.content.end,b.content.quote],[a.content.start,a.content.end,a.content.quote]],
      ['speaker',[b.speakerLabel,b.speakerEntity,b.speakerResolved,b.role],[a.speakerLabel,a.speakerEntity,a.speakerResolved,a.role]],
      ['stance',b.stance,a.stance],['status',b.status,a.status],['returnReason',b.returnReason,a.returnReason],
      ['relation',b.relation?[b.relation.kind,b.relation.subject,b.relation.object,b.relation.year,b.relation.predicate.quote]:null,
        a.relation?[a.relation.kind,a.relation.subject,a.relation.object,a.relation.year,a.relation.predicate.quote]:null]
    ];
    for (const [name,bv,av] of probes) if (JSON.stringify(bv)!==JSON.stringify(av)) fields.push(name);
    if (fields.length) utteranceChanges.push({key,cue:b.cue,state:'changed',fields,before:b,after:a});
  }
  const cKeys=[...new Set([...left.citationKeys.keys(),...right.citationKeys.keys()])].sort();
  const citationChanges:CitationChange[]=[];
  let added=0,removed=0,changed=0;
  for (const key of cKeys){
    const b=left.citationKeys.get(key)??null, a=right.citationKeys.get(key)??null;
    const [uKey,attId]=splitCitationKey(key);
    const cue=uKey.split('/')[1]??'';
    let state:CitationChange['state']|null=null;
    if (!b){state='added';added++;}
    else if (!a){state='removed';removed++;}
    else if (b.span.start!==a.span.start||b.span.end!==a.span.end||b.span.quote!==a.span.quote){state='span-moved';changed++;}
    else if (b.sourceDigest!==a.sourceDigest||b.document!==a.document){state='quote-changed';changed++;}
    else if (JSON.stringify(b.link)!==JSON.stringify(a.link)){state='quote-changed';changed++;}
    if (state) citationChanges.push({key,cue,utterance:uKey,attestation:attId,state,before:b,after:a});
  }
  const body={schema:1 as const,beforeFingerprint:before.fingerprint,afterFingerprint:after.fingerprint,
    utteranceChanges,citationChanges,
    summary:{utterancesBefore:left.byKey.size,utterancesAfter:right.byKey.size,
      changed:utteranceChanges.filter(u=>u.state==='changed').length,citationAdded:added,citationRemoved:removed,citationChanged:changed}};
  return {...body,digest:digest(body)};
}
