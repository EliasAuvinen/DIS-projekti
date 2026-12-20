import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { PlaybackStartResponse } from '../api/types';
import { formatClock } from '../format';
import { ProgressReporter } from '../player/progressReporter';

interface PlayerProps {
  session: PlaybackStartResponse;
  onEnded: (nextEpisodeId: string | null) => void;
  onUrlExpired: (positionSec: number) => void;
  onClose: () => void;
}

/** Play a video or use skip controls when there is no video file. */
export function Player({ session, onEnded, onUrlExpired, onClose }: PlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const reporterRef = useRef<ProgressReporter | null>(null);
  const position = useRef(session.positionSec);
  const [saveFailed, setSaveFailed] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [mockPosition, setMockPosition] = useState(session.positionSec);
  const mock = session.videoUrl === '';

  useEffect(() => {
    const video = videoRef.current;
    const { titleId, episodeId, durationSec } = session;

    async function saveProgress(positionSec: number, final: boolean) {
      try {
        await api.saveProgress({ titleId, episodeId, positionSec, durationSec, device: 'web' }, final);
        setSaveFailed(false);
      } catch {
        setSaveFailed(true);
      }
    }

    const reporter = new ProgressReporter(
      () => video?.readyState ? video.currentTime : position.current,
      saveProgress,
      session.positionSec,
    );
    reporterRef.current = reporter;

    const onPageHide = () => reporter.close();
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      reporter.close();
    };
  }, [session]);

  // Reload the title after the last write, so Resume shows the new time.
  async function finish(ended: boolean) {
    videoRef.current?.pause();
    await reporterRef.current?.close();
    if (ended) onEnded(session.nextEpisodeId);
    else onClose();
  }

  const heading = `${session.title}${session.label ? ` · ${session.label}` : ''}`;

  function advance(seconds: number) {
    const next = Math.min(session.durationSec, position.current + seconds);
    position.current = next;
    setMockPosition(next);
    if (next >= session.durationSec) void finish(true);
    else reporterRef.current?.paused();
  }

  return (
    <section className="player" aria-label={`Player: ${heading}`}>
      <div className="player-head">
        <strong>{heading}</strong>
        <button type="button" className="button small" onClick={() => void finish(false)}>Close</button>
      </div>
      {mock ? (
        <div className="playback-controls">
          <p className="clock">{formatClock(mockPosition)} / {formatClock(session.durationSec)}</p>
          <div className="panel-actions">
            <button type="button" className="button" onClick={() => advance(300)}>Skip 5 min</button>
            <button type="button" className="button" onClick={() => advance(session.durationSec)}>Skip to end</button>
          </div>
        </div>
      ) : <video
        ref={videoRef}
        src={session.videoUrl}
        controls
        autoPlay
        playsInline
        onLoadedMetadata={(event) => {
          if (session.positionSec > 0) event.currentTarget.currentTime = session.positionSec;
        }}
        onTimeUpdate={(event) => {
          if (event.currentTarget.readyState) position.current = event.currentTarget.currentTime;
        }}
        onPlay={() => reporterRef.current?.playing()}
        onPause={() => reporterRef.current?.paused()}
        onSeeked={(event) => { if (event.currentTarget.paused) reporterRef.current?.paused(); }}
        onEnded={() => void finish(true)}
        onError={() => {
          setVideoFailed(true);
          if (Date.now() >= Date.parse(session.expiresAt) - 5000) {
            onUrlExpired(position.current);
          }
        }}
      />}
      {videoFailed && <p role="alert">Video unavailable. <button className="button small"
        onClick={() => onUrlExpired(position.current)}>Retry playback</button></p>}
      {saveFailed && <p className="form-error small-text">Progress could not be saved. Check your connection.</p>}
    </section>
  );
}
