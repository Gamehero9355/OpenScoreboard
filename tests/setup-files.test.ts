/**
 * The per-file mirror of the saved-setup shelf (`<dataDir>/setups/`) and the
 * `setup.importFolder` command that files dropped-in copies back onto the
 * shelf.
 *
 * The shelf itself is covered in `tests/saved.test.ts`; here the point is the
 * disk side: one stable, readable file per entry, rewritten after every shelf
 * change, never deleting a file the host dropped in, and the transfer loop
 * back in via the command.
 */
import { describe, expect, it } from 'vitest';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { savedTournamentsJson } from '../src/shared/exports';
import {
  emptySavedTournamentSetup,
  type SavedTournamentEntry,
  type SavedTournamentSetup,
} from '../src/shared/types';
import { AccessControl } from '../src/backend/auth/access';
import { dispatchCommand } from '../src/backend/network/dispatch';
import { readSetupFiles, reconcileSetupFiles, SETUP_FOLDER } from '../src/backend/store/setupFiles';
import { TournamentStore } from '../src/backend/store/store';
import {
  removeTournamentSetup,
  renameTournamentSetup,
  saveTournamentSetup,
} from '../src/backend/tournament/saved';
import { adminCtx, createTestStore } from './helpers';

function validSetup(overrides: Partial<SavedTournamentSetup> = {}): SavedTournamentSetup {
  return {
    ...emptySavedTournamentSetup(),
    name: 'City Open 2026',
    fieldNames: ['Hall', 'Side'],
    fieldBulk: ['Anna,Bulls\nBen,Bulls', 'Cara,Cobras\nDan,Cobras'],
    ...overrides,
  };
}

async function folderEntries(dir: string): Promise<string[]> {
  try {
    return (await readdir(join(dir, SETUP_FOLDER))).sort();
  } catch {
    return [];
  }
}

async function importFolder(store: Awaited<ReturnType<typeof createTestStore>>['store']) {
  const access = new AccessControl(store.dataDir);
  await access.load();

  return dispatchCommand(
    { store, access },
    { scope: { role: 'admin', fieldId: null, label: 'Host', source: 'loopback' }, actor: 'Host' },
    'setup.importFolder',
    {},
  );
}

describe('the setup mirror folder', () => {
  it('writes one readable file per shelf entry and keeps it in step', async () => {
    const { store, dir, dispose } = await createTestStore('setupfiles');

    try {
      let saved: SavedTournamentEntry | undefined;
      store.apply((s, c, m) => {
        saved = saveTournamentSetup(s, { name: 'City Open 2026', setup: validSetup() }, c, m);
      }, adminCtx(store));
      await store.setupMirror;

      const files = await folderEntries(dir);
      expect(files).toEqual(['saved-tournament-city-open-2026.json']);

      // SAFETY: the mirror file is written by the server's own shelf export, which emits the documented setup-file shape
      const doc = JSON.parse(await readFile(join(dir, SETUP_FOLDER, files[0]!), 'utf8')) as {
        kind: string;
        mirror: boolean;
        entries: { id: string; name: string }[];
      };

      expect(doc.kind).toBe('saved-tournaments');
      expect(doc.mirror).toBe(true);
      expect(doc.entries).toHaveLength(1);
      expect(doc.entries[0]!.id).toBe(saved!.id);
      expect(doc.entries[0]!.name).toBe('City Open 2026');

      // A rename moves the file, it does not leave the old name behind.
      store.apply((s, c, m) => {
        renameTournamentSetup(s, saved!.id, 'City Open 2027', c, m);
      }, adminCtx(store));
      await store.setupMirror;
      expect(await folderEntries(dir)).toEqual(['saved-tournament-city-open-2027.json']);

      // And a removal takes its file with it.
      store.apply((s, _c, m) => {
        removeTournamentSetup(s, saved!.id, m);
      }, adminCtx(store));
      await store.setupMirror;
      expect(await folderEntries(dir)).toEqual([]);
    } finally {
      await dispose();
    }
  });

  it('overwrites in place and reads back as the same entry', async () => {
    const { store, dir, dispose } = await createTestStore('setupfiles');

    try {
      let saved: SavedTournamentEntry | undefined;
      store.apply((s, c, m) => {
        saved = saveTournamentSetup(s, { name: 'City Open', setup: validSetup() }, c, m);
      }, adminCtx(store));
      await store.setupMirror;
      store.apply((s, c, m) => {
        saveTournamentSetup(
          s,
          { id: saved!.id, setup: validSetup({ name: 'City Open', fieldNames: ['Main'] }) },
          c,
          m,
        );
      }, adminCtx(store));
      await store.setupMirror;

      const files = await folderEntries(dir);
      expect(files).toEqual(['saved-tournament-city-open.json']);
      const back = await readSetupFiles(dir);
      expect(back.files).toHaveLength(1);
      expect(back.files[0]!.entry.id).toBe(saved!.id);
      // SAFETY: the mirror file round-trips the setup saved two lines above, so
      // the parsed document carries the shape this assertion reads.
      expect((back.files[0]!.entry.setup as Partial<SavedTournamentSetup>).fieldNames).toEqual(['Main']);
      expect(back.unreadable).toBe(0);
    } finally {
      await dispose();
    }
  });

  it('gives slug collisions stable numbered names in shelf order', async () => {
    const { store, dir, dispose } = await createTestStore('setupfiles');

    try {
      store.apply((s, c, m) => {
        saveTournamentSetup(s, { name: 'Fußballturnier', setup: validSetup() }, c, m);
        saveTournamentSetup(s, { name: 'Fussballturnier', setup: validSetup() }, c, m);
      }, adminCtx(store));
      await store.setupMirror;
      // The first entry filed keeps the plain name; the second gets `-2`.
      // Sorted for the assertion, `-2` lands before `.json`.
      expect(await folderEntries(dir)).toEqual([
        'saved-tournament-fussballturnier-2.json',
        'saved-tournament-fussballturnier.json',
      ]);
    } finally {
      await dispose();
    }
  });

  it('never deletes a file the host dropped in by hand', async () => {
    const { store, dir, dispose } = await createTestStore('setupfiles');

    try {
      await mkdir(join(dir, SETUP_FOLDER), { recursive: true });
      const dropped = join(dir, SETUP_FOLDER, 'saved-tournament-from-usb.json');
      await writeFile(
        dropped,
        savedTournamentsJson([
          { id: 's_usb123', name: 'From USB', setup: validSetup(), createdAt: 1, updatedAt: 1 },
        ]),
        'utf8',
      );

      store.apply((s, c, m) => {
        saveTournamentSetup(s, { name: 'City Open', setup: validSetup() }, c, m);
      }, adminCtx(store));
      await store.setupMirror;

      // The mirror's own file appeared next to it; the dropped-in copy stays.
      expect(await folderEntries(dir)).toEqual([
        'saved-tournament-city-open.json',
        'saved-tournament-from-usb.json',
      ]);
    } finally {
      await dispose();
    }
  });

  it('follows a restore and empties with a wipe', async () => {
    const { store, dir, dispose } = await createTestStore('setupfiles');

    try {
      store.apply((s, c, m) => {
        saveTournamentSetup(s, { name: 'First Shelf', setup: validSetup() }, c, m);
      }, adminCtx(store));
      await store.setupMirror;
      expect(await folderEntries(dir)).toEqual(['saved-tournament-first-shelf.json']);

      await store.clear();
      await store.setupMirror;
      expect(await folderEntries(dir)).toEqual([]);
    } finally {
      await dispose();
    }
  });

  it('recreates missing files on boot, without touching dropped-in ones', async () => {
    const { store, dir } = await createTestStore('setupfiles');

    try {
      store.apply((s, c, m) => {
        saveTournamentSetup(s, { name: 'Old Shelf', setup: validSetup() }, c, m);
      }, adminCtx(store));
      await store.setupMirror;
      await store.flush();
      await store.adapter.close();

      // Someone emptied the folder while the app was off, and dropped a file
      // in to import at next start.
      await rm(join(dir, SETUP_FOLDER), { recursive: true, force: true });
      await mkdir(join(dir, SETUP_FOLDER), { recursive: true });
      await writeFile(
        join(dir, SETUP_FOLDER, 'saved-tournament-from-usb.json'),
        savedTournamentsJson([
          { id: 's_usb123', name: 'From USB', setup: validSetup(), createdAt: 1, updatedAt: 1 },
        ]),
        'utf8',
      );

      const reopened = await TournamentStore.open(dir);

      try {
        await reopened.setupMirror;
        // The shelf entry from the snapshot got its file back; the dropped-in
        // file is still there waiting for the import button.
        expect(await folderEntries(dir)).toEqual([
          'saved-tournament-from-usb.json',
          'saved-tournament-old-shelf.json',
        ]);
      } finally {
        await reopened.adapter.close();
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('setup.importFolder', () => {
  it('files dropped-in copies onto the shelf and consumes them', async () => {
    const { store, dir, dispose } = await createTestStore('setupfiles');

    try {
      await mkdir(join(dir, SETUP_FOLDER), { recursive: true });
      await writeFile(
        join(dir, SETUP_FOLDER, 'saved-tournament-guest-cup.json'),
        savedTournamentsJson([
          { id: 's_guest123', name: 'Guest Cup', setup: validSetup(), createdAt: 1, updatedAt: 1 },
        ]),
        'utf8',
      );
      await writeFile(
        join(dir, SETUP_FOLDER, 'notes.json'),
        JSON.stringify({ hello: true }),
        'utf8',
      );

      const result = await importFolder(store);
      expect(result.ok).toBe(true);
      const entry = store.state.savedTournaments.entries['s_guest123'];
      expect(entry?.name).toBe('Guest Cup');

      await store.setupMirror;
      // The consumed copy is gone; the mirror's own file for the new entry is
      // there instead. The unusable file stays for the host to look at.
      expect(await folderEntries(dir)).toEqual([
        'notes.json',
        'saved-tournament-guest-cup.json',
      ]);

      // SAFETY: the mirror file is written by the server's own shelf export, which always carries the mirror flag
      const mirrorDoc = JSON.parse(
        await readFile(join(dir, SETUP_FOLDER, 'saved-tournament-guest-cup.json'), 'utf8'),
      ) as { mirror: boolean };

      expect(mirrorDoc.mirror).toBe(true);
      expect(result.message).toContain('Imported 1 setup');
      expect(result.message).toContain('1 unreadable');
      // The structured outcome is what the UI words its toast from (the info
      // notify is never rendered as a toast).
      expect(result.detail).toEqual({
        imported: 1,
        skipped: 0,
        unreadable: 1,
        folder: join(store.dataDir, SETUP_FOLDER),
      });
    } finally {
      await dispose();
    }
  });

  it('re-importing the same file is a no-op that keeps the mirror intact', async () => {
    const { store, dir, dispose } = await createTestStore('setupfiles');

    try {
      let saved: SavedTournamentEntry | undefined;
      store.apply((s, c, m) => {
        saved = saveTournamentSetup(s, { name: 'City Open', setup: validSetup() }, c, m);
      }, adminCtx(store));
      await store.setupMirror;
      // The mirror file itself is the file the command will find.
      expect(await folderEntries(dir)).toEqual(['saved-tournament-city-open.json']);

      const result = await importFolder(store);
      expect(result.ok).toBe(true);
      expect(store.state.savedTournaments.order).toHaveLength(1);
      expect(store.state.savedTournaments.entries[saved!.id]).toBeTruthy();
      await store.setupMirror;
      expect(await folderEntries(dir)).toEqual(['saved-tournament-city-open.json']);
      expect(result.message).toContain('Nothing new to import');
      expect(result.detail).toEqual({
        imported: 0,
        skipped: 1,
        unreadable: 0,
        folder: join(store.dataDir, SETUP_FOLDER),
      });
    } finally {
      await dispose();
    }
  });

  it('reports an empty folder without failing', async () => {
    const { store, dispose } = await createTestStore('setupfiles');

    try {
      const result = await importFolder(store);
      expect(result.ok).toBe(true);
      expect(result.message).toContain('No setup files found');
      expect(result.detail).toEqual({
        imported: 0,
        skipped: 0,
        unreadable: 0,
        folder: join(store.dataDir, SETUP_FOLDER),
      });
    } finally {
      await dispose();
    }
  });

  it('leaves the shelf untouched when the folder cannot be imported at all', async () => {
    const { store, dir, dispose } = await createTestStore('setupfiles');

    try {
      await mkdir(join(dir, SETUP_FOLDER), { recursive: true });
      await writeFile(join(dir, SETUP_FOLDER, 'broken.json'), 'not json at all', 'utf8');
      const result = await importFolder(store);
      expect(result.ok).toBe(true);
      expect(store.state.savedTournaments.order).toHaveLength(0);
      expect(await folderEntries(dir)).toEqual(['broken.json']);
      expect(result.detail).toEqual({
        imported: 0,
        skipped: 0,
        unreadable: 1,
        folder: join(store.dataDir, SETUP_FOLDER),
      });
    } finally {
      await dispose();
    }
  });
});

/* The reconcile queue must be usable directly, e.g. from a hand-built library,
 * without touching a store. */
describe('reconcileSetupFiles', () => {
  it('is callable standalone and creates the folder', async () => {
    const { store, dir, dispose } = await createTestStore('setupfiles');

    try {
      await rm(join(dir, SETUP_FOLDER), { recursive: true, force: true });
      await reconcileSetupFiles(dir, store.state.savedTournaments);
      expect(await folderEntries(dir)).toEqual([]);
    } finally {
      await dispose();
    }
  });
});
