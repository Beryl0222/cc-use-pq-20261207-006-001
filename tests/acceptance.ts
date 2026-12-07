import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fixture,texts} from './fixture.js';

function exercise(directory:string){
  const file=(name:string)=>join(directory,name+'.json');
  const write=(name:string,body:unknown)=>writeFileSync(file(name),JSON.stringify(body),'utf8');
  const read=(name:string)=>JSON.parse(readFileSync(file(name),'utf8'));
  const run=(command:string,args:string[],output:string)=>{
    const receipt=execFileSync(process.execPath,['dist/src/cli.js',command,...args.map(file),'--out',file(output)],
      {encoding:'utf8'});
    assert.equal(JSON.parse(receipt).created,true);
    return read(output);
  };

  write('work',fixture());
  const beginning=run('import',['work'],'desk');
  write('research-plan',{kind:'researcher',ticket:'stage-one',scene:'annotation'});
  const firstForm=run('dispatch',['desk','research-plan'],'research-form');
  assert.equal(firstForm.rows.length,1);
  const first=firstForm.rows[0];
  assert.equal(first.caption,texts.office);
  const reply={ticket:firstForm.ticket,fingerprint:firstForm.fingerprint,reviewer:'clerk',
    answers:[{assertion:first.assertion,disposition:'approve',note:'逐字核对原档甲页'}]};
  write('research-answer',reply);
  const next=run('receive',['desk','research-form','research-answer'],'research-reviewed');
  assert.equal(next.reviews.length,1);
  assert.equal(next.fingerprint,beginning.fingerprint);

  write('advisor-plan',{kind:'advisor',ticket:'stage-two',scene:'annotation'});
  const advisor=run('dispatch',['research-reviewed','advisor-plan'],'advisor-form');
  assert.equal(advisor.rows[0].evidence,first.evidence);
  write('advisor-answer',{...reply,ticket:advisor.ticket,fingerprint:advisor.fingerprint,reviewer:'historian'});
  const final=run('receive',['research-reviewed','advisor-form','advisor-answer'],'signed-desk');
  assert.equal(final.reviews.length,2);
  assert.equal(final.reviews[1].fingerprint,first.evidence);

  write('publish-args',{release:'pilot',mode:'companion',scene:'annotation'});
  const publication=run('publish',['signed-desk','publish-args'],'edition');
  assert.deepEqual(publication.chapters[0].cues.map((row:{cue:string})=>row.cue),['office','plain']);
  assert.deepEqual(publication.rejected.map((row:{cue:string})=>row.cue),['visit','held']);
  const actual=publication.chapters[0].cues[0].claims[0].evidence[0].span;
  assert.equal(actual.quote,'阮岑列校历使');
  const original=fixture().sources.find(row=>row.id==='journal')!.text;
  assert.equal(original.slice(actual.start,actual.end),actual.quote);

  write('selected-clips',{release:'pilot',captions:[{scene:'annotation',cue:'office'},{scene:'annotation',cue:'visit'}]});
  const reader=run('reader',['signed-desk','selected-clips'],'reading-sheet');
  assert.equal(reader.captions[0].text,texts.office);
  assert.deepEqual(reader.withheld,[{scene:'annotation',cue:'visit'}]);
  assert.ok(!JSON.stringify(reader).includes(texts.visit));
  console.log(JSON.stringify({ok:true,published:publication.chapters[0].cues.length,
    withheld:publication.rejected.length,exactEvidence:actual.quote}));
}
const directory=mkdtempSync(join(tmpdir(),'period-desk-'));
try {
  exercise(directory);
} finally {
  rmSync(directory,{recursive:true,force:true});
}
