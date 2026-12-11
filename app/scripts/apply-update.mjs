import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {appendFile,mkdir,mkdtemp,readFile,rename,rm,writeFile,lstat} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {resolve,join,dirname,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';

const items=['app','Start OmniReader.vbs','Stop OmniReader.vbs','LICENSE','README.md'];
const required=['app/package.json','app/packaged.json','app/launch-omnireader.mjs','app/package-lock.json','app/dist/index.html','app/server/index.ts','app/scripts/start-windows.ps1'];
async function waitForExit(pid){
 if(!Number.isSafeInteger(pid)||pid<0||pid===process.pid)throw Error('Invalid application process identifier.');
 if(!pid)return;
 for(let i=0;i<450;i++){
  try{process.kill(pid,0);}catch(error){if(error.code==='ESRCH')return;throw error;}
  await new Promise(done=>setTimeout(done,100));
 }
 throw Error('OmniReader did not stop. Its application files were not replaced.');
}
async function restart(root){
 const child=spawn('wscript.exe',[join(root,'Start OmniReader.vbs')],{cwd:root,detached:true,windowsHide:true,stdio:'ignore',env:{...process.env,OMNIREADER_NO_BROWSER:'1',OMNIREADER_PREFERRED_PORT:process.env.PORT||''}});
 await new Promise((done,reject)=>{child.once('spawn',done);child.once('error',reject);});child.unref();
}
export async function applyUpdate(options,hooks={}){
 const root=resolve(options.installRoot),archive=resolve(options.archive),stage=dirname(archive),ready=resolve(options.ready);
 const log=message=>appendFile(join(stage,'updater.log'),new Date().toISOString()+' '+message+'\n');
 let unpacked,backup,stopped=false;
 const old=[],installed=[];
 const start=hooks.restart||restart;
 const moveFile=hooks.rename||rename;
 const pause=hooks.sleep||(ms=>new Promise(done=>setTimeout(done,ms)));
 async function move(from,to){
  for(let attempt=0;;attempt++){
   try{return await moveFile(from,to);}catch(error){
    if(!['EBUSY','EPERM','EACCES'].includes(error.code))throw error;
    if(attempt>=20)throw Error('Windows is still using the application files. Close any File Explorer or terminal window open inside app/, then start OmniReader and retry. Your library and settings were not replaced.',{cause:error});
    await pause(250);
   }
  }
 }

 await log('Node installer started.');
 try{
  if(!/^\d+\.\d+\.\d+$/.test(options.version)||!/^[a-f0-9]{64}$/i.test(options.hash))throw Error('Invalid update metadata.');
  if(dirname(ready)!==stage)throw Error('Unexpected readiness location.');
  for(const pid of [options.serverPid,options.launcherPid])if(!Number.isSafeInteger(pid)||pid<0||pid===process.pid)throw Error('Invalid application process identifier.');
  const insideApp=relative(join(root,'app'),stage);
  if(!insideApp||(!insideApp.startsWith('..')&&!isAbsolute(insideApp)))throw Error('Update staging must be outside app/.');
  if(!(await lstat(join(root,'app','packaged.json'))).isFile())throw Error('This is not a packaged installation.');
  // Load all ZIP dependencies before moving app/. The portable Node executable
  // and this copied installer both live outside the application being replaced.
  const JSZip=hooks.JSZip||createRequire(join(root,'app','package.json'))('jszip');
  if((await lstat(archive)).size>1024**3)throw Error('Update ZIP is too large.');
  const bytes=await readFile(archive);
  if(createHash('sha256').update(bytes).digest('hex')!==options.hash.toLowerCase())throw Error('Update checksum failed.');
  const zip=await JSZip.loadAsync(bytes);
  const prefix='OmniReader-v'+options.version+'/';
  const entries=Object.values(zip.files);
  if(entries.length>20000)throw Error('Too many update files.');
  const seen=new Set();let declared=0;
  for(const entry of entries){
   const name=entry.unsafeOriginalName||entry.name;
   if(!name.startsWith(prefix)||/[\\:]/.test(name)||[...name].some(char=>char.charCodeAt(0)<32)||name.split('/').some(part=>part==='..'||part==='.'))throw Error('Unsafe ZIP path.');
   const path=name.slice(prefix.length),top=path.split('/')[0];
   if(path&&!items.includes(top))throw Error('Unexpected ZIP content.');
   if((Number(entry.unixPermissions)&0xf000)===0xa000)throw Error('ZIP symlinks are forbidden.');
   if(entry.dir)continue;
   if(!path||seen.has(path.toLowerCase()))throw Error('Duplicate update path.');
   seen.add(path.toLowerCase());
   declared+=Number(entry._data?.uncompressedSize||0);
   if(declared>3*1024**3)throw Error('Extracted update is too large.');
  }
  for(const path of [...required,...items.filter(item=>item!=='app')])if(!zip.file(prefix+path))throw Error('Missing update file: '+path);
  for(const path of ['app/package.json','app/packaged.json']){
   const file=zip.file(prefix+path);if(Number(file._data?.uncompressedSize)>1024*1024)throw Error('Invalid package metadata size.');
   if(JSON.parse(await file.async('string')).version!==options.version)throw Error('Update version mismatch.');
  }
  unpacked=await mkdtemp(join(stage,'unpacked-'+options.version+'-'));
  let total=0;
  for(const entry of entries){
   if(entry.dir)continue;
   const target=join(unpacked,entry.name.slice(prefix.length));await mkdir(dirname(target),{recursive:true});
   let size=0;
   await pipeline(entry.nodeStream('nodebuffer'),new Transform({transform(chunk,_encoding,done){size+=chunk.length;total+=chunk.length;if(size>100*1024**2||total>3*1024**3){done(Error('Extracted update exceeded its size limit.'));return;}done(null,chunk);}}),createWriteStream(target,{flags:'wx'}));
  }
  await log('Update validated and extracted. Waiting for application shutdown.');
  await writeFile(ready,'ready',{flag:'wx'});
  const wait=hooks.waitForExit||waitForExit;
  await wait(options.serverPid);stopped=true;await wait(options.launcherPid);
  backup=await mkdtemp(join(stage,'backup-'+options.version+'-'));
  for(const item of items){try{await move(join(root,item),join(backup,item));old.push(item);}catch(error){if(error.code!=='ENOENT')throw error;}}
  for(const item of items){await move(join(unpacked,item),join(root,item));installed.push(item);}
  await log('Installed v'+options.version+'. User data and settings were retained.');
  await start(root);
 }catch(error){
  await log('FAILED: '+error.message);
  if(old.length){
   for(const item of installed)await rm(join(root,item),{recursive:true,force:true});
   for(const item of old)await move(join(backup,item),join(root,item));
   await log('Restored previous application files.');
  }
  if(stopped)await start(root).catch(async restartError=>{await log('Restart failed: '+restartError.message);});
  throw error;
 }finally{if(unpacked)await rm(unpacked,{recursive:true,force:true});}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await applyUpdate(JSON.parse(process.argv[2]));}catch(error){console.error('OmniReader installer:',error.message);process.exitCode=1;}
}
