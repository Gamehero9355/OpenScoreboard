/**
 * The on-disk mirror of the saved-setup shelf.
 *
 * Every entry on the shelf is written to `<dataDir>/setups/` as its own
 * portable file -- the exact document the per-card export produces -- so a
 * setup is one file that can be copied to a USB stick or another PC without
 * going through a browser download. The shelf stays the single source of
 * truth: the folder is brought back in step after every shelf change, and
 * files the mirror itself wrote are removed when their entry goes. A document
 * the host copied in by hand has no mirror marker, so the mirror never
 * touches it -- only the `setup.importFolder` command consumes those, and
 * only once their entries are safely on the shelf.
 */
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { savedSetupSlug, savedTournamentsJson } from '../../shared/exports';
import type { SavedTournamentLibrary } from '../../shared/types';
import type { ImportSetupEntry } from '../tournament/saved';

export const SETUP_FOLDER = 'setups';

function setupFolderPath(dataDir: string): string {
  return join(dataDir, SETUP_FOLDER);
}

/**
 * One stable file name per shelf entry: `saved-tournament-<label>.json`.
 *
 * No date stamp -- re-saving a setup overwrites its file in place instead of
 * piling up dated copies. Labels are unique on the shelf but slugs need not be
 * ("Fußball" and "Fussball" transliterate to the same), so a repeated slug
 * gets `-2`, `-3`, ... in shelf order, which keeps the numbering stable
 * between reconciles.
 */
function mirrorFilenames(library: SavedTournamentLibrary): Map<string, string> {
  const used = new Set<string>();
  const names = new Map<string, string>();
  for (const id of library.order) {
    const entry = library.entries[id];
    if (!entry) continue;
    const slug = savedSetupSlug(entry.name) || 'setup';
    let file = `saved-tournament-${slug}.json`;
    for (let n = 2; used.has(file.toLowerCase()); n += 1) {
      file = `saved-tournament-${slug}-${n}.json`;
    }
    // Case-insensitive on purpose: on Windows `A.json` and `a.json` are one
    // file, so two entries must not be handed names that differ in case only.
    used.add(file.toLowerCase());
    names.set(id, file);
  }
  return names;
}

/** Whether a file's text is one the mirror wrote (and may therefore remove). */
function isMirrorDocument(raw: string): boolean {
  try {
    const doc = JSON.parse(raw) as { mirror?: unknown } | null;
    return typeof doc === 'object' && doc !== null && doc.mirror === true;
  } catch {
    return false;
  }
}

async function reconcile(
  dataDir: string,
  library: SavedTournamentLibrary,
  prune: boolean,
): Promise<void> {
  const folder = setupFolderPath(dataDir);
  await mkdir(folder, { recursive: true });
  const names = mirrorFilenames(library);

  let listing: string[] = [];
  try {
    listing = await readdir(folder);
  } catch {
    /* the mkdir above just created it */
  }

  // Removals run before the writes: a rename that only changes the case would
  // otherwise see its old file as extraneous *after* the new name was written
  // to the very same physical file on a case-insensitive file system.
  const desiredLower = new Set([...names.values()].map((name) => name.toLowerCase()));
  for (const name of listing) {
    if (!prune) break;
    if (!name.toLowerCase().endsWith('.json')) continue;
    if (desiredLower.has(name.toLowerCase())) continue;
    const path = join(folder, name);
    const raw = await readFile(path, 'utf8').catch(() => null);
    if (raw === null || !isMirrorDocument(raw)) continue;
    await unlink(path).catch(() => undefined);
  }

  for (const [id, file] of names) {
    const entry = library.entries[id];
    // Removed after the map was built; the reconcile this removal triggered
    // will not list the file at all.
    if (!entry) continue;
    // `updatedAt` as the stamp keeps the content deterministic: an unchanged
    // entry produces byte-identical text, so the compare below skips the
    // rewrite instead of churning the file's mtime on every reconcile.
    const content = savedTournamentsJson([entry], entry.updatedAt, true);
    const path = join(folder, file);
    const existing = await readFile(path, 'utf8').catch(() => null);
    if (existing === content) continue;
    await writeFile(path, content, 'utf8');
  }
}

let queue: Promise<void> = Promise.resolve();

/**
 * Bring the mirror folder back in step with the shelf. Serialised: two shelf
 * changes in quick succession must not interleave their writes and leave an
 * older content behind a newer one.
 *
 * With `prune: false` the pass only writes, never removes -- the boot-time
 * variant. A restart must not delete a file the host copied into the folder
 * while the app was off, waiting to be imported.
 */
export function reconcileSetupFiles(
  dataDir: string,
  library: SavedTournamentLibrary,
  options: { prune?: boolean } = {},
): Promise<void> {
  const prune = options.prune ?? true;
  const queued = queue.then(
    () => reconcile(dataDir, library, prune),
    () => reconcile(dataDir, library, prune),
  );
  queue = queued.catch(() => undefined);
  return queued;
}

/** One setup document read from the mirror folder, with where it came from. */
export interface SetupFileEntry {
  /** Absolute path, so the caller can consume the file once it is imported. */
  path: string;
  entry: ImportSetupEntry;
}

export interface SetupFolderContents {
  files: SetupFileEntry[];
  /** Files that exist but hold no usable saved-setup document. */
  unreadable: number;
}

/** One entry as it arrives from a portable shelf file. */
function importEntryFrom(raw: unknown): ImportSetupEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as {
    id?: unknown;
    name?: unknown;
    setup?: unknown;
    createdAt?: unknown;
    updatedAt?: unknown;
  };
  if (typeof record.name !== 'string' || typeof record.setup !== 'object' || record.setup === null) {
    return null;
  }
  return {
    id: typeof record.id === 'string' && record.id ? record.id : null,
    name: record.name,
    setup: record.setup,
    createdAt: typeof record.createdAt === 'number' ? record.createdAt : null,
    updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : null,
  };
}

/**
 * Read every portable setup file from the mirror folder -- the mirror's own
 * files as well as any document the host copied in. Order is by file name, so
 * an import is reproducible. Unusable files are counted, not thrown: one
 * corrupt file must not stop the others from being filed.
 */
export async function readSetupFiles(dataDir: string): Promise<SetupFolderContents> {
  let listing: string[] = [];
  try {
    listing = await readdir(setupFolderPath(dataDir));
  } catch {
    return { files: [], unreadable: 0 };
  }
  const files: SetupFileEntry[] = [];
  let unreadable = 0;
  for (const name of listing.filter((entry) => entry.toLowerCase().endsWith('.json')).sort()) {
    const path = join(setupFolderPath(dataDir), name);
    let doc: unknown;
    try {
      doc = JSON.parse(await readFile(path, 'utf8'));
    } catch {
      unreadable += 1;
      continue;
    }
    const record = doc as { kind?: unknown; entries?: unknown } | null;
    if (!record || typeof record !== 'object' || record.kind !== 'saved-tournaments' || !Array.isArray(record.entries)) {
      unreadable += 1;
      continue;
    }
    let usable = 0;
    for (const raw of record.entries) {
      const entry = importEntryFrom(raw);
      if (entry) {
        files.push({ path, entry });
        usable += 1;
      }
    }
    if (usable === 0) unreadable += 1;
  }
  return { files, unreadable };
}

/** Remove consumed files. Best effort: a locked file is left for the next try. */
export async function removeSetupFiles(paths: string[]): Promise<void> {
  await Promise.all(paths.map((path) => unlink(path).catch(() => undefined)));
}
