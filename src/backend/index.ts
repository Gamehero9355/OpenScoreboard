/**
 * Bootstrap. Everything the host PC runs lives behind `startServer()`: the
 * embedded database, the tournament engine, the WebSocket hub, the HTTP/static
 * server, LAN discovery and the backup loop. `npm start` and the Electron shell
 * both call the same function, so there is exactly one way to run the app.
 */
import { spawn } from 'node:child_process';
import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { NetworkInfo, PublicState, TournamentState } from '../shared/types';
import type { JsonValue } from '../shared/types';
import { isString } from '../shared/types';
import { AccessControl, type SessionScope } from './auth/access';
import { buildNetworkInfo } from './net/interfaces';
import { loadPublicAccess } from './net/publicAccess';
import { PublicSyncManager } from './sync/manager';
import { type LinkContext } from './net/links';
import { startMdns, type MdnsHandle } from './net/mdns';
import { TournamentStore, APP_VERSION } from './store/store';
import { WsHub } from './network/hub';
import { buildPublicState } from './network/publicState';
import type { DispatchDeps } from './network/dispatch';
import { createHttpServer } from './http/server';
import { resolveLogoFolder } from './net/logos';
import { buildDemoTournament, buildRadball10Demo, buildRadballDemo } from './tournament/demo';
import { createLogger, installProcessLogCapture } from './util/log';
import { acquireInstanceLock, type InstanceLock } from './util/instanceLock';
import type { Ctx, Mutation } from './tournament/state';

/** Which demo a `--demo` start builds. */
export type DemoKind = 'knockout' | 'radball' | 'radball10';

export function buildDemo(kind: DemoKind) {
  if (kind === 'radball10') return buildRadball10Demo;

  if (kind === 'radball') return buildRadballDemo;

  return buildDemoTournament;
}

export interface StartOptions {
  port?: number;
  dataDir?: string;
  host?: string;
  clientDir?: string;
  mdnsName?: string;
  /** Where team logos are kept. Defaults to a `logos` folder beside the app. */
  logoDir?: string;
  /** Where host sounds are kept. Defaults to a `sounds` folder beside the app. */
  soundDir?: string;
  /** Build and assign the demo tournament on start. */
  demo?: boolean;
  /**
   * Which demo to build: `knockout` (single elimination), `radball` (the BDR
   * five-team preset) or `radball10` (the documented ten-team World Cup shape).
   */
  demoKind?: DemoKind;
  /** Open the system browser at the local URL. */
  open?: boolean;
  /** Try the next free port when the requested one is taken. */
  autoPort?: boolean;
  /**
   * Skip the one-instance-per-data-directory lock. The lock exists because two
   * instances on one data directory corrupt each other's data silently; only
   * set this when you know the second instance points somewhere else.
   */
  allowMultiple?: boolean;
  quiet?: boolean;
  /** Called once the server is listening (used by the Electron shell). */
  onReady?: (info: ReadyInfo) => void;
}

/**
 * The port the Vite dev proxy targets (`vite.config.mts` reads the same
 * variable), so `PORT=3051 npm run dev` points both halves of the dev stack at
 * the same backend even when the persisted settings say otherwise.
 */
function envPort(): number | undefined {
  const parsed = Number(process.env.PORT);

  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export interface ReadyInfo {
  port: number;
  url: string;
  network: NetworkInfo;
  adminUrl: string;
  mdnsHostname: string | null;
  driver: string;
}

export interface RunningServer {
  port: number;
  url: string;
  adminUrl: string;
  network: () => NetworkInfo;
  store: TournamentStore;
  hub: WsHub;
  httpServer: Server;
  ready: ReadyInfo;
  close: () => Promise<void>;
}

const MAX_BACKUPS = 20;

/** How often the audit log is offered to the retention policy. */
const PRUNE_CHECK_MS = 60 * 60 * 1000;

export async function startServer(options: StartOptions = {}): Promise<RunningServer> {
  // Registered before anything is constructed so a failure during start-up is
  // captured too. The callback flushes the store, because the crash that
  // triggered it may have been a persistence failure. `close()` undoes both
  // this and the signal handlers below: tests open and close many servers in
  // one process, and process-level listeners would otherwise pile up.
  let fatalFlush: (() => Promise<void>) | null = null;

  const stopProcessCapture = installProcessLogCapture(() => {
    void fatalFlush?.().catch(() => undefined);
  });

  // Validate both variables before anything is constructed: a typo in the
  // public origin must stop the server, not quietly leave a half-open tunnel.
  const publicAccess = loadPublicAccess();
  const log = createLogger('server');
  const dataDir = resolve(options.dataDir ?? defaultDataDir());
  const clientDir = resolve(options.clientDir ?? defaultClientDir());
  const mdnsName = options.mdnsName ?? 'tournament-scoreboard';

  const logoFolder = await resolveLogoFolder(
    options.logoDir
      ? [options.logoDir]
      : [
          // Beside the built client in a packaged install, then the project root
          // when running from source or `npm start`.
          join(clientDir, '..', '..', 'logos'),
          join(process.cwd(), 'logos'),
        ],
  );

  const soundFolder = options.soundDir
    ? resolve(options.soundDir)
    : [join(clientDir, '..', '..', 'sounds'), join(process.cwd(), 'sounds')].find((candidate) =>
        existsSync(candidate),
      ) ?? null;

  await mkdir(join(dataDir, 'backups'), { recursive: true });

  // Before the store opens the database: a second instance must be refused
  // while it can still do no harm, not after it has already loaded a snapshot
  // it will then fight over.
  const instanceLock: InstanceLock | null = options.allowMultiple
    ? null
    : await acquireInstanceLock(dataDir);

  const store = await TournamentStore.open(dataDir);
  const access = new AccessControl(dataDir);
  await access.load();
  // Direct settings writes before anything subscribes: no delta listener exists
  // yet, so `apply()` has nothing to broadcast to and would only clone the state
  // for nothing. Everything after the first client connects must go through
  // `store.apply`.
  store.state.settings.port = options.port ?? store.state.settings.port ?? 3000;
  store.state.settings.operatorPinSet = access.pinSet;

  if (options.host) store.state.settings.advertisedHost = options.host;

  const linkContext = (): LinkContext => ({
    network: network(),
    access,
    settings: store.state.settings,
    pinRequired: access.pinSet,
  });

  let cachedNetwork: NetworkInfo = buildNetworkInfo({
    port: options.port ?? envPort() ?? 3000,
    preferredHost: store.state.settings.advertisedHost,
    mdnsName,
    serverStartedAt: Date.now(),
    driver: store.adapterNote,
  });

  const network = (): NetworkInfo => {
    // The port only changes after a restart, so refresh just the volatile bits.
    const rebuilt = buildNetworkInfo({
      port: actualPort,
      preferredHost: store.state.settings.advertisedHost,
      mdnsName,
      serverStartedAt: cachedNetwork.serverStartedAt,
      driver: store.adapterNote,
    });

    cachedNetwork = rebuilt;

    return rebuilt;
  };

  // `PORT` (the variable the Vite dev proxy reads) overrides the persisted
  // settings for this process only -- it is never written back into
  // `settings.port`, so a dev-session port cannot leak into the installed app.
  let actualPort = options.port ?? envPort() ?? store.state.settings.port ?? 3000;

  const deps: DispatchDeps = {
    store,
    access,
    createBackupFile,
    startDemo: (state: TournamentState, ctx: Ctx, mut: Mutation) => {
      buildDemo(options.demoKind ?? 'knockout')(state, ctx, mut);
    },
  };

  const hub = new WsHub({
    store,
    access,
    deps,
    network,
    publicAccess,
    publicState: (scope: SessionScope): PublicState =>
      buildPublicState({
        state: store.state,
        network: network(),
        scope,
        linkContext,
      }),
    log: (message) => log.info(message),
  });

  // The single wire between the tournament engine and every connected screen:
  // one subscription, deltas only, no polling anywhere.
  store.subscribe((delta, mut) => hub.broadcastDelta(delta, mut));

  // Snapshot saves swallow their errors so the event can go on -- which makes
  // it the host's problem instead, and the only way they can know is being
  // told. Once per failure streak, not once per failed save.
  store.onSaveFailure = (error) => {
    log.error(`persistence failure: ${error instanceof Error ? error.message : String(error)}`);
    hub.broadcastNotify(
      'error',
      'Saving to disk failed -- scores are only in memory until this is fixed (check the drive / the data folder).',
    );
  };

  // Fresh field QR codes on tournament creation have to reach every screen.
  deps.resyncAll = () => hub.forceResync();
  deps.invalidateOperatorSessions = () => hub.invalidateOperatorSessions();

  store.clientCounter = () => hub.clientStats();

  const publicSync = new PublicSyncManager(dataDir, access, store, (message) => log.warn(message));

  const { app } = createHttpServer({
    store,
    access,
    hub,
    clientDir,
    dataDir,
    logoFolder,
    soundFolder,
    getNetwork: network,
    linkContext,
    createBackupFile,
    restoreFromDocument: async (document: JsonValue | undefined) => {
      const state = TournamentStore.parseBackup(document);
      await store.restore(state);
      log.info('tournament restored from a backup document');
    },
    port: () => actualPort,
    publicAccess,
    publicSync,
    log: (message) => log.warn(message),
  });

  const httpServer = createServer(app);
  hub.attach(httpServer, '/ws');

  const port = await listenWithFallback(httpServer, actualPort, options.autoPort !== false);
  actualPort = port;
  store.state.settings.port = port;
  cachedNetwork = network();

  const mdns: MdnsHandle | null = cachedNetwork.primaryIp
    ? startMdns(mdnsName, cachedNetwork.primaryIp, (message) => log.warn(message))
    : null;

  const stopBackups = scheduleBackups(store, log, createBackupFile);
  const timerScheduler = setInterval(() => store.advanceTimers(), 500);
  timerScheduler.unref();

  // The audit log is pruned on a schedule as well as through the Prune button.
  // The JSON driver self-compacts, but the SQLite driver -- the one usually in
  // use -- keeps every row of every past event until something prunes it, so
  // waiting for the host to click is how an event-week installation grows its
  // database without bound. One retention policy, both drivers.
  void store.pruneEventLog().catch(() => undefined);

  const pruneScheduler = setInterval(() => {
    void store.pruneEventLog().catch(() => undefined);
  }, PRUNE_CHECK_MS);

  pruneScheduler.unref();

  const localUrl = `http://127.0.0.1:${port}`;
  const adminUrl = `${localUrl}/host#t=${access.adminToken}`;

  const ready: ReadyInfo = {
    port,
    url: localUrl,
    network: cachedNetwork,
    adminUrl,
    mdnsHostname: mdns?.hostname ?? null,
    driver: store.adapterNote,
  };

  if (options.demo && !store.state.tournament) {
    const build = buildDemo(options.demoKind ?? 'knockout');
    store.apply(
      (state, ctx, mut) => {
        build(state, ctx, mut);
      },
      store.createContext('Demo', 'admin', null),
    );
  }

  // The manager starts after the demo build so its first snapshot already
  // describes the tournament the host will see. It owns the outbox and the
  // agent; the host can reconfigure or stop publishing from Settings without
  // touching the local tournament.
  await publicSync.load();

  if (!options.quiet) printBanner(ready, store, access.adminToken, publicAccess);

  if (options.open) openBrowser(adminUrl);

  options.onReady?.(ready);

  let closed = false;
  fatalFlush = () => store.flush();

  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    stopBackups();
    clearInterval(timerScheduler);
    clearInterval(pruneScheduler);
    mdns?.stop();

    publicSync.close();

    // Let every socket's close handler finish its store writes before the
    // final flush closes the storage adapter underneath them.
    await hub.shutdown();
    // Undo the process-level side effects of startServer, so a second server in
    // the same process (what the tests do all the time) starts clean.
    stopProcessCapture();
    process.off('SIGINT', onSigint);
    process.off('SIGTERM', onSigterm);
    process.off('SIGHUP', onSighup);
    process.off('beforeExit', onBeforeExit);
    await store.flush();
    await store.adapter.close();
    await instanceLock?.release();
    await new Promise<void>((done) => httpServer.close(() => done()));
  };

  const shutdown = (signal: string) => {
    log.info(`${signal} received -- saving and shutting down`);
    void close().then(() => process.exit(0));
  };

  const onSigint = (): void => shutdown('SIGINT');
  const onSigterm = (): void => shutdown('SIGTERM');
  // Windows delivers a closed console window (the ✕ on the bat's black box) as
  // CTRL_CLOSE_EVENT, which Node surfaces as SIGHUP: without this the process
  // dies inside the save debounce and the last score changes never land.
  const onSighup = (): void => shutdown('SIGHUP');

  const onBeforeExit = (): void => {
    void store.flush();
  };

  process.once('SIGINT', onSigint);
  process.once('SIGTERM', onSigterm);
  process.once('SIGHUP', onSighup);
  process.once('beforeExit', onBeforeExit);

  async function createBackupFile(kind: 'manual' | 'auto' | 'pre-restore'): Promise<string> {
    // Millisecond stamp plus an exclusive create: two manual backups within
    // the same second used to share one filename and race the same file, so
    // the backup you would reach for after a crash could be the torn one.
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const prefix = kind === 'auto' ? 'auto-backup' : kind === 'pre-restore' ? 'before-restore' : 'tournament-backup';
    let file = join(dataDir, 'backups', `${prefix}-${stamp}.json`);
    await mkdir(dirname(file), { recursive: true });

    try {
      await writeFile(file, JSON.stringify(store.createBackup(), null, 2), { encoding: 'utf8', flag: 'wx' });
    } catch (error) {
      // SAFETY: the write above used the exclusive `wx` flag, so a name clash
      // surfaces as EEXIST on .code; any other errno rethrows unchanged.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      file = join(dataDir, 'backups', `${prefix}-${stamp}-${Math.random().toString(36).slice(2, 7)}.json`);
      await writeFile(file, JSON.stringify(store.createBackup(), null, 2), 'utf8');
    }

    log.info(`${kind} backup written to ${file}`);
    await pruneBackups(dataDir, log);

    return file;
  }

  return {
    port,
    url: localUrl,
    adminUrl,
    network,
    store,
    hub,
    httpServer,
    ready,
    close,
  };
}

/* ------------------------------------------------------------------ */
/* helpers                                                            */
/* ------------------------------------------------------------------ */

function defaultDataDir(): string {
  return process.env.TOURNAMENT_DATA_DIR ?? join(process.cwd(), 'data');
}

function defaultClientDir(): string {
  const candidates = [
    join(__dirname, '..', 'client'),
    join(process.cwd(), 'dist', 'client'),
  ];

  for (const candidate of candidates) if (existsSync(candidate)) return candidate;

  return candidates[0] ?? join(process.cwd(), 'dist', 'client');
}

/**
 * Bind the server. Port 0 means "any free port", which the tests use and which
 * also makes the auto-port fallback reliable. The port that was actually bound
 * is read back from the socket rather than assumed.
 */
async function listenWithFallback(server: Server, port: number, autoPort: boolean): Promise<number> {
  if (port === 0) {
    if (await tryListen(server, 0)) return boundPort(server);
    throw new Error('Could not bind to an ephemeral port.');
  }

  const attempts = autoPort ? 12 : 1;
  let candidate = port;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (await tryListen(server, candidate)) return boundPort(server);
    candidate += 1;
  }

  throw new Error(
    `Ports ${port}-${candidate - 1} are all in use. Start with --port <n> to choose another one.`,
  );
}

function boundPort(server: Server): number {
  const address = server.address();

  // A string address means a unix socket / named pipe; this server only ever
  // listens on TCP ports, but the guard keeps the fallback exact.
  if (address === null || isString(address)) return 0;

  return address.port;
}

function tryListen(server: Server, port: number): Promise<boolean> {
  return new Promise((done) => {
    const onError = () => {
      server.removeListener('listening', onListening);
      done(false);
    };

    const onListening = () => {
      server.removeListener('error', onError);
      done(true);
    };

    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '0.0.0.0');
  });
}

export const MAX_BACKUP_FILES = MAX_BACKUPS;

/**
 * Keep only the newest backups.
 *
 * Sorted by modification time rather than by file name: the three prefixes sort
 * lexicographically into separate blocks, so name order would always delete the
 * automatic backups first and keep stale manual ones from an earlier event. A
 * safety net that is pruned before the snapshots it protects is not a safety net.
 *
 * Exported so the retention policy can be tested directly -- it is the one piece
 * of housekeeping that, when broken, fills the disk without ever announcing it.
 */
export async function pruneBackups(
  dataDir: string,
  log: { info: (message: string) => void } = { info: () => undefined },
): Promise<void> {
  const dir = join(dataDir, 'backups');

  try {
    const names = await readdir(dir);

    const stamped = await Promise.all(
      names
        .filter((name) => name.endsWith('.json'))
        .map(async (name) => {
          try {
            const info = await stat(join(dir, name));

            return { name, writtenAt: info.mtimeMs };
          } catch {
            return null;
          }
        }),
    );

    const files = stamped.filter((entry): entry is { name: string; writtenAt: number } => entry !== null);
    files.sort((a, b) => b.writtenAt - a.writtenAt);

    for (let i = MAX_BACKUPS; i < files.length; i += 1) {
      const entry = files[i];

      if (!entry) continue;

      try {
        await unlink(join(dir, entry.name));
        log.info(`removed old backup ${entry.name}`);
      } catch {
        /* locked or already gone; the next pass will try again */
      }
    }
  } catch {
    /* backups are best effort */
  }
}

function scheduleBackups(
  store: TournamentStore,
  log: { info: (message: string) => void },
  writeBackup: (kind: 'manual' | 'auto' | 'pre-restore') => Promise<string>,
): () => void {
  let timer: NodeJS.Timeout | null = null;
  /** The interval the running timer was armed with, so a changed setting is noticed. */
  let scheduledMinutes = 0;

  // `|| 15` covers 0 and undefined; the explicit finite check covers a
  // non-number that arrived through a hand-edited state file or an older
  // backup, where `Math.max(1, "abc")` would be NaN and `setInterval(NaN)`
  // re-arms every millisecond.
  const intervalMinutes = (): number => {
    const raw = store.state.settings.autoBackupIntervalMin;

    return Number.isFinite(raw) && raw >= 1 ? Math.min(raw, 1440) : 15;
  };

  const schedule = (): void => {
    if (timer) clearInterval(timer);
    scheduledMinutes = intervalMinutes();
    timer = setInterval(() => {
      // A host who changes the interval in Settings must not wait for a restart:
      // the tick that notices a different value re-arms itself with the new one.
      if (intervalMinutes() !== scheduledMinutes) {
        schedule();

        return;
      }

      if (!store.state.settings.autoBackupEnabled) return;

      if (!store.state.tournament) return;
      // Go through the same helper the manual button uses, which also rotates
      // the directory. Writing scheduled backups directly is what let them
      // accumulate without bound.
      void writeBackup('auto').catch((error) => {
        log.info(`automatic backup failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    }, scheduledMinutes * 60_000);

    timer.unref();
  };

  schedule();

  return () => {
    if (timer) clearInterval(timer);
  };
}

function openBrowser(url: string): void {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    /* opening a browser is optional */
  }
}

function printBanner(
  ready: ReadyInfo,
  store: TournamentStore,
  adminToken: string,
  publicAccess: ReturnType<typeof loadPublicAccess>,
): void {
  const network = ready.network;
  const lines: string[] = [];
  lines.push('');
  lines.push('  TOURNAMENT SCOREBOARD');
  lines.push(`  v${APP_VERSION} · storage: ${store.adapterNote}`);
  lines.push('');

  if (network.status === 'CONNECTED') {
    lines.push('  LOCAL NETWORK AVAILABLE');
    lines.push(`    ${network.url}`);
  } else if (network.status === 'LOOPBACK_ONLY') {
    lines.push('  NO LAN ADDRESS FOUND — only this PC can connect');
    lines.push(`    ${ready.url}`);
  } else {
    lines.push('  NO NETWORK CONNECTION');
  }

  if (ready.mdnsHostname) lines.push(`    http://${ready.mdnsHostname}:${ready.port}  (if mDNS is available)`);

  if (publicAccess.origin) {
    lines.push('');
    lines.push('  PUBLIC URL (spectators)');
    lines.push(`    ${publicAccess.origin.origin}`);
    lines.push(
      publicAccess.hostAccessAllowed
        ? '    Host access is allowed from here with the admin token.'
        : '    The host interface is local-only through this URL.',
    );
  }

  lines.push('');
  lines.push('  Host dashboard');
  lines.push(`    ${ready.adminUrl}`);
  lines.push('');
  lines.push('  Admin token (keep private)');
  lines.push(`    ${adminToken}`);
  lines.push('');
  lines.push('  Scan the QR code in the host dashboard to connect phones.');
  lines.push('  Windows Firewall: allow this app on PRIVATE networks.');
  lines.push('');
  // eslint-disable-next-line no-console
  console.log(lines.join('\n'));
}

/* ------------------------------------------------------------------ */
/* CLI                                                                */
/* ------------------------------------------------------------------ */

function parseArgs(argv: string[]): StartOptions {
  const options: StartOptions = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    switch (arg) {
      case '--port':
      case '-p':
        options.port = Number(argv[++i]);
        break;
      case '--data-dir':
        options.dataDir = argv[++i];
        break;
      case '--client-dir':
        options.clientDir = argv[++i];
        break;
      case '--logo-dir':
        options.logoDir = argv[++i];
        break;
      case '--sound-dir':
        options.soundDir = argv[++i];
        break;
      case '--mdns':
        options.mdnsName = argv[++i];
        break;
      case '--host':
        options.host = argv[++i];
        break;
      case '--demo':
        options.demo = true;
        break;
      case '--allow-multiple':
        options.allowMultiple = true;
        break;
      case '--demo-kind': {
        const kind = argv[++i];

        if (kind !== 'knockout' && kind !== 'radball' && kind !== 'radball10') {
          console.error(`--demo-kind must be knockout, radball or radball10 (got ${kind})`);
          process.exitCode = 1;
          break;
        }

        options.demo = true;
        options.demoKind = kind;
        break;
      }

      case '--open':
        options.open = true;
        break;
      case '--no-auto-port':
        options.autoPort = false;
        break;
      case '--help':
      case '-h':
        printHelp();
        process.exit(0);
        break;
      default:
        break;
    }
  }

  return options;
}

function printHelp(): void {
  // eslint-disable-next-line no-console
  console.log(`Tournament Scoreboard ${APP_VERSION}

Usage: node dist/server/backend/index.js [options]

  --port, -p <n>      Port to listen on (default 3000, falls back to the next free port)
  --data-dir <path>   Where the database and backups live (default ./data)
  --client-dir <path> Where the built web interface lives (default ./dist/client)
  --mdns <name>       mDNS hostname (default tournament-scoreboard)
  --demo              Start with a ready-to-play demo tournament
  --demo-kind <kind>  Which demo: knockout (default), radball, radball10
  --open              Open the host dashboard in the default browser
  --no-auto-port      Fail instead of trying the next port when the port is busy
  --help, -h          Show this help
`);
}

const isDirectRun =
  typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module;

if (isDirectRun) {
  startServer(parseArgs(process.argv.slice(2))).catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    // eslint-disable-next-line no-console
    console.error(`\nCould not start the Tournament Scoreboard server:\n  ${message}\n`);
    process.exit(1);
  });
}
