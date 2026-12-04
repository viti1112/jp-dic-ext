import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createThrottle } from './throttle.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createThrottle', () => {
  it('runs the first call immediately', () => {
    const fn = vi.fn();
    const throttled = createThrottle(fn, 60);
    throttled.call(1);
    expect(fn).toHaveBeenCalledWith(1);
  });

  it('runs only the latest call made during the window, once the window ends', () => {
    const fn = vi.fn();
    const throttled = createThrottle(fn, 60);
    throttled.call(1);
    throttled.call(2);
    throttled.call(3);
    expect(fn).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(60);
    expect(fn).toHaveBeenCalledTimes(2);
    expect(fn).toHaveBeenLastCalledWith(3);
  });

  it('does not run a trailing call when nothing arrived during the window', () => {
    const fn = vi.fn();
    const throttled = createThrottle(fn, 60);
    throttled.call(1);
    vi.advanceTimersByTime(200);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('keeps throttling after a trailing call - it opens a new window of its own', () => {
    const fn = vi.fn();
    const throttled = createThrottle(fn, 60);
    throttled.call(1);
    throttled.call(2);
    vi.advanceTimersByTime(60); // trailing call with 2
    throttled.call(3);
    expect(fn).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60);
    expect(fn).toHaveBeenLastCalledWith(3);
  });

  it('cancel() drops a pending trailing call and lets the next call run immediately', () => {
    const fn = vi.fn();
    const throttled = createThrottle(fn, 60);
    throttled.call(1);
    throttled.call(2);
    throttled.cancel();
    vi.advanceTimersByTime(60);
    expect(fn).toHaveBeenCalledTimes(1);

    throttled.call(3);
    expect(fn).toHaveBeenLastCalledWith(3);
  });
});
