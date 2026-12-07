import assert from 'node:assert/strict';
import type {Scene,Cue,Work,Attestation,Review} from '../src/model.js';
import {span} from '../src/project.js';
import {assignments,prepare,reviewed} from '../src/review/desk.js';

export function cue(id:string,text:string,at=0,form:Cue['form']='note'):Cue{
  return {id,text,at,ends:at+1200,form,speaker:form==='dialogue'?'ruan':null};
}

export const texts={
  office:'青曦元年，阮岑出任校历使',
  visit:'青曦二年，阮岑抵达榆渡',
  object:'青曦元年，阮岑使用青纹筹',
  held:'青曦元年，阮峤抵达榆渡',
  invented:'在本段演绎中，阮岑携带青纹筹',
  context:'这里的官职名称属于虚构剧本'
};

export function fixture():Work{
  const work:Work={
    id:'green-watch',
    entities:[
      {id:'ruan',kind:'person',name:'阮岑',aliases:[{word:'阮馆主',from:820,through:822}]},
      {id:'qiao',kind:'person',name:'阮峤',aliases:[{word:'阮馆主',from:823,through:830}]},
      {id:'office',kind:'office',name:'校历使',aliases:[]},
      {id:'ferry',kind:'place',name:'榆渡',aliases:[]},
      {id:'rod',kind:'object',name:'青纹筹',aliases:[]}
    ],
    years:[{name:'青曦',first:820,last:830}],
    sources:[
      {id:'journal',edition:'copy-one',credit:'拟造《校历簿》甲叶',kind:'primary',
        text:'青曦元年录：阮岑列校历使。\n次年记其抵榆渡。\n造历时出青纹筹。'},
      {id:'memo',edition:'edition-one',credit:'拟造《过渡札》',kind:'primary',
        text:'青曦二年，阮岑未抵榆渡，舟阻南岸。'},
      {id:'lecture',edition:'print',credit:'拟造配套讲稿',kind:'commentary',
        text:'  此节转述　旧录。  \n书中以 K2  标示青纹筹。'}
    ],
    attestations:[],
    scenes:[
      {id:'annotation',title:'拟造史料说明',style:'explanation',anchorYear:820,cues:[
        cue('office',texts.office,100),
        cue('visit',texts.visit,2000),
        cue('held',texts.held,4000),
        cue('plain',texts.context,6000)
      ]},
      {id:'prop',title:'器物说明',style:'explanation',anchorYear:820,cues:[cue('rod',texts.object,300)]},
      {id:'story',title:'戏剧情景',style:'drama',anchorYear:820,cues:[
        cue('story-one',texts.invented,500,'dialogue'),
        cue('story-two','阮岑抵达榆渡',2500,'narrator')
      ]}
    ]
  };
  const note=(id:string,kind:Attestation['kind'],object:string,year:number,document:string,quote:string,
      polarity:Attestation['polarity']='supports'):Attestation=>{
    const source=work.sources.find(d=>d.id===document)!;
    const at=source.text.indexOf(quote);
    assert.ok(at>=0);
    return {id,kind,object,subject:'ruan',year,document,polarity,span:span(source.text,at,at+quote.length)};
  };
  work.attestations=[
    note('office-record','appointment','office',820,'journal','阮岑列校历使'),
    note('ferry-record','presence','ferry',821,'journal','次年记其抵榆渡'),
    note('ferry-contrary','presence','ferry',821,'memo','阮岑未抵榆渡','contradicts'),
    note('rod-record','use','rod',820,'journal','造历时出青纹筹'),
    note('rod-note','use','rod',820,'lecture','书中以 K2  标示青纹筹')
  ];
  return work;
}

export function deskWith(text:string,properties:Partial<Scene>={}){
  const work=fixture();
  work.scenes=[{id:'one',title:'试验',style:'explanation',anchorYear:820,
    cues:[cue('clip',text)],...properties}];
  return prepare(work);
}

export function marked(desk:ReturnType<typeof prepare>,captions=['office','rod']){
  const records:Review[]=assignments(desk).filter(row=>captions.includes(row.check.assertion.cue))
    .flatMap(row=>decisions(row));
  return reviewed(desk,records);
}

export function decisions(row:ReturnType<typeof assignments>[number]):Review[]{
  return [
    {assertion:row.check.assertion.id,role:'researcher',reviewer:'first',
      disposition:'approve',fingerprint:row.evidence,note:'已核对甲叶位置'},
    {assertion:row.check.assertion.id,role:'advisor',reviewer:'second',
      disposition:'approve',fingerprint:row.evidence,note:'可作科普引用'}
  ];
}
