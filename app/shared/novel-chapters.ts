import type { Chapter } from './types';
const normalize=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function novelChapterIdentity(chapter:Chapter){
  const title=chapter.title.normalize('NFKC');
  const number=title.match(/(?:\bchapter|\bch\.?|第)\s*(\d+(?:\.\d+)?)/i)?.[1];
  const volume=chapter.volume || title.match(/\b(?:vol(?:ume)?\.?|book|arc)\s*(\d+(?:\.\d+)?)/i)?.[1] || '';
  const name=normalize(title.replace(/\b(?:vol(?:ume)?\.?|book|arc)\s*\d+(?:\.\d+)?/gi,'').replace(/(?:\bchapter|\bch\.?|第)\s*\d+(?:\.\d+)?\s*章?/gi,''));
  return {number:number===undefined?(chapter.numberInferred?undefined:chapter.number):Number(number),volume:normalize(volume),name};
}
export function matchNovelChapter(source:Chapter, targets:Chapter[]):{chapter?:Chapter;certain:boolean;candidates:Chapter[]}{
  const identity=novelChapterIdentity(source);
  const compatible=targets.filter(chapter=>chapter.readable&&chapter.language===source.language);
  const exact=compatible.filter(chapter=>{const other=novelChapterIdentity(chapter);return identity.volume===other.volume&&((identity.number!==undefined&&identity.number===other.number)||(identity.number===undefined&&other.number===undefined&&identity.name.length>=6))&&identity.name===other.name;});
  if(exact.length===1)return {chapter:exact[0],certain:true,candidates:exact};
  const candidates=compatible.filter(chapter=>{const other=novelChapterIdentity(chapter);return (!identity.volume||!other.volume||identity.volume===other.volume)&&((identity.number!==undefined&&identity.number===other.number)||(identity.name.length>=6&&identity.name===other.name));});
  return {chapter:candidates.length===1?candidates[0]:undefined,certain:false,candidates};
}
