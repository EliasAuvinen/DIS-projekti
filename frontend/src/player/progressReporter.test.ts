import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProgressReporter } from './progressReporter';

describe('ProgressReporter', () => {
  let position = 0;
  const send = vi.fn(() => Promise.resolve());

  beforeEach(() => {
    vi.useFakeTimers();
    position = 1224;
    send.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it('reports every 10 s while playing', () => {
    const reporter = new ProgressReporter(() => position, send);
    reporter.playing();
    position = 1234;
    vi.advanceTimersByTime(10_000);
    position = 1244.7;
    vi.advanceTimersByTime(10_000);
    expect(send.mock.calls).toEqual([[1234, false], [1244, false]]);
  });

  it('reports immediately on pause and stops the timer', () => {
    const reporter = new ProgressReporter(() => position, send);
    reporter.playing();
    position = 1300;
    reporter.paused();
    position = 1400;
    vi.advanceTimersByTime(60_000);
    expect(send.mock.calls).toEqual([[1300, false]]);
  });

  it('does not repeat an unchanged position, but always ends with a final report on close', () => {
    const reporter = new ProgressReporter(() => position, send);
    reporter.paused();
    reporter.paused();
    position = 1500;
    reporter.close();
    expect(send.mock.calls).toEqual([[1224, false], [1500, true]]);
  });

  it('opening and closing without watching sends nothing (start position is already saved)', () => {
    const reporter = new ProgressReporter(() => position, send, 1224);
    reporter.close();
    expect(send).not.toHaveBeenCalled();
  });

  it('closing after a pause waits for the same save instead of sending it twice', () => {
    const save = Promise.resolve();
    send.mockReturnValueOnce(save);
    const reporter = new ProgressReporter(() => position, send, 1224);
    reporter.playing();
    position = 1240.5;
    reporter.paused();
    expect(reporter.close()).toBe(save);
    expect(send.mock.calls).toEqual([[1240, false]]);
  });

  it('calling playing twice does not create two timers', () => {
    const reporter = new ProgressReporter(() => position, send);
    reporter.playing();
    reporter.playing();
    position = 2000;
    vi.advanceTimersByTime(10_000);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
