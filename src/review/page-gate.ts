import type {Desk,Span} from '../model.js';
import {digest} from '../fingerprint.js';
import {fields,ref,requireValue} from '../value.js';
import {buildLedger,type LayerReport,type LayerUtterance} from '../nlp/layers.js';
import {assignments} from './desk.js';

export interface PageEvidence {
  attestation:string;
  document:string;
  edition:string;
  credit:string;
  layer:'direct'|'hearsay'|'narrative'|null;
  span:Span;
  exact:boolean;
}
export interface PageRelation {
  scene:string;
  cue:string;
  cueText:string;
  assertion:string;
  relation:{kind:string;subject:string;object:string;year:number};
  origin:'editor-flat'|'direct-confirmation';
  reviewers:Array<{role:string;reviewer:string}>;
  layer:{nodeId:string|null;path:number[];role:string;speakerLabel:string|null;stance:string;chain:string[]};
  evidence:PageEvidence[];
}
export interface PageWithhold {
  scene:string;
  cue:string;
  nodeId:string|null;
  relation:string|null;
  reason:string;
  detail:string;
}
export interface PageGateReport {
  schema:1;
  deskFingerprint:string;
  rule:string;
  shown:PageRelation[];
  withheld:PageWithhold[];
  verdict:{pass:boolean;shown:number;withheld:number;cleared:number};
  digest:string;
}

const STANCE_BLOCKS=new Set(['doubt','question','negated','hypothesis','unknown']);
const ROLE_ZH:Record<string,string>={editor:'编辑',notebook:'札记/文献',historian:'史官',guide:'向导',letter:'史官原信',unknown:'出声人不明'};
const STANCE_ZH:Record<string,string>={asserted:'肯定陈述',doubt:'存疑待查',question:'疑问',negated:'否定',hypothesis:'传闻假设',reported:'转述报告',fiction:'演绎虚构',unknown:'立场未明'};

function relationKey(kind:string,subject:string|null,object:string|null,year:number|null){
  return [kind,subject,object,year].join('/');
}
function findCarryingNode(ledger:LayerReport,scene:string,cue:string,key:string,predicateStart:number):LayerUtterance|null{
  const cueLedger=ledger.scenes.find(l=>l.scene===scene&&l.cue===cue);
  if (!cueLedger) return null;
  const candidates=cueLedger.utterances.filter(u=>u.relation&&
    relationKey(u.relation.kind,u.relation.subject,u.relation.object,u.relation.year)===key);
  return candidates.sort((a,b)=>
    Math.abs((a.relation?.predicate.start??-1)-predicateStart)-
    Math.abs((b.relation?.predicate.start??-1)-predicateStart))[0]??null;
}
function chainOf(u:LayerUtterance):string[]{
  const chain=[`编辑层：${u.scene}/${u.cue} 整句转述`];
  if (u.carrier) chain.push(`${ROLE_ZH[u.carrier.role]??u.carrier.role}载体：${u.carrier.label}（${u.carrier.frameText}）`);
  if (u.relay) chain.push(`${ROLE_ZH[u.relay.role]??u.relay.role}引述：${u.relay.label}（${u.relay.frameText}）`);
  if (u.medium) chain.push(`一手载体：${u.medium.label}`);
  chain.push(`发言层：${ROLE_ZH[u.role]??u.role}＝${u.speakerLabel??'不明'}｜立场 ${STANCE_ZH[u.stance]??u.stance}`);
  return chain;
}

export function pageGate(desk:Desk,raw:unknown):PageGateReport{
  const d=fields(raw,[],['scene']);
  const scene=d.scene===undefined?null:ref(d.scene,'场景');
  if (scene) requireValue(desk.work.scenes.some(s=>s.id===scene),'scene','找不到场景',404);
  const ledger:LayerReport=buildLedger(desk.work,{scene:scene??undefined});
  const rows=assignments(desk);
  const docs=new Map(desk.work.sources.map(s=>[s.id,s]));
  const cueTextOf=(sceneId:string,cueId:string)=>
    desk.work.scenes.find(s=>s.id===sceneId)?.cues.find(c=>c.id===cueId)?.text??'';

  const shown:PageRelation[]=[];
  const withheld:PageWithhold[]=[];
  const shownKeys=new Set<string>();

  for (const row of rows){
    const {check,stage,records}=row;
    const a=check.assertion;
    if (scene&&a.scene!==scene) continue;
    const key=relationKey(a.kind,a.subject,a.object,a.year);
    if (stage==='cleared'&&check.state==='matched'){
      const origin=a.layer?.kind==='direct-confirmation'?'direct-confirmation':'editor-flat';
      const node=findCarryingNode(ledger,a.scene,a.cue,key,a.predicate.start);
      const evidence:PageEvidence[]=check.support.map(att=>{
        const source=docs.get(att.document)!;
        return {attestation:att.id,document:att.document,edition:source.edition,credit:source.credit,
          layer:att.layer??null,span:att.span,exact:source.text.slice(att.span.start,att.span.end)===att.span.quote};
      });
      const distinctReviewers=new Set(records.map(r=>r.reviewer));
      const primaryExact=evidence.some(e=>e.exact&&desk.work.sources.find(s=>s.id===e.document)?.kind==='primary');
      const layerOk=!node||(node.status==='mapped'&&node.stance==='asserted'&&
        !(origin==='editor-flat'&&node.kind==='quoted-utterance'&&node.relay));
      if (distinctReviewers.size>=2&&primaryExact&&layerOk){
        shownKeys.add(key+'@'+a.cue);
        shown.push({
          scene:a.scene,cue:a.cue,cueText:cueTextOf(a.scene,a.cue),
          assertion:a.id,relation:{kind:a.kind,subject:a.subject,object:a.object,year:a.year},origin,
          reviewers:records.map(r=>({role:r.role,reviewer:r.reviewer})),
          layer:node?{nodeId:node.id,path:node.path,role:node.role,speakerLabel:node.speakerLabel,stance:node.stance,chain:chainOf(node)}
            :{nodeId:null,path:[],role:a.speaker??'editor',speakerLabel:a.speaker,stance:a.view,chain:['扁平提取的编辑自身陈述']},
          evidence
        });
        continue;
      }
      withheld.push({scene:a.scene,cue:a.cue,nodeId:node?.id??null,relation:key,
        reason:'gate-rejected',detail:`两级通过但页面条件不满足：复核人 ${distinctReviewers.size} 名、一手逐字证据 ${primaryExact}、层级有效 ${layerOk}`});
      continue;
    }
    if (stage!=='cleared'){
      withheld.push({scene:a.scene,cue:a.cue,nodeId:null,relation:key,
        reason:`review-${stage}`,detail:`该关系尚未完成两级核对或证据状态为 ${check.state}`});
    }
  }

  // 台账中每一个发言层都要在页面结论里有去向：带关系的层核对关系，
  // 不带关系但持阻断立场（如「此事尚待查证」）的声明层也要登记扣留原因。
  for (const cueLedger of ledger.scenes){
    for (const u of cueLedger.utterances){
      const key=u.relation?relationKey(u.relation.kind,u.relation.subject,u.relation.object,u.relation.year):null;
      if (key&&shownKeys.has(key+'@'+u.cue)) continue;
      if (withheld.some(w=>w.nodeId===u.id)) continue;
      let reason:string|null=null;
      let detail='该发言层的关系不满足科普页条件';
      if (u.status==='return-editor'){reason='speaker-unresolved-return-editor';detail=u.returnReason??'说话人不明，该层退回编辑';}
      else if (u.status==='malformed'){reason='malformed-quote';detail='引号边界缺失，无法确认引文覆盖范围';}
      else if (STANCE_BLOCKS.has(u.stance)){reason=`inner-stance-${u.stance}`;detail=`该层立场为「${u.stance}」，疑问/否定/存疑不得作为确定关系上页`;}
      else if (u.relation&&u.kind==='quoted-utterance'&&u.relay&&u.role==='guide'){reason='nested-relay-hearsay';detail='关系由外层转述链中的最内层他人说出，编辑未在本层直接确认';}
      else if (u.relation&&u.kind==='quoted-utterance'&&u.role!=='letter'&&u.relay){reason='nested-relay-not-editor-confirmed';detail='内层转引关系，需另有编辑确认或一手直接确认方可上页';}
      else if (u.relation){reason='layer-withheld';}
      if (!reason) continue;
      withheld.push({scene:u.scene,cue:u.cue,nodeId:u.id,relation:key,reason,detail});
    }
  }

  const cleared=rows.filter(r=>r.stage==='cleared').length;
  const verdict={pass:!withheld.some(w=>w.reason==='gate-rejected'),
    shown:shown.length,withheld:withheld.length,cleared};
  const body={schema:1 as const,deskFingerprint:desk.fingerprint,
    rule:'仅当关系经研究员+顾问两级不同人员通过、有逐字一手史料支持，且承载层为编辑自身陈述或一手直接确认时才进入科普页；转引、质疑、缺引号、说话人不明一律扣留该层。',
    shown,withheld,verdict};
  return {...body,digest:digest(body)};
}
