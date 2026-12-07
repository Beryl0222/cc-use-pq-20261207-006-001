import {digest} from '../fingerprint.js';
import type {Desk,Scene} from '../model.js';
import {fields,integer,ref,requireValue,selected} from '../value.js';
import {publication} from './publish.js';

const marks=['戏剧演绎','历史说明'] as const;
function clock(milliseconds:number,separator:','|'.'){
  const hours=Math.floor(milliseconds/3600000);
  const minutes=Math.floor(milliseconds/60000)%60;
  const seconds=Math.floor(milliseconds/1000)%60;
  const tail=milliseconds%1000;
  const pad=(v:number,i:number)=>String(v).padStart(i,'0');
  return [pad(hours,2),pad(minutes,2),pad(seconds,2)].join(':')+separator+pad(tail,3);
}
function caption(value:string){
  return value.replaceAll('\r\n','\n').replaceAll('\r','\n').split('\n')
    .map(row=>row.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'))
    .filter(row=>row.trim()).join('\n');
}
function limit(scene:Scene,from:number,through:number){
  const previous=scene.cues.filter(cue=>cue.at<from&&from<cue.ends);
  const next=scene.cues.filter(cue=>cue.at<through&&through<cue.ends);
  requireValue(!previous.length&&!next.length,'partial-caption','裁剪边界与一条完整字幕相交');
}

export function subtitles(desk:Desk,raw:unknown){
  const d=fields(raw,['release','scene','format','from','through'],['shift']);
  const scene=ref(d.scene,'场景');
  const chapter=desk.work.scenes.find(s=>s.id===scene);
  requireValue(chapter,'scene','找不到待导出的场景',404);
  const format=selected(d.format,['srt','vtt'],'字幕格式');
  const from=integer(d.from,0,86400000,'导出起点');
  const through=integer(d.through,from+1,86400000,'导出结束点');
  const shift=integer(d.shift??0,-86400000,86400000,'时轴偏移');
  limit(chapter,from,through);
  const mode=chapter.style==='drama'?'drama':'companion';
  const cut=publication(desk,{release:d.release,mode,scene});
  const exposed=cut.chapters[0].cues.filter(cue=>from<=cue.at&&cue.ends<=through);
  const withheld=cut.rejected.filter(row=>chapter.cues.some(c=>c.id===row.cue&&from<=c.at&&c.ends<=through));
  const rows=exposed.map((row,i)=>{
    const start=row.at-from+shift;
    const stop=row.ends-from+shift;
    requireValue(0<=start&&stop<=86400000,'shift-range','偏移后字幕超过允许的时轴范围');
    const sep=format==='srt'?',':'.';
    const heading=format==='srt'?String(i+1):row.cue;
    const marking=mode==='drama'?marks[0]:marks[1];
    const text=caption(row.text);
    return {
      cue:row.cue,start,end:stop,claims:row.claims.map(f=>f.id),
      block:[heading,clock(start,sep)+' --> '+clock(stop,sep),'['+marking+'] '+text].join('\n')
    };
  });
  const output=(format==='vtt'?'WEBVTT\n\n':'')+rows.map(r=>r.block).join('\n\n')+(rows.length?'\n':'');
  return {scene,edition:cut.edition,format,output,
    manifest:{sha256:digest(output),cut:cut.digest,rows:rows.map(({block,...row})=>row),withheld}};
}
