export interface Throttle<A> {
  call(arg: A): void;
  /** Drops any pending trailing call and ends the current window, so the next `call()` runs immediately. */
  cancel(): void;
}

/**
 * Leading + trailing throttle: the first call in a window runs right away,
 * and the *latest* call made during the window runs once it ends. A
 * leading-only throttle would silently drop the last `mousemove` whenever
 * the cursor stops inside a window - leaving the popup on the word the
 * cursor was over ~60ms earlier, or on nothing at all.
 */
export function createThrottle<A>(fn: (arg: A) => void, windowMs: number): Throttle<A> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { arg: A } | null = null;

  function openWindow(): void {
    timer = setTimeout(() => {
      timer = null;
      if (!pending) return;
      const { arg } = pending;
      pending = null;
      fn(arg);
      openWindow();
    }, windowMs);
  }

  return {
    call(arg) {
      if (timer !== null) {
        pending = { arg };
        return;
      }
      fn(arg);
      openWindow();
    },
    cancel() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pending = null;
    },
  };
}
