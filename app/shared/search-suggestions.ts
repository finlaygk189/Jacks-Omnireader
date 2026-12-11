import { normalizeSearch, sameTrackedWork } from './search-policy';
import type { CatalogueTitle } from './types';

// Typo tolerance is for discovery only. Never use it to identify reading editions.
function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length === b.length && a[i] === b[j + 1] && a[i + 1] === b[j]) { i += 2; j += 2; }
    else { if (a.length >= b.length) i++; if (b.length >= a.length) j++; }
  }
  return edits + Number(i < a.length || j < b.length) <= 1;
}

export function matchSuggestion(title: Pick<CatalogueTitle, 'title' | 'altTitles'>, query: string) {
  const term = normalizeSearch(query), compactTerm = term.replaceAll(' ', '');
  if (!term) return;
  const matches = [title.title, ...(title.altTitles || [])].map((label, index) => {
    const name = normalizeSearch(label), compact = name.replaceAll(' ', '');
    const withoutArticle = name.replace(/^(?:the|an|a) /, ''), articleCompact = withoutArticle.replaceAll(' ', '');
    const alias = Number(index > 0);
    let rank = 99;
    if (name === term || compact === compactTerm) rank = alias;
    else if (withoutArticle === term || articleCompact === compactTerm) rank = 1 + alias;
    else if (name.startsWith(term) || withoutArticle.startsWith(term) || compactTerm.length >= 3 && (compact.startsWith(compactTerm) || articleCompact.startsWith(compactTerm))) rank = 2 + alias;
    else if (wordPrefixesMatch(name, term)) rank = 4 + alias;
    else if (term.length >= 4 && name.includes(term)) rank = 6 + alias;
    else if (compactTerm.length >= 5 && [compactTerm.length - 1, compactTerm.length, compactTerm.length + 1]
      .some(length => oneEditApart(compactTerm, compact.slice(0, length)) || oneEditApart(compactTerm, articleCompact.slice(0, length)))) rank = 8 + alias;
    return { rank, completion: Math.abs(compact.length - compactTerm.length), label };
  }).filter(match => match.rank < 99);
  return matches.sort((a, b) => a.rank - b.rank || a.completion - b.completion)[0];
}

function wordPrefixesMatch(name: string, term: string) {
  const words = name.split(' ');
  return term.split(' ').sort((a, b) => b.length - a.length).every(part => {
    const index = words.findIndex(word => word.startsWith(part));
    if (index < 0) return false;
    words.splice(index, 1);
    return true;
  });
}

const creator = (value: string) => normalizeSearch(value).split(' ').sort().join(' ');
export function sameSuggestion(a: CatalogueTitle, b: CatalogueTitle): boolean {
  if ((a.format === 'NOVEL') !== (b.format === 'NOVEL')) return false;
  if (a.trackingIds?.anilist && b.trackingIds?.anilist && a.trackingIds.anilist !== b.trackingIds.anilist) return false;
  if (a.trackingIds?.mal && b.trackingIds?.mal && a.trackingIds.mal !== b.trackingIds.mal) return false;
  if (sameTrackedWork(a, b)) return true;
  const authors = a.authors?.some(name => b.authors?.some(other => creator(name) === creator(other)));
  if (a.authors?.length && b.authors?.length && !authors) return false;
  if (a.year && b.year && a.year !== b.year || a.country && b.country && a.country !== b.country) return false;
  if (normalizeSearch(a.title) === normalizeSearch(b.title)) return true;
  return !!authors && ([a.title, ...(a.altTitles || [])].some(name => normalizeSearch(name) === normalizeSearch(b.title)) ||
    (b.altTitles || []).some(name => normalizeSearch(name) === normalizeSearch(a.title)));
}

/** Rank literal titles before fuzzy matches, then prefer concise completions.
 * Cross-catalogue duplicates retain metadata without joining conflicting works. */
export function rankSuggestions(titles: CatalogueTitle[], query: string, limit = Infinity): CatalogueTitle[] {
  const ranked = titles.map((title, index) => ({ title, index, match: matchSuggestion(title, query) }))
    .filter(item => item.match !== undefined)
    .sort((a, b) => a.match!.rank - b.match!.rank || a.match!.completion - b.match!.completion ||
      (b.title.score || 0) / (b.title.scale || 100) - (a.title.score || 0) / (a.title.scale || 100) || a.index - b.index);
  const result: CatalogueTitle[] = [];
  for (const { title } of ranked) {
    const index = result.findIndex(other => sameSuggestion(other, title));
    if (index < 0) { if (result.length < limit) result.push(title); continue; }
    const previous = result[index];
    const rating = previous.score !== undefined ? previous : title;
    result[index] = { ...title, ...previous,
      coverUrl: previous.coverUrl || title.coverUrl, year: previous.year || title.year,
      country: previous.country || title.country, score: rating.score, scale: rating.scale,
      description: previous.description || title.description,
      genres: previous.genres?.length ? previous.genres : title.genres,
      authors: previous.authors?.length ? previous.authors : title.authors,
      trackerRatings: { ...title.trackerRatings, ...previous.trackerRatings },
      altTitles: [...new Set([...(previous.altTitles || []), title.title, ...(title.altTitles || [])])],
      trackingIds: { ...title.trackingIds, ...Object.fromEntries(Object.entries(previous.trackingIds || {}).filter(([, id]) => !!id)) },
    };
  }
  return result;
}
