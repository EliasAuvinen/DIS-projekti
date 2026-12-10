/**
 * Title page and playback — scenario "Title page and playback" (Fig 4).
 * Reads MongoDB (title, licence), Cassandra (per-episode progress) and PostgreSQL (My list);
 * "Play" asks the backend for an entitlement check and a presigned MinIO URL, and the player
 * writes progress back to Cassandra, so another browser continues at the same point.
 */
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client';
import type { PlaybackStartResponse, TitleDetailsDto } from '../api/types';
import { Player } from '../components/Player';
import { errorMessage, formatClock, percentWatched } from '../format';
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

  /** Starts (or restarts) playback; the backend decides whether this profile may watch. */
  const play = async (options: { episodeId?: string; fromStart?: boolean; resumeAt?: number } = {}) => {
    setBusy(true);
    setPlayError(null);
    try {
      const session = await api.startPlayback(id, { episodeId: options.episodeId, fromStart: options.fromStart });
      setPlaying(options.resumeAt !== undefined ? { ...session, positionSec: Math.floor(options.resumeAt) } : session);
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

  const seasonShown = season ?? (title.resume?.episodeId ? Number(/-s(\d+)e/.exec(title.resume.episodeId)?.[1] ?? 1) : title.seasons[0]?.season ?? 1);
  const episodes = title.seasons.find((s) => s.season === seasonShown)?.episodes ?? [];
  const resume = title.resume;
  const licensed = title.licence.licensedNow;
  const countryName = COUNTRY_NAMES[title.licence.country];

  return (
    <div className="page wide title-page">
      {playing ? (
        <Player
          key={`${playing.episodeId}|${playing.videoUrl}`}
          session={playing}
          onClose={() => { setPlaying(null); details.reload(); }}
          onEnded={(next) => { if (next) void play({ episodeId: next }); else { setPlaying(null); details.reload(); } }}
          onUrlExpired={(position) => void play({ episodeId: playing.episodeId, resumeAt: position })}
        />
      ) : (
        <div className="hero" style={title.backdropUrl ? { backgroundImage: `linear-gradient(90deg, var(--bg) 30%, transparent), url(${title.backdropUrl})` } : undefined}>
          <div className="hero-text">
            <h1>{title.title}</h1>
            <p className="meta">
              {title.year} · {title.ageRating}+ · {title.genres.join(', ')} ·{' '}
              {title.type === 'movie' ? `${title.durationMin} min` : `${title.seasonCount} season${title.seasonCount === 1 ? '' : 's'}`}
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
                ▶ {resume && resume.positionSec > 0
                  ? `Resume ${resume.label ? `${resume.label} ` : ''}(${formatClock(resume.positionSec)})`
                  : resume?.label ? `Play ${resume.label}` : 'Play'}
              </button>
              {resume && resume.positionSec > 0 && (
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
              return (
                <li key={episode.episodeId} className={current ? 'current' : ''}>
                  <button type="button" className="episode-play" disabled={busy || !licensed} onClick={() => void play({ episodeId: episode.episodeId })} aria-label={`Play episode ${episode.episode}`}>▶</button>
                  <div className="episode-text">
                    <strong>{episode.episode}. {episode.title}</strong>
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
        <dt>Licence</dt>
        <dd>{countryName}: {licensed ? `available${title.licence.until ? ` until ${new Date(title.licence.until).toLocaleDateString()}` : ''}` : 'not available now'}</dd>
      </dl>
    </div>
  );
}
