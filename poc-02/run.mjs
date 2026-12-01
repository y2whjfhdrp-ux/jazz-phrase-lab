import {spawn} from 'node:child_process';
import {mkdirSync,existsSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createInterface} from 'node:readline';
const root=fileURLToPath(new URL('.',import.meta.url));
const browsers={Chrome:'C:/Program Files/Google/Chrome/Application/chrome.exe',Edge:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'};
async function verify(name,exe){
 const folder=join(root,'evidence',name);mkdirSync(folder,{recursive:true});
 const profile=tmpdir()+'/jpl-poc02-'+name+'-'+Date.now();
 const args=['--headless=new','--no-first-run','--disable-gpu','--enable-logging=stderr','--window-size=1440,1000','--user-data-dir='+profile];
 if(process.env.JPL_MANAGED_SANDBOX==='1')args.push('--no-sandbox');
 if(process.argv[3]==='functional')args.push('--dump-dom');
 else if(name==='Edge')args.push('--remote-debugging-port=0');
 const page=pathToFileURL(join(root,'index.html')).href+'?batch'+(process.argv[3]?'&only='+encodeURIComponent(process.argv[3]):'');
 args.push(page);
 const child=spawn(exe,args,{windowsHide:true});
 child.stdout.resume();
 const chunks=new Map();let done=false;
 const timeout=setTimeout(()=>child.kill(),120000);
 for await(const line of createInterface({input:child.stderr})){
  const m=line.match(/JPL_DATA ([\w-]+) ([a-zA-Z0-9+/=]+)/);
  if(m){if(!chunks.has(m[1]))chunks.set(m[1],[]);chunks.get(m[1]).push(Buffer.from(m[2],'base64'))}
  if(line.includes('JPL_STEP')||line.includes('JPL_FATAL')||line.includes('Uncaught'))console.error(line);
  if(line.includes('JPL_FINISHED')){done=true;break}
 }
 clearTimeout(timeout);child.kill();if(!done)throw Error(name+' did not finish');
 for(const [key,buffers] of chunks){const data=Buffer.concat(buffers);if(key==='result'){
 const result=JSON.parse(data);writeFileSync(join(folder,process.argv[3]?'results-'+process.argv[3]+'.json':'results.json'),JSON.stringify(result,null,2));
 console.log(name,result.results.map(r=>r.id+' '+(r.errors.length?r.errors.slice(0,2).join(' / '):'OK')).join('\n'));
 }else writeFileSync(join(folder,key+'.svg'),data)}
}
for(const [name,exe] of Object.entries(browsers)){if(process.argv[2]&&process.argv[2]!==name)continue;if(!existsSync(exe)){console.warn(name+' unavailable');continue}await verify(name,exe)}
