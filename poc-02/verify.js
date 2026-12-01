const params=new URLSearchParams(location.search);
const results=[], hits=[], pictures=new Map(), samples=[];
let active;
function check(ok,detail){active.checks++;if(!ok)active.errors.push(detail)}
function same(actual,want,label){check(JSON.stringify(actual)===JSON.stringify(want),label+' '+JSON.stringify(actual)+' expected '+JSON.stringify(want))}
function frame(){return new Promise(resolve=>requestAnimationFrame(resolve))}
function capture(name,g){if(!pictures.has(name))pictures.set(name,g.svg.outerHTML)}
function byType(g,type){return g.symbols.filter(s=>s.type===type&&s.group.querySelector('path,rect,text,polygon'))}
function rect(r){return r.head.getBoundingClientRect()}
function selectAt(r,g,condition){
 r.head.scrollIntoView({block:'nearest',inline:'nearest'});const b=rect(r),x=b.x+b.width/2,y=b.y+b.height/2;
 const found=pick(x,y),logical=g.input.notes.find(n=>n.id===r.id);
 hits.push({case:active.id,condition,part:r.id+'@'+r.at,expected:r.id,found:found?.id??null,foundStart:found?.at??null,origin:logical?.at??null,bar:r.bar+1,row:r.row+1,x,y,left:b.left,top:b.top,width:b.width,height:b.height,scroll:port.scrollLeft});
 check(found?.id===r.id&&found.at===r.at&&b.width>0&&b.height>0,'selection '+condition+' '+r.id+'@'+r.at+' -> '+JSON.stringify(found));
}
function inventory(g){check(g.records.every(r=>r.head.matches('.vf-notehead > path')&&rect(r).width>0),'visible glyph for each event')}
function test(id,work){if(params.has('only')&&(params.get('only')==='functional'?id==='R15':params.get('only')!==id))return;active={id,checks:0,errors:[]};results.push(active);try{work()}catch(e){active.errors.push(e.stack||String(e))}}
function drawCase(k,opts){const g=draw(cases[k],opts);inventory(g);return g}
function check05(){const g=drawCase('R05');capture('R05',g);same(g.records.map(r=>[r.id,r.at,r.end]),[['n0',0,2880],['n1',2880,3840],['n1',3840,4800],['n2',4800,5760],['n3',5760,7680]],'fragments');
 same(byType(g,'tie').map(t=>t.id),['n1'],'tie');const [a,b]=g.records.slice(2,4).map(rect);const chord=g.chordMarks[1].element;
 const pos=new DOMPoint(+chord.getAttribute('x'),+chord.getAttribute('y')).matrixTransform(chord.getScreenCTM());
 const x=((a.left+a.width/2)+(b.left+b.width/2))/2;
 check(Math.abs(pos.x-x)<=2,'chord vs midpoint '+(pos.x-x));same(g.chordMarks.map(c=>c.element.textContent),['G7','C△7'],'chords');
 g.records.filter(r=>!r.rest).forEach(r=>selectAt(r,g,'initial'));
}
function check06(){const g=drawCase('R06');capture('R06',g);
 same(g.records.map(r=>r.at),[0,960,1920,2880],'onsets');
 for(const [index,expected] of [[1,['C#4']],[2,['F#4','Fn4','D#4']]]){
  const r=g.records[index],gr=r.graceNotes.map(n=>n.getSVGElement().querySelector('.vf-notehead > path').getBoundingClientRect()),main=rect(r);
  same(r.grace,expected,'parent '+r.id);check(gr.every((b,i)=>b.width<main.width&&b.right<main.left&&(!i||gr[i-1].right<b.left)),'small heads order '+r.id);
  if(gr.length===3)check(Math.abs(gr[0].y-gr[1].y)<1&&gr[2].y>gr[1].y,'grace pitches');
  same(r.graceNotes.map(n=>n.getModifiers().filter(m=>m instanceof V.Accidental).map(m=>m.type).join('')),expected.map(n=>n[1]),'grace accidentals')
 }
 same(g.records.map(r=>r.n.getModifiers().filter(m=>m instanceof V.Articulation).map(m=>m.type)),[['a>'],['a-'],[],['a.']],'marks');same(byType(g,'slur').map(s=>s.ids),[['n0','n2']],'slur')
}
function check08(){for(const k of ['R08before','R08']){const g=drawCase(k);capture(k,g);const want=k==='R08'?[[2,2,3],[3,2,2]]:[[2,2,3],[2,2,3]];
 same([0,1].map(i=>byType(g,'beam').filter(b=>b.bar===i).map(b=>b.ids.length)),want,'beam breaks');same(g.records.map(r=>r.at),Array.from({length:14},(_,i)=>480*i),'eight-note order')}}
function checkLayout(g,n){same(g.bars.length,n,'bars');same(g.records.filter(r=>!r.rest).length,n*5,'heads');same(g.records.filter(r=>r.rest).length,n*2,'rests');same(byType(g,'triplet').length,n,'triplet glyph groups');same(g.bars.at(-1).end,n*3840,'last tick');
 same(g.records.map(r=>r.id),Array.from({length:n*7},(_,i)=>'n'+i),'reading order')}
async function suite(){
 console.info('JPL_STEP suite '+document.visibilityState);await document.fonts.ready;
 test('R05',check05);test('R06',check06);test('R08',check08);
 test('R01',()=>{for(const k of ['R01','R01bass']){
  const g=drawCase(k);capture(k,g);const stave=g.bars[0].stave;
  // Staff line zero is the top line; half steps are spaces.
  const lines=k==='R01'?[5,4,-1,-2]:[-1,0,5,6];
  same(g.records.map(r=>r.n.getYs()[0]),lines.map(i=>stave.getYForLine(i)),'staff pitch');
  g.records.forEach(r=>selectAt(r,g,k))
 }});
 test('R02',()=>{const g=drawCase('R02');capture('R02',g);for(let i=0;i<12;i++){
 const rs=g.records.filter(r=>r.bar===i);same(rs.length,2**Math.floor(i/2),'count');check(rs.every(r=>r.rest===Boolean(i%2)&&r.n.getDuration()===['w','h','q','8','16','32'][Math.floor(i/2)]),'glyph type '+i)}});
 test('R03',()=>{const g=drawCase('R03');capture('R03',g);checkLayout(g,1);same(g.records.map(r=>r.at),[0,320,640,960,1680,1920,3360],'starts');same(g.records.map(r=>r.n.getModifiers().filter(m=>m instanceof V.Dot).length),[0,0,0,1,0,1,0],'dots')});
 test('R04',()=>{for(const k of ['R04','R04after']){const g=drawCase(k);capture(k,g);g.records.slice(0,2).forEach(r=>selectAt(r,g,k));same(g.records.map(r=>r.at),[0,120,240,480,960],'starts');same(byType(g,'tie').length,0,'ties');check((rect(g.records[0]).y===rect(g.records[1]).y)===(k==='R04after'),'spelling')}})
 const endTicks=[3840,1920,2880,3840,4800,6720,2880,3360,4320,5760];
 meters.forEach((m,i)=>{const k='R07'+String.fromCharCode(97+i);test(k,()=>{const g=drawCase(k);capture(k,g);same(g.records.length,+m.split('/')[0],'count');same(g.bars[0].end,endTicks[i],'end');check(g.bars[0].stave.getModifiers().some(v=>v instanceof V.TimeSignature),'time signature');same(g.records.map(r=>r.at),Array.from({length:g.records.length},(_,j)=>j*endTicks[i]/g.records.length),'starts')})});
 test('R09',()=>{for(const [k,start] of [['R09before',[0,3840,7680]],['R09middle',[0,3840,6720,9600]],['R09',[0,3840,6720,10080]]]){const g=drawCase(k,{width:1280});capture(k,g);same(g.bars.map(b=>b.start),start,'bar starts');if(k==='R09'){same(g.records.map(r=>r.at),[0,3840,6720,7680,9600,10080,11520],'segments');same(byType(g,'tie').map(t=>t.id),['n1','n3'],'tie parents');same(g.bars.at(-1).end,13440,'end')}}});
 test('R10',()=>{for(const p of ['A4','Fn4'])for(let stage=0;stage<4;stage++){const g=draw(keyScore(p,stage));inventory(g);if(stage===3)capture(p==='A4'?'R10':'R10F',g);
 same(g.records.map(r=>r.at),[0,3840,7680],'starts');same(g.records.map(r=>r.n.getYs()[0]),Array(3).fill(g.records[0].n.getYs()[0]),'fixed pitch');
 same(g.bars.map(b=>b.stave.getModifiers().filter(m=>m instanceof V.KeySignature&&m.keySpec==='G').length),[0,stage?1:0,0],'key changes');same(g.records.map(r=>r.n.getModifiers().filter(m=>m instanceof V.Accidental).length),p==='Fn4'&&stage?[0,1,1]:[0,0,0],'naturals')}});
 test('R11',()=>{for(const n of [1,4,8,16])for(const w of [960,640,960]){const g=drawCase('R11x'+n,{width:w});checkLayout(g,n);capture('R11x'+n+'-'+w,g);if(n===16&&w===640)check(g.rows>1,'wrap')}});
 test('R12',()=>{for(const mode of ['wrap','line']){const g=drawCase('R12',{mode});capture('R12-'+mode,g);same(g.records.length,65,'heads');same(g.bars.map(b=>b.start),[0,...Array.from({length:16},(_,i)=>480+3840*i)],'pickup');same(g.bars.at(-1).end,61920,'end');same(g.chordMarks[0].at,58080,'chord');same(g.records.at(-1).mark,'a>','accent');selectAt(g.records.at(-1),g,mode)}});
 test('R13',()=>{for(const width of [960,640]){let last;for(const scale of [1,1.5,.75,1]){const g=drawCase('R13',{width,scale,mode:'line'});same(g.rows,1,'single row');
 const gap=rect(g.records[1]).left-rect(g.records[0]).left;if(last)check((gap-last.gap)*(scale-last.scale)>0,'zoom spacing');last={gap,scale};
 [0,56,111].forEach(i=>selectAt(g.records[i],g,width+'-'+scale));capture('R13-line',g)}const g=drawCase('R13',{width});check(g.rows>1,'return to wrap')}});
 test('R14',()=>{for(const k of ['R05','R04after'])for(const mode of ['wrap','line'])for(const width of [960,640])for(const scale of [.75,1,1.5]){
 const g=drawCase(k,{width,mode,scale,force:mode==='wrap'});g.records.filter(r=>!r.rest).forEach(r=>selectAt(r,g,[k,mode,width,scale].join('-')));
 if(k==='R05'){same(byType(g,'tie').length,mode==='wrap'?2:1,'split tie');if(mode==='wrap')capture('R14-break',g)}
 }
 for(const k of ['R05','R04after']){const g=drawCase(k,{width:165,scale:1.5,mode:'line'});g.records.filter(r=>!r.rest).forEach(r=>selectAt(r,g,k+'-scroll'));check(port.scrollLeft>0,'real scrolling')}
 });
 console.info('JPL_STEP measurement '+document.visibilityState);test('R15',()=>{});if(!params.has('only')||params.get('only')==='R15')for(const mode of ['wrap','line']){for(let i=-3;i<30;i++){try{
 sheet.replaceChildren();const t=performance.now();const g=draw(cases.R15,{mode,width:960});await frame();await frame();const ms=performance.now()-t;
 if(i>=0){samples.push({mode,ms});checkLayout(g,16);check(ms<=1000,'over 1000ms '+ms)} }catch(e){active.errors.push(String(e));break}}}
 const result={browser:navigator.userAgent,viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,visibility:document.visibilityState,version:V.BUILD,results,hits,samples};
 statusBox.textContent=JSON.stringify({results,samples},null,2);
 if(params.has('batch')){for(const [name,svg] of pictures)emit(name,svg);emit('result',JSON.stringify(result));console.info('JPL_FINISHED')}
 else{const blob=new Blob([JSON.stringify(result,null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='POC-02-results.json';a.textContent='結果JSONを保存';statusBox.before(a)}
}
function emit(name,value){const bytes=new TextEncoder().encode(value);for(let i=0;i<bytes.length;i+=4500){console.info('JPL_DATA '+name+' '+btoa(String.fromCharCode(...bytes.slice(i,i+4500))))}}
const statusBox=document.getElementById('status');run.onclick=()=>{run.disabled=true;suite().catch(e=>statusBox.textContent=e.stack)};
if(params.has('batch'))suite().catch(e=>console.error('JPL_FATAL '+e.stack));
