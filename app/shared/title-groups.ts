import { normalizeSearch, sourcePreference } from './search-policy';
import type { CatalogueTitle, ProviderInfo, Title } from './types';
const identity = normalizeSearch;
// Sources romanise names differently, reverse family/given names, and append the
// original script in parentheses. Compare creator names independently of these
// display conventions, without fuzzy-matching unrelated creators.
const creatorKey = (name:string) => {
  const plain = name.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
  const latin = plain.match(/[a-z]/) ? plain.replace(/[（(][^）)]*[）)]/g,'').replace(/[^a-z0-9]+/g,' ') : '';
  const parts = (latin || identity(name)).split(' ').filter(Boolean);
  return parts.map(part => part.length > 4 ? part.replace(/ou$/,'o') : part).sort().join(' ');
};
const authors = (title:Title) => title.authors.map(creatorKey).filter(value=>value&&!['unknown','n a','none'].includes(value));
const sameAuthor = (a:Title,b:Title) => {
  const first = authors(a),second = authors(b);
  return first.some(name=>second.includes(name));
};
const conflictingAuthors = (a:Title,b:Title) => authors(a).length>0 && authors(b).length>0 && !sameAuthor(a,b);
const corroboratedComicMetadata = (a:Title,b:Title) => {
  if(identity(a.title)!==identity(b.title))return false;
  // A shared substantial synopsis or original-script alias is extra identity
  // evidence when extensions omit creator IDs; title text alone is not.
  const firstDescription=identity(a.description||''),secondDescription=identity(b.description||'');
  if(firstDescription.length>=100&&firstDescription===secondDescription)return true;
  const original=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
  const originals=new Set((a.altTitles||[]).filter(name=>original.test(name)).map(identity));
  return (b.altTitles||[]).some(name=>original.test(name)&&originals.has(identity(name)));
};
/** Exact aliases and compatible authors only; no fuzzy or transitive title joins. */
export function sameNovel(a:Title,b:Title){
  if(a.format!=='novel'||b.format!=='novel')return false;
  if(a.languages.length&&b.languages.length&&!a.languages.some(language=>b.languages.includes(language)))return false;
  if(a.trackingIds?.anilist&&b.trackingIds?.anilist&&a.trackingIds.anilist!==b.trackingIds.anilist)return false;
  if(a.trackingIds?.mal&&b.trackingIds?.mal&&a.trackingIds.mal!==b.trackingIds.mal)return false;
  const version=(title:Title)=>identity(title.title).match(/\b(web novel|light novel)\b/)?.[1];
  if(version(a)&&version(b)&&version(a)!==version(b))return false;
  const volume=(title:Title)=>title.title.normalize('NFKC').match(/\b(?:vol(?:ume)?|book)\.?\s*(\d+(?:\.\d+)?)/i)?.[1];
  if(volume(a)!==volume(b)&&(volume(a)||volume(b)))return false;
  const aa=authors(a),ba=authors(b);
  if(aa.length&&ba.length&&!aa.some(author=>ba.includes(author)))return false;
  if(a.trackingIds?.anilist&&a.trackingIds.anilist===b.trackingIds?.anilist || a.trackingIds?.mal&&a.trackingIds.mal===b.trackingIds?.mal)return true;
  const aliases=new Set([b.title,...b.altTitles||[]].map(identity));
  return [a.title,...a.altTitles||[]].map(identity).some(name=>aliases.has(name)&&(aa.length&&ba.length || name.length>=12&&name.split(' ').length>=2));
}
export function rankNovelEditions(titles:Title[],providers:ProviderInfo[]=[],manual?:string){
  const score=(title:Title)=>{
    const source=providers.find(source=>source.id===title.providerId);const h=source?.health;
    const failed=!!h?.lastFailure&&Date.now()-Date.parse(h.lastFailure)<10*60_000&&(!h.lastSuccess||h.lastFailure>h.lastSuccess);
    return (title.providerId===manual?1e9:0)+(source&&!source.enabled?-1e7:0)+(failed?-1e6:0)+(h?.lastSuccess&&Date.now()-Date.parse(h.lastSuccess)<3600000?10000:0)+Math.min(title.chapterCount||0,30000)*0.1-(source?.priority??30);
  };
  return [...titles].sort((a,b)=>score(b)-score(a)||a.id.localeCompare(b.id));
}
export function sameComic(a:Title,b:Title,confirmedAliases:string[]=[]){
 if(a.format==='novel'||b.format==='novel')return false;
 if(a.trackingIds?.anilist&&b.trackingIds?.anilist&&a.trackingIds.anilist!==b.trackingIds.anilist)return false;
 if(a.trackingIds?.mal&&b.trackingIds?.mal&&a.trackingIds.mal!==b.trackingIds.mal)return false;
 // A matching tracker ID is stronger than inconsistent source author metadata.
 if(a.trackingIds?.anilist&&a.trackingIds.anilist===b.trackingIds?.anilist||a.trackingIds?.mal&&a.trackingIds.mal===b.trackingIds?.mal)return true;
 // A shared alias cannot turn a sequel or spinoff with an extended title into
 // the original work, even when both credit the same creator.
 const firstTitle=identity(a.title),secondTitle=identity(b.title);
 if(firstTitle!==secondTitle&&(firstTitle.startsWith(`${secondTitle} `)||secondTitle.startsWith(`${firstTitle} `)))return false;
 if(a.format!==b.format&&a.format!=='unknown'&&b.format!=='unknown'){
   // Sources sometimes mislabel manga/manhwa; strong matching creator + title
   // metadata can still identify the same work across their format labels.
   if(!sameAuthor(a,b))return false;
 }
 if(conflictingAuthors(a,b))return false;
 const names=new Set([a.title,...a.altTitles||[]].map(identity));
 if(sameAuthor(a,b)&&[b.title,...b.altTitles||[]].some(name=>names.has(identity(name))))return true;
 if(corroboratedComicMetadata(a,b)&&
   (a.format===b.format||a.format==='unknown'||b.format==='unknown'))return true;
 // Missing source authors are common. Only a catalogue-confirmed name can
 // connect *different* sources without author or tracker evidence.
 const confirmed=new Set(confirmedAliases.map(identity).filter(Boolean));
 // Do not join conflicting known comic formats just because a catalogue name
 // matches: without matching creators, those could be different works.
 if(a.format!==b.format&&a.format!=='unknown'&&b.format!=='unknown')return false;
 return confirmed.size>0 &&
   [a.title,...a.altTitles||[]].some(name=>confirmed.has(identity(name))) &&
   [b.title,...b.altTitles||[]].some(name=>confirmed.has(identity(name)));
}
/** Hide a metadata-only catalogue card when its unambiguous identity is already
 * represented by a readable edition. Preserve tracker and creator safeguards. */
export function sameCatalogueComic(source:Title,catalogue:CatalogueTitle,unambiguousName=false){
  const format = catalogue.format==='NOVEL' ? 'novel' : catalogue.country==='KR' ? 'manhwa' : catalogue.country==='CN' ? 'manhua' : 'manga';
  if(format==='novel')return false;
  const reference:Title={...source,id:`catalogue:${catalogue.id}`,providerId:'catalogue',
    title:catalogue.title,altTitles:catalogue.altTitles,authors:catalogue.authors||[],
    description:catalogue.description||'',format,trackingIds:catalogue.trackingIds};
  // A unique exact catalogue name already confirms the source grouping in search.
  // Use that same evidence when deciding whether to show its metadata card again.
  // Extended edition names and conflicting creators/IDs still go through sameComic.
  const confirmed = unambiguousName && identity(source.title)===identity(catalogue.title)
    ? [catalogue.title] : [];
  return sameComic(source,reference,confirmed);
}
/** Catalogue-confirmed aliases may merge; every member must remain compatible. */
export function groupTitles(titles: Title[], providers:ProviderInfo[]=[], catalogueAliases:string[]=[], preferredSource?: (name: string) => string | undefined): Title[] {
  const known=new Set(catalogueAliases.map(identity));
  titles=titles.flatMap(title=>title.editions||[title]).map(title=>title.format==='novel'&&[title.title,...title.altTitles||[]].some(name=>known.has(identity(name)))?{...title,altTitles:[...new Set([...title.altTitles||[],...catalogueAliases])]}:title);
  // Repeated pages/alias queries may return a richer preview for the same ID.
  // Preserve the IDs, but retain useful aliases and creator metadata from both.
  const byId = new Map<string, Title>();
  for (const title of titles) {
    const key = (title.format === 'novel' ? 'novel:' : 'comic:') + title.id;
    const previous = byId.get(key);
    if (!previous) {
      byId.set(key, title);
      continue;
    }
    const aliases = new Set([...(previous.altTitles || []), title.title, ...(title.altTitles || [])]);
    aliases.delete(previous.title);
    byId.set(key, {
      ...previous, altTitles: [...aliases], authors: previous.authors.length ? previous.authors : title.authors,
      description: previous.description || title.description, coverUrl: previous.coverUrl || title.coverUrl,
      trackingIds: {
        anilist: previous.trackingIds?.anilist ?? title.trackingIds?.anilist,
        mal: previous.trackingIds?.mal ?? title.trackingIds?.mal },
    });
  }
  const groups: Title[][] = [];
  const index = new Map<string, Set<number>>();
  for (const title of byId.values()) {
    const names = [title.title, ...(title.altTitles || [])].map(identity);
    const keys = names.map(name => 'title:' + name);
    if (names.some(name => known.has(name))) keys.push('catalogue');
    if (title.trackingIds?.anilist) keys.push('anilist:' + title.trackingIds.anilist);
    if (title.trackingIds?.mal) keys.push('mal:' + title.trackingIds.mal);
    // Matching groups must share a name, a tracker ID or a catalogue alias.
    // Keep insertion order and check every edition to avoid transitive matches.
    const candidates = new Set<number>();
    for (const key of keys) for (const id of index.get(key) || []) candidates.add(id);
    const name = names[0];
    const match = [...candidates].sort((a,b) => a-b).find(id => {
      return groups[id].every(other => {
        const sameSource = title.providerId === other.providerId;
        if (title.format === 'novel') {
          // Allow distinct IDs from one novel source only for confirmed alternate names.
          const otherName = identity(other.title);
          if (sameSource && (name === otherName || !known.has(name) || !known.has(otherName))) return false;
          return sameNovel(title, other);
        }
        if (!sameSource) return sameComic(title, other, catalogueAliases);
        if (name !== identity(other.title)) return false;
        return sameComic(title, other, catalogueAliases) || (
          title.format === other.format && !conflictingAuthors(title, other) &&
          !(title.trackingIds?.anilist && other.trackingIds?.anilist && title.trackingIds.anilist !== other.trackingIds.anilist) &&
          !(title.trackingIds?.mal && other.trackingIds?.mal && title.trackingIds.mal !== other.trackingIds.mal)
        );
      });
    });
    const id = match ?? groups.length;
    if (match === undefined) groups.push([title]);
    else groups[id].push(title);
    for (const key of keys) {
      const matches = index.get(key);
      if (matches) matches.add(id);
      else index.set(key, new Set([id]));
    }
  }
  const priorities = new Map(providers.map(source => [source.id, sourcePreference(source)]));
  return groups.map(group => {
    if (group.length === 1) return group[0];
    let editions: Title[];
    if (group[0].format === 'novel') {
      const manual = preferredSource && group.map(title => preferredSource(title.title)).find(Boolean);
      editions = rankNovelEditions(group, providers, manual);
    } else {
      editions = group.sort((a, b) => (priorities.get(a.providerId) ?? 99) - (priorities.get(b.providerId) ?? 99));
    }
    return { ...editions[0], editions };
  });
}
