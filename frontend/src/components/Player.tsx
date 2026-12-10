/**
 * HTML5 video player for a presigned MinIO URL (Fig 4, roadmap F4.2/F4.3).
 * - seeks to the resume position once the file's metadata has loaded,
 * - reports progress through ProgressReporter (every 10 s, on pause/seek/end, on page close),
 * - presigned URLs expire after 10 minutes: if loading more of the file fails after expiry,
 *   it asks for a fresh URL (a new playback start) and continues at the same position.
 */
import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { PlaybackStartResponse } from '../api/types';
import { formatClock } from '../format';
import { ProgressReporter } from '../player/progressReporter';

interface PlayerProps {
  session: PlaybackStartResponse;
  /** Playback reached the end. */
  onEnded: (nextEpisodeId: string | null) => void;
  /** The URL expired: start again at `positionSec` with a new URL. */
  onUrlExpired: (positionSec: number) => void;
  onClose: () => void;
}

/** Renders the player; development mock mode (no video file) gets a simulated player. */
export function Player({ session, onEnded, onUrlExpired, onClose }: PlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [mockPosition, setMockPosition] = useState(session.positionSec);
  const mockPositionRef = useRef(session.positionSec);
  const mock = session.videoUrl === '';

  const reporterRef = useRef<ProgressReporter | null>(null);
  useEffect(() => {
    const reporter = new ProgressReporter(
      () => (mock ? mockPositionRef.current : videoRef.current?.currentTime ?? 0),
      (positionSec, final) => {
        api.saveProgress({ titleId: session.titleId, episodeId: session.episodeId, positionSec, durationSec: session.durationSec, device: 'web' }, final)
          .then(() => setSaveFailed(false))
          .catch(() => setSaveFailed(true));
      },
      session.positionSec,
    );
    reporterRef.current = reporter;
    const onPageHide = () => reporter.close();
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      reporter.close();
    };
  }, [session.titleId, session.episodeId, session.videoUrl, session.durationSec, session.positionSec, mock]);

  const heading = `${session.title}${session.label ? ` · ${session.label}` : ''}`;

  if (mock) {
    /** Mock mode: pretend five minutes were watched and report it like the real player would. */
    const advance = (seconds: number) => {
      const next = Math.min(session.durationSec, mockPositionRef.current + seconds);
      mockPositionRef.current = next;
      setMockPosition(next);
      reporterRef.current?.paused();
      if (next >= session.durationSec) onEnded(session.nextEpisodeId);
    };
    return (
      <section className="player mock" aria-label={`Player: ${heading}`}>
        <div className="player-head"><strong>{heading}</strong><button type="button" className="button small" onClick={onClose}>✕ Close</button></div>
        <div className="mock-screen">
          <span className="demo-tag">Mock</span>
          <p>Development mock mode has no video file.</p>
          <p className="clock">{formatClock(mockPosition)} / {formatClock(session.durationSec)}</p>
          <div className="panel-actions">
            <button type="button" className="button" onClick={() => advance(300)}>Watch 5 min</button>
            <button type="button" className="button" onClick={() => advance(session.durationSec)}>Watch to the end</button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="player" aria-label={`Player: ${heading}`}>
      <div className="player-head">
        <strong>{heading}</strong>
        <span className="muted small-text">Video from {session.servedBy} · link expires {new Date(session.expiresAt).toLocaleTimeString()}</span>
        <button type="button" className="button small" onClick={onClose}>✕ Close</button>
      </div>
      <video
        ref={videoRef}
        src={session.videoUrl}
        controls
        autoPlay
        playsInline
        onLoadedMetadata={(event) => {
          if (session.positionSec > 0) event.currentTarget.currentTime = session.positionSec;
        }}
        onPlay={() => reporterRef.current?.playing()}
        onPause={() => reporterRef.current?.paused()}
        onSeeked={(event) => { if (event.currentTarget.paused) reporterRef.current?.paused(); }}
        onEnded={() => { reporterRef.current?.ended(); onEnded(session.nextEpisodeId); }}
        onError={() => {
          if (Date.now() >= new Date(session.expiresAt).getTime() - 5000) onUrlExpired(videoRef.current?.currentTime ?? session.positionSec);
        }}
      />
      {saveFailed && <p className="form-error small-text">Progress could not be saved right now; it will be retried.</p>}
    </section>
  );
}
