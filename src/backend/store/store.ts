/**
 * The store owns the authoritative tournament state.
 *
 * Every mutation goes through `apply()`: the engine edits the state, the store
 * turns the resulting diff into a compact delta, persists it and hands the delta
 * to the WebSocket hub. There is exactly one writer, which is what lets the
 * server be authoritative without any locking.
 */
import type {
  AppEvent,
  Delta,
  DisplayScreen,
  FieldId,
  FieldState,
  FieldRun,
  JsonValue,
  Match,
  SystemStatus,
  TournamentState,
} from '../../shared/types';
import {
  DEFAULT_BREAK_DURATION_SEC,
  DEFAULT_DISPLAY_FONT,
  DEFAULT_DISPLAY_FONT_SCALE_PCT,
  DEFAULT_DISPLAY_LETTER_SPACING,
  DEFAULT_DISPLAY_LINE_SPACING,
  INFOS_TARGET,
  isClockStyle,
  isDisplayFont,
  isDisplayFontScalePct,
  isDisplayLetterSpacing,
  isDisplayLineSpacing,
  isDisplayScreen,
  isBoolean,
  isFieldId,
  isInfoScreen,
  isPublicDisplayScreen,
  isNumber,
  isRecord,
  isString,
  MAX_BREAK_DURATION_SEC,
  MAX_DISPLAY_FONT_SCALE_PCT,
  MIN_BREAK_DURATION_SEC,
  MIN_DISPLAY_FONT_SCALE_PCT,
} from '../../shared/types';
import { sentenceMessage, type EventSentence } from '../../shared/eventMessages';
import { isRecordKeySafe } from '../../shared/protocol';
import { EngineError } from '../util/errors';
import { createIdGenerator } from '../util/ids';
import {
  SCHEMA_VERSION,
  openStorage,
  type OpenStorageOptions,
  type PersistedSnapshot,
  type StorageAdapter,
  type StoredEvent,
} from '../database';
import { reconcileSetupFiles } from './setupFiles';
import { MAX_EVENTS, createEmptyState } from '../tournament/defaults';
import { refreshCustomStandings, sanitiseCustomTournament } from '../tournament/customRounds';
import { sanitiseSavedTournamentLibrary, sanitiseSavedTournamentSetup } from '../tournament/saved';
import { loadRun, parkLiveEverywhere } from '../tournament/fieldRuns';
import { sanitiseTeamLibrary } from '../tournament/teams';
import {
  type Ctx,
  type Mutation,
  createMutation,
  normaliseTimerState,
  pushEvent,
  stopTimer,
  timerPeriodElapsed,
  touchMatch,
} from '../tournament/state';

export const APP_VERSION = '1.0.0';

const DEBOUNCED_SAVE_MS = 1200;

const EVENT_RETENTION = 4000;

export interface StoreOptions {
  dataDir: string;
  roleForActor?: 'admin' | 'operator';
}

export type DeltaListener = (delta: Delta, event: Mutation) => void;

export class TournamentStore {
  state: TournamentState;
  adapter!: StorageAdapter;
  adapterNote = '';
  dataDir: string;
  lastSaveAt: number | null = null;
  savedCleanly = false;
  saveCount = 0;
  /**
   * Called on the FIRST failed write of a failure streak (and again if a later
   * streak begins). Snapshot saves swallow their errors so the tournament can
   * go on, which is exactly why the host must be told some other way: without
   * this hook the screens and the disk diverge silently until a lossy restart.
   */
  onSaveFailure: ((cause: unknown) => void) | null = null;
  /**
   * The most recent write of the per-file setup mirror (`<dataDir>/setups/`),
   * resolved once the folder is back in step with the shelf. Diagnostics and
   * tests can await it; a failed mirror write is logged, not fatal -- the
   * snapshot remains the authoritative copy.
   */
  setupMirror: Promise<void> = Promise.resolve();

  private counter = 0;
  private listeners = new Set<DeltaListener>();
  private saveTimer: NodeJS.Timeout | null = null;
  private saveInFlight: Promise<void> | null = null;
  private saveAgain = false;
  /** Whether the host has already been told about the current failure streak. */
  private persistenceNotified = false;
  /** Audit-log writes that have been started but not finished yet. */
  private appendQueue: Promise<void> = Promise.resolve();
  private newId = createIdGenerator();
  private startedAt = Date.now();
  /** Last sample for the `/api/system` CPU reading (deltas, not a counter). */
  private lastCpuUsage = process.cpuUsage();
  private lastCpuSampledAt = Date.now();

  private constructor(dataDir: string, state: TournamentState) {
    this.dataDir = dataDir;
    this.state = state;
    this.counter = state.seq;
  }

  static async open(dataDir: string, options: OpenStorageOptions = {}): Promise<TournamentStore> {
    const { adapter, note } = await openStorage(dataDir, options);
    const snapshot = await adapter.loadSnapshot();
    const state = snapshot?.state ? sanitiseState(snapshot.state) : createEmptyState();

    // Derived standings are rebuilt on load: an older snapshot may carry a
    // table with stale tied flags or ranks that the matches no longer support.
    refreshCustomStandings(state);
    const store = new TournamentStore(dataDir, state);
    store.adapter = adapter;
    store.adapterNote = note;
    store.counter = snapshot?.seq ?? state.seq ?? 0;
    store.lastSaveAt = snapshot?.savedAt ?? null;

    if (snapshot) {
      store.pushEvent('SYSTEM', {
        key: 'event.restoredFromDisk',
        params: { time: new Date(snapshot.savedAt).toISOString() },
      });
    }

    // Write-only mirror pass at boot: setups filed before the mirror existed
    // (or on a folder someone emptied) get their files now, without pruning
    // -- files the host may have dropped in while the app was off, waiting
    // to be imported, must survive a restart.
    store.mirrorSetups(false);

    return store;
  }

  /* ---------------------------------------------------------------- */
  /* Context                                                          */
  /* ---------------------------------------------------------------- */

  /**
   * `now` is a live getter rather than a captured value: a context may live
   * across several engine calls, and a stale timestamp would make timer maths
   * silently wrong.
   */
  createContext(actor: string, role: Ctx['role'], fieldScope: FieldId | null): Ctx {
    // SAFETY: `now` is the live getter defined right below -- a property the
    // literal cannot carry, so the cast only bridges literal and context.
    const ctx = {
      actor,
      role,
      fieldScope,
      newId: this.newId,
    } as Ctx;

    Object.defineProperty(ctx, 'now', {
      get: () => Date.now(),
      enumerable: true,
    });

    return ctx;
  }

  /* ---------------------------------------------------------------- */
  /* Mutation                                                         */
  /* ---------------------------------------------------------------- */

  /**
   * Run an engine operation, then broadcast and persist what changed.
   *
   * The live state is copied first and restored if the operation throws. That
   * makes every command atomic without the caller having to think about it: an
   * engine rule that refuses half way through (a busy field, a level score that
   * needs a winner, a duplicate Radball squad) leaves the live state, every
   * connected screen and the database exactly as they were, instead of leaving
   * the server quietly diverged from all three.
   *
   * The rollback is written back over the state rather than swapped in, so
   * `store.state` stays the same object on both paths: anything holding a
   * reference to it keeps seeing live updates instead of quietly reading a stale
   * snapshot.
   *
   * The event log is deliberately *not* deep-cloned. It holds up to
   * `MAX_EVENTS` (2000) records and grows for the whole event, so cloning it on
   * every command made the copy grow over the tournament for no benefit: the
   * engine never mutates an event in place -- the only two writes are whole-array
   * replacements -- and events are appended only *after* the operation has
   * returned. Holding the current array by reference is therefore exact, and
   * measured 30-61% off `apply()` on a realistic mid-event state.
   */
  apply(
    operation: (state: TournamentState, ctx: Ctx, mut: Mutation) => void,
    ctx: Ctx,
    options?: { quiet?: boolean },
  ): Mutation {
    const mut = createMutation();
    const rollback = snapshotForRollback(this.state);

    try {
      operation(this.state, ctx, mut);
    } catch (error) {
      // `rollback` carries exactly the same keys as `this.state`, so assigning it
      // back restores every slice and discards the partial work without
      // disturbing the object's identity.
      Object.assign(this.state, rollback);
      throw error;
    }

    this.counter += 1;
    const seq = this.counter;
    const now = Date.now();
    const created: AppEvent[] = [];

    for (const raw of mut.events) {
      this.counter += 1;

      const event: AppEvent = {
        seq: this.counter,
        ts: now,
        type: raw.type,
        fieldId: raw.fieldId ?? null,
        matchId: raw.matchId ?? null,
        actor: ctx.actor,
        message: raw.message,
      };

      if (raw.text) event.text = raw.text;

      if (raw.data) event.data = raw.data;

      created.push(event);
      this.state.events.push(event);

      if (this.state.events.length > MAX_EVENTS) {
        this.state.events.splice(0, this.state.events.length - MAX_EVENTS);
      }
    }

    this.state.seq = this.counter;
    this.state.updatedAt = now;

    const delta = this.buildDelta(mut, seq, now, created);

    if (!options?.quiet) {
      this.emit(delta, mut);
      this.persist(mut, delta, ctx);
    }

    if (mut.savedTournaments) this.mirrorSetups();

    return mut;
  }

  /**
   * Run an engine operation against a field's tournament, whether or not it is
   * the focused one. Background fields are swapped in quietly, updated and
   * swapped back, so the visible tournament never flickers.
   */
  applyForField(
    fieldId: FieldId,
    operation: (state: TournamentState, ctx: Ctx, mut: Mutation) => void,
    ctx: Ctx,
  ): Mutation {
    const active = this.state.activeFieldId;
    const switched = Boolean(active) && active !== fieldId;
    const now = Date.now();

    if (switched && active) parkLiveEverywhere(this.state, active, now);

    if (switched) loadRun(this.state, fieldId);
    const eventsBefore = this.state.events.length;

    try {
      const mut = this.apply(operation, ctx, { quiet: switched });

      if (this.state.tournament) parkLiveEverywhere(this.state, fieldId, Date.now());

      if (switched && active) loadRun(this.state, active);

      this.counter += 1;
      const fieldMut = createMutation();

      fieldMut.fieldRuns = true;
      fieldMut.urgency = 'immediate';
      // `apply` ran quietly so the focused tournament would not flicker while
      // the other run was swapped in. Mirror what it changed into this delta:
      // when the same tournament is parked on several fields the client renders
      // a background field from the global matches, so a fieldRuns-only delta
      // would leave its controls apparently dead. With separate runs the ids
      // are absent from the reloaded active state and are simply skipped here.
      fieldMut.matches = new Set(mut.matches);
      fieldMut.fields = new Set(mut.fields);
      fieldMut.participants = new Set(mut.participants);
      fieldMut.removedMatchIds = [...mut.removedMatchIds];
      fieldMut.removedParticipantIds = [...mut.removedParticipantIds];
      fieldMut.tournament = mut.tournament;
      fieldMut.radball = mut.radball;
      fieldMut.custom = mut.custom;
      fieldMut.savedTournaments = mut.savedTournaments;
      fieldMut.teamLibrary = mut.teamLibrary;
      fieldMut.settings = mut.settings;
      fieldMut.matchOrder = mut.matchOrder;
      fieldMut.participantOrder = mut.participantOrder;
      const created = switched ? this.state.events.slice(eventsBefore) : [];
      const delta = this.buildDelta(fieldMut, this.counter, Date.now(), created);

      this.emit(delta, fieldMut);
      this.persist(fieldMut, delta, ctx);

      return mut;
    } catch (error) {
      if (switched && active) loadRun(this.state, active);
      throw error;
    }
  }

  advanceTimers(now = Date.now()): void {
    const transitionAt = Math.max(now, Date.now());

    const due = (matches: Record<string, Match>) =>
      Object.values(matches).some(
        (match) =>
          match.timer.running &&
          match.timer.mode === 'down' &&
          timerPeriodElapsed(match.timer, transitionAt) >= match.timer.periodDurationSec * 1000,
      );

    const fields = new Set<FieldId>(
      [...Object.keys(this.state.fieldRuns ?? {}), ...(this.state.activeFieldId ? [this.state.activeFieldId] : [])],
    );

    if (fields.size === 0) fields.add('1');

    const sweep = (state: TournamentState, _ctx: Ctx, mut: Mutation) => {
      for (const match of Object.values(state.matches)) {
          if (!match.timer.running || match.timer.mode !== 'down') continue;

          if (timerPeriodElapsed(match.timer, transitionAt) < match.timer.periodDurationSec * 1000) continue;
          const boundary = match.timer.periodStartElapsedMs + match.timer.periodDurationSec * 1000;
          // Keep the run anchor on the event: stopTimer clears it, and the
          // operator page matches this event to the horn it rang locally at
          // 00:00 by that anchor.
          const runAnchorAt = match.timer.anchorAt;
          // stopTimer folds the elapsed time and clears the anchor; only the
          // exact boundary is new information on top of it.
          stopTimer(match.timer, transitionAt);
          match.timer.elapsedMs = boundary;

          // The clock reaching zero only ends the playing time. It must not
          // start the break on its own: the hall decides when the teams change
          // over. End 1st half goes through enterHalftime, and the same control
          // then offers Start 2nd half.
          match.timer.expired = true;
          match.state = 'PAUSED';
          pushEvent(mut, 'TIMER_UPDATED', { key: 'event.matchTimeUp', params: { round: match.roundName } }, {
            matchId: match.id,
            fieldId: match.fieldId,
            data: { period: match.timer.period, anchorAt: runAnchorAt },
          });

        touchMatch(mut, match.id);
      }
    };

    const ctx = this.createContext('system', 'admin', null);

    for (const fieldId of fields) {
      const run = this.state.fieldRuns?.[fieldId];
      const matches = fieldId === this.state.activeFieldId || !run ? this.state.matches : run.matches;

      if (!due(matches)) continue;
      this.applyForField(fieldId, sweep, ctx);
    }
  }

  private buildDelta(mut: Mutation, seq: number, now: number, created: AppEvent[]): Delta {
    const delta: Delta = { seq, updatedAt: now };

    if (mut.tournament) delta.tournament = this.state.tournament;

    if (mut.settings) delta.settings = this.state.settings;

    if (mut.fields.size > 0) {
      // A field can be marked changed and removed in the same operation. The
      // ones with no live entry have to travel as an explicit removal list --
      // sending nothing would leave every connected screen rendering the dead
      // field until it happened to reload.
      const removedFieldIds: string[] = [];
      const fields: FieldState[] = [];

      for (const id of mut.fields) {
        const field = this.state.fields[id];

        if (field) fields.push(field);
        else removedFieldIds.push(id);
      }

      if (fields.length > 0) delta.fields = fields;

      if (removedFieldIds.length > 0) delta.removedFieldIds = removedFieldIds;
    }

    if (mut.matches.size > 0) {
      delta.matches = [...mut.matches].flatMap((id) => {
        const match = this.state.matches[id];

        return match ? [match] : [];
      });
    }

    if (mut.removedMatchIds.length > 0) delta.removedMatchIds = [...mut.removedMatchIds];

    if (mut.participants.size > 0) {
      delta.participants = [...mut.participants].flatMap((id) => {
        const participant = this.state.participants[id];

        return participant ? [participant] : [];
      });
    }

    if (mut.removedParticipantIds.length > 0) delta.removedParticipantIds = [...mut.removedParticipantIds];

    if (mut.radball) delta.radball = this.state.radball;

    if (mut.custom) delta.custom = this.state.custom;

    if (mut.teamLibrary) delta.teamLibrary = this.state.teamLibrary;

    if (mut.savedTournaments) delta.savedTournaments = this.state.savedTournaments;

    if (mut.fieldRuns) {
      delta.fieldRuns = this.state.fieldRuns;
      delta.activeFieldId = this.state.activeFieldId;
    }

    if (mut.matchOrder) delta.matchOrder = mut.matchOrder;

    if (mut.participantOrder) delta.participantOrder = mut.participantOrder;

    if (created.length > 0) delta.events = created;

    return delta;
  }

  private emit(delta: Delta, mut: Mutation): void {
    for (const listener of this.listeners) {
      try {
        listener(delta, mut);
      } catch (error) {
        // A broken client must never break the tournament.
        // eslint-disable-next-line no-console
        console.error('[store] listener failed', error);
      }
    }
  }

  subscribe(listener: DeltaListener): () => void {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  /* ---------------------------------------------------------------- */
  /* Persistence                                                      */
  /* ---------------------------------------------------------------- */

  private persist(mut: Mutation, delta: Delta, ctx: Ctx): void {
    const urgency = mut.urgency;

    if (urgency === 'immediate') {
      void this.save();
    } else {
      this.scheduleSave(DEBOUNCED_SAVE_MS);
    }

    void this.appendEvents(delta, ctx);
  }

  private appendEvents(delta: Delta, ctx: Ctx): Promise<void> {
    if (!delta.events || delta.events.length === 0) return Promise.resolve();

    const events: StoredEvent[] = delta.events.map((event) => ({
      seq: event.seq,
      ts: event.ts,
      type: event.type,
      matchId: event.matchId,
      fieldId: event.fieldId,
      actor: event.actor,
      payload: JSON.stringify(event.data ?? (event.text ? { message: event.message, text: event.text } : { message: event.message })),
    }));

    const queued = this.adapter.appendEvents(events).catch((error) => {
      // eslint-disable-next-line no-console
      console.error('[store] could not append audit events', error);
      void ctx;
    });

    // Writing the audit log is deliberately not awaited on the mutation path,
    // so it is chained here instead. `flush()` is what the quit path calls to
    // mean "everything is on disk", and the JSON driver writes asynchronously:
    // without this, a save that had already finished let `flush()` return while
    // the last events were still in flight, and they only appeared a moment
    // later. SQLite happens to write synchronously inside the call, so the gap
    // was invisible until the fallback driver was exercised.
    this.appendQueue = this.appendQueue.then(() => queued);

    return queued;
  }

  private scheduleSave(delay: number): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.save();
    }, delay);

    this.saveTimer.unref?.();
  }

  /**
   * Rewrite the per-file setup mirror after a shelf change (`apply` with the
   * shelf dirty, a restore or a clear), or -- with `prune` false -- as a
   * write-only catch-up when the store opens. Fire-and-forget like the audit
   * log: the mirror is a convenience copy, so a failed write is logged and
   * the next shelf change retries, instead of failing the command that
   * caused it.
   */
  private mirrorSetups(prune = true): void {
    this.setupMirror = reconcileSetupFiles(this.dataDir, this.state.savedTournaments, { prune }).catch(
      (error) => {
        // eslint-disable-next-line no-console
        console.error('[store] could not update the setup files', error);
      },
    );
  }

  async save(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }

    if (this.saveInFlight) {
      this.saveAgain = true;

      return this.saveInFlight;
    }

    const snapshot: PersistedSnapshot = {
      version: SCHEMA_VERSION,
      savedAt: Date.now(),
      seq: this.counter,
      state: this.state,
    };

    this.saveInFlight = this.adapter
      .saveSnapshot(snapshot)
      .then(() => {
        this.lastSaveAt = snapshot.savedAt;
        this.saveCount += 1;
        this.savedCleanly = true;
        this.persistenceNotified = false;
      })
      .catch((error) => {
        this.savedCleanly = false;

        if (!this.persistenceNotified) {
          this.persistenceNotified = true;
          this.onSaveFailure?.(error);
        }

        // eslint-disable-next-line no-console
        console.error('[store] snapshot save failed', error);
      })
      .finally(() => {
        this.saveInFlight = null;

        if (this.saveAgain) {
          this.saveAgain = false;
          void this.save();
        }
      });

    return this.saveInFlight;
  }

  async flush(): Promise<void> {
    if (this.saveTimer || this.saveInFlight) await this.save();
    // The snapshot and the audit log are separate writes; "flushed" has to mean
    // both have landed.
    await this.appendQueue;
  }

  /* ---------------------------------------------------------------- */
  /* Events                                                           */
  /* ---------------------------------------------------------------- */

  private pushEvent(type: AppEvent['type'], sentence: EventSentence, extra?: Partial<AppEvent>): AppEvent {
    this.counter += 1;

    const event: AppEvent = {
      seq: this.counter,
      ts: Date.now(),
      type,
      fieldId: extra?.fieldId ?? null,
      matchId: extra?.matchId ?? null,
      actor: extra?.actor ?? 'system',
      message: sentenceMessage(sentence),
    };

    if (!isString(sentence)) event.text = sentence;

    if (extra?.data) event.data = extra.data;
    this.state.events.push(event);

    if (this.state.events.length > MAX_EVENTS) {
      this.state.events.splice(0, this.state.events.length - MAX_EVENTS);
    }

    this.state.seq = this.counter;

    return event;
  }

  /* ---------------------------------------------------------------- */
  /* Backup / restore                                                 */
  /* ---------------------------------------------------------------- */

  createBackup(): BackupDocument {
    return {
      app: 'tournament-scoreboard',
      schema: SCHEMA_VERSION,
      appVersion: APP_VERSION,
      exportedAt: Date.now(),
      state: this.state,
    };
  }

  static parseBackup(raw: JsonValue | undefined): TournamentState {
    if (!isRecord(raw)) {
      throw new EngineError('BAD_REQUEST', 'This file is not a Tournament Scoreboard backup.');
    }

    const doc = raw;

    if (doc.app !== 'tournament-scoreboard' || !isRecord(doc.state)) {
      throw new EngineError('BAD_REQUEST', 'This file is not a Tournament Scoreboard backup.');
    }

    const state = doc.state;

    if (!isRecord(state.settings)) {
      throw new EngineError('BAD_REQUEST', 'The backup is missing its settings block.');
    }

    // SAFETY: `state` only crossed `isRecord` -- the point of `sanitiseState` is
    // that nothing about the shape is trusted, and it re-checks every slice
    // below; the cast names the partial input contract it is written against.
    return sanitiseState(state as Partial<TournamentState>);
  }

  async restore(state: TournamentState): Promise<void> {
    // Unlike `apply()`, restore replaces the state object outright. That is safe
    // here and worth saying: nothing holds a long-lived reference to the old
    // object (the hub, dispatch and the HTTP layer all re-read `store.state`
    // per call), the whole document is `sanitiseState`d before it lands, and a
    // rollback pre-image would be meaningless for a wholesale replacement.
    const previous = this.state;
    const previousCounter = this.counter;
    this.state = sanitiseState(state);
    refreshCustomStandings(this.state);
    // The audit log is keyed by `seq`, so the counter must never travel
    // backwards: restoring a typical older backup would otherwise re-use
    // sequence numbers and silently overwrite the newer rows already on disk.
    // Stepping above whatever this process has already written keeps the log
    // monotonic, and the saved snapshot carries the new high-water mark so a
    // restart resumes from there.
    this.state.seq = Math.max(this.counter, this.state.seq ?? 0);
    this.counter = this.state.seq;
    this.pushEvent('TOURNAMENT_LOADED', { key: 'event.restoredFromBackup' });
    await this.save();

    // `save()` deliberately swallows write errors so the tournament can go on,
    // which means "restored" has to be checked against the disk, not the ack:
    // if the snapshot did not land, the screens would show a tournament the
    // next restart resurrects right over. Swap back and refuse instead.
    if (!this.savedCleanly) {
      this.state = previous;
      this.counter = previousCounter;
      throw new Error('the restored state could not be written to disk -- the running tournament was kept');
    }

    // A restore can swap the whole shelf; the mirror folder has to follow.
    this.mirrorSetups();
    this.emit(this.fullDelta(this.removedSince(previous)), createMutation());
  }

  /**
   * A delta that carries every state slice, so a client that missed any number
   * of individual deltas lands back on the live state with one message. The
   * `removed` lists carry what the client may still be holding from before the
   * wholesale replacement -- a restore or a wipe can make matches, participants
   * and fields vanish, and a delta that only re-sends the survivors would
   * leave the ghosts standing on every connected screen.
   */
  private fullDelta(removed?: { fieldIds: string[]; matchIds: string[]; participantIds: string[] }): Delta {
    const delta: Delta = {
      seq: this.counter,
      updatedAt: Date.now(),
      tournament: this.state.tournament,
      settings: this.state.settings,
      fields: Object.values(this.state.fields),
      matches: Object.values(this.state.matches),
      participants: Object.values(this.state.participants),
      matchOrder: this.state.matchOrder,
      participantOrder: this.state.participantOrder,
      radball: this.state.radball,
      custom: this.state.custom,
      teamLibrary: this.state.teamLibrary,
      savedTournaments: this.state.savedTournaments,
      fieldRuns: this.state.fieldRuns,
      activeFieldId: this.state.activeFieldId,
      events: this.state.events.slice(-20),
    };

    if (removed) {
      if (removed.fieldIds.length > 0) delta.removedFieldIds = removed.fieldIds;

      if (removed.matchIds.length > 0) delta.removedMatchIds = removed.matchIds;

      if (removed.participantIds.length > 0) delta.removedParticipantIds = removed.participantIds;
    }

    return delta;
  }

  /** Ids the previous state held that the current one no longer does. */
  private removedSince(previous: TournamentState): RemovedIds {
    const live = this.state;

    const missing = <V>(before: Record<string, V>, after: Record<string, V>): string[] =>
      // Own-property, not `in`: the prototype chain must never make a key look
      // still-present (or a removal go unreported) because of a ghost id.
      Object.keys(before).filter((id) => !Object.prototype.hasOwnProperty.call(after, id));

    return {
      fieldIds: missing(previous.fields, live.fields),
      matchIds: missing(previous.matches, live.matches),
      participantIds: missing(previous.participants, live.participants),
    };
  }

  /**
   * Wipe the live tournament. The team library is deliberately kept: it is the
   * host's own address book of clubs, not state belonging to one competition.
   */
  async clear(): Promise<void> {
    // Same reasoning as `restore()`: a whole-object swap, safe because every
    // consumer re-reads `store.state` and the replacement is built, not edited.
    const previous = this.state;
    const teamLibrary = this.state.teamLibrary;
    this.state = createEmptyState(this.state.settings);
    this.state.teamLibrary = teamLibrary;
    // Same reason as `restore`: the event log is keyed by `seq`, so resetting the
    // counter would let the next event overwrite an existing audit row.
    this.state.seq = this.counter;
    this.pushEvent('SYSTEM', { key: 'event.stateCleared' });
    await this.save();
    // The shelf was emptied with the state, so its mirror folder empties too.
    this.mirrorSetups();
    // Connected screens must see the wipe, or they keep rendering the old
    // tournament until they happen to resync.
    this.emit(this.fullDelta(this.removedSince(previous)), createMutation());
  }

  /* ---------------------------------------------------------------- */
  /* Diagnostics                                                      */
  /* ---------------------------------------------------------------- */

  clientCounter: () => { total: number; byTopic: Record<string, number> } = () => ({
    total: 0,
    byTopic: {},
  });

  systemStatus(): SystemStatus {
    const memory = process.memoryUsage();
    const stats = this.adapter.stats();
    const clients = this.clientCounter();
    // `process.cpuUsage()` is a cumulative counter; a percentage needs the
    // delta against the previous sample over the wall time in between.
    const nowCpu = process.cpuUsage();
    const nowMs = Date.now();
    const elapsedMs = Math.max(1, nowMs - this.lastCpuSampledAt);
    const cpuMs = (nowCpu.user - this.lastCpuUsage.user + (nowCpu.system - this.lastCpuUsage.system)) / 1000;
    this.lastCpuUsage = nowCpu;
    this.lastCpuSampledAt = nowMs;

    return {
      database: stats.kind,
      databasePath: stats.path,
      databaseOk: stats.healthy,
      lastSaveAt: this.lastSaveAt,
      savedCleanly: this.savedCleanly,
      clients: clients.total,
      clientsByTopic: clients.byTopic,
      messageCount: this.saveCount,
      eventsStored: stats.eventCount,
      memoryMb: Math.round((memory.rss / 1024 / 1024) * 10) / 10,
      cpuPercent: Math.round((cpuMs / elapsedMs) * 1000) / 10,
      version: APP_VERSION,
      uptimeSec: this.uptimeSec(),
    };
  }

  async pruneEventLog(): Promise<number> {
    return this.adapter.pruneEvents(EVENT_RETENTION);
  }

  uptimeSec(): number {
    return Math.round((Date.now() - this.startedAt) / 1000);
  }
}

/**
 * The pre-image `apply()` rolls back to.
 *
 * Everything except `events` is deep-cloned, because engine rules edit matches,
 * participants, fields, settings and the competition slices in place. `events`
 * is shared by reference on purpose -- see the note on `apply`. The object
 * carries the same keys as the live state, so `Object.assign` restores it whole.
 */
function snapshotForRollback(state: TournamentState): TournamentState {
  const { events, ...rest } = state;

  return { ...structuredClone(rest), events };
}

export interface BackupDocument {
  app: 'tournament-scoreboard';
  schema: number;
  appVersion: string;
  exportedAt: number;
  state: TournamentState;
}

/** The ids `removedSince` reports, per state slice. */
type RemovedIds = { fieldIds: string[]; matchIds: string[]; participantIds: string[] };

/**
 * Keep only the entries of a record map whose value is a usable object.
 *
 * `matches` and `participants` arrive from disk, from a restored backup file
 * and from a hand-edited JSON file, so their *values* are as untrusted as the
 * file itself. A single `"matches": {"m1": 5}` would otherwise reach the fix-ups
 * below, where the first property write throws -- which is the crash this
 * function exists to prevent, not fix. `V` is the shape the state slice claims;
 * the per-slice fix-ups after every call default whatever is missing.
 */
function objectRecord<V>(input: Record<string, V> | null | undefined) {
  const out: Record<string, V> = {};

  if (!isRecord(input)) return out;

  for (const [key, value] of Object.entries(input)) {
    if (!isRecord(value)) continue;

    // A hand-edited file can carry an own "__proto__" key; assigning it would
    // move this record's prototype instead of adding an entry. An id no legal
    // path can produce is garbage, so it is dropped rather than stored.
    if (!isRecordKeySafe(key)) continue;
    // SAFETY: the loop proved only that `value` is an object, not that it fills
    // every field of `V`; the slice-specific fix-ups after each call re-check
    // the fields they read, which is the trust this cast hands them.
    out[key] = value as V;
  }

  return out;
}

/** An array of ids, or an empty one. A persisted `"matchOrder": "abc"` must not
 *  be iterated character by character by everything downstream. */
function idArray(input: JsonValue | undefined): string[] {
  if (!Array.isArray(input)) return [];

  return input.filter(isString);
}

/**
 * Defensive normalisation of anything coming from disk: a corrupt or
 * hand-edited file must never crash the server.
 */
/**
 * Parked field runs are whole tournaments, so they go through the same
 * normalisation as a live snapshot. Reusing `sanitiseState` keeps timers,
 * rosters and competition slices identical between a parked and a live run.
 */
type FieldMatchIds = NonNullable<FieldRun['fieldMatchIds']>;

function sanitiseFieldMatchIds(
  input: JsonValue | undefined,
  fields: TournamentState['fields'],
): FieldMatchIds {
  const out: FieldMatchIds = {};

  if (!isRecord(input)) return out;

  for (const [id, matchId] of Object.entries(input)) {
    if (fields[id] && (matchId === null || isString(matchId))) out[id] = matchId;
  }

  return out;
}

function sanitiseFieldRuns(input: JsonValue | undefined, state: TournamentState) {
  if (!isRecord(input)) return {};
  const runs: Record<string, FieldRun | null> = {};

  for (const [fieldId, value] of Object.entries(input)) {
    if (!state.fields[fieldId] || !isRecord(value)) continue;
    // SAFETY: `value` came from JSON; sanitiseState re-checks every slice it uses.
    const raw: Partial<TournamentState> = JSON.parse(JSON.stringify(value));

    const clean = sanitiseState({
      ...raw,
      settings: state.settings,
      teamLibrary: state.teamLibrary,
      savedTournaments: state.savedTournaments,
    });

    if (!clean.tournament) continue;
    runs[fieldId] = {
      runId: isString(value.runId) ? value.runId : clean.tournament.id,
      fieldId,
      name: isString(value.name) ? value.name.slice(0, 80) : clean.tournament.name,
      tournament: clean.tournament,
      participants: clean.participants,
      participantOrder: clean.participantOrder,
      matches: clean.matches,
      matchOrder: clean.matchOrder,
      radball: clean.radball,
      custom: clean.custom,
      sourceSetup: clean.sourceSetup,
      fieldMatchIds: sanitiseFieldMatchIds(value.fieldMatchIds, state.fields),
      savedAt: isNumber(value.savedAt) ? value.savedAt : Date.now(),
    };
  }

  // A snapshot written before the load-time cleanup can still hold a run that
  // needed a field another event now owns. Reconcile here as well so restoring
  // or restarting cannot resurrect the broken pair. A healthy multi-field run
  // owns every field it names, so only the conflicting copies are dropped.
  const owners = new Map<string, string>();

  for (const [id, run] of Object.entries(runs)) {
    if (run) owners.set(id, run.runId);
  }

  if (state.tournament) {
    const liveFields = state.tournament.fieldIds?.length
      ? state.tournament.fieldIds
      : Object.keys(state.fields);

    for (const id of liveFields) {
      if (!owners.has(id)) owners.set(id, state.tournament.id);
    }
  }

  const stale = new Set<string>();

  for (const run of Object.values(runs)) {
    if (!run) continue;

    const used = run.tournament.fieldIds?.length
      ? run.tournament.fieldIds
      : Object.keys(run.fieldMatchIds ?? {});

    if (used.some((id) => owners.has(id) && owners.get(id) !== run.runId)) stale.add(run.runId);
  }

  for (const [id, run] of Object.entries(runs)) {
    if (run && stale.has(run.runId)) delete runs[id];
  }

  return runs;
}

function sanitiseState(input: Partial<TournamentState>): TournamentState {
  const base = createEmptyState(input.settings ?? undefined);

  const state: TournamentState = {
    ...base,
    // Every slice below is written by an older version of the app, by the
    // restore endpoint or by a text editor, so nothing may be trusted about the
    // shape -- not even that a record is a record or that an array is an array.
    tournament: isRecord(input.tournament) ? input.tournament : null,
    participants: objectRecord(input.participants),
    participantOrder: idArray(input.participantOrder),
    matches: objectRecord(input.matches),
    matchOrder: idArray(input.matchOrder),
    events: Array.isArray(input.events) ? input.events.slice(-MAX_EVENTS) : [],
    seq: isNumber(input.seq) ? input.seq : 0,
    updatedAt: isNumber(input.updatedAt) ? input.updatedAt : Date.now(),
  };

  // Merge persisted fields over the defaults so old two-field backups and new
  // multi-field states both load. Field names come from the settings; any
  // persisted field without a name keeps its own.
  const rawFields = objectRecord<FieldState>(input.fields);

  const names = Array.isArray(state.settings.fieldNames) && state.settings.fieldNames.length > 0
    ? state.settings.fieldNames
    : ['Field 1', 'Field 2'];

  const ids = new Set<string>();
  names.forEach((_, index) => ids.add(String(index + 1)));

  for (const id of Object.keys(rawFields)) {
    if (/^[1-9][0-9]*$/.test(id)) ids.add(id);
  }

  const ordered = [...ids].sort((a, b) => Number(a) - Number(b)).slice(0, 8);
  const fields: TournamentState['fields'] = {};
  ordered.forEach((id, position) => {
    // The persisted entry is untrusted input, so it is treated as a partial
    // `FieldState` rather than assumed to have every key.
    // SAFETY: `objectRecord` only proved the entry is an object; the reads below
    // default every missing or foreign value, which is the trust this cast hands
    // the rest of the loop.
    const persisted = (rawFields[id] ?? {}) as Partial<FieldState>;
    fields[id] = {
      id,
      name: names[position] ?? persisted.name ?? `Field ${id}`,
      matchId: persisted.matchId ?? null,
      controlledBy: persisted.controlledBy ?? null,
      controlledSince: persisted.controlledSince ?? null,
    };
  });
  state.fields = fields;
  state.settings.fieldNames = ordered.map((id) => fields[id]?.name ?? `Field ${id}`);

  for (const match of Object.values(state.matches)) {
    if (!Array.isArray(match.history)) match.history = [];

    if (!Array.isArray(match.redoStack)) match.redoStack = [];

    // A snapshot written before the break had a score carries no half-time
    // result; an unrecognised one is treated the same way rather than
    // reaching a result sheet that would print a number nobody scored.
    if (
      match.halftimeScore !== null &&
      (!isRecord(match.halftimeScore) ||
        !Number.isFinite(match.halftimeScore.a) ||
        !Number.isFinite(match.halftimeScore.b))
    ) {
      match.halftimeScore = null;
    }

    // A Verlängerung is host input carried on the match, so a truncated or
    // hand-edited snapshot must not hand the UI a half-shaped one. Older
    // snapshots stored it under `custom`; lift that value onto the match.

    const rawOvertime = isRecord(match.overtime)
      ? match.overtime
      : isRecord(match.custom?.overtime)
        ? match.custom.overtime
        : null;

    if (
      rawOvertime &&
      isNumber(rawOvertime.regulationA) &&
      isNumber(rawOvertime.regulationB) &&
      isNumber(rawOvertime.durationSec) &&
      rawOvertime.durationSec > 0
    ) {
      match.overtime = {
        regulationA: Number(rawOvertime.regulationA),
        regulationB: Number(rawOvertime.regulationB),
        durationSec: Number(rawOvertime.durationSec),
      };
    } else {
      match.overtime = null;
    }

    const rawShootout = isRecord(match.shootoutDecision) ? match.shootoutDecision : null;

    if (
      rawShootout &&
      isNumber(rawShootout.a) &&
      isNumber(rawShootout.b) &&
      (rawShootout.winnerId === null || isString(rawShootout.winnerId))
    ) {
      match.shootoutDecision = {
        winnerId: isString(rawShootout.winnerId) ? rawShootout.winnerId : null,
        a: Number(rawShootout.a),
        b: Number(rawShootout.b),
      };
    } else {
      match.shootoutDecision = null;
    }

    if (isRecord(match.custom)) {
      // Snapshots written before side changes existed carry neither flag. A
      // restored match must not start with an undefined orientation.
      if (!isBoolean(match.custom.sideChange)) match.custom.sideChange = false;

      if (!isBoolean(match.custom.sidesSwapped)) match.custom.sidesSwapped = false;

      // Side changes used to live only in this meta. Lift them onto the match
      // (the same migration `overtime` already has) so every format shares one
      // reader and an older snapshot keeps its orientation across a reload.
      if (!isBoolean(match.sideChange)) match.sideChange = match.custom.sideChange;

      if (!isBoolean(match.sidesSwapped)) match.sidesSwapped = match.custom.sidesSwapped;
    } else {
      // A hand-edited snapshot must not hand the UI a half-shaped option.
      if (match.sideChange !== undefined && !isBoolean(match.sideChange)) match.sideChange = undefined;

      if (match.sidesSwapped !== undefined && !isBoolean(match.sidesSwapped)) match.sidesSwapped = undefined;
    }

    match.timer = normaliseTimerState(match.timer, state.settings.timerMode, state.settings.defaultMatchDurationSec);

    if (match.timer.running && match.state !== 'RUNNING') {
      match.timer.running = false;
      match.timer.anchorAt = null;
    }

    if (match.state === 'HALFTIME') {
      match.timer.running = false;
      match.timer.anchorAt = null;
      match.timer.expired = false;
      // A restored snapshot must satisfy the same invariant as a fresh break:
      // the first half is over, so the base is exactly one full half. A stale
      // or hand-edited value otherwise starts the second half with whatever
      // time was left on the first one (0:33 instead of a full 5:00).
      match.timer.elapsedMs = match.timer.periodStartElapsedMs + match.timer.periodDurationSec * 1000;
    }

    // `elapsedMs` is the whole-match accumulator, so it can never be behind the
    // start of the current half. A snapshot written between two commands can
    // violate that; re-basing on the smaller value gives a full half instead of
    // clamping the clock to zero.
    if (match.timer.elapsedMs < match.timer.periodStartElapsedMs) {
      match.timer.periodStartElapsedMs = match.timer.elapsedMs;
    }

    if (match.timer.expired && match.timer.running) {
      match.timer.running = false;
      match.timer.anchorAt = null;
    }
  }

  // Drop references to participants that no longer exist.
  for (const match of Object.values(state.matches)) {
    if (match.participantAId && !state.participants[match.participantAId]) match.participantAId = null;

    if (match.participantBId && !state.participants[match.participantBId]) match.participantBId = null;

    // A match naming a field the state does not have would run "invisibly":
    // startable only from the shared queue, invisible on every field surface.
    // Client pages dereference field records by this id, so a ghost here is a
    // blank screen waiting for a bad restore -- dropped like the other ghosts.
    if (match.fieldId && !state.fields[match.fieldId]) match.fieldId = null;
  }

  for (const id of Object.keys(state.fields)) {
    const field = state.fields[id];

    if (field && field.matchId && !state.matches[field.matchId]) field.matchId = null;
  }

  // Backups written before per-field rosters carry no home field.
  for (const participant of Object.values(state.participants)) {
    if (participant.fieldId === undefined) participant.fieldId = null;
    else if (participant.fieldId !== null && !state.fields[participant.fieldId]) {
      participant.fieldId = null;
    }

    if (participant.players === undefined) participant.players = null;

    // Backups written before team logos carry no crest, which means the folder
    // default rather than a missing image on every screen.
    if (participant.logo === undefined) participant.logo = null;

    // Snapshots written before the absence flag existed carry no sick mark.
    if (participant.sick === undefined) participant.sick = false;
  }

  // The competition slice travels with backups and snapshots verbatim.
  state.radball = isRecord(input.radball) ? input.radball : null;

  // The custom-tournament slice is rebuilt shape-first: a snapshot written
  // before the format existed has no such slice at all, and a truncated one
  // must never reach the UI as a half-shaped record.
  state.custom = sanitiseCustomTournament(input.custom);

  if (state.radball && !isNumber(state.radball.decisionSeq)) {
    state.radball.decisionSeq = 0;
  }

  // Snapshots written before the Results-tab order override carry no map.
  if (state.radball && !isRecord(state.radball.manualOrders)) {
    state.radball.manualOrders = {};
  }

  // Snapshots written before the language setting existed carry no value; an
  // unrecognised one is treated the same way rather than reaching the client.
  if (state.settings.language !== 'en' && state.settings.language !== 'de') {
    state.settings.language = 'en';
  }

  // The public site's own language: null means "follow the hall", so a value
  // this build does not know is cleared instead of reaching the published page.
  if (
    state.settings.publicLanguage !== 'en' &&
    state.settings.publicLanguage !== 'de' &&
    state.settings.publicLanguage !== null
  ) {
    state.settings.publicLanguage = null;
  }

  // Likewise the clock screen's look: an unknown style falls back to the hall
  // clock rather than leaving the wall rendering nothing.
  if (!isClockStyle(state.settings.clockStyle)) {
    state.settings.clockStyle = 'classic';
  }

  // The wire bounds the text size to 75..150%, but this path is a text
  // editor's: a snapshot with a string or an out-of-range number must not put
  // an unreadable wall on the projector.
  const fontScale = state.settings.displayFontScalePct;

  if (
    !Number.isFinite(fontScale) ||
    fontScale < MIN_DISPLAY_FONT_SCALE_PCT ||
    fontScale > MAX_DISPLAY_FONT_SCALE_PCT
  ) {
    state.settings.displayFontScalePct = DEFAULT_DISPLAY_FONT_SCALE_PCT;
  }

  // An unknown or missing display typeface falls back to the system face
  // rather than leaving a hand-edited snapshot with a font no browser knows.
  if (!isDisplayFont(state.settings.displayFont)) {
    state.settings.displayFont = DEFAULT_DISPLAY_FONT;
  }

  // Same for the letter spacing: a hand-edited or unknown value goes back to
  // the designed spacing instead of stretching or crushing the display text.
  if (!isDisplayLetterSpacing(state.settings.displayLetterSpacing)) {
    state.settings.displayLetterSpacing = DEFAULT_DISPLAY_LETTER_SPACING;
  }

  // And the line spacing follows the same rule: an unknown value goes back to
  // the designed line height.
  if (!isDisplayLineSpacing(state.settings.displayLineSpacing)) {
    state.settings.displayLineSpacing = DEFAULT_DISPLAY_LINE_SPACING;
  }

  // Likewise the break length: a snapshot written before the break had a clock
  // carries no value, and one that is not a usable length falls back to the
  // default rather than leaving the pause without a countdown.
  if (
    !Number.isFinite(state.settings.breakDurationSec) ||
    state.settings.breakDurationSec < MIN_BREAK_DURATION_SEC ||
    state.settings.breakDurationSec > MAX_BREAK_DURATION_SEC
  ) {
    state.settings.breakDurationSec = DEFAULT_BREAK_DURATION_SEC;
  }

  // The auto-backup interval gets the same treatment: the wire validator
  // bounds it 1..1440, but this path is a text editor's, and a non-number here
  // would reach the backup scheduler as NaN -- setInterval(NaN) re-arms every
  // millisecond.
  const backupInterval = state.settings.autoBackupIntervalMin;

  if (!Number.isFinite(backupInterval) || backupInterval < 1 || backupInterval > 1440) {
    state.settings.autoBackupIntervalMin = 30;
  }

  // Snapshots written before per-field displays existed carry only the global
  // screen. Unknown values fall back to the board so a hand-edited file never
  // leaves a projector rendering nothing.
  sanitiseDisplaySettings(state);
  // Snapshots written before the library existed have no such slice.
  state.teamLibrary = sanitiseTeamLibrary(input.teamLibrary);
  // Likewise for the shelf of saved setups. Both are the host's own shelf
  // rather than state belonging to one competition, so a restore brings them
  // back exactly as the exported file had them.
  state.savedTournaments = sanitiseSavedTournamentLibrary(input.savedTournaments);
  // The setup a running tournament came from; older snapshots have none.
  state.sourceSetup =
    input.sourceSetup === null || input.sourceSetup === undefined
      ? null
      : sanitiseSavedTournamentSetup(input.sourceSetup);

  if (state.tournament?.fieldIds) {
    state.tournament.fieldIds = state.tournament.fieldIds.filter((id) => Boolean(state.fields[id]));

    if (state.tournament.fieldIds.length === 0) delete state.tournament.fieldIds;
  }

  // SAFETY: the bank is plain JSON on disk; the helper validates every field id.
  state.fieldRuns = sanitiseFieldRuns(input.fieldRuns as JsonValue | undefined, state);
  state.activeFieldId =
    isString(input.activeFieldId) && Boolean(state.fields[input.activeFieldId]) ? input.activeFieldId : null;

  return state;
}

/**
 * Normalise the display settings so every TV has something valid to render.
 * Older snapshots carry only the global screen; hand-edited files may carry
 * anything. Invalid per-field keys are dropped, invalid screens fall back to
 * the board, and over-long messages are trimmed rather than rendered raw.
 */
function sanitiseDisplaySettings(state: TournamentState): void {
  const settings = state.settings;

  if (!isDisplayScreen(settings.displayScreen)) {
    settings.displayScreen = 'scores';
  }

  if (!isPublicDisplayScreen(settings.publicDisplayScreen)) {
    settings.publicDisplayScreen = 'scores';
  }

  if (settings.displayMessage === null || settings.displayMessage === undefined) {
    settings.displayMessage = null;
  } else if (!isString(settings.displayMessage)) {
    settings.displayMessage = null;
  } else {
    const trimmed = settings.displayMessage.trim();
    settings.displayMessage = trimmed === '' ? null : trimmed.slice(0, 160);
  }

  const cleanScreens: Record<string, DisplayScreen> = {};

  if (isRecord(settings.displayScreens)) {
    for (const [fieldId, screen] of Object.entries(settings.displayScreens)) {
      if (fieldId === INFOS_TARGET) {
        // The information wall has no pause notice; anything else is not a
        // screen the wall can draw and is dropped rather than kept.
        if (isInfoScreen(screen)) cleanScreens[fieldId] = screen;
        continue;
      }

      if (!isFieldId(fieldId)) continue;

      if (!isDisplayScreen(screen)) continue;
      cleanScreens[fieldId] = screen;
    }
  }

  settings.displayScreens = cleanScreens;
  const cleanMessages: Record<string, string | null> = {};

  if (isRecord(settings.displayMessages)) {
    for (const [fieldId, message] of Object.entries(settings.displayMessages)) {
      if (fieldId !== INFOS_TARGET && !isFieldId(fieldId)) continue;

      if (message === null) {
        cleanMessages[fieldId] = null;
        continue;
      }

      if (!isString(message)) continue;
      const trimmed = message.trim();

      if (trimmed === '') {
        cleanMessages[fieldId] = null;
      } else {
        cleanMessages[fieldId] = trimmed.slice(0, 160);
      }
    }
  }

  settings.displayMessages = cleanMessages;

  // Per-field text sizes: a hand-edited snapshot may hold unknown keys or a
  // size outside the wire range. Drop both so every projector keeps a usable
  // size; fields without a value fall back to the hall-wide setting.
  const cleanScales: Record<string, number> = {};

  if (isRecord(settings.displayFontScales)) {
    for (const [fieldId, scale] of Object.entries(settings.displayFontScales)) {
      if (!isFieldId(fieldId)) continue;

      if (!isDisplayFontScalePct(scale)) continue;
      cleanScales[fieldId] = scale;
    }
  }

  settings.displayFontScales = cleanScales;
}
