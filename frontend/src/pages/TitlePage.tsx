import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client';
import type { PlaybackStartResponse, TitleDetailsDto } from '../api/types';
import { Player } from '../components/Player';
import { errorMessage, formatClock, formatLength, percentWatched } from '../format';
import { useAsync } from '../hooks/useAsync';
import { COUNTRY_NAMES, LANGUAGE_NAMES } from '../languages';
import { useSession } from '../state/session';

/** Renders the title page for /title/:id. */
export function TitlePage() {
  const { id = '' } = useParams();
  const { profile, demoCountry } = useSession();
  const details = useAsync(() => api.title(id), [id, profile?.id, demoCountry]);
  const [playing, setPlaying] = useState<PlaybackStartResponse | null>(null);
  const [playError, setPlayError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [season, setSeason] = useState<number | null>(null);

  const play = async (options: { episodeId?: string; fromStart?: boolean; resumeAt?: number } = {}) => {
    setBusy(true);
    setPlayError(null);
    try {
      const session = await api.startPlayback(id, { episodeId: options.episodeId, fromStart: options.fromStart });
      if (options.resumeAt !== undefined) session.positionSec = Math.floor(options.resumeAt);
      setPlaying(session);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      setPlayError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const toggleList = async (title: TitleDetailsDto) => {
    try {
      if (title.inMyList) await api.removeFromWatchlist(title.id);
      else await api.addToWatchlist(title.id);
      details.reload();
    } catch (error) {
      setPlayError(errorMessage(error));
    }
  };

  if (details.error) {
    return <div className="page"><p className="form-error" role="alert">{errorMessage(details.error)}</p><Link to="/">Back to Home</Link></div>;
  }
  const title = details.data;
  if (!title) return <div className="page"><p className="muted">Loading…</p></div>;

  const resume = title.resume;
  const resumeSeason = title.seasons.find(s => s.episodes.some(ep => ep.episodeId === resume?.episodeId));
  const seasonShown = season ?? resumeSeason?.season ?? title.seasons[0]?.season;
  const episodes = title.seasons.find(s => s.season === seasonShown)?.episodes ?? [];
  const licensed = title.licence.licensedNow;
  const countryName = COUNTRY_NAMES[title.licence.country];
  const canResume = resume && resume.positionSec > 0;
  let playLabel = canResume ? 'Resume' : 'Play';
  if (resume?.label) playLabel += ' ' + resume.label;
  if (canResume) playLabel += ` (${formatClock(resume.positionSec)})`;

  function closePlayer() {
    setPlaying(null);
    details.reload();
  }

  return (
    <div className="page wide title-page">
      {playing ? (
        <Player
          key={`${playing.episodeId}|${playing.videoUrl}`}
          session={playing}
          onClose={closePlayer}
          onEnded={(next) => {
            if (next) void play({ episodeId: next });
            else closePlayer();
          }}
          onUrlExpired={(position) => void play({ episodeId: playing.episodeId, resumeAt: position })}
        />
      ) : (
        <div className="hero" style={title.backdropUrl ? { backgroundImage: `linear-gradient(90deg, var(--bg) 30%, transparent), url(${title.backdropUrl})` } : undefined}>
          <div className="hero-text">
            <h1>{title.title}</h1>
            <p className="meta">
              {title.year} · {title.ageRating}+ · {title.genres.join(', ')} ·{' '}
              {formatLength(title)}
            </p>
            <p>{title.description}</p>

            {!licensed && (
              <p className="notice" role="status">
                Not available in {countryName} right now
                {title.licence.from && new Date(title.licence.from) > new Date() ? ` — coming ${new Date(title.licence.from).toLocaleDateString()}` : ''}.
              </p>
            )}

            <div className="panel-actions start">
              <button type="button" className="button primary" disabled={busy || !licensed} onClick={() => void play()}>
                ▶ {playLabel}
              </button>
              {canResume && (
                <button type="button" className="button" disabled={busy || !licensed} onClick={() => void play({ episodeId: resume.episodeId || undefined, fromStart: true })}>
                  Start over
                </button>
              )}
              <button type="button" className="button" onClick={() => void toggleList(title)}>
                {title.inMyList ? '✓ My list' : '+ My list'}
              </button>
            </div>
            {title.progress && title.progress.positionSec > 0 && !title.progress.completed && (
              <span className="progress wide" aria-label="Watched"><span style={{ width: `${percentWatched(title.progress.positionSec, title.progress.durationSec)}%` }} /></span>
            )}
          </div>
        </div>
      )}

      {playError && <p className="form-error" role="alert">{playError}</p>}

      {title.type === 'series' && (
        <section className="episodes" aria-label="Episodes">
          <div className="episodes-head">
            <h2>Episodes</h2>
            {title.seasons.length > 1 && (
              <select aria-label="Season" value={seasonShown} onChange={(event) => setSeason(Number(event.target.value))}>
                {title.seasons.map((s) => <option key={s.season} value={s.season}>Season {s.season}</option>)}
              </select>
            )}
          </div>
          <ol className="episode-list">
            {episodes.map((episode) => {
              const current = playing?.episodeId === episode.episodeId;
              const numberedTitle = episode.title === `Episode ${episode.episode}`
                ? episode.title
                : `${episode.episode}. ${episode.title}`;
              return (
                <li key={episode.episodeId} className={current ? 'current' : ''}>
                  <button type="button" className="episode-play" disabled={busy || !licensed} onClick={() => void play({ episodeId: episode.episodeId })} aria-label={`Play episode ${episode.episode}`}>▶</button>
                  <div className="episode-text">
                    <strong>{numberedTitle}</strong>
                    <span className="muted">{episode.durationMin} min{episode.progress?.completed ? ' · watched' : ''}</span>
                    {episode.progress && (
                      <span className="progress"><span style={{ width: `${episode.progress.completed ? 100 : percentWatched(episode.progress.positionSec, episode.progress.durationSec)}%` }} /></span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <dl className="facts compact">
        <dt>Cast</dt><dd>{title.actors.join(', ') || '–'}</dd>
        <dt>Director</dt><dd>{title.directors.join(', ') || '–'}</dd>
        <dt>Audio</dt><dd>{title.audioLanguages.map((code) => LANGUAGE_NAMES[code] ?? code).join(', ')}</dd>
        <dt>Subtitles</dt><dd>{title.subtitleLanguages.map((code) => LANGUAGE_NAMES[code] ?? code).join(', ')}</dd>
        {licensed && title.licence.until && <>
          <dt>Available until</dt>
          <dd>{new Date(title.licence.until).toLocaleDateString()}</dd>
        </>}
      </dl>
    </div>
  );
}
