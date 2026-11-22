import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { RefObject } from 'react';
import type { Match, TimerState } from '../../shared/types';
import { timerMs } from '../../shared/matchUtils';
import { live, type LiveSnapshot } from './live';
import { serverNow } from './serverClock';
import { isTypingTarget } from './util';

/** Subscribe to the live client. The snapshot identity changes on every update. */
export function useLive(): LiveSnapshot {
  return useSyncExternalStore(live.subscribe, live.getSnapshot, live.getSnapshot);
}

/**
 * Clock value for a match timer.
 *
 * The server sends an anchor, the browser interpolates: one timer tick per
 * visible board instead of one WebSocket message per tick per client. At 100
 * spectators that is the difference between a quiet Wi-Fi channel and a busy
 * one.
 */
export function useClockValue(timer: TimerState | null | undefined): number {
  const [value, setValue] = useState(() => (timer ? timerMs(timer, serverNow()) : 0));
  const timerRef = useRef(timer);
  timerRef.current = timer;

  const running = Boolean(timer?.running);
  const anchorAt = timer?.anchorAt ?? null;
  const elapsed = timer?.elapsedMs ?? 0;
  const mode = timer?.mode ?? 'down';
  const duration = timer?.durationSec ?? 0;
  const periodCount = timer?.periodCount ?? 2;
  const period = timer?.period ?? 1;
  const periodDuration = timer?.periodDurationSec ?? duration / (periodCount === 1 ? 1 : 2);
  const periodStart = timer?.periodStartElapsedMs ?? 0;

  useEffect(() => {
    const current = timerRef.current;
    setValue(current ? timerMs(current, serverNow()) : 0);

    if (!running) return;

    const id = window.setInterval(() => {
      const live2 = timerRef.current;

      if (!live2) return;
      setValue(timerMs(live2, serverNow()));
    }, 200);

    return () => window.clearInterval(id);
    // Re-anchor whenever the authoritative timer changes.
  }, [running, anchorAt, elapsed, mode, duration, periodCount, period, periodDuration, periodStart]);

  return value;
}

/** Where the scoreboard clock stands: milliseconds on it, whether the countdown has run out, and whether the break is showing. */
export type MatchClock = { ms: number; over: boolean; atBreak: boolean };

export function useMatchClock(match: Match | null | undefined): MatchClock {
  const timer = match?.timer ?? null;
  const ms = useClockValue(timer);
  const breakMs = useBreakRemaining(match);
  const atBreak = breakMs !== null;

  return {
    // During the break the screen shows the break countdown, not the match
    // clock: the match clock is stopped at zero and says nothing at all.
    ms: atBreak ? breakMs : ms,
    over: !atBreak && Boolean(timer && timer.mode === 'down' && ms <= 0),
    atBreak,
  };
}

/**
 * The break countdown, in milliseconds left.
 *
 * Null when the match is not at its break. The countdown stops at zero: the
 * second half is still started by the host, because the teams have to be back
 * on their feet first.
 */
export function useBreakRemaining(match: Match | null | undefined): number | null {
  const atBreak = match?.state === 'HALFTIME';
  const endsAt = match?.timer.breakEndsAt ?? null;
  const held = match?.timer.breakRemainingMs ?? null;
  const [now, setNow] = useState(() => serverNow());

  useEffect(() => {
    // A held break has no anchor and does not tick; its remaining time is data.
    if (!atBreak || endsAt === null || held !== null) return;
    setNow(serverNow());
    // The match clock is stopped during the break, so this clock needs its own
    // tick: it is the only thing moving on the wall.
    const id = window.setInterval(() => setNow(serverNow()), 250);

    return () => window.clearInterval(id);
  }, [atBreak, endsAt, held]);

  if (!atBreak) return null;

  if (endsAt === null) return held !== null ? Math.max(0, held) : null;

  return Math.max(0, endsAt - now);
}

/** A ticking timestamp, for "saved 3s ago" style indicators. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    const id = window.setInterval(() => setNow(serverNow()), intervalMs);

    return () => window.clearInterval(id);
  }, [intervalMs]);

  return now;
}

export interface FullscreenControls {
  supported: boolean;
  active: boolean;
  toggle: () => void;
}

export function useFullscreen(): FullscreenControls {
  const [active, setActive] = useState(() => Boolean(document.fullscreenElement));
  const supported = document.documentElement.requestFullscreen !== undefined;

  useEffect(() => {
    const onChange = () => setActive(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);

    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggle = useCallback(() => {
    if (!supported) return;

    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void document.documentElement.requestFullscreen().catch(() => undefined);
    }
  }, [supported]);

  return { supported, active, toggle };
}

/** Keep the screen awake on a tablet that is acting as a scoreboard. */
export function useWakeLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;

    interface WakeLockSentinel {
      release: () => Promise<void>;
      addEventListener: (type: string, listener: () => void) => void;
    }

    // SAFETY: the Screen Wake Lock API is missing from this TypeScript lib
    // target; the optional property only labels what the runtime may offer and
    // every use below guards on its presence first.
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinel> };
    };

    if (!nav.wakeLock) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    const acquire = () => {
      nav
        .wakeLock!.request('screen')
        .then((lock) => {
          if (cancelled) {
            void lock.release();

            return;
          }

          sentinel = lock;
          lock.addEventListener('release', () => {
            sentinel = null;
          });
        })
        .catch(() => undefined);
    };

    acquire();

    const onVisible = () => {
      if (document.visibilityState === 'visible' && !sentinel) acquire();
    };

    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      void sentinel?.release().catch(() => undefined);
    };
  }, [enabled]);
}

export type HotkeyMap = Record<string, (event: KeyboardEvent) => void>;

/**
 * Keyboard shortcuts for the operator. Ignored while the user is typing, and
 * always additive: every shortcut also exists as a visible button.
 */
export function useHotkeys(map: HotkeyMap, enabled = true): void {
  const mapRef = useRef(map);
  mapRef.current = map;

  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const handler = mapRef.current[key];

      if (!handler) return;
      event.preventDefault();
      handler(event);
    };

    window.addEventListener('keydown', onKeyDown);

    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled]);
}

export function useLocalStorage<T>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(key);

      // SAFETY: the only writer is `set` below, which stores JSON.stringify of
      // the same T; a corrupt or foreign entry falls back to `initial` via the
      // catch around this parse.
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });

  const set = useCallback(
    (next: T) => {
      setValue(next);

      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* ignore */
      }
    },
    [key],
  );

  return [value, set];
}

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title;
  }, [title]);
}

/**
 * Live content-box size of an element.
 *
 * For a layout that has to fit itself to the space it is given -- the wall
 * poster scales itself to its frame instead of asking the reader to zoom. A
 * ResizeObserver rather than a window resize listener, so it also follows a
 * panel that changes size without the window doing so.
 */
export function useElementSize(ref: RefObject<HTMLElement>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = ref.current;

    if (!element) return;

    // Sub-pixel churn from a scrollbar appearing would otherwise re-render on
    // every frame, so only a real change is published.
    const measure = (width: number, height: number): void => {
      setSize((current) =>
        Math.abs(current.width - width) < 0.5 && Math.abs(current.height - height) < 0.5
          ? current
          : { width, height },
      );
    };

    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;

      if (box) measure(box.width, box.height);
    });

    observer.observe(element);
    const box = element.getBoundingClientRect();
    measure(box.width, box.height);

    return () => observer.disconnect();
  }, [ref]);

  return size;
}

export interface SelectionPill {
  /** Left offset of the selected item, relative to the container. */
  x: number;
  /** Width of the selected item. */
  w: number;
}

/**
 * Geometry for a sliding selection pill: the element inside the measured
 * container that holds `aria-current="page"` (the top bar) or
 * `aria-pressed="true"` (a segmented switch), measured against the container.
 * Null while nothing is selected.
 *
 * Attach `containerRef` to the element the pill moves within. It is a callback
 * ref rather than a plain ref object on purpose: pages often render the switch
 * only once their data has arrived over the WebSocket, and a plain ref would
 * measure once, find nothing, and never try again -- the pill would sit empty
 * until the first selection change. With the callback ref, the container
 * mounting is itself a trigger.
 *
 * Re-measures whenever `deps` change and whenever the container's own box
 * changes -- window resizes, a locale switch, a flex reflow -- so the pill
 * never sits on a stale rectangle. The companion `settled` flag turns true
 * shortly after the first placement: callers arm their CSS transition on it,
 * so the initial paint lands where it belongs instead of sliding in from an
 * edge. The arming uses a timer beside the animation frame because a
 * backgrounded tab never fires rAF at all -- without the fallback the
 * transition would stay disarmed until the pane came back to the foreground.
 */
/** Ref to attach to the sliding container, the measured pill rectangle, and the flag that arms the CSS transition. */
export type SelectionPillControls = {
  containerRef: (node: HTMLElement | null) => void;
  pill: SelectionPill | null;
  settled: boolean;
};

export function useSelectionPill(deps: unknown[]): SelectionPillControls {
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const [pill, setPill] = useState<SelectionPill | null>(null);
  const [settled, setSettled] = useState(false);

  const containerRef = useCallback((node: HTMLElement | null) => setContainer(node), []);

  useLayoutEffect(() => {
    if (!container) return;

    const measure = () => {
      const active = container.querySelector<HTMLElement>('[aria-current="page"], [aria-pressed="true"]');

      if (!active) {
        setPill(null);

        return;
      }

      setPill({ x: active.offsetLeft, w: active.offsetWidth });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    const arm = (): void => setSettled(true);
    const frame = requestAnimationFrame(arm);
    const fallback = window.setTimeout(arm, 150);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.clearTimeout(fallback);
    };
    // The caller owns the re-measure triggers; this hook is the measuring tape.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [container, ...deps]);

  return { containerRef, pill, settled };
}
