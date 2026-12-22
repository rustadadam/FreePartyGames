// The client's room clock: it runs on game time and must survive a phone sleeping.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServerClock, localNow } from '../src/client/net/clock';

afterEach(() => vi.useRealTimers());

describe('ServerClock', () => {
  it('a new welcome drops old samples: performance.now() stood still while the phone slept', () => {
    const clock = new ServerClock();
    const t = localNow();
    clock.seed(t);
    clock.sample(t - 2, t); // a very fast ping, which would win for minutes
    clock.seed(t + 60_000); // after the sleep the server is a minute further on
    clock.sample(t - 80, t + 60_000);
    expect(Math.abs(clock.now() - t - 60_000)).toBeLessThan(1000);
  });

  it('stands still while paused; a callback set on game time fires after the time left', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const clock = new ServerClock();
    const start = clock.now();
    const fn = vi.fn();
    clock.at(start + 10_000, fn);
    vi.advanceTimersByTime(4_000);
    clock.setPause({ since: localNow(), total: 0 });
    const frozen = clock.now();
    vi.advanceTimersByTime(60_000);
    expect(clock.now()).toBe(frozen);
    expect(fn).not.toHaveBeenCalled();
    clock.setPause({ since: null, total: 60_000 });
    expect(clock.now()).toBeCloseTo(frozen, -1);
    expect(clock.toLocal(start + 10_000) - localNow()).toBeCloseTo(6_000, -1);
    vi.advanceTimersByTime(5_900);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
