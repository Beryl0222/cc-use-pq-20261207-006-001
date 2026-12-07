import {digest} from '../fingerprint.js';
import {ordered} from '../value.js';
import type {Check,Desk} from '../model.js';
import {assignments} from '../review/desk.js';

function positions(desk:Desk){
  return new Map(desk.work.scenes.flatMap(scene=>scene.cues.map(cue=>[scene.id+'/'+cue.id,{scene,cue}] as const)));
}
function describe(before:Desk,after:Desk){
  const left=positions(before);
  const right=positions(after);
  const keys=[...new Set([...left.keys(),...right.keys()])].sort(ordered);
  return keys.map(key=>{
    const before=left.get(key);
    const after=right.get(key);
    if (!before||!after) return {key,change:before?'removed':'added'};
    const previous=before.cue;
    const next=after.cue;
    const changedText=previous.text!==next.text||before.scene.style!==after.scene.style||previous.form!==next.form||previous.speaker!==next.speaker;
    const moved=previous.at!==next.at||previous.ends!==next.ends;
    return {key,change:changedText?'text-or-role':moved?'timing':'same'};
  });
}

function relationKey(check:Check){
  const a=check.assertion;
  return [a.scene,a.cue,a.kind,a.subject,a.object,a.year,a.view].join('/');
}
function byMeaning(desk:Desk){
  const table=new Map<string,ReturnType<typeof assignments>>();
  for (const row of assignments(desk)){
    const key=relationKey(row.check);
    const list=table.get(key)??[];
    list.push(row);
    table.set(key,list);
  }
  return table;
}
export function compare(before:Desk,after:Desk){
  const left=byMeaning(before);
  const right=byMeaning(after);
  const keys=[...new Set([...left.keys(),...right.keys()])].sort(ordered);
  const relations=keys.map(key=>{
    const prev=left.get(key)??[];
    const next=right.get(key)??[];
    const prevIds=prev.map(v=>v.check.assertion.id);
    const nextIds=next.map(v=>v.check.assertion.id);
    const state=!prev.length?'added':!next.length?'removed':
      prev.length!==1||next.length!==1?'ambiguous':
      prev[0].evidence!==next[0].evidence?'evidence-changed':
      prev[0].stage!==next[0].stage?'review-changed':'same';
    return {key,state,before:prevIds,after:nextIds};
  });
  const cues=describe(before,after);
  const changes={
    before:before.fingerprint,after:after.fingerprint,
    cues:cues.filter(row=>row.change!=='same'),relations:relations.filter(row=>row.state!=='same')
  };
  return {...changes,digest:digest(changes)};
}
