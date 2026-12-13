/**
 * Durable local outbox for public-sync envelopes.
 *
 * One SQLite file under the scoreboard's data directory, independent of the
 * tournament database. Rows stay on disk until Cloudflare acknowledges durable
 * processing, so a restart, a power cut or a day without internet cannot lose
 * queued events. Network code never writes to the tournament store.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { PublicChanges, PublicEnvelope, PublicSnapshotState } from '../../shared/publicSync';
import { PUBLIC_SYNC_SCHEMA } from '../../shared/publicSync';

interface SqliteModule {
  DatabaseSync: new (path: string) => DatabaseSync;
}

interface QueueRow {
  seq: number;
  event_id: string;
  payload: string;
  attempts: number;
  next_attempt_at: number;
}

export interface OutboxItem {
  seq: number;
  envelope: PublicEnvelope;
  attempts: number;
}

export type EnqueueInput =
  | { kind: 'snapshot'; state: PublicSnapshotState }
  | { kind: 'event'; changes: PublicChanges };

function loadSqliteModule(): SqliteModule | null {
  // SAFETY: same defensive loader as src/backend/database/sqlite.ts -- an
  // install without node:sqlite simply cannot run public sync, not the app.
  const getBuiltin = (process as NodeJS.Process & {
    getBuiltinModule?: (id: string) => SqliteModule | undefined;
  }).getBuiltinModule;

  if (getBuiltin === undefined) return null;

  try {
    const mod = getBuiltin('node:sqlite');

    if (mod && 'DatabaseSync' in mod) return mod;
  } catch {
    /* fall through */
  }

  return null;
}

export class PublicOutbox {
  private constructor(
    private readonly db: DatabaseSync,
    public readonly filePath: string,
  ) {}

  /** Open (or create) the outbox. Returns null when node:sqlite is unavailable. */
  static open(filePath: string): PublicOutbox | null {
    const mod = loadSqliteModule();

    if (!mod) return null;
    mkdirSync(dirname(filePath), { recursive: true });
    let db: DatabaseSync;

    try {
      db = new mod.DatabaseSync(filePath);
    } catch {
      return null;
    }

    const outbox = new PublicOutbox(db, filePath);
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = FULL;');
    db.exec('PRAGMA busy_timeout = 5000;');
    db.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        next_seq INTEGER NOT NULL,
        last_acked_seq INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS queue (
        seq INTEGER PRIMARY KEY,
        event_id TEXT NOT NULL UNIQUE,
        payload TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        next_attempt_at INTEGER NOT NULL DEFAULT 0
      );
    `);
    db.prepare('INSERT OR IGNORE INTO meta (id, next_seq, last_acked_seq) VALUES (1, 0, 0)').run();

    return outbox;
  }

  /** Append an envelope, assigning a unique id and a monotonic sequence. */
  enqueue(input: EnqueueInput, syncId: string, createdAt: number): OutboxItem {
    // SAFETY: the SELECT names the NOT NULL column of a table this class creates.
    const meta = this.db.prepare('SELECT next_seq FROM meta WHERE id = 1').get() as { next_seq: number } | undefined;
    const seq = (meta?.next_seq ?? 0) + 1;
    const eventId = `${syncId}:${seq}`;

    const envelope: PublicEnvelope =
      input.kind === 'snapshot'
        ? {
            schema: PUBLIC_SYNC_SCHEMA,
            kind: 'snapshot',
            syncId,
            seq,
            eventId,
            createdAt,
            state: input.state,
          }
        : {
            schema: PUBLIC_SYNC_SCHEMA,
            kind: 'event',
            syncId,
            seq,
            eventId,
            prevSeq: seq - 1,
            createdAt,
            changes: input.changes,
          };

    this.db.exec('BEGIN IMMEDIATE');

    try {
      this.db
        .prepare('INSERT INTO queue (seq, event_id, payload, attempts, next_attempt_at) VALUES (?, ?, ?, 0, 0)')
        .run(seq, eventId, JSON.stringify(envelope));
      this.db.prepare('UPDATE meta SET next_seq = ? WHERE id = 1').run(seq);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }

    return { seq, envelope, attempts: 0 };
  }

  /** Oldest deliverable row, or null when nothing is due. Corrupt rows are dropped. */
  nextPending(now: number): OutboxItem | null {
    for (;;) {
      // SAFETY: the SELECT names exactly the five NOT NULL columns of `queue`.
      const row = this.db
        .prepare(
          'SELECT seq, event_id, payload, attempts, next_attempt_at FROM queue WHERE next_attempt_at <= ? ORDER BY seq ASC LIMIT 1',
        )
        .get(now) as QueueRow | undefined;

      if (!row) return null;

      try {
        // SAFETY: enqueue() wrote this column as a PublicEnvelope; a corrupt row
        // can only come from manual editing and is deleted below.
        const envelope = JSON.parse(row.payload) as PublicEnvelope;

        return { seq: row.seq, envelope, attempts: row.attempts };
      } catch {
        this.db.prepare('DELETE FROM queue WHERE seq = ?').run(row.seq);
      }
    }
  }

  /** Peek at the oldest deliverable rows without removing any. The agent drains a run of consecutive events as one batch request. */
  peekPending(now: number, limit: number): OutboxItem[] {
    const rawRows = this.db
      .prepare(
        'SELECT seq, event_id, payload, attempts, next_attempt_at FROM queue WHERE next_attempt_at <= ? ORDER BY seq ASC LIMIT ?',
      )
      .all(now, limit);

    const rows: QueueRow[] = rawRows.map((row) => ({
      seq: Number(row.seq),
      event_id: String(row.event_id),
      payload: String(row.payload),
      attempts: Number(row.attempts),
      next_attempt_at: Number(row.next_attempt_at),
    }));

    const items: OutboxItem[] = [];

    for (const row of rows) {
      try {
        // SAFETY: enqueue() wrote this column as a PublicEnvelope; a corrupt row is skipped here and dropped by nextPending().
        const envelope = JSON.parse(row.payload) as PublicEnvelope;
        items.push({ seq: row.seq, envelope, attempts: row.attempts });
      } catch {
        this.db.prepare('DELETE FROM queue WHERE seq = ?').run(row.seq);
      }
    }

    return items;
  }

  /** Remove an item only after Cloudflare confirms durable processing. */
  markAcked(seq: number): void {
    this.db.exec('BEGIN IMMEDIATE');

    try {
      this.db.prepare('DELETE FROM queue WHERE seq = ?').run(seq);
      this.db
        .prepare(
          'UPDATE meta SET last_acked_seq = CASE WHEN last_acked_seq < ? THEN ? ELSE last_acked_seq END WHERE id = 1',
        )
        .run(seq, seq);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  markFailed(seq: number, attempts: number, nextAttemptAt: number): void {
    this.db.prepare('UPDATE queue SET attempts = ?, next_attempt_at = ? WHERE seq = ?').run(
      attempts,
      nextAttemptAt,
      seq,
    );
  }

  /** Drop superseded events after a successful snapshot recovery. */
  dropBefore(seq: number): void {
    this.db.prepare('DELETE FROM queue WHERE seq < ?').run(seq);
  }

  /** Move the sequence high-water mark forward after a stale-snapshot reply. */
  alignSequence(currentSeq: number): void {
    this.db
      .prepare('UPDATE meta SET next_seq = CASE WHEN next_seq < ? THEN ? ELSE next_seq END WHERE id = 1')
      .run(currentSeq, currentSeq);
  }

  count(): number {
    // SAFETY: COUNT(*) always returns one row with a single numeric column.
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM queue').get() as { n: number };

    return row.n;
  }

  lastAckedSeq(): number {
    // SAFETY: the SELECT names the NOT NULL column of the row created in open().
    const row = this.db.prepare('SELECT last_acked_seq FROM meta WHERE id = 1').get() as
      | { last_acked_seq: number }
      | undefined;

    return row?.last_acked_seq ?? 0;
  }

  lastQueuedSeq(): number {
    // SAFETY: the SELECT names the NOT NULL column of the row created in open().
    const row = this.db.prepare('SELECT next_seq FROM meta WHERE id = 1').get() as { next_seq: number } | undefined;

    return row?.next_seq ?? 0;
  }

  /** Used by the Host's explicit "stop publishing" action. */
  clear(): void {
    this.db.prepare('DELETE FROM queue').run();
  }

  close(): void {
    this.db.close();
  }
}
