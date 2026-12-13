/**
 * Public Sync Agent.
 *
 * Subscribes to the authoritative store, projects only allowlisted public data
 * into envelopes, persists them in a local SQLite outbox, and pushes them to
 * Cloudflare with outbound HTTPS POST only. It never opens a listening socket
 * and never exposes a command path — Cloudflare cannot initiate a connection
 * to this machine.
 *
 * The store listener is synchronous and cheap: it writes one small row and
 * defers all network work with a timer. A dead network therefore cannot delay
 * scoring, and an exception can never propagate into `store.apply()`.
 */
import type { TournamentStore } from '../store/store';
import type { PublicSyncConfig } from './config';
import { buildPublicSnapshot, projectDelta } from '../../shared/publicSync';
import type { PublicEnvelope, BatchEnvelope, EventEnvelope } from '../../shared/publicSync';
import type { OutboxItem, PublicOutbox } from './outbox';

interface IngestAck {
  ok?: boolean;
  duplicate?: boolean;
  code?: string;
  needsSnapshot?: boolean;
  currentSeq?: number;
  count?: number;
}

export interface PublicSyncAgentStatus {
  publishing: boolean;
  pending: number;
  lastSuccessAt: number | null;
  lastError: string | null;
  lastSeq: number;
  lastAckedSeq: number;
  connection: 'idle' | 'sending' | 'ok' | 'retrying' | 'error';
}

export interface PublicSyncAgentOptions {
  config: PublicSyncConfig;
  store: TournamentStore;
  outbox: PublicOutbox;
  /** Injectable for tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
  retryBaseMs?: number;
  retryMaxMs?: number;
  /** How long a burst of changes waits for more of them before the POST. */
  coalesceMs?: number;
}

export class PublicSyncAgent {
  private config: PublicSyncConfig;
  private readonly store: TournamentStore;
  private readonly outbox: PublicOutbox;
  private readonly fetchImpl: typeof fetch;
  private readonly log: (message: string) => void;
  private readonly retryBaseMs: number;
  private readonly retryMaxMs: number;
  private readonly coalesceMs: number;
  private unsubscribe: (() => void) | null = null;
  private timer: NodeJS.Timeout | null = null;
  private flushing = false;
  private disposed = false;
  private lastSuccessAt: number | null = null;
  private lastError: string | null = null;

  constructor(options: PublicSyncAgentOptions) {
    this.config = options.config;
    this.store = options.store;
    this.outbox = options.outbox;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.log = options.log ?? (() => undefined);
    this.retryBaseMs = options.retryBaseMs ?? options.config.retryBaseMs;
    this.retryMaxMs = options.retryMaxMs ?? options.config.retryMaxMs;
    this.coalesceMs = options.coalesceMs ?? COALESCE_MS;
  }

  /** Subscribe to mutations and queue an initial full snapshot. */
  start(): void {
    this.setConfig(this.config);
  }

  /**
   * Apply a new Host configuration without recreating the outbox. Enabling
   * starts publishing; disabling only stops the subscription — local scoring,
   * operators and the store are untouched.
   */
  setConfig(next: PublicSyncConfig): void {
    this.config = next;

    if (!next.enabled || this.disposed) {
      this.stopPublishing();

      return;
    }

    if (this.unsubscribe) return; // already publishing with the updated values
    this.enqueueSnapshot();
    this.unsubscribe = this.store.subscribe((delta) => {
      try {
        const changes = projectDelta(delta, this.store.state);

        if (!changes) return;
        this.outbox.enqueue({ kind: 'event', changes }, this.config.tournamentId, Date.now());
        // A goal often comes with a clock start, a timeout and a card within a
        // second. Waiting one short beat lets the whole burst leave in a single
        // POST, and costs the spectator far less than one round trip.
        this.scheduleFlush(this.coalesceMs);
      } catch {
        // A queue failure must never surface as a failed tournament command.
        this.log('public sync: could not queue a public event');
      }
    });
    this.scheduleFlush(0);
  }

  /** Stop publishing but keep the durable queue for a later re-enable. */
  stopPublishing(): void {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }

    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** Ask the Host for a complete fresh snapshot right now. */
  triggerSnapshot(): void {
    if (!this.config.enabled || this.disposed) return;
    this.enqueueSnapshot();
    this.scheduleFlush(0);
  }

  status(): PublicSyncAgentStatus {
    const pending = this.outbox.count();
    let connection: PublicSyncAgentStatus['connection'] = 'idle';

    if (this.flushing) connection = 'sending';
    else if (this.lastError && pending > 0) connection = 'retrying';
    else if (this.lastError) connection = 'error';
    else if (this.lastSuccessAt !== null) connection = 'ok';

    return {
      publishing: this.unsubscribe !== null,
      pending,
      lastSuccessAt: this.lastSuccessAt,
      lastError: this.lastError,
      lastSeq: this.outbox.lastQueuedSeq(),
      lastAckedSeq: this.outbox.lastAckedSeq(),
      connection,
    };
  }

  stop(): void {
    this.disposed = true;
    this.stopPublishing();
  }

  /**
   * Drain the outbox in sequence. Public: tests call it directly instead of
   * waiting on timers. At most one drain runs at a time, which preserves order.
   * Returns the number of items confirmed by Cloudflare.
   */
  async flush(): Promise<number> {
    if (!this.config.enabled || this.disposed || this.flushing) return 0;
    this.flushing = true;
    let confirmed = 0;

    try {
      for (;;) {
        const now = Date.now();
        const item = this.outbox.nextPending(now);

        if (!item) break;

        // A run of consecutive queued events leaves in one POST. A snapshot
        // or a sequence break ends the batch, so ordering stays strict.
        if (item.envelope.kind === 'event') {
          const batchItems = [item];
          const events: EventEnvelope[] = [item.envelope];
          let expected = item.seq + 1;

          for (const candidate of this.outbox.peekPending(now, MAX_BATCH)) {
            if (candidate.seq <= item.seq) continue;

            if (candidate.seq !== expected) break;

            if (candidate.envelope.kind !== 'event') break;

            if (candidate.envelope.prevSeq !== candidate.seq - 1) break;
            batchItems.push(candidate);
            events.push(candidate.envelope);
            expected += 1;
          }

          const batch: BatchEnvelope = {
            schema: 1,
            kind: 'batch',
            syncId: this.config.tournamentId,
            events,
          };

          const result = await this.sendBatch(batch);

          if (this.disposed) break;

          if (!result.ok) {
            if (result.recover) {
              if (result.currentSeq !== undefined) this.outbox.alignSequence(result.currentSeq);
              this.enqueueSnapshot();
            }

            this.lastError = result.error ?? 'Delivery failed; the events stay queued.';
            const attempts = item.attempts + 1;
            const delay = Math.min(this.retryMaxMs, this.retryBaseMs * 2 ** Math.min(attempts - 1, 20));
            this.outbox.markFailed(item.seq, attempts, Date.now() + delay);
            this.scheduleFlush(delay);
            break;
          }

          // The Worker answered ok for the whole batch (applied or already
          // known), so every queued row in it is safe to clear.
          for (const entry of batchItems) {
            this.outbox.markAcked(entry.seq);
          }

          confirmed += batchItems.length;
          this.lastSuccessAt = Date.now();
          this.lastError = null;
          continue;
        }

        const result = await this.send(item.envelope);

        if (this.disposed) break;

        if (!result.ok) {
          if (result.recover) {
            // A stale snapshot carries the worker's high-water mark. Align to
            // it so a lost local outbox cannot loop on seq 1 forever.
            if (result.currentSeq !== undefined) this.outbox.alignSequence(result.currentSeq);
            this.enqueueSnapshot();
          }

          this.lastError = result.error ?? 'Delivery failed; the event stays queued.';
          const attempts = item.attempts + 1;
          const delay = Math.min(this.retryMaxMs, this.retryBaseMs * 2 ** Math.min(attempts - 1, 20));
          this.outbox.markFailed(item.seq, attempts, Date.now() + delay);
          this.scheduleFlush(delay);
          break;
        }

        this.outbox.markAcked(item.seq);
        this.lastSuccessAt = Date.now();
        this.lastError = null;
        confirmed += 1;
      }
    } catch {
      // Local outbox failure: leave everything queued and try again later.
      this.log('public sync: outbox could not be read');
      this.scheduleFlush(this.retryBaseMs);
    } finally {
      this.flushing = false;
    }

    return confirmed;
  }

  /** True when at least one row is waiting for delivery. */
  get pending(): number {
    return this.outbox.count();
  }

  private enqueueSnapshot(): void {
    const state = buildPublicSnapshot(this.store.state);
    const item = this.outbox.enqueue({ kind: 'snapshot', state }, this.config.tournamentId, Date.now());
    // The snapshot contains everything; events before it are superseded.
    this.outbox.dropBefore(item.seq);
  }

  private scheduleFlush(delay: number): void {
    if (this.disposed || this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, Math.max(0, delay));
    this.timer.unref?.();
  }

  private async sendBatch(batch: BatchEnvelope): Promise<{
    ok: boolean;
    recover?: boolean;
    currentSeq?: number;
    error?: string;
    count?: number;
  }> {
    return this.send(batch);
  }

  private async send(envelope: PublicEnvelope): Promise<{
    ok: boolean;
    recover?: boolean;
    currentSeq?: number;
    error?: string;
    count?: number;
  }> {
    try {
      const response = await this.fetchImpl(this.config.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.token}`,
        },
        body: JSON.stringify(envelope),
        signal: AbortSignal.timeout(15_000),
      });

      if (response.status === 401 || response.status === 403) {
        this.log('public sync: ingestion credentials were rejected');

        return { ok: false, error: 'The ingestion credential was rejected (HTTP 401/403).' };
      }

      let ack: IngestAck;

      try {
        // SAFETY: the ack is read at the network boundary and only its optional
        // boolean/string fields are inspected; no value is trusted for control.
        ack = (await response.json()) as IngestAck;
      } catch {
        return { ok: false, error: 'The worker returned an unreadable response.' };
      }

      // A duplicate acknowledgement means Cloudflare already has this event
      // durably; it is safe to clear the local row.
      if (response.ok && ack.ok === true) return { ok: true, count: ack.count };

      const recover = ack.needsSnapshot === true || RECOVERY_CODES.has(ack.code ?? '');
      this.log(
        recover
          ? `public sync: recovery requested (${ack.code ?? 'unknown'})`
          : `public sync: ingestion rejected (HTTP ${response.status}${ack.code ? `, ${ack.code}` : ''})`,
      );

      return {
        ok: false,
        recover,
        currentSeq: ack.currentSeq,
        error: recover
          ? `The worker asked for recovery (${ack.code ?? 'snapshot'}).`
          : `The worker rejected the event (HTTP ${response.status}).`,
      };
    } catch {
      // The URL is known-good HTTPS config; do not log tokens or response bodies.
      this.log('public sync: network request failed');

      return { ok: false, error: 'The public endpoint could not be reached.' };
    }
  }
}

const MAX_BATCH = 100;

/** Long enough to catch a burst of taps, short enough to feel live. */
const COALESCE_MS = 250;

const RECOVERY_CODES = new Set([
  'GAP',
  'SNAPSHOT_REQUIRED',
  'STALE_SNAPSHOT',
  'STALE_SEQUENCE',
  'PREV_MISMATCH',
  'SYNC_ID_MISMATCH',
]);

/** Kept for callers that want a typed view of the next queued item. */
export type PendingItem = OutboxItem;
