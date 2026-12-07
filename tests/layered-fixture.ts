import type {Attestation,Cue,Work} from '../src/model.js';
import {span} from '../src/project.js';

/**
 * 分层引述演示的完全虚构作品：
 * 景和二年（822），阮岑、阮峤与史官沈晦、向导、榆渡构成四条情形。
 * 所有文献引文均用 indexOf 定位，坐标在导入时由 project.work 逐字校验。
 */

export interface LayerCase {
  id:string;
  at:number;
  ends:number;
  text:string;
  title:string;
}

export const LAYER_SCENE='credits-notes';

export const layerCases:LayerCase[]=[
  {id:'direct',at:1000,ends:5000,title:'直接确认（史官原信）',
   text:'关于阮岑，史官沈晦在原信中确认：“阮岑到访榆渡”。'},
  {id:'chain',at:6000,ends:11000,title:'两层转引（札记→史官引向导）',
   text:'札记记载：史官引向导的话说‘阮岑到访榆渡’，随即声明这件事尚待查证。'},
  {id:'doubt',at:12000,ends:19000,title:'内层质疑 + 同句独立事项',
   text:'景和二年，札记引史官语：“阮岑到访榆渡？此事尚待查证。”同年，阮峤抵达榆渡，监修津桥。'},
  {id:'missing',at:20000,ends:24000,title:'缺半边引号',
   text:'札记记载：史官引向导的话说‘阮岑到访榆渡'},
  {id:'unclear',at:25000,ends:30000,title:'发言者不清楚（无主引文）',
   text:'札记所录为无主引文：“阮岑到访榆渡”，说话人已不可考。'}
];

function cueOf(c:LayerCase):Cue{
  return {id:c.id,at:c.at,ends:c.ends,form:'note',speaker:null,text:c.text};
}

export function layeredWork():Work{
  const work:Work={
    id:'layered-evidence-desk',
    entities:[
      {id:'ruan',kind:'person',name:'阮岑',aliases:[]},
      {id:'qiao',kind:'person',name:'阮峤',aliases:[]},
      // 沈晦是史官本名；「史官」作为角色称呼由分层帧语解析，不登记为别名，
      // 以免同句帧语中的角色词干扰扁平提取的主语选择。
      {id:'historian',kind:'person',name:'沈晦',aliases:[]},
      {id:'guide',kind:'person',name:'向导',aliases:[]},
      {id:'ferry',kind:'place',name:'榆渡',aliases:[]}
    ],
    years:[{name:'景和',first:821,last:830}],
    sources:[
      {id:'zaji',edition:'jia-ben',credit:'拟造《榆渡札记》甲本',kind:'primary',
        labels:['札记','榆渡札记'],
        text:'景和二年秋，史官沈晦过榆渡，引向导言：“阮岑到访榆渡。”既而曰：“此事尚待查证。”\n同年，阮峤抵达榆渡，监修津桥。'},
      {id:'letter',edition:'yuan-xin',credit:'拟造沈晦《北行原信》',kind:'primary',
        labels:['原信','北行原信','书信'],
        text:'景和二年九月，沈晦自榆渡致书：阮岑到访榆渡，渡口舟楫通畅，可备一问。'}
    ],
    attestations:[],
    scenes:[{id:LAYER_SCENE,title:'片尾史料说明·分层核对',style:'explanation',anchorYear:822,
      cues:layerCases.map(cueOf)}]
  };
  const note=(id:string,kind:Attestation['kind'],subject:string,object:string,year:number,
      document:string,quote:string,layer:Attestation['layer'],
      polarity:Attestation['polarity']='supports'):Attestation=>{
    const source=work.sources.find(d=>d.id===document)!;
    const at=source.text.indexOf(quote);
    if (at<0) throw new Error(`演示引文在 ${document} 中找不到：${quote}`);
    return {id,kind,subject,object,year,document,polarity,layer,span:span(source.text,at,at+quote.length)};
  };
  work.attestations=[
    note('letter-confirm','presence','ruan','ferry',822,'letter','阮岑到访榆渡','direct'),
    note('zaji-guide','presence','ruan','ferry',822,'zaji','阮岑到访榆渡','hearsay'),
    note('zaji-qiao','presence','qiao','ferry',822,'zaji','阮峤抵达榆渡','narrative')
  ];
  return work;
}

/** 编辑补回缺的闭引号（缺半边引号 → 完整引号） */
export function quoteFixedWork():Work{
  const work=layeredWork();
  const cue=work.scenes[0].cues.find(c=>c.id==='missing')!;
  cue.text='札记记载：史官引向导的话说‘阮岑到访榆渡’';
  return work;
}

/** 移动一个逗号：把向导引语外的逗号移到闭引号之内，改变引文覆盖边界 */
export function commaMovedWork():Work{
  const work=layeredWork();
  const cue=work.scenes[0].cues.find(c=>c.id==='chain')!;
  cue.text='札记记载：史官引向导的话说‘阮岑到访榆渡，’随即声明这件事尚待查证。';
  return work;
}

function clock(ms:number):string{
  const h=Math.floor(ms/3_600_000);
  const m=Math.floor(ms/60_000)%60;
  const s=Math.floor(ms/1000)%60;
  const tail=ms%1000;
  const pad=(v:number,n=2)=>String(v).padStart(n,'0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(tail,3)}`;
}

/** 由本地字幕条目生成 SRT 文本（演示用本地字幕文件） */
export function toSrt(cases:LayerCase[]=layerCases):string{
  return cases.map((c,i)=>[
    String(i+1),
    `${clock(c.at)} --> ${clock(c.ends)}`,
    c.text
  ].join('\n')).join('\n\n')+'\n';
}

/** 解析演示 SRT，返回序号、时间与文本，供往返核对 */
export function parseSrt(text:string):Array<{index:number;start:number;end:number;text:string}>{
  const blocks=text.replaceAll('\r\n','\n').trim().split(/\n\n+/);
  return blocks.map(block=>{
    const lines=block.split('\n');
    const index=Number(lines[0]);
    const timing=lines[1];
    const m=/(\d{2}):(\d{2}):(\d{2}),(\d{3}) --> (\d{2}):(\d{2}):(\d{2}),(\d{3})/.exec(timing)!;
    const toMs=(h:string,m:string,s:string,t:string)=>
      Number(h)*3_600_000+Number(m)*60_000+Number(s)*1000+Number(t);
    return {index,start:toMs(m[1],m[2],m[3],m[4]),end:toMs(m[5],m[6],m[7],m[8]),
      text:lines.slice(2).join('\n')};
  });
}
