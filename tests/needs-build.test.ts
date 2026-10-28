/**
 * The launcher's build check.
 *
 * Start-Scoreboard.bat decides whether to rebuild from this script's exit code:
 * zero means "up to date", anything else means "rebuild". The contract used to
 * be the other way round, which made a crash inside the check (exit 1, like
 * "up to date") leave the launcher starting a server whose `dist/` did not
 * exist. The direction is pinned here because the failure it prevents is
 * silent: the .bat is the one entry point CI never runs.
 *
 * The check is per side -- the client and the server are built separately from
 * different inputs, and the launcher rebuilds only a side that is stale. The
 * script locates its project from its own file location, so every case copies
 * it into a throwaway project rather than pointing it somewhere else.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../scripts/needs-build.mjs', import.meta.url));

function scaffoldProject(): string {
  const root = mkdtempSync(join(tmpdir(), 'tsb-needs-build-'));
  mkdirSync(join(root, 'scripts'), { recursive: true });
  copyFileSync(script, join(root, 'scripts', 'needs-build.mjs'));
  writeFileSync(join(root, 'package.json'), '{}\n');
  mkdirSync(join(root, 'src', 'frontend'), { recursive: true });
  mkdirSync(join(root, 'src', 'backend'), { recursive: true });
  writeFileSync(join(root, 'src', 'app.ts'), 'export {};\n');
  return root;
}

/** Write the client build stamp (dist/client) with a chosen timestamp. */
function markClientBuilt(root: string, when: Date): void {
  mkdirSync(join(root, 'dist', 'client'), { recursive: true });
  const stamp = join(root, 'dist', 'client', 'index.html');
  writeFileSync(stamp, '<!doctype html>\n');
  utimesSync(stamp, when, when);
}

/** Write the server build stamp (dist/server) with a chosen timestamp. */
function markServerBuilt(root: string, when: Date): void {
  mkdirSync(join(root, 'dist', 'server', 'backend'), { recursive: true });
  const stamp = join(root, 'dist', 'server', 'backend', 'index.js');
  writeFileSync(stamp, 'exports.startServer = () => undefined;\n');
  utimesSync(stamp, when, when);
}

function runCheck(root: string, side?: string): { status: number | null; stdout: string } {
  const result = spawnSync(
    process.execPath,
    side ? [join(root, 'scripts', 'needs-build.mjs'), side] : [join(root, 'scripts', 'needs-build.mjs')],
    { encoding: 'utf8' },
  );
  return { status: result.status, stdout: result.stdout };
}

describe('needs-build exit codes', () => {
  it('asks for a build when there is no dist, because that is what the launcher must act on', () => {
    const result = runCheck(scaffoldProject());
    expect(result.stdout).toMatch(/client: stale: no build yet/);
    expect(result.stdout).toMatch(/server: stale: no build yet/);
    expect(result.status).not.toBe(0);
  });

  it('reports a current build as up to date with exit code 0', () => {
    const root = scaffoldProject();
    const fresh = new Date(Date.now() + 60_000);
    markClientBuilt(root, fresh);
    markServerBuilt(root, fresh);
    const result = runCheck(root);
    expect(result.stdout).toMatch(/up to date/);
    expect(result.status).toBe(0);
  });

  it('asks only the stale side for a rebuild', () => {
    const root = scaffoldProject();
    // The client bundle is older than its sources; the server bundle is newer
    // than everything it reads. Only the client may be rebuilt.
    markClientBuilt(root, new Date(Date.now() - 60_000));
    markServerBuilt(root, new Date(Date.now() + 60_000));
    writeFileSync(join(root, 'src', 'frontend', 'page.tsx'), 'export {};\n');
    const full = runCheck(root);
    expect(full.stdout).toMatch(/client: stale: .* is newer than the build/);
    expect(full.stdout).toMatch(/server: up to date/);
    expect(full.status).not.toBe(0);
    // ...which is exactly how the launcher asks, one side at a time:
    expect(runCheck(root, 'client').status).not.toBe(0);
    expect(runCheck(root, 'server').status).toBe(0);
  });

  it('stamps the server on its newest output, which is what an incremental rebuild touches', () => {
    // build:server emits incrementally: a rebuild that changed one file leaves
    // every other output -- including the entry point -- untouched. A
    // single-file stamp would read "stale" forever and the launcher would
    // rebuild the server on every start. The newest output under dist/server
    // is what the incremental run actually rewrites.
    const root = scaffoldProject();
    markServerBuilt(root, new Date(Date.now() - 60_000));
    writeFileSync(join(root, 'src', 'backend', 'engine.ts'), 'export {};\n');
    expect(runCheck(root, 'server').status).not.toBe(0);
    // The incremental rebuild emitted only the changed file, which becomes the
    // newest output and re-arms the check for the next start:
    const emitted = join(root, 'dist', 'server', 'backend', 'engine.js');
    writeFileSync(emitted, 'exports.buildDemo = () => undefined;\n');
    utimesSync(emitted, new Date(), new Date());
    expect(runCheck(root, 'server').status).toBe(0);
  });

  it('refuses an unknown side rather than silently checking nothing', () => {
    expect(runCheck(scaffoldProject(), 'everything').status).not.toBe(0);
  });
});
