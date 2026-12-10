/**
 * Browse and search — scenario "Browse and search" (Fig 3); also the Movies and Series pages.
 * Reads MongoDB (catalogue filtered by the country's licences) and Cassandra (Continue watching)
 * through /api/catalogue and /api/catalogue/rows. Search and filters live in the URL, so Back works.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import type { CatalogueResponse, TitleCardDto, TitleType } from '../api/types';
import { Row } from '../components/Row';
import { TitleCard } from '../components/TitleCard';
import { errorMessage, formatClock, percentWatched } from '../format';
import { useAsync } from '../hooks/useAsync';
import { COUNTRY_NAMES, LANGUAGE_NAMES } from '../languages';
import { useSession } from '../state/session';

const PAGE_SIZE = 24;

/**
 * @param fixedType - "movie" or "series" on the Movies / Series pages; undefined on Home
 */
export function BrowsePage({ fixedType }: { fixedType?: TitleType }) {
  const { profile, demoCountry, me } = useSession();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const type = fixedType ?? (params.get('type') as TitleType | null) ?? undefined;
  const genre = params.get('genre') ?? undefined;
  const year = params.get('year') ? Number(params.get('year')) : undefined;
  const lang = params.get('lang') ?? undefined;
  const [searchText, setSearchText] = useState(q);
  const [extra, setExtra] = useState<TitleCardDto[]>([]);

  /** Updates one URL parameter (removing it when empty). */
  const setParam = (key: string, value: string | undefined) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: key === 'q' });
  };

  // Debounced search: update the URL 300 ms after typing stops.
  useEffect(() => {
    if (searchText === q) return;
    const timer = setTimeout(() => setParam('q', searchText.trim() || undefined), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText]);
  useEffect(() => setSearchText(q), [q]);

  const filtering = Boolean(q || genre || year || lang || (!fixedType && type));
  const country = demoCountry ?? me?.account.homeCountry ?? 'FI';
  const deps = [profile?.id, country, q, type, genre, year, lang];

  const search = useAsync(() => api.searchCatalogue({ q, type, genre, year, lang, limit: PAGE_SIZE }), deps);
  const rows = useAsync(() => (fixedType ? Promise.resolve(null) : api.catalogueRows()), [profile?.id, country, fixedType]);
  useEffect(() => setExtra([]), deps); // eslint-disable-line react-hooks/exhaustive-deps

  const result: CatalogueResponse | null = search.data;
  const items = [...(result?.items ?? []), ...extra];
  const loadMore = async () => {
    const next = await api.searchCatalogue({ q, type, genre, year, lang, limit: PAGE_SIZE, offset: items.length });
    setExtra((current) => [...current, ...next.items]);
  };

  const countryName = COUNTRY_NAMES[result?.country ?? country];
  const heading = fixedType === 'movie' ? 'Movies' : fixedType === 'series' ? 'Series' : null;

  return (
    <div className="page wide">
      <div className="browse-header">
        {heading && <h1>{heading}</h1>}
        <input
          type="search"
          className="search"
          placeholder="Search titles, actors…"
          aria-label="Search"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
        />
        {result && <span className="muted availability-count">{result.availableInCountry} titles available in {countryName}</span>}
      </div>

      <div className="chips" role="toolbar" aria-label="Filters">
        {!fixedType && (
          <>
            <button type="button" className={`chip ${!type ? 'active' : ''}`} onClick={() => setParam('type', undefined)}>All</button>
            <button type="button" className={`chip ${type === 'movie' ? 'active' : ''}`} onClick={() => setParam('type', 'movie')}>Movies</button>
            <button type="button" className={`chip ${type === 'series' ? 'active' : ''}`} onClick={() => setParam('type', 'series')}>Series</button>
          </>
        )}
        <select className={`chip ${genre ? 'active' : ''}`} aria-label="Genre" value={genre ?? ''} onChange={(event) => setParam('genre', event.target.value || undefined)}>
          <option value="">Genre</option>
          {result?.filters.genres.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <select className={`chip ${year ? 'active' : ''}`} aria-label="Year" value={year ?? ''} onChange={(event) => setParam('year', event.target.value || undefined)}>
          <option value="">Year</option>
          {result?.filters.years.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <select className={`chip ${lang ? 'active' : ''}`} aria-label="Audio language" value={lang ?? ''} onChange={(event) => setParam('lang', event.target.value || undefined)}>
          <option value="">Audio language</option>
          {result?.filters.audioLanguages.map((value) => <option key={value} value={value}>{LANGUAGE_NAMES[value] ?? value}</option>)}
        </select>
        {filtering && (
          <button type="button" className="chip link" onClick={() => { setSearchText(''); setParams(new URLSearchParams()); }}>Clear</button>
        )}
      </div>

      {search.error && <p className="form-error" role="alert">{errorMessage(search.error)}</p>}

      {!filtering && rows.data && (
        <>
          <Row heading="Continue watching">
            {rows.data.continueWatching.map((entry) => (
              <TitleCard
                key={entry.title.id}
                title={entry.title}
                percent={percentWatched(entry.resume.positionSec, entry.resume.durationSec)}
                caption={entry.resume.positionSec > 0
                  ? `${entry.resume.label ? `${entry.resume.label} · ` : ''}${formatClock(entry.resume.durationSec - entry.resume.positionSec)} left`
                  : `Next: ${entry.resume.label}`}
              />
            ))}
          </Row>
          <Row heading={`Popular in ${COUNTRY_NAMES[rows.data.country]}`}>
            {rows.data.popular.map((title) => <TitleCard key={title.id} title={title} />)}
          </Row>
        </>
      )}

      <section aria-label="Results">
        <h2>{filtering ? `Results (${result?.total ?? 0})` : heading ? `All ${heading.toLowerCase()}` : 'All titles'}</h2>
        {search.loading && !result ? (
          <p className="muted">Loading…</p>
        ) : items.length === 0 ? (
          <p className="muted">No titles match{q ? ` “${q}”` : ''} in {countryName}.</p>
        ) : (
          <div className="grid">{items.map((title) => <TitleCard key={title.id} title={title} />)}</div>
        )}
        {result && items.length < result.total && (
          <div className="panel-actions"><button type="button" className="button" onClick={() => void loadMore()}>Show more</button></div>
        )}
      </section>
    </div>
  );
}
