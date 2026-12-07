import type {Cue,Span} from '../model.js';
import {span} from '../project.js';
import {fold} from './discourse.js';
import {fields,integer,ref,requireValue,vector} from '../value.js';
import type {Desk} from '../model.js';

interface Term {
  text:string;
  span:Span;
}
function atoms(cue:Cue):Term[]{
  const result:Term[]=[];
  const expression=/[\u3400-\u9fff]|[\p{Script=Latin}\p{N}]+|[^\s]/gu;
  for (const hit of fold(cue.text).matchAll(expression)){
    const at=hit.index!;
    result.push({text:hit[0].toLowerCase(),span:span(cue.text,at,at+hit[0].length)});
  }
  return result;
}

function layout(left:Term[],right:Term[]){
  const width=right.length+1;
  const table=new Uint16Array((left.length+1)*width);
  for (let i=left.length-1;i>=0;i--){
    for (let j=right.length-1;j>=0;j--){
      table[i*width+j]=left[i].text===right[j].text?table[(i+1)*width+j+1]+1:
        Math.max(table[(i+1)*width+j],table[i*width+j+1]);
    }
  }
  return {table,width};
}
function segments(left:Term[],right:Term[]){
  const {table,width}=layout(left,right);
  const result:Array<{type:'same'|'added'|'removed';left:Span[];right:Span[]}>=[];
  let a=0;
  let b=0;
  function insert(type:'same'|'added'|'removed',left?:Span,right?:Span){
    let row=result.at(-1);
    if (!row||row.type!==type){
      row={type,left:[],right:[]};
      result.push(row);
    }
    if (left) row.left.push(left);
    if (right) row.right.push(right);
  }
  while (a<left.length||b<right.length){
    if (a<left.length&&b<right.length&&left[a].text===right[b].text){
      insert('same',left[a++].span,right[b++].span);
    } else if (b<right.length&&(a===left.length||table[a*width+b+1]>table[(a+1)*width+b])){
      insert('added',undefined,right[b++].span);
    } else {
      insert('removed',left[a++].span);
    }
  }
  return result;
}

function find(desk:Desk,raw:unknown){
  const params=fields(raw,['scene','cue']);
  const scene=ref(params.scene,'场景');
  const target=ref(params.cue,'字幕');
  const cue=desk.work.scenes.find(s=>s.id===scene)?.cues.find(c=>c.id===target);
  requireValue(cue,'caption','找不到要对齐的字幕',404);
  return {scene,cue};
}

function overlap(a:Span,b:Span){
  return a.start<b.end&&b.start<a.end;
}
function touches(desk:Desk,scene:string,cue:string,changes:Span[]){
  return desk.checks.filter(check=>check.assertion.scene===scene&&check.assertion.cue===cue&&
    changes.some(piece=>overlap(piece,check.assertion.span))).map(row=>({
      assertion:row.assertion.id,kind:row.assertion.kind,state:row.state,span:row.assertion.span
    }));
}

export function align(before:Desk,after:Desk,raw:unknown){
  const data=fields(raw,['before','after'],['limit']);
  const left=find(before,data.before);
  const right=find(after,data.after);
  const lo=atoms(left.cue);
  const hi=atoms(right.cue);
  const limit=integer(data.limit??600,1,1000,'单字幕处理词元数');
  requireValue(lo.length<=limit&&hi.length<=limit,'alignment-limit','文本过长，按实际画面分段后再核对');
  const rows=segments(lo,hi);
  const novel=rows.filter(row=>row.type!=='same');
  return {
    before:{scene:left.scene,cue:left.cue.id},after:{scene:right.scene,cue:right.cue.id},
    tokens:{before:lo.length,after:hi.length,shared:rows.filter(r=>r.type==='same').reduce((n,r)=>n+r.left.length,0)},
    changes:rows,
    affectedBefore:touches(before,left.scene,left.cue.id,novel.flatMap(row=>row.left)),
    affectedAfter:touches(after,right.scene,right.cue.id,novel.flatMap(row=>row.right))
  };
}

export function alignBatch(before:Desk,after:Desk,raw:unknown){
  const inputs=vector(raw,1,100,i=>i);
  return inputs.map(row=>align(before,after,row));
}
