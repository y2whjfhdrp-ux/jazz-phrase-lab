// Event times are absolute ticks. IDs are assigned before any bar splitting.
const quarter = 960;
const seq = (pitches, lengths) => pitches.map((pitch,i)=>({pitch, len: Array.isArray(lengths)?lengths[i]:lengths}));
function score(events, meters=['4/4'], options={}) {
  let at=0;
  const notes=events.map((event,i)=>{const n={...event,id:'n'+i,at};at+=n.len;return n});
  return {notes, meters, ...options};
}
const cases={};
cases.R05=score(seq(['R','B3','C4','R'],[2880,1920,960,1920]),['4/4','4/4'],{chords:[[0,'G7'],[4320,'C△7']]});
cases.R06=score([
 {pitch:'C4',len:960,mark:'a>'},{pitch:'D4',len:960,mark:'a-',grace:['C#4']},
 {pitch:'E4',len:960,grace:['F#4','Fn4','D#4']},{pitch:'F4',len:960,mark:'a.'}
],['4/4'],{slur:['n0','n2']});
const seven=['C4','D4','E4','F4','G4','A4','B4'];
cases.R08=score(seq([...seven,...seven],480),['7/8','7/8'],{groups:[[2,2,3],[3,2,2]]});
cases.R01=score(seq(['C4','E4','A5','C6'],960));
cases.R01bass=score(seq(['C4','A3','E2','C2'],960),['4/4'],{clef:'bass'});
cases.R02=score([3840,1920,960,480,240,120].flatMap(len=>['C4','R'].flatMap(p=>seq(Array(3840/len).fill(p),len))),Array(12).fill('4/4'));
const rhythm=seq(['C4','R','D4','Eb4','F4','G4','R'],[320,320,320,720,240,1440,480]);
function repeat(n){return score(Array.from({length:n},()=>rhythm).flat(),Array(n).fill('4/4'))}
cases.R03=repeat(1);
cases.R04=score(seq(['D#4','Eb4','R','R','C4'],[120,120,240,480,2880]));
cases.R04after=score(seq(['Eb4','Eb4','R','R','C4'],[120,120,240,480,2880]));
const meters=['2/2','2/4','3/4','4/4','5/4','7/4','6/8','7/8','9/8','12/8'];
meters.forEach((m,i)=>{const [n,d]=m.split('/').map(Number);cases['R07'+String.fromCharCode(97+i)]=score(seq(Array(n).fill('C4'),3840/d),[m])});
cases.R08before={...cases.R08,groups:[[2,2,3],[2,2,3]]};
const changes=seq(['C4','D4','E4','F4'],[3840,3840,1920,1920]);
cases.R09before=score(changes,Array(3).fill('4/4'));
cases.R09middle=score(changes,['4/4','3/4','3/4','3/4']);
cases.R09=score(changes,['4/4','3/4','7/8','7/8']);
function keyScore(p,stage){return score(seq(Array(3).fill(p),3840),Array(3).fill('4/4'),{keys:stage?['C','G','G']:['C','C','C'],base:stage===3?'Eb':'Bb',analysis:stage>=2?['Dm','Dm','F']:['Dm','Dm','Dm'],chords:[[0,'D-7']]})}
cases.R10=keyScore('A4',3); cases.R10F=keyScore('Fn4',3);
for(const n of [1,4,8,16])cases['R11x'+n]=repeat(n);
cases.R12=score([{pitch:'G3',len:480},...Array.from({length:16},()=>seq(['C4','D4','E4','F4'],960)).flat()],Array(17).fill('4/4'),{pickup:480,chords:[[58080,'G7']]});
cases.R12.notes.at(-1).mark='a>';
cases.R13=cases.R11x16;cases.R14=cases.R05;cases.R15=cases.R11x16;
