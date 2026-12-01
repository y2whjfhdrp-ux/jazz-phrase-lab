import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import os from 'node:os';
import {performance} from 'node:perf_hooks';
import {rational,tick} from './time.ts';
import {Score,midi,degree} from './model.mjs';
import {fixtures,meters,rhythmStarts,rhythmLengths} from './fixtures.mjs';

const clocks=[rational,tick], results=[];
const leaves=x=>x && typeof x==='object'?Math.max(1,Object.values(x).reduce((a,v)=>a+leaves(v),0)):1;
// Independent oracle: convert only for inspection, never for candidate arithmetic.
function ticks(x) {
  const [n,d]=Array.isArray(x)?x:[x,960];
  assert(Number.isSafeInteger(n)&&Number.isSafeInteger(d)&&d>0);
  const numerator=BigInt(n)*960n, denominator=BigInt(d);
  assert.equal(numerator%denominator,0n,'nonzero time error on oracle grid');
  return Number(numerator/denominator);
}
function observe(s) {
  const layout=s.layout();
  return {native:s.data,...layout,attacks:s.attacks(layout)};
}
const timeFields=new Set(['at','end','duration','pickup']);
function semantic(value,key='') {
  if(timeFields.has(key) && typeof value!=='boolean') return ticks(value);
  if(key==='heads') return value.map(ticks);
  if(Array.isArray(value))return value.map(v=>semantic(v));
  if(value && typeof value==='object')return Object.fromEntries(
    Object.entries(value).map(([k,v])=>[k,semantic(v,k)]));
  return value;
}
function run(id,t,log) {
  const equal=(a,b,label)=>{assert.deepStrictEqual(a,b,label);log.checks++;};
  function checkpoint(s,label) {
    const before=observe(s), bytes=s.save();
    const restored=Score.restore(t,bytes), after=observe(restored);
    equal(after,before,'round trip: '+label);
    const expected=semantic(before), actual=semantic(after);
    const count=leaves(expected);
    log.comparedLeaves+=count;
    equal(actual,expected,'semantic round trip: '+label);
    log.matchedLeaves+=count;
    const {bars,segments}=after;
    const ids=restored.data.notes.map(n=>n.id);
    equal(new Set(ids).size,ids.length,'duplicate note ID');
    for(const [ref] of restored.data.memos) assert(ids.includes(ref));
    for(const slur of restored.data.slurs) assert(slur.every(x=>ids.includes(x)));
    equal(new Set(segments.map(p=>p.id)).size,segments.length,'duplicate segment ID');
    let cursor=0;
    for(const [i,bar] of bars.entries()) {
      equal(ticks(bar.at),cursor,'bar start');
      for(const p of segments.filter(x=>x.bar===i)) {
        equal(ticks(p.at),cursor,'contiguous segments');
        assert(ticks(p.end)>cursor && ticks(p.end)<=ticks(bar.end));
        assert(ids.includes(p.parent)||p.parent==='padding');
        for(const [link,reverse] of [['next','prev'],['prev','next']]) if(p[link]) {
          const other=segments.find(n=>n.id===p[link]);
          assert(other && other[reverse]===p.id && other.parent===p.parent && p.name!=='R');
          equal(ticks(link==='next'?p.end:other.end),ticks(link==='next'?other.at:p.at),'tie boundary');
        }
        cursor=ticks(p.end);
      }
      equal(cursor,ticks(bar.end),'bar end');
    }
    log.stages.push({label,bars:bars.length,endTick:cursor,attacks:after.attacks.length,
      matched:count,compared:count});
    return restored;
  }
  function parts(s,want) {
    equal(s.layout().segments.map(p=>[p.name,ticks(p.at),ticks(p.end),!!p.prev,!!p.next]),want.map(
      ([name,a,b,prev=false,next=false])=>[name,a,b,prev,next]),'written segments/ties');
  }
  const timeline=s=>s.data.notes.map(n=>[n.id,n.name,ticks(n.at),ticks(n.duration)]);
  const map=e=>e.map(v=>[ticks(v.at),v.value]);
  const edit=(s,mode,at,len,name)=>s.edit(mode,t.from(...at),t.from(...len),name);
  const end=s=>ticks(s.bars().at(-1).end);
  const f=fixtures[id];
  if(id==='M03') {
    for(const [i,input] of f.variants.entries()) {
      const s=checkpoint(Score.create(t,input),'input '+input.meter);
      const [meter,num,step,last]=meters[i];
      const restored=checkpoint(s,'save '+meter);
      equal(restored.bars().map(b=>b.meter),[meter]);equal(end(restored),last);
      equal(timeline(restored),Array.from({length:num},(_,j)=>['n'+j,'C4',j*step,step]));
    }
    return;
  }
  let s=checkpoint(Score.create(t,f),'input');
  const orig=s.save(), before=timeline(s);
  switch(id) {
    case 'M01': case 'M02': {
      equal(s.bars().map(b=>[ticks(b.at),b.pickup]),[[0,true],
        ...Array.from({length:16},(_,i)=>[480+3840*i,false])]);
      equal(end(s),61920);equal(before.at(-1),['n64','F4',60960,960]);
      equal(s.data.notes.at(-1).art,'accent');
      if(id==='M01'){
        s=checkpoint(edit(s,'overwrite',[127,2],[1],'A4'),'overwrite');
        equal(timeline(s).slice(0,-1),before.slice(0,-1));equal(timeline(s).at(-1).slice(1),['A4',60960,960]);
        equal(s.bars().length,17);equal(end(s),61920);
      }else{
        for(let i=0;i<2;i++){
          assert.throws(()=>edit(s,'insert',[127,2],[1],'A4'),/normal measure limit: 16/);
          equal(s.save(),orig,'atomic rejection');
          s=checkpoint(s,'rejected attempt '+(i+1));equal(s.save(),orig);
        }
        log.outcome='rejected twice: normal measure limit';
      }
      equal(map(s.data.chords),[[58080,'G7']]);equal(s.data.memos,[['n63','着地']]);
      break;
    }
    case 'M04': {
      equal(s.bars()[0].heads.map(ticks),[0,960,1920]);
      equal(s.bars()[0].groups,[2,2,3]); s.data.groups[0]=[3,2,2];
      s=checkpoint(s,'regroup');equal(s.bars()[0].heads.map(ticks),[0,1440,2400]);
      equal(s.bars()[0].groups,[3,2,2]);equal(timeline(s),before);
      equal(before.map(n=>n[2]),[0,480,960,1440,1920,2400,2880]);equal(end(s),3360);break;
    }
    case 'M05': {
      s.data.meters.push({at:t.from(4),value:'3/4'});s=checkpoint(s,'3/4');
      equal(s.bars().map(b=>ticks(b.at)),[0,3840,6720,9600]);
      s.data.meters.push({at:t.from(7),value:'7/8'});s=checkpoint(s,'7/8');
      equal(s.bars().map(b=>b.meter),['4/4','3/4','7/8','7/8']);
      equal(s.bars().map(b=>ticks(b.at)),[0,3840,6720,10080]);equal(end(s),13440);
      parts(s,[['C4',0,3840],['D4',3840,6720,false,true],['D4',6720,7680,true],
        ['E4',7680,9600],['F4',9600,10080,false,true],['F4',10080,11520,true],['R',11520,13440]]);
      equal(s.attacks().map(a=>ticks(a.at)),[0,3840,7680,9600]);equal(timeline(s),before);break;
    }
    case 'N01': {
      s=checkpoint(s.repeatRhythm(16),'repeat first bar 16 times');
      equal(end(s),61440);equal(s.data.notes.length,112);
      for(const [j,n] of s.data.notes.entries()){
        const i=j%7, bar=Math.floor(j/7);
        equal([n.name,ticks(n.at),ticks(n.duration)],[
          ['C4','R','D4','Eb4','F4','G4','R'][i],3840*bar+rhythmStarts[i],rhythmLengths[i]]);
        if(i<3)equal([n.ratio,n.tuplet,n.written],['3:2',bar?'t0-'+bar:'t0','eighth']);
        else equal([n.written,n.dots],[['eighth','16th','quarter','eighth'][i-3],[1,0,1,0][i-3]]);
      }break;
    }
    case 'N02': {
      s.data.chords.push({at:t.from(9,2),value:'C△7'});s=checkpoint(s,'chord inside tie');
      parts(s,[['R',0,2880],['B3',2880,3840,false,true],['B3',3840,4800,true],['C4',4800,5760],['R',5760,7680]]);
      equal(map(s.data.chords),[[0,'G7'],[4320,'C△7']]);
      equal(s.attacks().map(a=>[a.name,ticks(a.at),ticks(a.duration),a.chord,degree(a.name,a.chord)]),
        [['B3',2880,1920,'G7',3],['C4',4800,960,'C△7',1]]);
      equal((midi('B3')-midi('G3'))%12,4);break;
    }
    case 'N03': {
      s=checkpoint(s,'ornaments and slur');
      equal(s.data.notes.map(n=>[n.id,n.art??null,(n.grace??[]).map(g=>[g.name,g.written,g.small])]),[
        ['n0','accent',[]],['n1','tenuto',[['C#4','eighth',true]]],
        ['n2',null,['F#4','Fn4','D#4'].map(n=>[n,'eighth',true])],['n3','staccato',[]]]);
      equal(s.data.slurs,[['n0','n2']]);equal(s.attacks().map(a=>ticks(a.at)),[0,960,1920,2880]);
      equal(end(s),3840);break;
    }
    case 'N04': {
      equal(before.map(n=>n[1]),['D#4','Eb4','R','R','C4']);
      equal(before.slice(0,2).map(n=>midi(n[1])),[63,63]);
      s.data.notes[0].name='Eb4';s=checkpoint(s,'respell');
      const after=timeline(s);equal(after.slice(1),before.slice(1));equal(after[0],['n0','Eb4',0,120]);
      equal(after.map(n=>n[2]),[0,120,240,480,960]);equal(after[1][3],120);equal(end(s),3840);
      equal(s.data.notes.at(-1).dots,1);equal(midi(after[0][1]),63);break;
    }
    case 'E01': {
      s=checkpoint(edit(s,'overwrite',[1],[3,2],'F4'),'overwrite');
      parts(s,[['C4',0,960],['F4',960,2400],['D4',2400,2880],['E4',2880,3840]]);
      equal(timeline(s).at(-1),before.at(-1));equal(s.attacks().map(a=>ticks(a.at)),[0,960,2400,2880]);break;
    }
    case 'E02': {
      s=checkpoint(edit(s,'insert',[2],[3,2],'F4'),'insert');
      parts(s,[['C4',0,1920],['F4',1920,3360],['R',3360,3840],['R',3840,4320],['D4',4320,5280],['R',5280,7680]]);
      equal(timeline(s).at(-1),['n2','D4',4320,960]);equal(s.data.memos,[['n2','解決']]);
      equal(map(s.data.chords),[[2880,'G7']]);break;
    }
    case 'E03': {
      for(const len of [3,1]){
        const out=checkpoint(edit(s,'insert',[2],[len],'F4'),'insert '+len);
        parts(out,len===3?[['C4',0,1920],['F4',1920,3840,false,true],['F4',3840,4800,true],['D4',4800,6720],['R',6720,7680]]:
          [['C4',0,1920],['F4',1920,2880],['D4',2880,3840,false,true],['D4',3840,4800,true],['R',4800,7680]]);
        equal(out.attacks().map(a=>[a.name,ticks(a.duration)]),[['C4',1920],['F4',960*len],['D4',1920]]);
        equal(out.data.memos,[['n1','伸ばす']]);equal(out.data.notes.at(-1).id,'n1');
      }break;
    }
    case 'K01': {
      for(let i=1;i<=3;i++){
        if(i===1)s.data.signature.push({at:t.from(4),value:'G major'});
        if(i===2)s.data.analysis.push({at:t.from(8),value:'F major'});
        if(i===3)s.data.base='Eb major';
        s=checkpoint(s,'edit '+i);
        equal(s.data.base,i===3?'Eb major':'Bb major');equal(map(s.data.signature),[[0,'C major'],[3840,'G major']]);
        equal(map(s.data.analysis),i===1?[[0,'D minor']]:[[0,'D minor'],[7680,'F major']]);
        equal(timeline(s),before);equal(map(s.data.chords),[[0,'D-7']]);
        equal(s.data.notes.map(n=>degree(n.name,s.active(s.data.analysis,n.at))),i===1?[5,5,5]:[5,5,3]);
      }break;
    }
    case 'K02': {
      const out=checkpoint(s.transpose('C major'),'temporary transpose'); equal(out.data.base,'C major');
      equal(timeline(out),before.map(([id,,a,d])=>[id,'B4',a,d]));
      equal(map(out.data.signature),[[0,'D major'],[3840,'A major']]);
      equal(map(out.data.analysis),[[0,'E minor'],[7680,'G major']]);
      equal(map(out.data.chords),[[0,'E-7'],[1440,'A7']]);
      equal(checkpoint(s,'original').save(),orig);break;
    }
    default:throw Error('missing oracle '+id);
  }
}
for(const id of Object.keys(fixtures)) for(const clock of clocks) {
  const row={id,method:clock.name,checks:0,matchedLeaves:0,comparedLeaves:0,stages:[],outcome:'success'};
  try { run(id,clock,row);row.pass=true; }
  catch(e){row.pass=false;row.firstMismatch={message:e.message,expected:e.expected,actual:e.actual,stack:e.stack};}
  results.push(row);
  console.log(id,clock.name,row.pass?'PASS':'FAIL '+row.firstMismatch.message);
}
const inputs=clocks.map(t=>Score.create(t,fixtures.M01));
function trial(i) {
  const s=inputs[i],t=s.t;
  const start=performance.now();
  const edited=s.edit('overwrite',t.from(127,2),t.from(1),'A4');
  const bytes=edited.save();
  const out=Score.restore(t,bytes);
  out.layout();
  return {ms:performance.now()-start,bytes:Buffer.byteLength(bytes)};
}
const times=[[],[]],sizes=[];
for(let k=0;k<350;k++)for(const i of [k%2,1-k%2]){
  const sample=trial(i);
  if(k>=50)times[i].push(sample.ms);
  sizes[i]=sample.bytes;
}
const performanceResults=clocks.map((t,i)=>{
  const sorted=times[i].toSorted((a,b)=>a-b);
  return {method:t.name,bytes:sizes[i],medianMs:(sorted[149]+sorted[150])/2,p95Ms:sorted[284]};
});
const output={spec:'0.2',environment:{node:process.version,platform:os.platform(),release:os.release(),arch:os.arch(),cpu:os.cpus()[0]?.model},
  results,benchmark:{warmupPerMethod:50,samplesPerMethod:300,performanceResults}};
writeFileSync(new URL('./results.json',import.meta.url),JSON.stringify(output,null,2)+'\n');
console.log(JSON.stringify({environment:output.environment,performanceResults,
  totals:clocks.map(t=>results.filter(x=>x.method===t.name).reduce((a,r)=>[a[0]+r.checks,a[1]+r.matchedLeaves],[0,0]))}));
if(results.some(r=>!r.pass))process.exitCode=1;
