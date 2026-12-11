import type { Chapter } from './types';

/** Some feeds put numbered chapters without a volume after all volume entries. */
export function compareChapterNumbers(first: Chapter, second: Chapter): number {
  const a = first.number ?? Infinity;
  const b = second.number ?? Infinity;
  if (a !== b) return a < b ? -1 : 1;
  return (
    (first.publishedAt || '').localeCompare(second.publishedAt || '') ||
    first.id.localeCompare(second.id)
  );
}

/** Missing volumes usually indicate a globally numbered feed. Never mix two
 * different ordering rules within one sort: that can produce comparator cycles. */
export function sortChapters(chapters: Chapter[]): Chapter[] {
  const volumesKnown=chapters.every(chapter=>!!chapter.volume);
  return [...chapters].sort((first,second)=>{
    if(volumesKnown){
      const volume=first.volume!.localeCompare(second.volume!,undefined,{numeric:true});
      if(volume)return volume;
    }
    return compareChapterNumbers(first,second);
  });
}
