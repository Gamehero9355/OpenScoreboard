/* Is the bundle in dist older than the things it is built from?
 *
 * The app runs out of dist\, so a source fix that was never built stays
 * invisible no matter how often the server is restarted. Start-Scoreboard.bat
 * calls this and rebuilds when it prints "stale".
 *
 * The client and the server are built separately from different inputs, so the
 * check is per side and the launcher rebuilds only the side that changed:
 *
 *   node scripts/needs-build.mjs           both sides; non-zero if either is stale
 *   node scripts/needs-build.mjs client    only the web client
 *   node scripts/needs-build.mjs server    only the server
 *
 * The stamp is the NEWEST file under the side's output directory rather than
 * one fixed file: `build:server` emits incrementally (see
 * scripts/build-server.mjs), so a rebuild that changed one file leaves every
 * other output -- including the entry point -- untouched; a single-file stamp
 * would read "stale" forever. The wrapper also touches a stamp file after
 * every successful run, so even a rebuild where tsc had nothing to emit --
 * a source mtime that moved without its content changing -- re-arms the check
 * instead of leaving this side stale on every start.
 *
 * Exits 0 (up to date) or non-zero (rebuild). Non-zero is also what a crash
 * exits with, which is the safe direction: a check that cannot run rebuilds
 * the app instead of leaving the launcher to start a server whose dist\ does
 * not exist.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Not `import.meta.dirname`: that needs Node 20.11, and the launcher runs this
// check before the Node version it recommends is known to be installed. The
// URL form works on every release the app can start on at all.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const SIDES = {
  client: {
    output: 'dist/client',
    inputs: ['src/frontend', 'src/shared', 'public', 'src/frontend/index.html', 'vite.config.mts', 'tsconfig.json', 'package.json'],
  },
  server: {
    output: 'dist/server',
    inputs: ['src/backend', 'src/shared', 'tsconfig.server.json', 'package.json'],
  },
};

// Which build consumes each directory under src/. An entry the builds do not
// claim -- a stray top-level file, a folder a contributor added -- is treated
// as an input to BOTH sides: rebuilding once too often is invisible, building
// once too rarely ships a server that never saw the change.
const SRC_OWNER = { frontend: 'client', backend: 'server', shared: 'both' };

function newestFile(target) {
  if (!existsSync(target)) return null;
  const stats = statSync(target);

  if (!stats.isDirectory()) return { path: target, mtimeMs: stats.mtimeMs };
  let newest = null;

  for (const entry of readdirSync(target)) {
    const found = newestFile(join(target, entry));

    if (found && (!newest || found.mtimeMs > newest.mtimeMs)) newest = found;
  }

  return newest;
}

function newestOutputMs(side) {
  const found = newestFile(join(root, SIDES[side].output));

  return found ? found.mtimeMs : null;
}

function inputsFor(side) {
  const srcDir = join(root, 'src');

  const entries = existsSync(srcDir)
    ? readdirSync(srcDir).map((entry) => `src/${entry}`)
    : [];

  const other = side === 'client' ? 'server' : 'client';

  return [
    ...SIDES[side].inputs,
    // Exclude only the directory the OTHER build owns; everything else --
    // this side's own directory, `shared`, a stray file or unknown folder --
    // counts as an input here.
    ...entries.filter((entry) => SRC_OWNER[entry.slice('src/'.length)] !== other),
  ];
}

function checkSide(side) {
  const builtAt = newestOutputMs(side);

  if (builtAt === null) return { stale: true, reason: 'no build yet' };

  for (const input of inputsFor(side)) {
    const found = newestFile(join(root, input));

    if (found && found.mtimeMs > builtAt) {
      return { stale: true, reason: `${relative(root, found.path)} is newer than the build` };
    }
  }

  return { stale: false };
}

function main() {
  const arg = process.argv[2] ?? '';

  if (arg === '') {
    let anyStale = false;

    for (const side of Object.keys(SIDES)) {
      const result = checkSide(side);

      if (result.stale) anyStale = true;
      console.log(`${side}: ${result.stale ? `stale: ${result.reason}` : 'up to date'}`);
    }

    process.exit(anyStale ? 1 : 0);
  }

  if (arg !== 'client' && arg !== 'server') {
    console.error(`usage: node needs-build.mjs [client|server] (got "${arg}")`);
    process.exit(1);
  }

  const result = checkSide(arg);
  console.log(result.stale ? `stale: ${result.reason}` : 'up to date');
  process.exit(result.stale ? 1 : 0);
}

try {
  main();
} catch (error) {
  console.error(error);
  process.exit(1);
}
