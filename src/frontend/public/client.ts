/**
 * Public Tournament Client — deliberately separate from `lib/live.ts`.
 *
 * This client is read-only: it fetches a snapshot from the public REST API,
 * opens a WebSocket to the public endpoint, applies incremental events, and
 * reconnects with backoff. It has no command method, no token, and no access to
 * the local Host/Operator connection.
 */
import type { TournamentState } from '../../shared/types';
import type { PublicChanges, PublicSnapshotState } from '../../shared/publicSync';
import { applyPublicChanges, stateFromPublic } from './model';
import { observeServerTime } from '../lib/serverClock';

export type PublicConnection = 'connecting' | 'live' | 'reconnecting' | 'offline' | 'error';

export interface PublicClientSnapshot {
  version: number;
  connection: PublicConnection;
  seq: number;
  snapshotSeq: number;
  state: TournamentState | null;
  publicState: PublicSnapshotState | null;
  lastMessageAt: number;
  reconnects: number;
  error: string | null;
}

/** The small part of the WebSocket API this client needs (injectable in tests). */
export interface PublicSocket {
  readonly readyState: number;
  onopen: (() => void) | null;
  onmessage: ((event: { data: string }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(): void;
}

export type PublicSocketFactory = (url: string) => PublicSocket;

export interface PublicClientOptions {
  syncId: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  socketFactory?: PublicSocketFactory;
  retryBaseMs?: number;
  retryMaxMs?: number;
  /** Override the fallback read that a silent greeting waits for (tests). */
  initialReadMs?: number;
}

interface StateResponse {
  ok?: boolean;
  seq?: number;
  snapshotSeq?: number;
  snapshot?: PublicSnapshotState | null;
  error?: string;
}

interface EventsResponse {
  ok?: boolean;
  seq?: number;
  stateSeq?: number;
  snapshot?: PublicSnapshotState | null;
  upToDate?: boolean;
  error?: string;
}

interface WireFrame {
  type?: string;
  seq?: number;
  stateSeq?: number;
  snapshotSeq?: number;
  eventId?: string;
  serverTime?: number;
  changes?: PublicChanges;
  events?: Array<{ seq: number; changes?: PublicChanges }>;
  state?: PublicSnapshotState | null;
}

const MAX_BACKOFF_MS = 8000;

const MAX_CATCHUP = 500;

/**
 * Bursts of frames (fast scoring on several fields) are coalesced for this
 * long; one catch-up call then fetches the whole backlog at once.
 */
const BURST_MS = 350;

/**
 * How long the client waits for the mirror's greeting before it assumes the
 * Worker is older than this page and asks for the backlog by HTTP instead.
 */
const HELLO_TIMEOUT_MS = 2000;

/**
 * How long a cold load waits for the greeting that carries the state before it
 * reads the state over HTTP instead. The socket greeting is sent with the
 * upgrade, so this only ever fires when the socket itself cannot connect.
 */
const INITIAL_READ_MS = 3000;

/**
 * The ping that proves an open socket is still delivering, every minute. A dead
 * socket without a close frame is found within that minute, and the mirror
 * wakes once per page per minute instead of twice — about 1,440 log events per
 * open page per day.
 */
const HEARTBEAT_MS = 60_000;

/**
 * Two heartbeats. While the pings arrive, the last frame is never older than
 * this, so a tab that comes back into view does not buy a snapshot it already
 * has.
 */
const FRESH_MS = 120_000;

export class PublicTournamentClient {
  private readonly syncId: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly socketFactory: PublicSocketFactory;
  private readonly retryBaseMs: number;
  private readonly retryMaxMs: number;
  private readonly initialReadMs: number;
  private readonly listeners = new Set<() => void>();
  private socket: PublicSocket | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private catchupTimer: ReturnType<typeof setTimeout> | null = null;
  private helloTimer: ReturnType<typeof setTimeout> | null = null;
  private initialTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private greeted = false;
  private catchupInFlight = false;
  private attempts = 0;
  private disposed = false;
  private version = 0;
  private snapshot: PublicClientSnapshot = {
    version: 0,
    connection: 'connecting',
    seq: 0,
    snapshotSeq: 0,
    state: null,
    publicState: null,
    lastMessageAt: 0,
    reconnects: 0,
    error: null,
  };

  constructor(options: PublicClientOptions) {
    this.syncId = options.syncId;
    this.baseUrl = (options.baseUrl ?? globalThis.location?.origin ?? 'http://localhost').replace(/\/+$/, '');
    // Native fetch must not be stored as a method: `this.fetchImpl(...)` would
    // bind `this` to this client and the browser throws "Illegal invocation".
    this.fetchImpl =
      options.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
    this.retryBaseMs = options.retryBaseMs ?? 350;
    this.retryMaxMs = options.retryMaxMs ?? MAX_BACKOFF_MS;
    this.initialReadMs = options.initialReadMs ?? INITIAL_READ_MS;
    const factory = options.socketFactory;

    if (factory) {
      this.socketFactory = factory;
    } else {
      // SAFETY: the browser WebSocket satisfies the small structural interface
      // above; tests inject a fake with the same shape.
      this.socketFactory = (url: string) => new WebSocket(url) as PublicSocket;
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): PublicClientSnapshot => this.snapshot;

  private patch(changes: Partial<PublicClientSnapshot>): void {
    this.version += 1;
    this.snapshot = { ...this.snapshot, ...changes, version: this.version };

    for (const listener of this.listeners) listener();
  }

  /**
   * Open the public WebSocket. Its greeting carries the whole state, so a normal
   * page load costs one request instead of two. Only a socket that stays
   * silent for `initialReadMs` falls back to the REST read below.
   */
  async start(): Promise<void> {
    if (this.disposed) return;
    this.open();
    this.armInitialRead();
  }

  private armInitialRead(): void {
    this.clearInitialTimer();
    this.initialTimer = setTimeout(() => {
      this.initialTimer = null;

      if (!this.snapshot.publicState) void this.refresh();
    }, this.initialReadMs);
  }

  private clearInitialTimer(): void {
    if (this.initialTimer) clearTimeout(this.initialTimer);
    this.initialTimer = null;
  }

  /**
   * Pause delivery without invalidating the client. React StrictMode mounts the
   * provider effect twice with the same instance, so a stop must be resumable
   * by the following start — and it must not drop React's subscription.
   */
  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;

    if (this.catchupTimer) clearTimeout(this.catchupTimer);
    this.catchupTimer = null;
    this.clearInitialTimer();
    this.clearSocketTimers();

    try {
      this.socket?.close();
    } catch {
      /* already closed */
    }

    this.socket = null;
  }

  /** Final teardown, used only when the client instance is discarded. */
  dispose(): void {
    this.disposed = true;
    this.stop();
    this.listeners.clear();
  }

  /** Called when the tab returns or the browser reports the network back. */
  revive(): void {
    if (this.disposed) return;
    const live = this.socket?.readyState === 1;

    // An open socket already pushes every change, and the heartbeat below keeps
    // proving it is alive. Asking for a snapshot on every tab focus was the
    // page's biggest avoidable cost: one mirror request per glance.
    if (live && Date.now() - this.snapshot.lastMessageAt < FRESH_MS) return;

    void this.refresh();

    if (live) return;
    this.attempts = 0;
    this.open();
  }

  async refresh(): Promise<void> {
    if (this.disposed) return;

    // A cold page load can lose the first request (VPN/proxy waking up, an
    // extension racing the page). Retry a few times before declaring failure.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await this.fetchImpl(
          `${this.baseUrl}/api/state?syncId=${encodeURIComponent(this.syncId)}`,
          { cache: 'no-store' },
        );

        if (!response.ok) {
          this.patch({ connection: 'offline', error: `HTTP ${response.status}` });

          return;
        }

        // SAFETY: parsed at the network boundary; hydration re-checks every slice.
        const body = (await response.json()) as StateResponse;

        if (body.ok !== true || !body.snapshot) {
          // An empty mirror is a real answer, not a pending connection.
          this.patch({
            connection: 'error',
            error: body.error ?? `No public data for tournament "${this.syncId}" yet`,
          });

          return;
        }

        const seq = body.seq ?? body.snapshot.publishedAt;
        this.applyState(body.snapshot, seq, body.snapshotSeq ?? seq);

        return;
      } catch {
        if (attempt === 2) {
          this.patch({ connection: 'offline', error: 'Public API unavailable' });

          return;
        }
      }

      await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));

      if (this.disposed) return;
    }
  }

  private open(): void {
    if (this.disposed) return;

    try {
      this.socket?.close();
    } catch {
      /* ignore */
    }

    const wsUrl = `${this.baseUrl.replace(/^http/, 'ws')}/ws?syncId=${encodeURIComponent(this.syncId)}`;
    const socket = this.socketFactory(wsUrl);
    this.socket = socket;
    this.greeted = false;

    const connection = this.snapshot.error && !this.snapshot.state
      ? 'error'
      : this.attempts > 0
        ? 'reconnecting'
        : 'connecting';

    this.patch({ connection });

    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.attempts = 0;
      this.patch({ connection: 'live', error: null, lastMessageAt: Date.now() });
      this.startHeartbeat(socket);
      // The mirror greets every socket with its current sequence, so the usual
      // page load needs no catch-up call at all. A Worker older than this page
      // stays silent: ask once, so a change that landed between the REST read
      // and the upgrade is never lost.
      this.helloTimer = setTimeout(() => {
        this.helloTimer = null;

        if (!this.greeted) void this.fetchChanges();
      }, HELLO_TIMEOUT_MS);
    };

    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
      this.patch({ lastMessageAt: Date.now() });
      this.onMessage(event.data);
    };

    socket.onerror = () => {
      /* the close handler owns the retry */
    };

    socket.onclose = () => {
      if (this.socket !== socket || this.disposed) return;
      this.clearSocketTimers();
      this.socket = null;
      this.patch({ connection: 'reconnecting' });
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.timer !== null) return;
    this.attempts += 1;
    const delay = Math.min(this.retryMaxMs, this.retryBaseMs * 2 ** Math.min(this.attempts - 1, 10));
    this.timer = setTimeout(() => {
      this.timer = null;
      this.patch({ reconnects: this.snapshot.reconnects + 1 });
      this.open();
    }, delay);
  }

  private onMessage(raw: string): void {
    let frame: WireFrame;

    try {
      // SAFETY: the frame is parsed at the socket boundary; every field used
      // below is checked before it changes local state.
      frame = JSON.parse(raw) as WireFrame;
    } catch {
      return;
    }

    if (frame.type === 'hello') {
      this.greeted = true;

      if (this.helloTimer) clearTimeout(this.helloTimer);
      this.helloTimer = null;

      if (frame.serverTime !== undefined) observeServerTime(frame.serverTime);

      // The greeting carries the whole state: a cold load reads it from here
      // and spends no `/api/state` request. A page that already holds a state
      // at least as new as the greeting keeps what it has.
      if (frame.state) {
        const seq = frame.stateSeq ?? frame.seq ?? this.snapshot.seq;

        if (seq >= this.snapshot.seq) {
          this.applyState(frame.state, seq, frame.snapshotSeq ?? seq);

          return;
        }
      }

      // An older Worker greets without a state. Read it once over HTTP.
      if (!this.snapshot.publicState) {
        void this.refresh();

        return;
      }

      // Only a mirror ahead of the state we already hold costs a request.
      if ((frame.seq ?? 0) > this.snapshot.seq) this.scheduleCatchup();

      return;
    }

    if (frame.type === 'snapshot') {
      void this.refresh();

      return;
    }

    if (frame.type === 'event' && frame.seq !== undefined) {
      if (frame.serverTime !== undefined) observeServerTime(frame.serverTime);

      if (frame.seq <= this.snapshot.seq) return;

      // The frame carries the change itself, so a score reaches the screen
      // with no extra HTTP request. A frame without changes (an older
      // Worker) falls back to the catch-up call below.
      if (frame.changes === undefined || frame.seq > this.snapshot.seq + 1) {
        this.scheduleCatchup();

        return;
      }

      this.applyChanges(frame.seq, frame.changes);

      return;
    }

    if (frame.type === 'batch' && frame.seq !== undefined) {
      if (frame.serverTime !== undefined) observeServerTime(frame.serverTime);

      if (frame.seq <= this.snapshot.seq || !frame.events) return;

      if (frame.events[0]?.seq !== this.snapshot.seq + 1) {
        this.scheduleCatchup();

        return;
      }

      let publicState = this.snapshot.publicState;
      let seq = this.snapshot.seq;

      for (const event of frame.events) {
        if (!publicState || !event.changes || event.seq !== seq + 1) {
          this.scheduleCatchup();

          return;
        }

        publicState = applyPublicChanges(publicState, event.changes);
        seq = event.seq;
      }

      if (!publicState) {
        this.scheduleCatchup();

        return;
      }

      this.patch({
        publicState,
        state: stateFromPublic(publicState),
        seq,
        lastMessageAt: Date.now(),
      });
    }
  }

  /** Take a full state from any source: the greeting, a catch-up or the REST read. */
  private applyState(publicState: PublicSnapshotState, seq: number, snapshotSeq = seq): void {
    observeServerTime(publicState.publishedAt);
    this.clearInitialTimer();
    this.patch({
      publicState,
      state: stateFromPublic(publicState),
      seq,
      snapshotSeq,
      connection: this.socket?.readyState === 1 ? 'live' : this.snapshot.connection,
      error: null,
      lastMessageAt: Date.now(),
    });
  }

  private applyChanges(seq: number, changes: PublicChanges): void {
    const publicState = this.snapshot.publicState;

    if (!publicState) {
      void this.refresh();

      return;
    }

    const next = applyPublicChanges(publicState, changes);
    this.patch({ publicState: next, state: stateFromPublic(next), seq });
  }

  private startHeartbeat(socket: PublicSocket): void {
    this.stopHeartbeat();
    this.heartbeat = setInterval(() => {
      if (this.socket !== socket || socket.readyState !== 1) return;

      try {
        socket.send('ping');
      } catch {
        /* the close handler owns the retry */
      }
    }, HEARTBEAT_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }

  private clearSocketTimers(): void {
    this.stopHeartbeat();

    if (this.helloTimer) clearTimeout(this.helloTimer);
    this.helloTimer = null;
  }

  /** Coalesce a burst of change notices into one catch-up request. */
  private scheduleCatchup(): void {
    if (this.disposed || this.catchupTimer !== null) return;
    this.catchupTimer = setTimeout(() => {
      this.catchupTimer = null;
      void this.fetchChanges();
    }, BURST_MS);
  }

  /** One call returns the full current state, however many changes were missed. */
  private async fetchChanges(): Promise<void> {
    if (this.disposed || this.catchupInFlight) return;
    this.catchupInFlight = true;
    const after = this.snapshot.seq;

    try {
      const response = await this.fetchImpl(
        `${this.baseUrl}/api/events?syncId=${encodeURIComponent(this.syncId)}&after=${after}&limit=${MAX_CATCHUP}`,
        { cache: 'no-store' },
      );

      if (!response.ok) return;
      // SAFETY: parsed at the HTTP boundary; the snapshot is hydrated by the
      // same projector the first load uses.
      const body = (await response.json()) as EventsResponse;

      if (body.ok !== true) return;

      if (body.upToDate === true) return;

      if (body.snapshot) this.applyState(body.snapshot, body.stateSeq ?? body.seq ?? after);
    } catch {
      /* the next socket frame or reconnect will retry */
    } finally {
      this.catchupInFlight = false;
    }
  }
}
