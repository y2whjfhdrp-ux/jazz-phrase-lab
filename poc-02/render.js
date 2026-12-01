const V=Vex.Flow;
const sheet=document.querySelector('#sheet'),port=document.querySelector('#port');
const durations=new Map([[3840,['w',0]],[2880,['h',1]],[1920,['h',0]],[1440,['q',1]],[960,['q',0]],[720,['8',1]],[480,['8',0]],[320,['8',0]],[240,['16',0]],[120,['32',0]]]);
function spelled(p){const m=/^([A-G])([#bn]?)(\d)$/.exec(p);return [m[1].toLowerCase()+'/'+m[3],m[2]]}
function segmentBars(input){
 let start=0;return input.meters.map((m,i)=>{
  const [a,b]=m.split('/').map(Number),end=start+(i===0&&input.pickup||a*3840/b);
  const parts=input.notes.filter(n=>n.at<end&&n.at+n.len>start).map(n=>({...n,origin:n.at,at:Math.max(n.at,start),end:Math.min(n.at+n.len,end)}));
  const tail=parts.at(-1)?.end??start;if(tail<end)parts.push({pitch:'R',id:'padding-'+i,at:tail,end,origin:tail});
  const bar={i,m,start,end,parts};start=end;return bar;
 });
}
function draw(input,opt={}){
 const {width=960,scale=1,mode='wrap',force=false}=opt;
 port.style.width=(width+2)+'px';sheet.replaceChildren();
 const bars=segmentBars(input),rows=[[]];let used=0;
 bars.forEach(b=>{b.min=Math.max(250,100+b.parts.length*20);if(mode==='wrap'&&used&&(force||used+b.min>width/scale)){rows.push([]);used=0}rows.at(-1).push(b);used+=b.min});
 const wide=Math.max(width/scale,...rows.map(row=>row.reduce((x,b)=>x+b.min,0)));const height=rows.length*158+20;
 const renderer=new V.Renderer(sheet,V.Renderer.Backends.SVG);renderer.resize(wide*scale,height*scale);
 sheet.style.width=wide*scale+'px';const ctx=renderer.getContext();ctx.scale(scale,scale);const svg=sheet.querySelector('svg');
 svg.setAttribute('xmlns','http://www.w3.org/2000/svg');let records=[],symbols=[],chordMarks=[];
 function symbol(type,fn,extra={}){const group=ctx.openGroup(type);fn();ctx.closeGroup();symbols.push({type,group,...extra})}
 rows.forEach((row,ri)=>{let x=2;const total=row.reduce((v,b)=>v+b.min,0);
  row.forEach((b,j)=>{const w=(wide-4)*b.min/total,y=ri*158+32;
   const clef=input.clef||'treble',stave=new V.Stave(x,y,w),key=input.keys?.[b.i]||'C';
   if(!j)stave.addClef(clef);if((!j||key!==input.keys?.[b.i-1])&&key!=='C')stave.addKeySignature(key);
   if(!b.i||b.m!==bars[b.i-1].m)stave.addTimeSignature(b.m);
   if(b.i===bars.length-1)stave.setEndBarType(V.Barline.type.END);
   stave.setContext(ctx).draw();const notes=[],local=[];
   b.parts.forEach(p=>{const rest=p.pitch==='R', [d,dots]=durations.get(p.end-p.at)||[];if(!d)throw Error('Unsupported duration '+(p.end-p.at));
    const [k,acc]=rest?[d==='w'?'d/5':'b/4','']:spelled(p.pitch);
    const n=new V.StaveNote({clef,keys:[k],duration:d+(rest?'r':''),dots,auto_stem:true});
    if(acc&&(acc!=='n'||key!=='C'))n.addModifier(new V.Accidental(acc),0);
    if(dots)V.Dot.buildAndAttach([n],{all:true});
    if(p.mark)n.addModifier(new V.Articulation(p.mark).setPosition(V.Modifier.Position.ABOVE),0);
    if(p.grace){const gs=p.grace.map(pitch=>{const [k,a]=spelled(pitch);const g=new V.GraceNote({keys:[k],duration:'8',slash:false});if(a)g.addModifier(new V.Accidental(a),0);return g});
     const group=new V.GraceNoteGroup(gs,false);if(gs.length>1)group.beamNotes();n.addModifier(group,0);p.graceNotes=gs}
    const rec={...p,bar:b.i,row:ri,n,clef,rest};records.push(rec);local.push(rec);notes.push(n)
   });
   const beams=[],tuplets=[];
   if(b.parts[0]?.end-b.parts[0]?.at===320)tuplets.push(new V.Tuplet(notes.slice(0,3),{num_notes:3,notes_occupied:2,bracketed:true}));
   let groups=input.groups?.[b.i];
   if(!groups&&b.m.endsWith('/8')&&b.parts.every(p=>p.end-p.at===480))groups=b.m==='7/8'?[2,2,3]:Array(b.parts.length/3).fill(3);
   if(groups){let k=0;for(const len of groups){beams.push({obj:new V.Beam(notes.slice(k,k+len)),ids:local.slice(k,k+len).map(p=>p.id)});k+=len}}
   const voice=new V.Voice().setMode(V.Voice.Mode.SOFT).addTickables(notes);
   new V.Formatter().joinVoices([voice]).formatToStave([voice],stave);voice.draw(ctx,stave);
   beams.forEach(v=>symbol('beam',()=>v.obj.setContext(ctx).draw(),{bar:b.i,ids:v.ids}));
   tuplets.forEach(t=>symbol('triplet',()=>t.setContext(ctx).draw(),{bar:b.i}));
   b.stave=stave;x+=w
  })
 });
 for(let i=1;i<records.length;i++){const a=records[i-1],b=records[i];if(a.id!==b.id||a.rest)continue;
  function tie(first,last){symbol('tie',()=>new V.StaveTie({first_note:first,last_note:last,first_indices:[0],last_indices:[0]}).setContext(ctx).draw(),{id:a.id})}
  if(a.row===b.row)tie(a.n,b.n);else{tie(a.n,null);tie(null,b.n)}
 }
 if(input.slur){const [a,b]=input.slur.map(id=>records.find(r=>r.id===id));symbol('slur',()=>new V.Curve(a.n,b.n,{cps:[{x:0,y:12},{x:0,y:12}]}).setContext(ctx).draw(),{ids:input.slur})}
 for(const [at,label] of input.chords||[]){const r=records.find(r=>r.at<=at&&at<r.end);const next=records.find(n=>n.at===r.end&&n.row===r.row);const center=p=>{const box=p.n.getSVGElement().querySelector('.vf-notehead > path').getBBox();return box.x+box.width/2};const x=center(r)+((next?center(next):r.n.getStave().getNoteEndX())-center(r))*(at-r.at)/(r.end-r.at);
  ctx.save();ctx.setFont('Arial',15,'bold');ctx.fillText(label,x,r.row*158+34);ctx.restore();chordMarks.push({at,label,x,element:Array.from(svg.querySelectorAll('text')).at(-1)})}
 for(const r of records){const el=r.n.getSVGElement();r.head=el?.querySelector('.vf-notehead > path');
  if(!r.head)throw Error('missing notehead '+r.id);
  r.head.setAttribute('pointer-events','bounding-box');r.head.dataset.source=r.id;r.head.dataset.start=r.at;r.head.dataset.segment=r.id+'@'+r.at;
  r.head.getBoundingClientRect(); // Force layout before declaring the editing map ready.
 }
 return {input,records,bars,symbols,chordMarks,rows:rows.length,svg};
}
function pick(x,y){const head=document.elementFromPoint(x,y)?.closest('[data-segment]');return head?{id:head.dataset.source,at:+head.dataset.start}:null}
let current;
function controls(){return {width:+widthCtl.value,scale:+zoom.value/100,mode:single.checked?'line':'wrap',force:breakTie.checked}}
function show(){current=draw(cases[example.value],controls());info.textContent=example.value+' ／ '+current.bars.length+'小節 ／ '+current.rows+'段'}
for(const name of Object.keys(cases)){const o=document.createElement('option');o.value=o.textContent=name;example.append(o)}
example.value='R05';go.onclick=show;sheet.onpointerdown=e=>{const p=pick(e.clientX,e.clientY);info.textContent=p?JSON.stringify(p):'符頭の外'};show();
