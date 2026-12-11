import type { Title } from './types';

/** Human-readable attribution for saved editions and discovery cards. */
export function titleSourceName(title: Pick<Title, 'providerId' | 'url'>): string {
  if (title.providerId === 'local') return 'Your personal edition';
  if (title.providerId === 'mangadex') return 'MangaDex';
  if (title.providerId === 'novelfull') return 'NovelFull';
  if (title.providerId === 'ranobedb') return 'RanobeDB';
  if (title.providerId === 'gutenberg') return 'Project Gutenberg';
  try {
    const host = new URL(title.url || '').hostname.replace(/^www\./, '');
    if (host === 'comix.to' || host === 'comix.ws') return 'Comix';
    if (host === 'mangadot.net') return 'MangaDot';
    if (host) return host;
  } catch {
    /* Older saved editions may not have a source URL. */
  }
  return title.providerId.startsWith('keiyoushi-') ? 'Comic source' : title.providerId;
}
/** Hide opaque numeric identifiers while retaining readable source/group labels. */
export function chapterSourceName(title:Pick<Title,'providerId'|'url'>,group?:string){
  return group?.trim()&&!/^(?:keiyoushi--?)?\d{6,}$/.test(group.trim())?group.trim():titleSourceName(title);
}
