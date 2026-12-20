const REPORT_INTERVAL_MS = 10_000;

type SendProgress = (positionSec: number, final: boolean) => Promise<void>;

/** Save progress every ten seconds and when playback pauses or closes. */
export class ProgressReporter {
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastSent: number | null;
  private lastSave = Promise.resolve();

  constructor(
    private readonly getPosition: () => number,
    private readonly send: SendProgress,
    startPosition: number | null = null,
  ) {
    this.lastSent = startPosition === null ? null : Math.floor(startPosition);
  }

  playing(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.report(false), REPORT_INTERVAL_MS);
  }

  paused(): void {
    this.stopTimer();
    this.report(false);
  }

  /** A pause may already have started the save we need to wait for. */
  close(): Promise<void> {
    this.stopTimer();
    this.report(true);
    return this.lastSave;
  }

  private report(final: boolean): void {
    const position = Math.floor(this.getPosition());
    if (!Number.isFinite(position) || position === this.lastSent) return;
    this.lastSent = position;
    this.lastSave = this.send(position, final);
  }

  private stopTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }
}
