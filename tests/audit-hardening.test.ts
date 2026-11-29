/**
 * Regression tests for the 2026-11-03 crash/data-loss audit hardening:
 * prototype-safe ids, the engine guards a weird-but-legal command sequence
 * used to slip past, and the process-level single-instance lock.
 *
 * Each test names the scenario it pins: the audit found these by asking what a
 * user could do that is *not* logical but is still possible.
 */
import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COMMANDS } from '../src/shared/commands';
import { isRecord, type JsonValue, type SavedTournamentSetup } from '../src/shared/types';
import { TournamentStore } from '../src/backend/store/store';
import { startServer } from '../src/backend/index';
import { importTournamentSetups, saveTournamentSetup } from '../src/backend/tournament/saved';
import { updateLibraryTeam } from '../src/backend/tournament/teams';
import {
  cancelMatch,
  startMatch,
} from '../src/backend/tournament/matchops';
import {
  generateBracketForTournament,
  setFieldNames,
  setMatchParticipants,
} from '../src/backend/tournament/engine';
import { buildRadballDemo, buildRadball10Demo } from '../src/backend/tournament/demo';
import {
  adminCtx,
  createTestStore,
  createQuickTournament,
  playMatch,
  rawJson,
  run,
} from './helpers';

/* ------------------------------------------------------------------ */
/* Ids that are record keys never become "__proto__"                  */
/* ------------------------------------------------------------------ */

describe('record-key ids are refused at the wire', () => {
  it('the validators reject __proto__ where the id lands in a record', () => {
    expect(
      COMMANDS['team.update'].validate({ id: '__proto__', team: { name: 'X' } }).ok,
    ).toBe(false);
    expect(
      COMMANDS['setup.save'].validate({ id: '__proto__', name: 'X', setup: {} }).ok,
    ).toBe(false);
    expect(
      COMMANDS['setup.import'].validate({ entries: [{ id: '__proto__', name: 'X', setup: {} }] }).ok,
    ).toBe(false);
    // Sane ids still pass.
    expect(COMMANDS['team.remove'].validate({ id: 't_abc' }).ok).toBe(true);
  });

  it('setup.save with a prototype-keyed id is a NOT_FOUND, not a phantom entry', async () => {
    const { store, dispose } = await createTestStore('proto-shelf');

    try {
      expect(() =>
        run(store, adminCtx(store), (s, c, m) => {
          saveTournamentSetup(s, { id: '__proto__', name: 'Evil', setup: demoSetup() }, c, m);
        }),
      ).toThrow(/no longer on the shelf/);
      // The pollution would have been global and undeletable; none happened.
      const probe: Record<string, JsonValue> = {};
      expect(probe.name).toBeUndefined();
      expect(Object.keys(store.state.savedTournaments.entries)).toHaveLength(0);
    } finally {
      await dispose();
    }
  });

  it('team.update with a prototype-keyed id cannot write onto Object.prototype', async () => {
    const { store, dispose } = await createTestStore('proto-teams');

    try {
      expect(() =>
        run(store, adminCtx(store), (s, _c, m) => {
          updateLibraryTeam(s, '__proto__', { name: 'Evil' }, adminCtx(store), m);
        }),
      ).toThrow(/no longer in the library/);
      const probe: Record<string, JsonValue> = {};
      expect(probe.name).toBeUndefined();
      expect(probe.players).toBeUndefined();
    } finally {
      await dispose();
    }
  });

  it('setup.import files an unsafe incoming id under a fresh one', async () => {
    const { store, dispose } = await createTestStore('proto-import');

    try {
      run(store, adminCtx(store), (s, c, m) => {
        importTournamentSetups(
          s,
          [{ id: '__proto__', name: 'From File', setup: rawJson(demoSetup()) }],
          c,
          m,
        );
      });
      const entries = Object.values(store.state.savedTournaments.entries);
      expect(entries).toHaveLength(1);
      expect(entries[0]?.id).not.toBe('__proto__');
      const probe: Record<string, JsonValue> = {};
      expect(probe.name).toBeUndefined();
    } finally {
      await dispose();
    }
  });

  it('a hand-edited backup loses its ghost keys, ghost field pointers and NaN backup interval', () => {
    // JSON.parse is the only way to give a document an own "__proto__" key --
    // exactly what a hand-edited state file has after a text editor visit.
    const raw = rawJson(
      JSON.parse(
        JSON.stringify({
          app: 'tournament-scoreboard',
          schema: 1,
          appVersion: '1.0.0',
          exportedAt: 0,
          state: {
            seq: 5,
            settings: { autoBackupIntervalMin: 'abc', displayFontScalePct: 'huge' },
            participants: { p1: { id: 'p1', name: 'Anna', team: null, seed: null, checkedIn: true } },
            matches: { m1: { id: 'm1', round: 0, position: 0, state: 'READY', fieldId: '9' } },
          },
        }),
      ),
    );

    if (!isRecord(raw) || !isRecord(raw.state) || !isRecord(raw.state.participants)) {
      throw new Error('fixture is not a backup document');
    }

    raw.state.participants['__proto__'] = { id: 'x', name: 'Ghost' };

    const state = TournamentStore.parseBackup(raw);

    expect(Object.keys(state.participants)).toEqual(['p1']);
    expect(state.matches.m1?.fieldId).toBeNull();
    expect(state.settings.autoBackupIntervalMin).toBe(30);
    expect(state.settings.displayFontScalePct).toBe(100);
  });
});

/* ------------------------------------------------------------------ */
/* Engine guards for weird-but-legal sequences                        */
/* ------------------------------------------------------------------ */

describe('engine guards from the audit', () => {
  it('cancelling a fixture that already feeds a played round is refused', async () => {
    const { store, dispose } = await createTestStore('audit-cancel');

    try {
      createQuickTournament(store, { participants: 4, thirdPlaceMatch: false });
      const semis = Object.values(store.state.matches).filter((m) => m.round === 0);
      expect(semis).toHaveLength(2);
      playMatch(store, semis[0]!.id, '1', 3, 1);
      playMatch(store, semis[1]!.id, '2', 1, 3);
      const final = Object.values(store.state.matches).find((m) => m.round === 1);
      expect(final).toBeTruthy();
      run(store, adminCtx(store), (s, c, m) => {
        startMatch(s, final!.id, '1', c, m);
      });
      expect(() =>
        run(store, adminCtx(store), (s, c, m) => {
          cancelMatch(s, semis[0]!.id, c, m);
        }),
      ).toThrow(/already progressed/);
    } finally {
      await dispose();
    }
  });

  it('setParticipants refuses to re-pair a Radball fixture', async () => {
    const { store, dispose } = await createTestStore('audit-repair');

    try {
      run(store, adminCtx(store), (s, c, m) => {
        buildRadballDemo(s, c, m);
      });
      const fixture = Object.values(store.state.matches).find((m) => m.radball);
      expect(fixture).toBeTruthy();
      expect(() =>
        run(store, adminCtx(store), (s, c, m) => {
          setMatchParticipants(s, fixture!.id, null, null, c, m);
        }),
      ).toThrow(/managed by the competition/);
    } finally {
      await dispose();
    }
  });

  it('shrinking the fields under a pinned Radball group is refused', async () => {
    const { store, dispose } = await createTestStore('audit-pins');

    try {
      run(store, adminCtx(store), (s, c, m) => {
        buildRadball10Demo(s, c, m);
      });

      // The demo has opening fixtures sitting on the fields, and the pre-existing
      // FIELD_BUSY guard fires before the pinning guard. Cancel them so the test
      // pins exactly one behaviour: the competition's group field-pinning.
      for (const match of Object.values(store.state.matches).filter((m) => m.fieldId)) {
        run(store, adminCtx(store), (s, c, m) => {
          cancelMatch(s, match.id, c, m);
        });
      }

      expect(() =>
        run(store, adminCtx(store), (s, _c, m) => {
          setFieldNames(s, ['Only field'], m);
        }),
      ).toThrow(/pinned to field/);
      // Two fields is the pinned count, so a rename of both still works.
      expect(() =>
        run(store, adminCtx(store), (s, _c, m) => {
          setFieldNames(s, ['A', 'B'], m);
        }),
      ).not.toThrow();
    } finally {
      await dispose();
    }
  });

  it('a bracket draw order is an instruction: unknown, duplicate and wrong-length orders are refused', async () => {
    const { store, dispose } = await createTestStore('audit-order');

    try {
      const quick = createQuickTournament(store, { participants: 4, thirdPlaceMatch: false });
      const ctx = adminCtx(store);
      expect(() =>
        run(store, ctx, (s, c, m) => {
          generateBracketForTournament(s, { seeded: true, seedValue: null, thirdPlaceMatch: false, order: ['nobody', null, null, null] }, c, m);
        }),
      ).toThrow(/no longer exists/);
      expect(() =>
        run(store, ctx, (s, c, m) => {
          generateBracketForTournament(
            s,
            { seeded: true, seedValue: null, thirdPlaceMatch: false, order: [quick.participantIds[0]!, quick.participantIds[0]!, null, null] },
            c,
            m,
          );
        }),
      ).toThrow(/same participant twice/);
      expect(() =>
        run(store, ctx, (s, c, m) => {
          generateBracketForTournament(s, { seeded: true, seedValue: null, thirdPlaceMatch: false, order: [quick.participantIds[0]!, null, null] }, c, m);
        }),
      ).toThrow(/needs 4 slots/);
    } finally {
      await dispose();
    }
  });
});

/* ------------------------------------------------------------------ */
/* One scoreboard per data directory                                  */
/* ------------------------------------------------------------------ */

describe('the single-instance lock', () => {
  it('a second server on the same data dir is refused with a readable error', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tsb-lock-'));
    const clientDir = mkdtempSync(join(tmpdir(), 'tsb-lock-client-'));
    const first = await startServer({ port: 0, dataDir: dir, clientDir, quiet: true, autoPort: true });

    try {
      await expect(
        startServer({ port: 0, dataDir: dir, clientDir, quiet: true, autoPort: true }),
      ).rejects.toThrow(/already running for this data directory/);
    } finally {
      await first.close();
    }

    // After a clean close the lock is gone, so the next start is not blocked.
    const again = await startServer({ port: 0, dataDir: dir, clientDir, quiet: true, autoPort: true });
    await again.close();
    rmSync(dir, { recursive: true, force: true });
    rmSync(clientDir, { recursive: true, force: true });
  });
});

/* ------------------------------------------------------------------ */
/* Local helpers                                                      */
/* ------------------------------------------------------------------ */

function demoSetup(): SavedTournamentSetup {
  return {
    version: 1,
    name: 'Demo',
    format: 'single-elimination',
    fieldNames: ['Hall'],
    fieldBulk: ['Anna,Bulls\nBen,Bulls'],
    radballBulk: [],
    thirdPlace: false,
    seeded: true,
    seedValue: '',
    drawMode: 'auto',
    manualSlots: [],
    manualMatches: [],
    durationSec: 600,
    scoringIncrements: [1, 2, 3],
    autoLoadNext: false,
    autoAssignNext: false,
    ageCategory: 'ELITE',
    reducedTime: false,
    minRestMinutes: 0,
    // The sanitiser normalises any other value to this default, so the shelf
    // entry the two tests exercise is the same one 'open' would have produced.
    setupMode: 'standard',
    groupCount: 1,
    doubleLeg: false,
    finalMode: 'ranking-matches',
    bdrPreset: false,
  };
}
