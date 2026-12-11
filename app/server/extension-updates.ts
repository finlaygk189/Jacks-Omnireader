import type {DB} from './db';
import type {ComicSources} from './comic-sources';
import type {NovelExtensions} from './novel-extensions';
type Kind='comics'|'novels';
export class ExtensionUpdates {
 private timer?:ReturnType<typeof setInterval>;private running=new Set<Kind>();private stopped=false;
 constructor(private db:DB,private comics:ComicSources,private novels:NovelExtensions,private automaticNovelDefaults=false){}
 status(){return this.db.prepare('SELECT * FROM extension_updates ORDER BY kind').all().map(row=>({kind:String(row.kind),last_checked:row.last_checked,last_error:row.last_error,enabled:!!row.enabled,running:this.running.has(row.kind as Kind)}));}
 set(kind:Kind,enabled:boolean){this.db.prepare('UPDATE extension_updates SET enabled=? WHERE kind=?').run(Number(enabled),kind);}
 start(){const poll=()=>{if(this.stopped)return;for(const row of this.status())if(row.enabled&&!row.running&&(!row.last_checked||Date.now()-Date.parse(String(row.last_checked))>6*3600000))void this.check(row.kind as Kind).catch(()=>{});};this.timer=setInterval(poll,60000);this.timer.unref();poll();}
 async check(kind:Kind){if(this.running.has(kind)||this.stopped)return;this.running.add(kind);
  try{
   if(kind==='comics'){
    if(this.comics.status().phase!=='ready')return;
    const items=await this.comics.catalogue();for(const item of items){if(this.stopped)break;if(item.installed&&item.hasUpdate&&!item.obsolete)await this.comics.changeExtension(item.pkgName,'update');}
   }else{if(this.automaticNovelDefaults)await this.novels.ensureDefaults();const items=await this.novels.catalogue(true);for(const item of items){if(this.stopped)break;if(item.installed&&item.hasUpdate)await this.novels.change(item.id,'update');}}
   if(!this.stopped)this.db.prepare('UPDATE extension_updates SET last_checked=?,last_error=NULL WHERE kind=?').run(new Date().toISOString(),kind);
  }catch(error){if(!this.stopped)this.db.prepare('UPDATE extension_updates SET last_checked=?,last_error=? WHERE kind=?').run(new Date().toISOString(),error instanceof Error?error.message:'Update failed',kind);throw error;}
  finally{this.running.delete(kind);}
 }
 close(){this.stopped=true;clearInterval(this.timer);}
}
