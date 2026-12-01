const letters = 'CDEFGAB';
const natural = [0,2,4,5,7,9,11];
function pitch(name) {
  const [, step, accidental, suffix] = /^([A-G])([#bn]?)(.*)$/.exec(name);
  const index = letters.indexOf(step);
  const pc = natural[index] + ({'#':1,b:-1}[accidental] ?? 0);
  return {index, pc, suffix};
}
export function midi(name) {
  const {pc,suffix} = pitch(name);
  return 12*(Number(suffix)+1)+pc;
}
export function degree(note, key) {
  return 1+(pitch(note).index-pitch(key).index+7)%7;
}
function shifted(name, steps, semitones, withOctave=false) {
  const {index,pc,suffix} = pitch(name);
  const next = index+steps, target = next%7;
  const alteration = pc+semitones-natural[target]-12*Math.floor(next/7);
  const accidental = {'-1':'b',0:'',1:'#'}[alteration];
  if (accidental === undefined) throw Error('spelling outside PoC');
  return letters[target]+accidental+(withOctave ? Number(suffix)+Math.floor(next/7) : suffix);
}
export class Score {
  constructor(clock, data) { this.t = clock; this.data = data; }
  static create(t, input) {
    const q = x => t.from(...String(x).split('/').map(Number));
    let at = q(0);
    const notes = input.notes.map(([id,name,length,marks={}]) => {
      const duration = q(length);
      const note = {id,name,at,duration,...marks};
      at = t.add(at,duration);
      return note;
    });
    const timed = rows => rows.map(([at,value])=>({at:q(at),value}));
    return new Score(t,{
      notes, meters: timed([[0,input.meter ?? '4/4']]), pickup:q(input.pickup ?? 0),
      chords:timed(input.chords ?? []), signature:timed(input.signature ?? []),
      analysis:timed(input.analysis ?? []), base:input.base ?? null,
      groups:input.groups ?? {}, memos:input.memos ?? [], slurs:input.slurs ?? []
    });
  }
  save() {return JSON.stringify(this.data);}
  static restore(t, bytes) {return new Score(t,JSON.parse(bytes));}
  copy() {return Score.restore(this.t,this.save());}
  end(n) {return this.t.add(n.at,n.duration);}
  active(events, at) {return events.filter(e=>this.t.cmp(e.at,at)<=0).at(-1)?.value;}
  bars() {
    const {data:s,t}=this;
    const zero=t.from(0), last=this.end(s.notes.at(-1));
    let at=zero, count=0;
    const bars=[];
    while(t.cmp(at,last)<0) {
      const meter=this.active(s.meters,at);
      const [num,den]=meter.split('/').map(Number);
      const pickup=!bars.length && t.cmp(s.pickup,zero)>0;
      if(!pickup && ++count>16) throw new RangeError('normal measure limit: 16');
      const end=t.add(at,pickup?s.pickup:t.from(num*4,den));
      const groups=s.groups[bars.length] ?? (meter==='7/8'?[2,2,3]:[num]);
      let groupAt=at;
      const heads=groups.map(size=>{
        const head=groupAt; groupAt=t.add(groupAt,t.from(size*4,den)); return head;
      });
      bars.push({at,end,meter,pickup,groups,heads});
      at=end;
    }
    return bars;
  }
  layout() {
    const bars=this.bars(), notes=[...this.data.notes], last=this.end(notes.at(-1));
    const end=bars.at(-1).end;
    if(this.t.cmp(last,end)<0)
      notes.push({id:'padding',name:'R',at:last,duration:this.t.sub(end,last)});
    const segments=[], previous=new Map();
    for(const [bar,b] of bars.entries()) for(const n of notes) {
      const at=this.t.cmp(n.at,b.at)>0?n.at:b.at;
      const stop=this.end(n);
      const end=this.t.cmp(stop,b.end)<0?stop:b.end;
      if(this.t.cmp(at,end)>=0) continue;
      const part={id:n.id+'@'+bar, parent:n.id,bar,name:n.name,at,end,prev:null,next:null};
      const prior=previous.get(n.id);
      if(prior && n.name!=='R') {prior.next=part.id;part.prev=prior.id;}
      previous.set(n.id,part); segments.push(part);
    }
    return {bars,segments};
  }
  attacks(layout=this.layout()) {
    const out=[];
    const byId=new Map(layout.segments.map(p=>[p.id,p]));
    for(const s of layout.segments) {
      if(s.name==='R' || s.prev) continue;
      let final=s;
      while(final.next) final=byId.get(final.next);
      out.push({id:s.parent,name:s.name,at:s.at,duration:this.t.sub(final.end,s.at),
        chord:this.active(this.data.chords,s.at) ?? null});
    }
    return out;
  }
  repeatRhythm(count) {
    const out=this.copy(), pattern=out.data.notes;
    const length=this.end(pattern.at(-1));
    let offset=this.t.from(0);
    out.data.notes=[];
    for(let bar=0;bar<count;bar++){
      for(const n of pattern){
        const copy={...n,id:bar===0?n.id:n.id+'-'+bar,at:this.t.add(offset,n.at)};
        if(bar && n.tuplet) copy.tuplet=n.tuplet+'-'+bar;
        out.data.notes.push(copy);
      }
      offset=this.t.add(offset,length);
    }
    out.bars();
    return out;
  }
  edit(mode,at,duration,name) {
    const draft=this.copy(), t=this.t, end=t.add(at,duration), out=[];
    for(const n of draft.data.notes) {
      const stop=this.end(n);
      if(t.cmp(stop,at)<=0) {out.push(n);continue;}
      if(mode==='insert' && t.cmp(n.at,at)>=0) {
        out.push({...n,at:t.add(n.at,duration)});continue;
      }
      if(mode==='overwrite' && t.cmp(n.at,end)>=0) {out.push(n);continue;}
      const left=t.cmp(n.at,at)<0;
      if(left) out.push({...n,duration:t.sub(at,n.at)});
      const cut=mode==='insert'?at:end;
      if(t.cmp(stop,cut)>0)
        out.push({...n,id:left?n.id+'-right':n.id,at:end,duration:t.sub(stop,cut)});
    }
    let id='new';
    while(draft.data.notes.some(n=>n.id===id)) id+='-';
    out.push({id,name,at,duration});
    draft.data.notes=out.sort((a,b)=>t.cmp(a.at,b.at));
    draft.bars(); // Reject the draft before the caller can commit it.
    return draft;
  }
  transpose(target) {
    const out=this.copy(), s=out.data;
    const source=pitch(s.base), dest=pitch(target);
    const steps=(dest.index-source.index+7)%7, semitones=(dest.pc-source.pc+12)%12;
    for(const n of s.notes) if(n.name!=='R') n.name=shifted(n.name,steps,semitones,true);
    for(const e of [...s.chords,...s.signature,...s.analysis])
      e.value=shifted(e.value,steps,semitones);
    s.base=target;
    return out;
  }
}
