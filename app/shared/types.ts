export type ContentFormat = 'manga' | 'manhwa' | 'manhua' | 'webtoon' | 'novel' | 'unknown';
export type ReadingStatus = 'reading' | 'planned' | 'completed' | 'on-hold' | 'dropped';
export interface User {
  id: string;
  email: string;
  name: string;
}
export interface Title {
  /** Ordinary books share the existing prose reader and library/progress tables. */
  book?: import('./books').BookMetadata;
  chapterCount?: number;
  editions?: Title[];
  id: string;
  providerId: string;
  sourceId: string;
  title: string;
  altTitles?: string[];
  description: string;
  coverUrl?: string;
  format: ContentFormat;
  authors: string[];
  genres: string[];
  languages: string[];
  status: string;
  year?: number;
  url?: string;
  popularity?: number;
  rating?: number;
  updatedAt?: string;
  trackingIds?: { anilist?: number; mal?: number };
  readingLinks?: { label: string; url: string; language: string }[];
}
export interface ExternalRating {
  status: 'rated' | 'unrated' | 'unavailable' | 'unmatched';
  score?: number;
  scale: 100 | 10;
  url?: string;
  checkedAt?: string;
  via?: 'mangabaka';
}
export interface TitleRatings {
  anilist: ExternalRating;
  mal: ExternalRating;
}
export interface CatalogueTitle {
  id: number;
  title: string;
  altTitles: string[];
  description?: string;
  authors?: string[];
  genres?: string[];
  format: string;
  country?: string;
  year?: number;
  coverUrl?: string;
  score?: number;
  scale: number;
  url: string;
  trackingIds: { anilist?: number; mal?: number };
  trackerRatings?: Partial<TitleRatings>;
}
export interface Chapter {
  numberInferred?: boolean;
  id: string;
  sourceId: string;
  titleId: string;
  title: string;
  number?: number;
  volume?: string;
  language: string;
  group?: string;
  publishedAt?: string;
  readable: boolean;
  externalUrl?: string;
  unavailableReason?: string;
  offlineAllowed: boolean;
}
export interface ChapterContent {
  kind: 'images' | 'text' | 'pdf';
  chapter: Chapter;
  pages?: { url: string; width?: number; height?: number }[];
  html?: string;
  text?: string;
  documentUrl?: string;
}
export interface Progress {
  clientUpdatedAt?: string;
  chapterNumber?: number;
  textAnchor?: number;
  textOffset?: number;
  titleId: string;
  chapterId: string;
  chapterTitle?: string;
  position: number;
  page: number;
  completed: boolean;
  updatedAt: string;
  revision: number;
  deviceId: string;
}
export interface LibraryEntry {
  id: string;
  title: Title;
  status: ReadingStatus;
  favorite: boolean;
  tags: string[];
  collections: string[];
  addedAt: string;
  updatedAt: string;
  lastReadAt?: string;
  progress?: Progress;
  linkedSources: Title[];
}
export interface Bookmark {
  id: string;
  titleId: string;
  chapterId: string;
  position: number;
  page: number;
  note: string;
  createdAt: string;
}
export interface ReaderPreferences {
  uiStyle?: 'liquid-glass' | 'classic';
  uiScale?: number;
  theme: 'dark' | 'light' | 'sepia' | 'oled' | 'anilist';
  comicMode: 'vertical' | 'single' | 'double';
  direction: 'ltr' | 'rtl';
  novelDirection?: 'ltr' | 'rtl';
  fit: 'width' | 'height' | 'original';
  zoom: number;
  pageGap: number;
  autoNext: boolean;
  novelFallback?: boolean;
  fontFamily: string;
  textAlign?: 'left' | 'justify';
  fontSize: number;
  lineHeight: number;
  paragraphSpacing: number;
  readingWidth: number;
  margin: number;
}
export const DEFAULT_PREFERENCES: ReaderPreferences = {
  uiStyle: 'liquid-glass',
  theme: 'anilist',
  comicMode: 'vertical',
  direction: 'rtl',
  novelDirection: 'ltr',
  fit: 'height',
  zoom: 100,
  pageGap: 8,
  autoNext: true,
  fontFamily: 'Arial',
  textAlign: 'justify',
  fontSize: 20,
  lineHeight: 1.8,
  paragraphSpacing: 1.2,
  readingWidth: 760,
  margin: 24,
};
export interface ProviderInfo {
  health?: {successes:number;failures:number;lastSuccess?:string;lastFailure?:string};
  id: string;
  name: string;
  description: string;
  url: string;
  languages: string[];
  formats: ContentFormat[];
  supportsOffline: boolean;
  enabled: boolean;
  priority: number;
  language: string;
}
export interface SearchOptions {
  query?: string;
  format?: string;
  language?: string;
  genre?: string;
  status?: string;
  year?: number;
  sort?: string;
  page?: number;
  refresh?: boolean;
  /** Cancellation for this caller; never include it in cache keys. */
  signal?: AbortSignal;
}
export interface SearchResult {
  sources?: ProviderInfo[];
  titles: Title[];
  hasMore: boolean;
  errors: { providerId: string; message: string }[];
}
export interface TitleDetail {
  title: Title;
  chapters: Chapter[];
  series?: { name: string; books: Title[]; currentIndex: number };
  chapterState?: { updating: boolean; partial?: boolean; stale?: boolean; updatedAt?: string; error?: string };
}
export interface Provider {
  info: ProviderInfo;
  search(options: SearchOptions): Promise<{ titles: Title[]; hasMore: boolean }>;
  detail(
    sourceId: string,
    language?: string,
    options?: { refresh?: boolean; background?: boolean },
  ): Promise<TitleDetail>;
  preview?(sourceId: string): Title | undefined;
  metadata?(sourceId: string): Promise<Title>;
  content(sourceId: string, titleId?: string): Promise<ChapterContent>;
}
