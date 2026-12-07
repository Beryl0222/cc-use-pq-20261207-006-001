import {digest} from '../fingerprint.js';
import type {Attestation,Candidate,Check,Relation,Source,Work} from '../model.js';

export function relationship(row:Relation){
  return [row.kind,row.subject,row.object].join('/');
}
export function referenceIndex(values:Attestation[]){
  const byRelation=new Map<string,Attestation[]>();
  for (const item of values){
    const key=relationship(item);
    const list=byRelation.get(key)??[];
    list.push(item);
    byRelation.set(key,list);
  }
  return byRelation;
}

export function match(assertions:Candidate[],work:Work):Check[]{
  const docs=new Map(work.sources.map(r=>[r.id,r]));
  const table=referenceIndex(work.attestations);
  return assertions.map(assertion=>matchOne(assertion,table,docs));
}
function matchOne(assertion:Candidate,table:ReturnType<typeof referenceIndex>,docs:Map<string,Source>):Check{
  const records=table.get(relationship(assertion))??[];
  const support:Attestation[]=[];
  const contrary:Attestation[]=[];
  const background:Attestation[]=[];
  for (const note of records){
    const source=docs.get(note.document)!;
    if (note.year!==assertion.year||source.kind!=='primary'){
      background.push(note);
    } else if (assertion.layer?.kind==='direct-confirmation'&&note.layer==='hearsay'){
      // 直接确认引文只核对作者本人的确认；同一关系的转引链不作其支持证据
      background.push(note);
    } else if (note.polarity==='supports'){
      support.push(note);
    } else {
      contrary.push(note);
    }
  }
  const state=assertion.view==='fiction'?'fiction':assertion.view!=='asserted'?'nonassertion':
    contrary.length?'contested':support.length?'matched':'unsupported';
  return {assertion,support,contrary,background,state};
}

export function checkIdentity(work:Work,check:Check){
  const documentary=new Map(work.sources.map(d=>[d.id,d]));
  return digest({
    claim:check.assertion,
    state:check.state,
    citations:[...check.support,...check.contrary,...check.background].map(r=>({
      ...r,
      edition:documentary.get(r.document)!.edition,
      textDigest:digest(documentary.get(r.document)!.text)
    }))
  });
}
