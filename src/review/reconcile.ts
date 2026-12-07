import type {Desk,Review} from '../model.js';
import {digest} from '../fingerprint.js';
import {fields,ref,requireValue} from '../value.js';
import {assignments,reviewed} from './desk.js';

const identity=(row:Review)=>row.assertion+'/'+row.role;

export function reconcile(left:Desk,right:Desk,raw:unknown){
  const input=fields(raw,['batch','expected']);
  const batch=ref(input.batch,'合并编号');
  requireValue(left.fingerprint===right.fingerprint&&left.fingerprint===input.expected,
    'reconcile-desk','只能合并针对同一台账版本的核对意见');
  const existing=new Map(left.reviews.map(row=>[identity(row),row]));
  const incoming=[];
  const unchanged=[];
  const conflicts=[];
  for (const row of right.reviews){
    const previous=existing.get(identity(row));
    if (!previous) incoming.push(row);
    else if (digest(previous)===digest(row)) unchanged.push(identity(row));
    else conflicts.push({
      assertion:row.assertion,role:row.role,left:previous,right:row,reason:'不同的岗位回单'
    });
  }
  const sameAuthor=new Map(left.reviews.map(row=>[row.assertion+'/'+row.reviewer,row]));
  for (const row of incoming){
    const previous=sameAuthor.get(row.assertion+'/'+row.reviewer);
    if (previous&&previous.role!==row.role){
      conflicts.push({assertion:row.assertion,role:row.role,left:previous,right:row,reason:'两级审阅为同一人员'});
    }
  }
  if (conflicts.length) return {batch,applied:false,unchanged,conflicts,added:[],desk:left,ready:[]};
  const oldStages=new Map(assignments(left).map(row=>[row.check.assertion.id,row.stage]));
  const desk=reviewed(left,incoming);
  const ready=assignments(desk).filter(row=>row.stage==='cleared'&&oldStages.get(row.check.assertion.id)!=='cleared')
    .map(row=>({assertion:row.check.assertion.id,scene:row.check.assertion.scene,cue:row.check.assertion.cue}));
  return {batch,applied:true,unchanged,conflicts,added:incoming.map(identity),desk,ready};
}
