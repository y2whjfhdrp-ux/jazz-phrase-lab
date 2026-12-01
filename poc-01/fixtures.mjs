// Durations in the input are quarter-note fractions. Oracle positions are exact ticks.
const seq = rows => rows.map(([name,len,marks],i)=>['n'+i,name,len,marks]);
const full = seq([['G3','1/2'],...Array.from({length:16},()=>['C4','D4','E4','F4'].map(n=>[n,1])).flat()]);
full.at(-1)[3]={art:'accent'};
const limit={notes:full,pickup:'1/2',memos:[['n63','着地']],chords:[['121/2','G7']]};
const basicKeys={notes:seq(Array(3).fill(['A4',4])),base:'Bb major',
  signature:[[0,'C major']],analysis:[[0,'D minor']],chords:[[0,'D-7']]};
const groupNotes=['C4','D4','E4','F4','G4','A4','B4'];
const triplet=seq([['C4','1/3'],['R','1/3'],['D4','1/3'],['Eb4','3/4'],
  ['F4','1/4'],['G4','3/2'],['R','1/2']]);
export const rhythmLengths=[320,320,320,720,240,1440,480];
export const rhythmStarts=[0,320,640,960,1680,1920,3360];
export const meters=[
 ['2/2',2,1920,3840],['2/4',2,960,1920],['3/4',3,960,2880],['4/4',4,960,3840],
 ['5/4',5,960,4800],['7/4',7,960,6720],['6/8',6,480,2880],['7/8',7,480,3360],
 ['9/8',9,480,4320],['12/8',12,480,5760]];
export const fixtures={
 M01:limit,M02:limit,
 M03:{variants:meters.map(([meter,num])=>({meter,notes:seq(Array(num).fill(['C4',
    {'2':'2','4':'1','8':'1/2'}[meter.split('/')[1]]]))}))},
 M04:{meter:'7/8',notes:seq(groupNotes.map(n=>[n,'1/2']))},
 M05:{notes:seq([['C4',4],['D4',4],['E4',2],['F4',2]])},
 N01:{notes:triplet.map(([,name,len],i)=>[
   'n'+i,name,len,i<3?{written:'eighth',ratio:'3:2',tuplet:'t0'}:
   {written:['eighth','16th','quarter','eighth'][i-3],dots:[1,0,1,0][i-3]}])},
 N02:{notes:seq([['R',3],['B3',2],['C4',1],['R',2]]),chords:[[0,'G7']]},
 N03:{notes:seq([['C4',1,{art:'accent'}],['D4',1,{art:'tenuto',grace:['C#4']}],
     ['E4',1,{grace:['F#4','Fn4','D#4']}],['F4',1,{art:'staccato'}]]),
     slurs:[['n0','n2']]},
 N04:{notes:seq([['D#4','1/8'],['Eb4','1/8'],['R','1/4'],['R','1/2'],['C4',3,{written:'half',dots:1}]])},
 E01:{notes:seq([['C4',2],['D4',1],['E4',1]])},
 E02:{notes:seq([['C4',2],['R',1],['D4',1]]),memos:[['n2','解決']],chords:[[3,'G7']]},
 E03:{notes:seq([['C4',2],['D4',2]]),memos:[['n1','伸ばす']]},
 K01:basicKeys,
 K02:{...basicKeys,signature:[[0,'C major'],[4,'G major']],analysis:[[0,'D minor'],[8,'F major']],chords:[[0,'D-7'],['3/2','G7']]}
};
for(const row of fixtures.N03.notes) if(row[3]?.grace)
 row[3].grace=row[3].grace.map(name=>({name,written:'eighth',small:true}));
