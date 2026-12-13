/**
 * SQLite-backed Durable Object that mirrors the public projection of one
 * tournament. One instance per `syncId`; all state lives in its private SQL
 * database so the object can hibernate between messages.
 *
 * There is deliberately no write path from the public side: `fetch()` only
 * accepts a WebSocket upgrade. Ingestion and reads happen through typed RPC
 * methods called by the Worker after authentication.
 */
import { DurableObject } from 'cloudflare:workers';
import { materialize } from './materialize';
import type {
  BatchEnvelope,
  EventEnvelope,
  IngestEnvelope,
  PublicChanges,
  PublicEvent,
  PublicSnapshotState,
  SnapshotEnvelope,
} from './protocol';
import { SYNC_SCHEMA } from './protocol';

const MAX_RETAINED_EVENTS = 1000;

export type IngestResult =
  | {
      ok: true;
      applied: true;
      duplicate: false;
      seq: number;
      eventId: string;
      lastSeq: number;
      snapshotSeq: number;
    }
  | {
      ok: true;
      applied: false;
      duplicate: true;
      seq: number;
      eventId: string;
      lastSeq: number;
      snapshotSeq: number;
    }
  | {
      ok: false;
      code:
        | 'SYNC_ID_MISMATCH'
        | 'STALE_SNAPSHOT'
        | 'STALE_SEQUENCE'
        | 'GAP'
        | 'PREV_MISMATCH'
        | 'SNAPSHOT_REQUIRED';
      currentSeq: number;
      needsSnapshot: boolean;
      message: string;
    };

export type BatchIngestResult =
  | {
      ok: true;
      applied: boolean;
      duplicate: boolean;
      seq: number;
      eventId: string;
      lastSeq: number;
      snapshotSeq: number;
      count: number;
    }
  | Extract<IngestResult, { ok: false }>;

export interface MirrorState {
  schema: 1;
  syncId: string;
  /** Last applied sequence (snapshot or event). */
  seq: number;
  /** Sequence of the last full snapshot; needed for snapshot recovery. */
  snapshotSeq: number;
  /** Sequence of the materialized state returned in `snapshot`. */
  stateSeq: number;
  snapshot: PublicSnapshotState | null;
  eventCount: number;
  updatedAt: number;
}

export interface StoredPublicEvent {
  seq: number;
  eventId: string;
  kind: 'snapshot' | 'event';
  createdAt: number;
  changes?: PublicChanges;
}

interface MetaRow {
  syncId: string;
  lastSeq: number;
  snapshotSeq: number;
  updatedAt: number;
}

interface SnapshotRow {
  seq: number;
  stateSeq: number;
  payload: string;
  updatedAt: number;
}

export class TournamentDurableObject extends DurableObject<Env> {
  private readonly sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        sync_id TEXT NOT NULL,
        last_seq INTEGER NOT NULL,
        snapshot_seq INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        event_id TEXT PRIMARY KEY,
        seq INTEGER NOT NULL UNIQUE,
        kind TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS events_seq_idx ON events(seq);
      CREATE TABLE IF NOT EXISTS snapshot (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        seq INTEGER NOT NULL,
        state_seq INTEGER NOT NULL,
        payload TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  /* ---------------------------------------------------------------- */
  /* RPC: ingestion                                                    */
  /* ---------------------------------------------------------------- */

  ingest(envelope: IngestEnvelope): IngestResult | BatchIngestResult {
    const meta = this.getMeta();

    if (meta && meta.syncId !== envelope.syncId) {
      return this.reject('SYNC_ID_MISMATCH', meta, 'This mirror belongs to another sync id.', false);
    }

    if (envelope.kind === 'batch') return this.ingestBatch(envelope, meta);

    if (this.hasEventId(envelope.eventId)) {
      return this.duplicate(envelope, meta);
    }

    return envelope.kind === 'snapshot'
      ? this.applySnapshot(envelope, meta)
      : this.applyEvent(envelope, meta);
  }

  private ingestBatch(envelope: BatchEnvelope, meta: MetaRow | null): IngestResult | BatchIngestResult {
    let lastSeq = meta?.lastSeq ?? 0;
    let applied = 0;
    let firstFailure: Extract<IngestResult, { ok: false }> | null = null;

    // Apply the whole batch in one transaction per event, but answer with one
    // response. A duplicate is skipped; the first real ordering failure stops
    // the batch and reports its code so the agent can recover with a snapshot.
    this.ctx.storage.transactionSync(() => {
      for (const event of envelope.events) {
        if (this.hasEventId(event.eventId)) continue;
        if (!meta || meta.snapshotSeq === 0) {
          firstFailure ??= this.reject('SNAPSHOT_REQUIRED', meta, 'A full snapshot must be ingested first.', true);
          break;
        }
        if (event.seq <= lastSeq) {
          firstFailure ??= this.reject('STALE_SEQUENCE', { ...meta, lastSeq }, 'The event sequence is not newer than the mirrored state.', true);
          break;
        }
        if (event.seq > lastSeq + 1) {
          firstFailure ??= this.reject('GAP', { ...meta, lastSeq }, 'An event sequence is missing; send a full snapshot to recover.', true);
          break;
        }
        if (event.prevSeq !== lastSeq) {
          firstFailure ??= this.reject('PREV_MISMATCH', { ...meta, lastSeq }, 'prevSeq does not match the current sequence.', true);
          break;
        }
        this.commitEvent(event, meta);
        lastSeq = event.seq;
        applied += 1;
      }
    });

    if (applied > 0) {
      const last = envelope.events[applied - 1] as EventEnvelope;
      // One frame carries every applied change, so a client applies the whole
      // batch without any further HTTP call.
      this.broadcastBatchChanges(envelope.events.slice(0, applied), last.seq);
    }

    if (firstFailure) return firstFailure;

    return {
      ok: true,
      applied: applied > 0,
      duplicate: applied === 0,
      seq: lastSeq,
      eventId: envelope.events.at(-1)?.eventId ?? '',
      lastSeq,
      snapshotSeq: meta?.snapshotSeq ?? 0,
      count: applied,
    };
  }

  private broadcastBatchChanges(events: EventEnvelope[], lastSeq: number): void {
    const payload = JSON.stringify({
      type: 'batch',
      seq: lastSeq,
      serverTime: Date.now(),
      events: events.map((event) => ({ seq: event.seq, changes: event.changes })),
    });
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
      } catch {
        /* a dead socket is removed by the runtime */
      }
    }
  }

  private commitEvent(envelope: EventEnvelope, meta: MetaRow): void {
    this.sql.exec(
      'INSERT INTO events (event_id, seq, kind, created_at, payload) VALUES (?, ?, ?, ?, ?)',
      envelope.eventId,
      envelope.seq,
      'event',
      envelope.createdAt,
      JSON.stringify({ kind: 'event', changes: envelope.changes }),
    );
    this.sql.exec('UPDATE meta SET last_seq = ?, updated_at = ? WHERE id = 1', envelope.seq, envelope.createdAt);
    this.sql.exec(
      'DELETE FROM events WHERE seq < ? AND seq != ?',
      envelope.seq - MAX_RETAINED_EVENTS,
      meta.snapshotSeq,
    );
    const snapshot = this.getSnapshotRow();
    if (snapshot) {
      try {
        const current = JSON.parse(snapshot.payload) as PublicSnapshotState;
        const updated = materialize(current, envelope.changes);
        this.sql.exec(
          'UPDATE snapshot SET state_seq = ?, payload = ?, updated_at = ? WHERE id = 1',
          envelope.seq,
          JSON.stringify(updated),
          envelope.createdAt,
        );
      } catch {
        // A corrupt snapshot row cannot be materialized; the event log and
        // sequence metadata are still committed. A fresh snapshot repairs it.
      }
    }
  }

  private applySnapshot(envelope: SnapshotEnvelope, meta: MetaRow | null): IngestResult {
    if (meta && envelope.seq < meta.lastSeq) {
      return this.reject('STALE_SNAPSHOT', meta, 'The snapshot is older than the mirrored state.', true);
    }

    const previousSeq = meta?.lastSeq ?? 0;
    const payload = JSON.stringify(envelope.state);

    this.ctx.storage.transactionSync(() => {
      // A repair snapshot may carry the same sequence as the last event. Replace
      // that row so the UNIQUE(seq) constraint cannot reject the repair.
      this.sql.exec('DELETE FROM events WHERE seq >= ?', envelope.seq);
      this.sql.exec(
        'INSERT INTO events (event_id, seq, kind, created_at, payload) VALUES (?, ?, ?, ?, ?)',
        envelope.eventId,
        envelope.seq,
        'snapshot',
        envelope.createdAt,
        JSON.stringify({ kind: 'snapshot' }),
      );
      this.sql.exec(
        `INSERT INTO meta (id, sync_id, last_seq, snapshot_seq, updated_at) VALUES (1, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           sync_id = excluded.sync_id,
           last_seq = excluded.last_seq,
           snapshot_seq = excluded.snapshot_seq,
           updated_at = excluded.updated_at`,
        envelope.syncId,
        envelope.seq,
        envelope.seq,
        envelope.createdAt,
      );
      this.sql.exec(
        `INSERT INTO snapshot (id, seq, state_seq, payload, updated_at) VALUES (1, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           seq = excluded.seq,
           state_seq = excluded.state_seq,
           payload = excluded.payload,
           updated_at = excluded.updated_at`,
        envelope.seq,
        envelope.seq,
        payload,
        envelope.createdAt,
      );
    });

    this.broadcast({ type: 'snapshot', seq: envelope.seq, previousSeq, eventId: envelope.eventId, serverTime: Date.now() });
    return { ok: true, applied: true, duplicate: false, seq: envelope.seq, eventId: envelope.eventId, lastSeq: envelope.seq, snapshotSeq: envelope.seq };
  }

  private applyEvent(envelope: EventEnvelope, meta: MetaRow | null): IngestResult {
    if (!meta || meta.snapshotSeq === 0) {
      return this.reject('SNAPSHOT_REQUIRED', meta, 'A full snapshot must be ingested first.', true);
    }
    if (envelope.seq <= meta.lastSeq) {
      return this.reject('STALE_SEQUENCE', meta, 'The event sequence is not newer than the mirrored state.', true);
    }
    if (envelope.seq > meta.lastSeq + 1) {
      return this.reject('GAP', meta, 'An event sequence is missing; send a full snapshot to recover.', true);
    }
    if (envelope.prevSeq !== meta.lastSeq) {
      return this.reject('PREV_MISMATCH', meta, 'prevSeq does not match the current sequence.', true);
    }

    this.ctx.storage.transactionSync(() => {
      this.commitEvent(envelope, meta);
    });

    this.broadcast({ type: 'event', seq: envelope.seq, eventId: envelope.eventId, serverTime: Date.now(), changes: envelope.changes });
    return {
      ok: true,
      applied: true,
      duplicate: false,
      seq: envelope.seq,
      eventId: envelope.eventId,
      lastSeq: envelope.seq,
      snapshotSeq: meta.snapshotSeq,
    };
  }

  private duplicate(envelope: SnapshotEnvelope | EventEnvelope, meta: MetaRow | null): IngestResult {
    const lastSeq = meta?.lastSeq ?? 0;
    const snapshotSeq = meta?.snapshotSeq ?? 0;
    return { ok: true, applied: false, duplicate: true, seq: lastSeq, eventId: envelope.eventId, lastSeq, snapshotSeq };
  }

  private reject(
    code: Extract<IngestResult, { ok: false }>['code'],
    meta: MetaRow | null,
    message: string,
    needsSnapshot: boolean,
  ): Extract<IngestResult, { ok: false }> {
    return { ok: false, code, currentSeq: meta?.lastSeq ?? 0, needsSnapshot, message };
  }

  /* ---------------------------------------------------------------- */
  /* RPC: public reads                                                 */
  /* ---------------------------------------------------------------- */

  getState(): MirrorState {
    const meta = this.getMeta();
    const snapshot = this.getSnapshotRow();
    let parsed: PublicSnapshotState | null = null;
    if (snapshot) {
      try {
        parsed = JSON.parse(snapshot.payload) as PublicSnapshotState;
        // Defend against a hand-edited or partially written row reaching the API.
        if (
          !parsed ||
          typeof parsed !== 'object' ||
          !Array.isArray(parsed.matches) ||
          !Array.isArray(parsed.participants) ||
          !parsed.settings ||
          typeof parsed.publishedAt !== 'number'
        ) {
          parsed = null;
        }
      } catch {
        parsed = null;
      }
    }
    return {
      schema: SYNC_SCHEMA,
      syncId: meta?.syncId ?? '',
      seq: meta?.lastSeq ?? 0,
      snapshotSeq: snapshot?.seq ?? 0,
      stateSeq: snapshot?.stateSeq ?? 0,
      snapshot: parsed,
      eventCount: Number(
        this.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM events').one()?.n ?? 0,
      ),
      updatedAt: meta?.updatedAt ?? 0,
    };
  }

  /**
   * One-call catch-up for a client that missed frames while its socket was
   * down. Returns the full materialized state when it is newer than `after`,
   * so the client swaps state once instead of replaying many small events.
   */
  getStateForCatchup(after: number): {
    seq: number;
    stateSeq: number;
    snapshot: PublicSnapshotState | null;
    upToDate: boolean;
  } {
    const state = this.getState();
    return {
      seq: state.seq,
      stateSeq: state.stateSeq,
      snapshot: state.seq > after ? state.snapshot : null,
      upToDate: state.seq <= after,
    };
  }

  /** Diagnostic RPC used by tests and local tooling; not exposed publicly. */
  clientCount(): number {
    return this.ctx.getWebSockets().length;
  }

  getEventsAfter(after: number, limit: number): { seq: number; events: StoredPublicEvent[] } {
    const meta = this.getMeta();
    const rows = this.sql
      .exec<{
        seq: number;
        event_id: string;
        kind: 'snapshot' | 'event';
        created_at: number;
        payload: string;
      }>(
        'SELECT seq, event_id, kind, created_at, payload FROM events WHERE seq > ? ORDER BY seq ASC LIMIT ?',
        after,
        limit,
      )
      .toArray();
    const events: StoredPublicEvent[] = [];
    for (const row of rows) {
      let changes: PublicChanges | undefined;
      if (row.kind === 'event') {
        try {
          const parsed = JSON.parse(row.payload) as { changes?: PublicChanges };
          changes = parsed.changes;
        } catch {
          // A corrupt row is skipped rather than handed to a public client.
          continue;
        }
      }
      events.push({
        seq: row.seq,
        eventId: row.event_id,
        kind: row.kind,
        createdAt: row.created_at,
        ...(changes ? { changes } : {}),
      });
    }
    return { seq: meta?.lastSeq ?? 0, events };
  }

  /* ---------------------------------------------------------------- */
  /* WebSocket (hibernation API)                                       */
  /* ---------------------------------------------------------------- */

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected a WebSocket upgrade.', { status: 426 });
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ connectedAt: Date.now() });

    // Greet the visitor with the whole mirror state. A cold page load then
    // reads everything from this one socket instead of spending a second
    // request on `/api/state`. A page that already holds a state at least as
    // new as the greeting skips it, so a reconnect costs nothing either.
    try {
      const state = this.getState();
      server.send(
        JSON.stringify({
          type: 'hello',
          seq: state.seq,
          stateSeq: state.stateSeq,
          snapshotSeq: state.snapshotSeq,
          serverTime: Date.now(),
          state: state.snapshot,
        }),
      );
    } catch {
      /* the socket is already gone; it will reconnect */
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, message: ArrayBuffer | string): void {
    // Public sockets are read-only. Only a lightweight ping is answered; no
    // message can mutate state or request an ingestion action.
    if (typeof message === 'string' && message === 'ping') {
      try {
        ws.send(JSON.stringify({ type: 'pong', serverTime: Date.now() }));
      } catch {
        /* the socket is already gone */
      }
    }
  }

  webSocketClose(): void {
    // With compatibility_date >= 2026-04-07 the runtime auto-replies to Close
    // frames, so there is nothing to do here. In-memory state is not used: all
    // data is read back from SQL after hibernation.
  }

  webSocketError(): void {
    /* errors are handled by the runtime closing the socket */
  }

  /* ---------------------------------------------------------------- */
  /* Internals                                                         */
  /* ---------------------------------------------------------------- */

  private getMeta(): MetaRow | null {
    const rows = this.sql
      .exec<{ syncId: string; lastSeq: number; snapshotSeq: number; updatedAt: number }>(
        'SELECT sync_id AS syncId, last_seq AS lastSeq, snapshot_seq AS snapshotSeq, updated_at AS updatedAt FROM meta WHERE id = 1',
      )
      .toArray();
    return rows[0] ?? null;
  }

  private getSnapshotRow(): SnapshotRow | null {
    const rows = this.sql
      .exec<{ seq: number; stateSeq: number; payload: string; updatedAt: number }>(
        'SELECT seq, state_seq AS stateSeq, payload, updated_at AS updatedAt FROM snapshot WHERE id = 1',
      )
      .toArray();
    return rows[0] ?? null;
  }

  private hasEventId(eventId: string): boolean {
    return this.sql.exec('SELECT 1 FROM events WHERE event_id = ?', eventId).toArray().length > 0;
  }

  private broadcast(frame: Record<string, unknown>): void {
    const payload = JSON.stringify(frame);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(payload);
      } catch {
        /* a dead socket is removed by the runtime */
      }
    }
  }
}
