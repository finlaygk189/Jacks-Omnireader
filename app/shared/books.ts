export type BookProvider = 'openlibrary' | 'google' | 'hardcover';
export interface BookMetadata {
  kind?: 'book' | 'collection' | 'companion';
  provider?: BookProvider;
  providerId?: string;
  isbn?: string[];
  series?: string;
  seriesPosition?: number;
  fileFormat?: 'epub' | 'pdf';
}
