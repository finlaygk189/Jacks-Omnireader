import {Worker} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {load} from 'cheerio';
import sanitizeHtml from 'sanitize-html';
import {parseJSON,type DB} from './db';
import {NovelCookieJar,novelRequest,novelUrl,novelRequestIdentity} from './novel-network';
import {STATUS_CODES} from 'node:http';
import {ProviderError} from './providers/http';
import {BoundedCache} from './providers/bounded-cache';
import {NovelScheduler} from './novel-scheduler';
import {SharedAbortableFlights} from './search-flight';
import {novelResponseText} from './novel-compat';
import type {Provider,ProviderInfo,Title,TitleDetail,Chapter} from '../shared/types';
export const LNREADER_CATALOGUE='https://raw.githubusercontent.com/LNReader/lnreader-plugins/plugins/v3.0.0/.dist/plugins.min.json';
import { DEFAULT_NOVEL_EXTENSIONS } from '../shared/novel-sources';
export { DEFAULT_NOVEL_EXTENSIONS } from '../shared/novel-sources';
const languageCode=(lang:string)=>({English:'en',Spanish:'es',French:'fr',German:'de',Russian:'ru',Japanese:'ja',Korean:'ko',Chinese:'zh',Portuguese:'pt',Indonesian:'id',Arabic:'ar',Vietnamese:'vi',ไทย:'th',Türkçe:'tr',Español:'es',Русский:'ru'}[lang.replace(/[\u200e\u200f]/g,'')] || 'und');
export const novelProviderId=(id:string)=>/^lnreader-[a-zA-Z0-9_.-]{1,80}$/.test(id);
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const codeUrl=(value:string)=>/^https:\/\/raw\.githubusercontent\.com\/lnreader\/lnreader-plugins\/plugins\/v3\.0\.0\/\.js\/src\/plugins\/[^?#]+\.js$/i.test(value);
export type NovelExtension={id:string;name:string;site:string;lang:string;version:string;url:string;installed?:boolean;hasUpdate?:boolean;installedVersion?:string};
export class NovelExtensions {
 private catalogueCache=new BoundedCache<NovelExtension[]>(2*1024*1024,1);
 private scheduler=new NovelScheduler();
 private searchCache=new BoundedCache<import('../shared/types').SearchResult>(4*1024*1024,100);
 private catalogueFlight?:Promise<NovelExtension[]>;
 private flights=new Map<string,Promise<any>>();
 private searchFlights=new SharedAbortableFlights<import('../shared/types').SearchResult>();
 private active=0;private workers=new Set<Worker>();private mutating=false;
 private defaultsFlight?:Promise<void>;private defaultsError='';private revision=0;private stopped=false;private stop=new AbortController();
 constructor(private db:DB){}
 status(){return {preparing:!!this.defaultsFlight,revision:this.revision,error:this.defaultsError};}
 ensureDefaults():Promise<void>{
  if(this.stopped)return Promise.resolve();
  if(this.defaultsFlight)return this.defaultsFlight;
  this.defaultsFlight=(async()=>{
   const failures:string[]=[];
   const missing=DEFAULT_NOVEL_EXTENSIONS.filter(id=>!this.db.prepare('SELECT 1 FROM comic_defaults WHERE key=?').get('novels-list-v2:'+id));
   if(missing.length){try{await this.catalogue();}catch(error){this.defaultsError=error instanceof Error?error.message:'Could not load the novel catalogue.';throw error;}}
   for(const id of missing){
    if(this.stopped)break;
    // A retained row with installed=0 records an intentional uninstall.
    if(this.db.prepare('SELECT 1 FROM comic_defaults WHERE key=?').get('novels-list-v2:'+id))continue;
    try{if(!this.db.prepare('SELECT 1 FROM novel_extensions WHERE id=? AND installed=1').get(id))await this.change(id,'install');this.db.prepare('INSERT OR IGNORE INTO comic_defaults(key) VALUES(?)').run('novels-list-v2:'+id);}catch(error){if(!this.stopped)failures.push(`${id}: ${error instanceof Error?error.message:'Setup failed'}`);}
   }
   this.defaultsError=failures.join(' · ');
   if(failures.length)throw new ProviderError(this.defaultsError);
  })().finally(()=>{this.defaultsFlight=undefined;});
  return this.defaultsFlight;
 }
 async catalogue(force=false):Promise<NovelExtension[]>{
  let list=!force?this.catalogueCache.get('catalogue'):undefined;
  if(!list){
   if(!this.catalogueFlight)this.catalogueFlight=(async()=>{
    const r=await fetch(LNREADER_CATALOGUE,{signal:AbortSignal.any([AbortSignal.timeout(15000),this.stop.signal]),redirect:'error'});
    if(!r.ok)throw new ProviderError(`LNReader catalogue unavailable (HTTP ${r.status}).`);
    const reader=r.body!.getReader();const parts:Uint8Array[]=[];let size=0;for(;;){const p=await reader.read();if(p.done)break;size+=p.value.length;if(size>2*1024*1024){await reader.cancel();throw new ProviderError('LNReader catalogue too large.');}parts.push(p.value);}
    const data=JSON.parse(Buffer.concat(parts).toString());
    if(!Array.isArray(data)||data.length>3000)throw new ProviderError('Invalid LNReader catalogue.');
    const rows:NovelExtension[]=data.filter((p:any)=>p.id!=='novelfire'&&typeof p.id==='string'&&/^[a-zA-Z0-9_.-]{1,80}$/.test(p.id)&&typeof p.name==='string'&&typeof p.version==='string'&&typeof p.lang==='string'&&codeUrl(p.url)).map((p:any)=>{return {id:p.id,name:p.name,site:p.site,version:p.version,lang:p.lang,url:p.url};});
    this.catalogueCache.set('catalogue',rows,30*60_000,size*2);return rows;
   })().finally(()=>{this.catalogueFlight=undefined;});
   list=await this.catalogueFlight;
  }
  return list.map(p=>{const row=this.db.prepare('SELECT metadata,installed FROM novel_extensions WHERE id=?').get(p.id);const old=parseJSON<NovelExtension>(row?.metadata,{} as NovelExtension);return {...p,installed:!!row?.installed,installedVersion:row?.installed?old.version:undefined,hasUpdate:!!row?.installed&&old.version!==p.version};});
 }
 infos():ProviderInfo[]{return this.db.prepare('SELECT metadata FROM novel_extensions WHERE installed=1').all().map(row=>this.info(parseJSON(row.metadata,{} as NovelExtension)));}
 private info(p:NovelExtension):ProviderInfo{return {id:`lnreader-${p.id}`,name:p.name,description:`${p.name} through the official LNReader plugin catalogue.`,url:p.site,languages:[languageCode(p.lang)],formats:['novel'],supportsOffline:false,enabled:true,priority:DEFAULT_NOVEL_EXTENSIONS.includes(p.id as typeof DEFAULT_NOVEL_EXTENSIONS[number])?10+DEFAULT_NOVEL_EXTENSIONS.indexOf(p.id as typeof DEFAULT_NOVEL_EXTENSIONS[number]):20,language:languageCode(p.lang),health:this.health('lnreader-'+p.id)};}
 private health(provider:string){const row=this.db.prepare('SELECT * FROM novel_source_health WHERE provider=?').get(provider);return row?{successes:Number(row.successes),failures:Number(row.failures),lastSuccess:row.last_success?String(row.last_success):undefined,lastFailure:row.last_failure?String(row.last_failure):undefined}:undefined;}
 private row(provider:string){if(provider==='lnreader-novelfire'){const replacement=this.db.prepare("SELECT * FROM novel_extensions WHERE id='novelphoenix' AND installed=1").get();if(replacement)return replacement;}if(!novelProviderId(provider))throw new ProviderError('Invalid novel extension.',400);const row=this.db.prepare('SELECT * FROM novel_extensions WHERE id=?').get(provider.slice(9));if(!row)throw new ProviderError('Novel extension not found.',404);return row;}
 async execute(code:string,site:string,method:string,args:unknown[],userAgent=novelRequestIdentity.getStore(),signal?:AbortSignal){
  signal?.throwIfAborted();
  const timeoutMs=method==='searchNovels'||method==='popularNovels'?14000:method==='parseChapter'?22000:60000;
  if(this.active>=3)throw new ProviderError('Novel sources are busy. Retry shortly.',429);
  this.active++;
  try{return await new Promise<any>((resolve,reject)=>{
   const worker=new Worker(new URL('./novel-runtime/worker.mjs',import.meta.url),{execArgv:[],workerData:{code,method,args,timeoutMs},resourceLimits:{maxOldGenerationSizeMb:128}});this.workers.add(worker);
   const controller=new AbortController();const cookies=new NovelCookieJar();let finished=false;let requests=0;let ongoing=0;let sourceIssue='';
   const finish=(error?:Error,value?:any)=>{if(finished)return;finished=true;clearTimeout(timer);signal?.removeEventListener('abort',onAbort);controller.abort();this.workers.delete(worker);void worker.terminate();if(error)reject(error);else resolve(value);};
   const onAbort=()=>finish(signal?.reason instanceof Error ? signal.reason : new DOMException('Search cancelled','AbortError'));
   const timer=setTimeout(()=>finish(new ProviderError('Novel plugin timed out. Try again or use another source.')),timeoutMs+1000);
   signal?.addEventListener('abort',onAbort,{once:true});
   if(signal?.aborted)onAbort();
   worker.on('error',error=>finish(new ProviderError(`Novel plugin failed: ${error.message}`)));
   worker.on('exit',()=>{if(!finished)finish(new ProviderError('Novel plugin stopped unexpectedly.'));});
   worker.on('message',async message=>{
    if(finished)return;if(message.error){finish(new ProviderError(sourceIssue || String(message.error).slice(0,300)));return;}if('value'in message){finish(sourceIssue?new ProviderError(sourceIssue):undefined,message.value);return;}
    const {id,request}=message;try{
     if(++requests>180||++ongoing>6)throw new ProviderError('Plugin exceeded its request limit.');
     let result:any;
     if(request.op==='sleep'){await new Promise(done=>setTimeout(done,Math.min(10000,Math.max(0,Number(request.delay)||0))));result=null;}
     else if(request.op==='fetch'){
      const init=request.init||{};if(!['GET','POST','HEAD'].includes(init.method||'GET')|| (init.body!==undefined && (typeof init.body!=='string'||init.body.length>1024*1024)))throw new ProviderError('Unsupported plugin request.');
      if(init.bodyBase64!==undefined&&(typeof init.bodyBase64!=='string'||init.body!==undefined||init.bodyBase64.length>1_398_104||!/^[A-Za-z0-9+/]*={0,2}$/.test(init.bodyBase64)))throw new ProviderError('Invalid binary plugin request.');
      const body=init.bodyBase64===undefined?init.body:Buffer.from(init.bodyBase64,'base64');
      if(body&&Buffer.byteLength(body)>1024*1024)throw new ProviderError('Plugin request is too large.');
      const headers={...init.headers};
      if(userAgent && !Object.keys(headers).some(key=>key.toLowerCase()==='user-agent'))headers['User-Agent']=userAgent;
      const r=await novelRequest(request.url,{...init,headers,body},site,false,controller.signal,cookies);const text=novelResponseText(site,r.body.toString());
      if(new URL(site).hostname==='novelphoenix.com'&&r.status===403)sourceIssue='Novel Phoenix refused this request (HTTP 403). Try opening its website or choose another source.';
      if(new URL(site).hostname==='lightnovelworld.org'&&/<title[^>]*>This site has shut down/i.test(text))sourceIssue='LightNovelWorld has shut down. Choose another novel source.';
      result={text,bodyBase64:r.body.toString('base64'),ok:r.ok,status:r.status,statusText:STATUS_CODES[r.status]||'',url:r.url,headers:r.headers};
     }else throw new ProviderError('Unsupported plugin operation.');
     if(!finished)worker.postMessage({id,result});
    }catch(error){if(!finished)worker.postMessage({id,error:error instanceof Error?error.message:'Source request failed.'});}finally{ongoing--;}
   });
  });}finally{this.active--;}
 }
 async change(id:string,action:'install'|'update'|'uninstall'){
  if(this.mutating)throw new ProviderError('Another novel extension is changing.',409);this.mutating=true;
  try{
   if(action==='uninstall'){this.db.prepare('INSERT OR IGNORE INTO comic_defaults(key) VALUES(?)').run('novels-list-v2:'+id);this.db.prepare('UPDATE novel_extensions SET installed=0 WHERE id=?').run(id);this.revision++;this.searchCache.clear();return;}
   const p=(await this.catalogue()).find(p=>p.id===id);if(!p)throw new ProviderError('Plugin not in the official LNReader catalogue.',404);
   novelUrl(p.site);
   if(action==='update'&&!p.installed)throw new ProviderError('Install this plugin first.',400);
   const r=await fetch(p.url,{signal:AbortSignal.any([AbortSignal.timeout(15000),this.stop.signal]),redirect:'error'});if(!r.ok)throw new ProviderError('Plugin download failed.');
   const reader=r.body!.getReader();const parts:Uint8Array[]=[];let size=0;for(;;){const b=await reader.read();if(b.done)break;size+=b.value.length;if(size>2*1024*1024){await reader.cancel();throw new ProviderError('Plugin too large.');}parts.push(b.value);}
   const code=Buffer.concat(parts).toString();const api=await this.execute(code,p.site,'inspect',[]);
   if(api.id!==p.id||api.version!==p.version||novelUrl(api.site).origin!==novelUrl(p.site).origin)throw new ProviderError('Plugin identity does not match its catalogue entry.');
   this.db.prepare('INSERT INTO novel_extensions VALUES(?,?,?,?,1,?) ON CONFLICT(id) DO UPDATE SET metadata=excluded.metadata,code=excluded.code,checksum=excluded.checksum,installed=1,updated_at=excluded.updated_at').run(id,JSON.stringify(p),code,hash(code),new Date().toISOString());
   this.revision++;this.searchCache.clear();
  }finally{this.mutating=false;}
 }
 async call(provider:string,method:string,args:unknown[],signal?:AbortSignal){
  signal?.throwIfAborted();
  const row=this.row(provider);
  if(!row.installed)throw new ProviderError('Reinstall this novel source to read its chapters.',409);
  if(hash(String(row.code))!==row.checksum)throw new ProviderError('Installed novel plugin checksum failed.');
  const userAgent=novelRequestIdentity.getStore();
  return this.scheduler.run(provider,async()=>{
   signal?.throwIfAborted();
   try {
    const value=await this.execute(String(row.code),parseJSON<NovelExtension>(row.metadata,{} as NovelExtension).site,method,args,userAgent||'',signal);
    signal?.throwIfAborted();
    this.db.prepare('INSERT INTO novel_source_health(provider,successes,last_success) VALUES(?,1,?) ON CONFLICT(provider) DO UPDATE SET successes=successes+1,last_success=excluded.last_success').run(provider,new Date().toISOString());
    return value;
   } catch(error) {
    // Leaving a search is not evidence that the novel source failed.
    if(!signal?.aborted)
     this.db.prepare('INSERT INTO novel_source_health(provider,failures,last_failure) VALUES(?,1,?) ON CONFLICT(provider) DO UPDATE SET failures=failures+1,last_failure=excluded.last_failure').run(provider,new Date().toISOString());
    throw error;
   }
  },signal);
 }
 private media(value:string,site:string){try{const url=novelUrl(new URL(value,site).href).href;const id=hash(url);this.db.prepare('INSERT OR IGNORE INTO novel_media VALUES(?,?)').run(id,url);return `/api/novels/media/${id}`;}catch{return undefined;}}
 async image(id:string){if(!/^[a-f0-9]{64}$/.test(id))throw new ProviderError('Invalid cover.',400);const row=this.db.prepare('SELECT url FROM novel_media WHERE id=?').get(id);if(!row)throw new ProviderError('Cover not found.',404);const r=await novelRequest(String(row.url),{},undefined,true);if(!r.ok||!/^image\/(jpeg|png|gif|webp|avif)(;|$)/i.test(r.headers['content-type']||''))throw new ProviderError('Novel image unavailable.');return r;}
 private saveTitle(provider:string,p:any):Title{
  if(!p||typeof p.path!=='string'||p.path.length>2000||typeof p.name!=='string')throw new ProviderError('Invalid plugin novel result.');
  const meta=parseJSON<NovelExtension>(this.row(provider).metadata,{} as NovelExtension);const sourceId=hash(p.path).slice(0,32);
  const previous=parseJSON<Partial<Title>>(this.db.prepare('SELECT title_json FROM novel_books WHERE provider=? AND id=?').get(provider,sourceId)?.title_json,{});
  const title:Title={...previous,id:`${provider}:${sourceId}`,providerId:provider,sourceId,title:p.name.slice(0,500),altTitles:Array.isArray(p.aliases||p.alternativeTitles||p.altTitles)?(p.aliases||p.alternativeTitles||p.altTitles).filter((v:any)=>typeof v==='string').slice(0,100):previous.altTitles,format:'novel',authors:p.author?String(p.author).split(',').map((s:string)=>s.trim()):previous.authors||[],genres:p.genres?String(p.genres).split(',').map((s:string)=>s.trim()):[],languages:[languageCode(meta.lang)],status:String(p.status||'unknown').toLowerCase(),description:String(p.summary||'').slice(0,200000),coverUrl:p.cover?this.media(p.cover,meta.site):undefined,url:novelUrl(p.resolvedUrl || new URL(p.path,meta.site).href).href};
  this.db.prepare('INSERT INTO novel_books(provider,id,path,title_json) VALUES(?,?,?,?) ON CONFLICT(provider,id) DO UPDATE SET title_json=excluded.title_json').run(provider,sourceId,p.path,JSON.stringify(title));return title;
 }
 private async search(provider:string,options:import('../shared/types').SearchOptions):Promise<import('../shared/types').SearchResult>{
  options.signal?.throwIfAborted();
  if(options.format&&options.format!=='novel')return {titles:[],hasMore:false,errors:[]};
  const key='search:'+provider+':'+JSON.stringify({...options,signal:undefined,refresh:undefined});
  const cached=options.refresh?undefined:this.searchCache.get(key);
  if(cached)return cached;
  const flightKey=options.refresh?`${key}:refresh`:key;
  return this.searchFlights.run(flightKey,options.signal,async sharedSignal=>{
   const data=await this.call(provider,options.query?'searchNovels':'popularNovels',options.query?[options.query,options.page||1]:[options.page||1,options.sort==='latest'],sharedSignal);
   sharedSignal.throwIfAborted();
   if(!Array.isArray(data)||data.length>500)throw new ProviderError('Invalid novel search response.');
   const result={titles:data.map(p=>this.saveTitle(provider,p)),hasMore:data.length>0,errors:[]};
   sharedSignal.throwIfAborted();
   this.searchCache.set(key,result,90000,JSON.stringify(result).length*2);
   return result;
  });
 }
 provider(provider:string):Provider|undefined{
  if(!novelProviderId(provider))return;let row;try{row=this.row(provider);}catch{return;}
  const meta=parseJSON<NovelExtension>(row.metadata,{} as NovelExtension);
  const stored=(id:string)=>this.db.prepare('SELECT * FROM novel_books WHERE provider=? AND id=?').get(provider,id);
  const metadata=async(id:string)=>{const book=stored(id);if(!book)throw new ProviderError('Search for this novel in its source first.',404);return parseJSON<Title>(book.title_json,{} as Title);};
  return {info:this.info(meta),preview:id=>parseJSON<Title|undefined>(stored(id)?.title_json,undefined),metadata,
   search:options=>this.search(provider,options),
   detail:async(id,_language,options)=>{const book=stored(id);if(!book)throw new ProviderError('Novel not found.',404);if(book.detail_json&&!options?.refresh)return parseJSON<TitleDetail>(book.detail_json,{} as TitleDetail);
    const key=`${provider}:${id}`;if(this.flights.has(key))return this.flights.get(key)!;
    const task=(async()=>{const p=await this.call(provider,'parseNovel',[book.path]);const title=this.saveTitle(provider,{...p,path:book.path});if(!Array.isArray(p.chapters)||p.chapters.length>30000)throw new ProviderError('Invalid novel chapter catalogue.');
     const chapters:Chapter[]=Array.from(new Map<string,Chapter>(p.chapters.map((c:any,index:number)=>{if(typeof c.path!=='string'||c.path.length>2000)throw new ProviderError('Invalid novel chapter path.');const sourceId=hash(`${id}\0${c.path}`).slice(0,32);const locked=provider==='lnreader-wuxiaworld'&&String(c.name).endsWith('🔒');const chapter:Chapter={id:`${provider}:${sourceId}`,sourceId,titleId:title.id,title:String(c.name||`Chapter ${index+1}`),number:Number.isFinite(c.chapterNumber)?c.chapterNumber:index+1,numberInferred:!Number.isFinite(c.chapterNumber),language:title.languages[0],group:Array.isArray(c.scanlator)?c.scanlator.join(', '):c.scanlator,readable:!locked,offlineAllowed:false,...(locked?{externalUrl:novelUrl(new URL(c.path,meta.site).href).href,unavailableReason:'This chapter requires access on Wuxiaworld. Open it on the source website.'}:{})};this.db.prepare('INSERT INTO novel_chapters VALUES(?,?,?,?,?) ON CONFLICT(provider,id) DO UPDATE SET chapter_json=excluded.chapter_json').run(provider,sourceId,id,c.path,JSON.stringify(chapter));return [sourceId,chapter];})).values());
     title.chapterCount=chapters.filter(chapter=>chapter.readable).length;this.db.prepare('UPDATE novel_books SET title_json=? WHERE provider=? AND id=?').run(JSON.stringify(title),provider,id);const result={title,chapters};this.db.prepare('UPDATE novel_books SET detail_json=? WHERE provider=? AND id=?').run(JSON.stringify(result),provider,id);return result;})();this.flights.set(key,task);try{return await task;}finally{this.flights.delete(key);}},
   content:async id=>{const row=this.db.prepare('SELECT * FROM novel_chapters WHERE provider=? AND id=?').get(provider,id);if(!row)throw new ProviderError('Chapter not found.',404);const chapter=parseJSON<Chapter>(row.chapter_json,{} as Chapter);if(!chapter.readable)throw new ProviderError(chapter.unavailableReason||'This chapter requires access on the source website.',403);const raw=await this.call(provider,'parseChapter',[row.path]);if(typeof raw==='string'&&!raw.trim())throw new ProviderError('This chapter is unavailable or requires access on the source website.',403);if(typeof raw!=='string'||raw.length>4*1024*1024)throw new ProviderError('Invalid chapter text.');const $=load(raw);$('img').each((_,image)=>{const src=$(image).attr('src');const proxy=src&&this.media(src,meta.site);if(proxy)$(image).attr('src',proxy);else $(image).remove();});return {kind:'text',chapter:parseJSON<Chapter>(row.chapter_json,{} as Chapter),html:sanitizeHtml($.html(),{allowedTags:sanitizeHtml.defaults.allowedTags.concat(['img']),allowedAttributes:{a:['href'],img:['src','alt']},allowedSchemes:['https'],allowProtocolRelative:false})};}
  };
 }
 async close(){this.stopped=true;this.searchFlights.clear();this.scheduler.close();this.stop.abort();for(const worker of this.workers)await worker.terminate();this.workers.clear();await this.defaultsFlight?.catch(()=>{});}
}
