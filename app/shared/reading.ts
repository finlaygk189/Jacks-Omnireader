import type { Chapter } from './types';
export const normalizedTitle = (name: string) => name.normalize('NFKC').toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^the /, '');
export function cleanDescription(text: string) {
  return text.replace(/\\([*_])/g, '$1').split(/(?:^|\n)\s*(?:#{1,6}\s*)?\*{0,2}Links:\*{0,2}/i)[0]
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*+/g, '').replace(/<[^>]+>/g, '').trim();
}
export function chapterUploads(chapters: Chapter[], preferred = '', currentId?: string) {
  const groups = new Map<string, Chapter[]>();
  for (const chapter of chapters) {
    const key = chapter.number !== undefined && Number.isFinite(chapter.number) ? `${chapter.language}:${chapter.volume || ''}:${chapter.number}` : chapter.id;
    const group = groups.get(key) || []; group.push(chapter); groups.set(key, group);
  }
  return [...groups.values()].map(uploads => ({ uploads, chapter: uploads.find(c => c.id === currentId) || uploads.find(c => c.readable && c.group === preferred) || uploads.find(c => c.readable) || uploads[0] }));
}
export function preferredScanlator(user: string, title: string, group?: string) {
  const key = `omnireader:scanlator:${user}:${title}`;
  try { if (group !== undefined) localStorage.setItem(key, group); return localStorage.getItem(key) || ''; } catch { return group || ''; }
}
export function preferredNovelSource(user:string,title:string,provider?:string){
  const key=`omnireader:novel-source:${user}:${normalizedTitle(title)}`;
  try{if(provider!==undefined)localStorage.setItem(key,provider);return localStorage.getItem(key)||'';}catch{return provider||'';}
}
