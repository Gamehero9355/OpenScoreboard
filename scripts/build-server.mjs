/* build:server -- incremental tsc emit, minus the incremental blind spots.
 *
 * `tsc --incremental` trusts its .tsbuildinfo: when it says the project is up
 * to date it emits nothing, even if output files have gone missing since. The
 * launcher calls this script precisely because dist looks broken, so a
 * buildinfo that outlived its outputs must not silence that rebuild -- the
 * entry point's absence turns the next run back into a full emit.
 *
 * A no-op run is its own trap in the other direction: the launcher's staleness
 * check works on file times, but tsc rebuilds on file *content*, so a file
 * whose mtime moved without its content changing is reported stale forever --
 * tsc emits nothing, no output ever becomes newer than the file, and the
 * launcher would rebuild on every start. The stamp file written after every
 * successful tsc re-arms the check each time the build actually ran.
 *
 * The buildinfo lives in node_modules/.cache: it is a cache, not a build
 * product, and keeping it out of dist keeps it out of the Windows installer
 * and out of every staleness check that looks at dist.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const buildInfo = join(root, 'node_modules', '.cache', 'tournament-scoreboard', 'server.tsbuildinfo');

const entry = join(root, 'dist', 'server', 'backend', 'index.js');

const stamp = join(root, 'dist', 'server', '.build-stamp');

if (existsSync(buildInfo) && !existsSync(entry)) {
  try {
    rmSync(buildInfo);
  } catch {
    /* a buildinfo that refuses to die only costs a full emit next time */
  }
}

// Through the runtime, not the .cmd shim: spawnSync on Windows does not
// resolve `tsc` to `tsc.cmd` without a shell, and a shell would change how
// every argument needs quoting. typescript ships bin/tsc as plain JavaScript.
const result = spawnSync(
  process.execPath,
  [
    join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
    '-p',
    join(root, 'tsconfig.server.json'),
    '--incremental',
    '--tsBuildInfoFile',
    buildInfo,
  ],
  { stdio: 'inherit' },
);

if (result.status === 0) {
  // Only after tsc succeeded: a failed build must leave the side stale so the
  // launcher tries it again on the next start.
  writeFileSync(stamp, `built by scripts/build-server.mjs at ${new Date().toISOString()}\n`);
}

process.exit(result.status ?? 1);
