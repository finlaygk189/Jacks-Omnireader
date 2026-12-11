import type {ContentFormat,ProviderInfo,Title} from './types';
// Three catalogue fallbacks can each take ten seconds, plus the MAL queue.
export const CATALOGUE_SEARCH_TIMEOUT_MS=35_000;
export const normalizeSearch=(value:string)=>value.normalize('NFKD').replace(/(?<=\p{L})['’](?=\p{L})/gu,'').replace(/[×✕✖]/g,' x ').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function sourcePreference(source:Pick<ProviderInfo,'id'|'name'|'url'|'priority'>){
 const identity=`${source.name} ${source.url}`.toLowerCase();
 return /mangadot/.test(identity)?0:/comix/.test(identity)?1:/mangafire/.test(identity)?2:/atsumaru/.test(identity)?3:source.id==='mangadex'?1000:4+source.priority;
}
export function automaticSource(source:ProviderInfo,requested?:string|null){return requested&&requested!=='all'?source.id===requested:source.id!=='mangadex';}
/** An unclassified comic must not be silently lost from a comic-format search. */
export function searchFormatMatches(actual:ContentFormat,requested?:string){
 if(!requested||actual===requested)return true;
 return actual==='unknown'&&['manga','manhwa','manhua','webtoon'].includes(requested);
}
type TrackedWork={trackingIds?:Title['trackingIds']};
function conflictingTrackerIds(a:TrackedWork,b:TrackedWork){
 return !!(a.trackingIds?.anilist&&b.trackingIds?.anilist&&a.trackingIds.anilist!==b.trackingIds.anilist)||
  !!(a.trackingIds?.mal&&b.trackingIds?.mal&&a.trackingIds.mal!==b.trackingIds.mal);
}
/** Missing tracker IDs are unknown, not proof that two works are identical. */
export function sameTrackedWork(a:TrackedWork,b:TrackedWork){
 if(conflictingTrackerIds(a,b))return false;
 return !!(a.trackingIds?.anilist&&a.trackingIds.anilist===b.trackingIds?.anilist)||
  !!(a.trackingIds?.mal&&a.trackingIds.mal===b.trackingIds?.mal);
}
/** Automatic opening needs confirmed tracker identity or an exact title/alias match within the same reading medium. */
export function safeAutomaticSourceMatch(
 title:Pick<Title,'title'|'format'|'trackingIds'> & {altTitles?:Title['altTitles']},
 target:{title:string;altTitles?:string[];trackingIds?:Title['trackingIds']},
 format:ContentFormat,
){
 if(conflictingTrackerIds(title,target))return false;
 if((title.format==='novel')!==(format==='novel'))return false;
 if(sameTrackedWork(title,target))return true;
 const targetNames=new Set([target.title,...(target.altTitles||[])].map(normalizeSearch).filter(Boolean));
 return [title.title,...(title.altTitles||[])].some(name=>targetNames.has(normalizeSearch(name)));
}
export function titleRelevance(title:Pick<Title,'title'|'altTitles'>,query:string){
 const term=normalizeSearch(query);if(!term)return 0;
 return Math.min(...[title.title,...title.altTitles||[]].map((value,index)=>{
 const name=normalizeSearch(value);if(name===term)return index?1:0;
 if(name.startsWith(term))return index?3:2;
 if(term.split(' ').every(part=>name.split(' ').some(word=>word.startsWith(part))))return 4;
 if(term.length>=4&&name.includes(term))return 5;
 // A single adjacent transposition is a common typing error, not identity evidence.
 if(term.length>=5&&name.length===term.length){const differences=[...name].flatMap((char,i)=>char!==term[i]?[i]:[]);if(differences.length===2&&differences[1]===differences[0]+1){const [a,b]=differences;if(name[a]===term[b]&&name[b]===term[a])return 6;}}
 // One insertion, deletion or substitution, only for reasonably long whole titles.
 if(term.length>=5&&Math.abs(name.length-term.length)<=1){let a=0,b=0,errors=0;while(a<name.length&&b<term.length){if(name[a]===term[b]){a++;b++;continue;}if(++errors>1)return 99;if(name.length>=term.length)a++;if(term.length>=name.length)b++;}if(errors+Number(a<name.length||b<term.length)<=1)return 6;}
 return 99;
 }));
}
// Jacks-Omnireader: words that mark another edition of the same story, not a different work.
const EDITION_WORDS=new Set(['color','colour','colored','coloured','colors','full','fan','official','digital','edition','remastered','remaster','version','ver','raw','english','eng','uncensored','webtoon','vertical']);
/** 0 = the title itself, 1 = another edition of it, 2 = a different work that extends the title (spin-off, side story). */
export function titleKind(title:Pick<Title,'title'|'altTitles'>,query:string){
 const term=normalizeSearch(query);if(!term)return 0;
 const kinds=[title.title,...title.altTitles||[]].map(value=>{
  const name=normalizeSearch(value);
  if(name===term)return 0;
  if(!name.includes(term))return 2;
  const extra=name.replace(term,' ').split(' ').filter(Boolean);
  return extra.every(word=>EDITION_WORDS.has(word)||/^\d+$/.test(word))?1:2;
 });
 return Math.min(...kinds);
}
export function rankSearchTitles(titles:Title[],query:string,providers:ProviderInfo[]){
 if(!query)return titles;
 const relevance=new Map(titles.map(title=>[title,titleRelevance(title,query)]));
 // Unrelated results are noise once there are plenty of real matches.
 const matching=titles.filter(title=>relevance.get(title)!<99);
 if(matching.length>=6)titles=matching;
 const kind=new Map(titles.map(title=>[title,titleKind(title,query)]));
 // How many sources carry the same name: the main work is usually on most of them.
 const sourcesByName=new Map<string,Set<string>>();
 for(const title of titles){const key=normalizeSearch(title.title);if(!sourcesByName.has(key))sourcesByName.set(key,new Set());sourcesByName.get(key)!.add(title.providerId);}
 const spread=(title:Title)=>sourcesByName.get(normalizeSearch(title.title))?.size||1;
 const sourceById=new Map(providers.map(provider=>[provider.id,provider]));
 const isFailing=(provider?:ProviderInfo)=>{
  const health=provider?.health;
  if(!health?.lastFailure||health.lastSuccess&&health.lastSuccess>=health.lastFailure)return false;
  const elapsed=Date.now()-Date.parse(health.lastFailure);
  return Number.isFinite(elapsed)&&elapsed>=0&&elapsed<10*60_000;
 };
 const preference=(provider?:ProviderInfo)=>provider?sourcePreference(provider):999;
 // Chapters on a rough log scale, so 1,100 vs 1,150 doesn't outrank having a cover.
 const size=(title:Title)=>Math.floor(Math.log2(1+Math.min(title.chapterCount||0,5000)));
 return [...titles].sort((a,b)=>{
  const aSource=sourceById.get(a.providerId),bSource=sourceById.get(b.providerId);
  return relevance.get(a)!-relevance.get(b)!||
   kind.get(a)!-kind.get(b)!||
   Number(isFailing(aSource))-Number(isFailing(bSource))||
   Number(!a.coverUrl)-Number(!b.coverUrl)||
   spread(b)-spread(a)||
   size(b)-size(a)||
   preference(aSource)-preference(bSource)||
   Math.min(b.chapterCount||0,1000)-Math.min(a.chapterCount||0,1000);
 });
}
