import {prepare,readDesk,reviewQueue,reviewed} from './review/desk.js';
import {dispatch,receive} from './review/package.js';
import {auditScene,compareScope,impact,readiness} from './review/impact.js';
import {publication} from './edition/publish.js';
import {compare} from './edition/compare.js';
import {subtitles} from './edition/subtitles.js';
import {alignBatch} from './nlp/alignment.js';
import {explain} from './nlp/explain.js';
import {docket,librarySearch} from './library/citations.js';
import {indexEntities,sourceDelta} from './library/catalog.js';
import {gate,measure} from './quality/measure.js';

import {reader,editorialOverview} from './edition/reader.js';
import {timeline} from './library/timeline.js';
import {broadcast,castDiff} from './edition/broadcast.js';
import {briefing} from './review/brief.js';
import {regression} from './quality/regression.js';

import {concordance} from './library/concordance.js';
import {releaseRegister,releaseHistory} from './edition/register.js';

import {reconcile} from './review/reconcile.js';
import {layerDelta,layerReport} from './nlp/layers.js';
import {pageGate} from './review/page-gate.js';

type Entry={args:string[];use:(input:unknown[])=>unknown};
export const table={
  import:{args:['作品'],use:([raw])=>prepare(raw)},
  queue:{args:['台账','筛选'],use:([desk,search])=>reviewQueue(readDesk(desk),search)},
  review:{args:['台账','核对决定'],use:([desk,decisions])=>reviewed(readDesk(desk),decisions)},
  dispatch:{args:['台账','核对清单'],use:([desk,query])=>dispatch(readDesk(desk),query)},
  receive:{args:['台账','核对单','回单'],use:([desk,form,replies])=>receive(readDesk(desk),form,replies)},
  publish:{args:['台账','交付计划'],use:([desk,query])=>publication(readDesk(desk),query)},
  subtitles:{args:['台账','字幕参数'],use:([desk,query])=>subtitles(readDesk(desk),query)},
  compare:{args:['旧台账','新台账'],use:([previous,next])=>compare(readDesk(previous),readDesk(next))},
  align:{args:['旧台账','新台账','字幕配对'],use:([previous,next,query])=>alignBatch(readDesk(previous),readDesk(next),query)},
  explain:{args:['台账','定位条件'],use:([desk,query])=>explain(readDesk(desk),query)},
  library:{args:['台账','检索条件'],use:([desk,query])=>librarySearch(readDesk(desk),query)},
  docket:{args:['台账','文献位置'],use:([desk,query])=>docket(readDesk(desk),query)},
  entity:{args:['台账','人物或对象'],use:([desk,query])=>indexEntities(readDesk(desk),query)},
  'source-delta':{args:['旧台账','新台账','文献条件'],use:([previous,next,query])=>sourceDelta(readDesk(previous),readDesk(next),query)},
  scene:{args:['台账','场景'],use:([desk,query])=>auditScene(readDesk(desk),query)},
  scope:{args:['台账','多个场景'],use:([desk,query])=>compareScope(readDesk(desk),query)},
  impact:{args:['台账','文献变动范围'],use:([desk,query])=>impact(readDesk(desk),query)},
  readiness:{args:['台账'],use:([desk])=>readiness(readDesk(desk))},
  measure:{args:['台账','人工标注'],use:([desk,labels])=>measure(readDesk(desk),labels)},
  reader:{args:['台账','读者资料计划'],use:([desk,query])=>reader(readDesk(desk),query)},
  overview:{args:['台账'],use:([desk])=>editorialOverview(readDesk(desk))},
  timeline:{args:['台账','纪年查询'],use:([desk,query])=>timeline(readDesk(desk),query)},
  brief:{args:['台账','审阅简报条件'],use:([desk,query])=>briefing(readDesk(desk),query)},
  broadcast:{args:['台账','播出计划'],use:([desk,query])=>broadcast(readDesk(desk),query)},
  'cast-diff':{args:['旧台账','新台账','旧播出计划','新播出计划'],use:([before,after,oldPlan,newPlan])=>castDiff(readDesk(before),readDesk(after),oldPlan,newPlan)},
  regression:{args:['旧台账','新台账','旧人工标注','新人工标注','标注对应关系'],
    use:([before,after,first,second,policy])=>regression(readDesk(before),readDesk(after),first,second,policy)},
  concordance:{args:['台账','引证反查'],use:([desk,query])=>concordance(readDesk(desk),query)},
  register:{args:['台账','登记册','登记详情'],use:([desk,register,record])=>releaseRegister(readDesk(desk),register,record)},
  'release-history':{args:['登记册','版次条件'],use:([register,query])=>releaseHistory(register,query)},
  reconcile:{args:['原台账','另一份台账','合并登记'],use:([left,right,query])=>reconcile(readDesk(left),readDesk(right),query)},
  layers:{args:['台账','分层核对条件'],use:([desk,query])=>layerReport(readDesk(desk),query)},
  'layer-delta':{args:['旧台账','新台账'],use:([previous,next])=>layerDelta(readDesk(previous),readDesk(next))},
  'page-check':{args:['台账','科普页核对条件'],use:([desk,query])=>pageGate(readDesk(desk),query)},
  gate:{args:['台账','人工标注','核验指标'],use:([desk,labels,policy])=>gate(readDesk(desk),labels,policy)}
} satisfies Record<string,Entry>;
export type Action=keyof typeof table;
export function isAction(v:string):v is Action{
  return Object.hasOwn(table,v);
}
