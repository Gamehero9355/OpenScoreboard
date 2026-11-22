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
  events?: Array<{ seq: number; changes?: PublicChanges }>;
  error?: string;
}

interface WireFrame {
  type?: string;
  seq?: number;
  eventId?: string;
  serverTime?: number;
}

const MAX_BACKOFF_MS = 8000;

const MAX_CATCHUP = 500;

export class PublicTournamentClient {
  private readonly syncId: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly socketFactory: PublicSocketFactory;
  private readonly retryBaseMs: number;
  private readonly retryMaxMs: number;
  private readonly listeners = new Set<() => void>();
  private socket: PublicSocket | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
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

  /** Fetch the initial snapshot, then open the public WebSocket. */
  async start(): Promise<void> {
    if (this.disposed) return;
    await this.refresh();
    this.open();
  }

  /**
   * Pause delivery without invalidating the client. React StrictMode mounts the
   * provider effect twice with the same instance, so a stop must be resumable
   * by the following start — and it must not drop React's subscription.
   */
  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;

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
    void this.refresh();

    if (this.socket?.readyState === 1) return;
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

        observeServerTime(body.snapshot.publishedAt);
        const seq = body.seq ?? body.snapshot.publishedAt;
        this.patch({
          publicState: body.snapshot,
          state: stateFromPublic(body.snapshot),
          seq,
          snapshotSeq: body.snapshotSeq ?? seq,
          connection: this.socket?.readyState === 1 ? 'live' : this.snapshot.connection,
          error: null,
          lastMessageAt: Date.now(),
        });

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
      // Catch up on anything that landed between the REST fetch and the upgrade.
      void this.fetchChanges();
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

    if (frame.type === 'snapshot') {
      void this.refresh();

      return;
    }

    if (frame.type !== 'event' || frame.seq === undefined) return;

    if (frame.serverTime !== undefined) observeServerTime(frame.serverTime);

    if (frame.seq <= this.snapshot.seq) return;

    if (frame.seq > this.snapshot.seq + 1) {
      void this.refresh();

      return;
    }

    void this.fetchChanges();
  }

  private async fetchChanges(): Promise<void> {
    if (this.disposed) return;
    const after = this.snapshot.seq;

    try {
      const response = await this.fetchImpl(
        `${this.baseUrl}/api/events?syncId=${encodeURIComponent(this.syncId)}&after=${after}&limit=${MAX_CATCHUP}`,
        { cache: 'no-store' },
      );

      if (!response.ok) return;
      // SAFETY: parsed at the HTTP boundary; each event's change set is applied
      // by the same projector the Worker uses on the server side.
      const body = (await response.json()) as EventsResponse;

      if (body.ok !== true || !body.events) return;
      let publicState = this.snapshot.publicState;

      if (!publicState) {
        void this.refresh();

        return;
      }

      let seq = after;

      for (const event of body.events) {
        if (event.seq <= seq) continue;

        if (event.seq > seq + 1 || !event.changes) {
          void this.refresh();

          return;
        }

        publicState = applyPublicChanges(publicState, event.changes);
        seq = event.seq;
      }

      if (seq > after) {
        this.patch({
          publicState,
          state: stateFromPublic(publicState),
          seq,
          snapshotSeq: this.snapshot.snapshotSeq,
        });
      } else if (body.seq !== undefined && body.seq > seq) {
        // The worker is ahead of the events it still retains: fetch a snapshot.
        void this.refresh();
      }
    } catch {
      /* the next socket frame or reconnect will retry */
    }
  }
}
