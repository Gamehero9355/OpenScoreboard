/**
 * One scoreboard per data directory.
 *
 * A second instance is not a crash, it is worse: the busy port is silently
 * absorbed by the auto-port fallback, so the operator sees two healthy-looking
 * scoreboards -- and both then load the same snapshot and fight over the
 * snapshot row and the audit log's `seq`-keyed rows. Whoever saves last wins;
 * the other event's data is simply gone on the next restart.
 *
 * The lock is a `scoreboard.lock` file in the data directory holding the
 * holder's pid. A hard kill (power cut, `taskkill`) leaves the file behind, so
 * acquiring checks whether the recorded pid is still alive and takes over a
 * dead holder's file rather than refusing to start forever. `--allow-multiple`
 * exists for the rare deliberate second instance on a *different* data
 * directory -- the lock is per directory, never global.
 */
import { readFile, unlink, open } from 'node:fs/promises';
import { join } from 'node:path';
import { isNumber, isRecord } from '../../shared/types';
import type { JsonValue } from '../../shared/types';

const LOCK_FILE = 'scoreboard.lock';

export interface InstanceLock {
  release: () => Promise<void>;
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to someone else -- alive.
    // SAFETY: process.kill signals errno-style failures; NodeJS.ErrnoException.code is the documented property carrying EPERM there.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export async function acquireInstanceLock(dataDir: string): Promise<InstanceLock> {
  const file = join(dataDir, LOCK_FILE);

  // Two attempts: the second one exists to take over a proven-stale file.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await open(file, 'wx');

      try {
        await handle.write(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }, null, 2));
      } finally {
        await handle.close();
      }

      return {
        release: async () => {
          await unlink(file).catch(() => undefined);
        },
      };
    } catch (error) {
      // SAFETY: an exclusive create that failed reports EEXIST on .code; any other errno rethrows unchanged.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      let holderPid: number | null = null;

      try {
        const raw: JsonValue = JSON.parse(await readFile(file, 'utf8'));
        holderPid = isRecord(raw) && isNumber(raw.pid) && Number.isInteger(raw.pid) ? raw.pid : null;
      } catch {
        // Unreadable or unparsable: there is no live holder this process can
        // identify, and a lock file nobody can read is stale by definition.
        holderPid = null;
      }

      if (holderPid !== null && pidAlive(holderPid)) {
        throw new Error(
          `The scoreboard is already running for this data directory (process ${holderPid}). ` +
            'Close that window first -- starting a second instance on the same data would silently corrupt both.',
          { cause: error },
        );
      }

      await unlink(file).catch(() => undefined);
    }
  }

  throw new Error('The scoreboard lock file could not be acquired -- is another instance starting at the same moment?');
}
