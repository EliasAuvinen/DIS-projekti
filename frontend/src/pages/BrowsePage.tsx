import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import type { ResumePointDto, TitleCardDto, TitleType } from '../api/types';
import { Row } from '../components/Row';
import { TitleCard } from '../components/TitleCard';
import { errorMessage, formatClock, percentWatched } from '../format';
import { useAsync } from '../hooks/useAsync';
import { COUNTRY_NAMES, LANGUAGE_NAMES } from '../languages';
import { useSession } from '../state/session';

const PAGE_SIZE = 24;

function progressCaption(resume: ResumePointDto) {
  if (resume.positionSec === 0) return `Next: ${resume.label}`;
  const remaining = formatClock(resume.durationSec - resume.positionSec) + ' left';
  return resume.label ? `${resume.label} · ${remaining}` : remaining;
}

/** Browse the catalogue, keeping filters in the URL so Back restores them. */
export function BrowsePage({ fixedType }: { fixedType?: TitleType }) {
  const { profile, demoCountry, me } = useSession();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const typeParam = params.get('type');
  const type = fixedType ?? (typeParam === 'movie' || typeParam === 'series' ? typeParam : undefined);
  const genre = params.get('genre') ?? undefined;
  const year = params.get('year') ? Number(params.get('year')) : undefined;
  const lang = params.get('lang') ?? undefined;
  const [searchText, setSearchText] = useState(q);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [extra, setExtra] = useState<TitleCardDto[]>([]);

  const setParam = (key: string, value: string | undefined) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: key === 'q' });
  };

  // Wait until the user pauses typing before searching.
  useEffect(() => {
    if (searchText === q) return;
    const timer = setTimeout(() => setParam('q', searchText.trim() || undefined), 300);
    return () => clearTimeout(timer);
  }, [searchText, params]);
  useEffect(() => setSearchText(q), [q]);

  const filtering = Boolean(q || genre || year || lang || (!fixedType && type));
  const country = demoCountry ?? me?.account.homeCountry ?? 'FI';
  const deps = [profile?.id, country, q, type, genre, year, lang];

  const search = useAsync(() => api.searchCatalogue({ q, type, genre, year, lang, limit: PAGE_SIZE }), deps);
  const rows = useAsync(() => (fixedType ? Promise.resolve(null) : api.catalogueRows()), [profile?.id, country, fixedType]);
  useEffect(() => { setExtra([]); setMoreError(false); }, deps);

  const result = search.data?.country === country ? search.data : null;
  const items = result ? [...result.items, ...extra] : [];
  const loadMore = async () => {
    setLoadingMore(true);
    setMoreError(false);
    const url = window.location.href;
    try {
      const next = await api.searchCatalogue({ q, type, genre, year, lang, limit: PAGE_SIZE, offset: items.length });
      if (url === window.location.href && next.country === country) setExtra((current) => [...current, ...next.items]);
    } catch {
      setMoreError(true);
    } finally {
      setLoadingMore(false);
    }
  };

  const countryName = COUNTRY_NAMES[country];
  const heading = fixedType && (fixedType === 'movie' ? 'Movies' : 'Series');
  let resultsHeading = heading ? `All ${heading.toLowerCase()}` : 'All titles';
  if (filtering) resultsHeading = `Results (${result?.total ?? 0})`;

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

      {search.error && <p className="form-error" role="alert">{errorMessage(search.error)} <button className="button small" onClick={search.reload}>Retry</button></p>}

      {!filtering && rows.error && <p className="form-error" role="alert">Could not load Continue watching and Popular. <button className="button small" onClick={rows.reload}>Retry</button></p>}
      {!filtering && rows.data?.country === country && (
        <>
          <Row heading="Continue watching">
            {rows.data.continueWatching.map((entry) => (
              <TitleCard
                key={entry.title.id}
                title={entry.title}
                percent={percentWatched(entry.resume.positionSec, entry.resume.durationSec)}
                caption={progressCaption(entry.resume)}
              />
            ))}
          </Row>
          <Row heading={`Popular in ${countryName}`}>
            {rows.data.popular.map((title) => <TitleCard key={title.id} title={title} />)}
          </Row>
        </>
      )}

      {!search.error && <section aria-label="Results">
        <h2>{resultsHeading}</h2>
        {search.loading && !result ? (
          <p className="muted">Loading…</p>
        ) : items.length === 0 ? (
          <p className="muted">No titles match{q ? ` “${q}”` : ''} in {countryName}.</p>
        ) : (
          <div className="grid">{items.map((title) => <TitleCard key={title.id} title={title} />)}</div>
        )}
        {moreError && <p role="alert">Could not load more titles. Try again.</p>}
        {result && items.length < result.total && (
          <div className="panel-actions"><button type="button" className="button" disabled={loadingMore || search.loading} onClick={() => void loadMore()}>Show more</button></div>
        )}
      </section>}
    </div>
  );
}
