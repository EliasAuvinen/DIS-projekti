/**
 * Decides when the player reports its position to the backend (Fig 4, roadmap F4.3):
 * every 10 seconds while playing, immediately on pause / end, and once more when the page closes.
 * Kept free of React and the DOM so it can be unit-tested with fake timers.
 */

export const REPORT_INTERVAL_MS = 10_000;

/**
 * Sends one report.
 * @param positionSec - current position
 * @param final - true for the last report before the page closes (sent with fetch keepalive)
 */
export type SendProgress = (positionSec: number, final: boolean) => void;

export class ProgressReporter {
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastSent: number | null;

  /**
   * @param getPosition - reads the player's current position in seconds
   * @param send - transmits a report
   * @param startPosition - where playback starts; counts as already known to the backend, so
   *   opening and closing the player without watching writes nothing
   * @param intervalMs - period while playing
   */
  constructor(
    private readonly getPosition: () => number,
    private readonly send: SendProgress,
    startPosition: number | null = null,
    private readonly intervalMs = REPORT_INTERVAL_MS,
  ) {
    this.lastSent = startPosition === null ? null : Math.floor(startPosition);
  }

  /** Playback started or resumed: report periodically. */
  playing(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.report(false), this.intervalMs);
  }

  /** Playback paused (or seeking stopped): stop the timer and report now. */
  paused(): void {
    this.stopTimer();
    this.report(false);
  }

  /** Reached the end: report the final position. */
  ended(): void {
    this.stopTimer();
    this.report(false);
  }

  /** Page or player is closing: last report, marked final so it survives the unload. */
  close(): void {
    this.stopTimer();
    this.report(true);
  }

  /** Sends the position unless it is unchanged since the last report (whole seconds). */
  private report(final: boolean): void {
    const position = Math.floor(this.getPosition());
    if (!Number.isFinite(position) || position === this.lastSent) return;
    this.lastSent = position;
    this.send(position, final);
  }

  private stopTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }
}
