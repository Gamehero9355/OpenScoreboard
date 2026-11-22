/**
 * WebSocket hub.
 *
 * Design goals: one connection per device, deltas instead of full state, no
 * polling, and a server that stays responsive with a hundred spectators attached
 * to a laptop's Wi-Fi.
 *
 *  - only changed matches/participants are sent (`Delta`)
 *  - a full `state` is sent on connect and on explicit resync
 *  - running timers are re-anchored every 15 s instead of being ticked server
 *    side, so N clients cost the same as one
 *  - unresponsive sockets are reaped, and clients reconnect on their own
 */
import type { IncomingMessage, Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { PROTOCOL_VERSION, parseClientMessage } from '../../shared/protocol';
import type { Delta, JsonValue, NetworkInfo, PublicState, ServerMessage } from '../../shared/types';
import { isRecord, isString } from '../../shared/types';
import { isLoopback, scopeForDevice, type AccessControl, type SessionScope } from '../auth/access';
import { allowedHostsFor } from '../net/interfaces';
import {
  type PublicAccessConfig,
  type PublicOrigin,
  headerValue,
  isPublicHostHeader,
  isPublicRequest,
} from '../net/publicAccess';
import { normaliseRemoteAddress } from '../util/remote';
import type { TournamentStore } from '../store/store';
import { type Mutation } from '../tournament/state';
import { actorLabel, dispatchCommand, type DispatchDeps, type DispatchOutcome } from './dispatch';
import { claimField } from '../tournament/matchops';

export const MAX_CLIENTS = 200;

/** The ack the hub answers one command with. */
type AckMessage = Extract<ServerMessage, { t: 'ack' }>;

/** The toast frame the hub pushes alongside a delta or on its own. */
type NotifyMessage = Extract<ServerMessage, { t: 'notify' }>;

/** Live wire counts: total sockets and how many sit on each topic. */
export type ClientStats = {
  total: number;
  byTopic: Record<string, number>;
};

/**
 * Sockets one non-loopback address may hold. A hall's devices each have their
 * own WLAN address; sixteen covers host, two operators, two displays, the
 * join-QR phones of one table -- and stops one client from quietly owning all
 * 200 global slots. Loopback is exempt (see the upgrade check).
 */
export const MAX_CLIENTS_PER_IP = 16;

const MAX_MESSAGE_BYTES = 256 * 1024;

/** Undrained bytes a client socket may hold before it is treated as wedged. */
const MAX_BUFFERED_BYTES = 1024 * 1024;

const HELLO_TIMEOUT_MS = 15_000;

const HEARTBEAT_MS = 30_000;

const TIMER_ANCHOR_MS = 15_000;

const NETWORK_POLL_MS = 5_000;

const RATE_CAPACITY = 120;

const RATE_REFILL_PER_SEC = 30;

const DEDUPE_WINDOW = 256;

/** Operator PIN throttling.
 *
 * The PIN is checked during `hello`, which is the one message type that arrives
 * before the command rate limiter exists, so it needs its own budget. Without
 * it a single socket could try the whole four-digit space at line rate, and each
 * new socket started with a fresh token bucket. Counting per *remote address*
 * rather than per socket means reconnecting does not hand the attacker a fresh
 * allowance either.
 */
export const PIN_MAX_FAILURES = 5;

export const PIN_LOCK_BASE_MS = 30_000;

export const PIN_LOCK_MAX_MS = 15 * 60_000;

/** Keep the failure table from growing without bound on a busy network. */
const PIN_TRACKED_CLIENTS = 512;

/**
 * How long the Nth lockout lasts: the base wait doubled per completed lockout,
 * capped at `PIN_LOCK_MAX_MS`. Exported so the escalation curve is testable
 * without driving five wrong PINs through a live socket per step.
 */
export function pinLockoutMs(lockouts: number): number {
  const step = Math.min(Math.max(0, lockouts - 1), 6);

  return Math.min(PIN_LOCK_MAX_MS, PIN_LOCK_BASE_MS * 2 ** step);
}

interface PinFailures {
  failures: number;
  lockedUntil: number;
  /** Completed lockouts. Survives the `failures` reset, so the backoff grows. */
  lockouts: number;
}

interface ClientSession {
  id: string;
  socket: WebSocket;
  scope: SessionScope;
  actor: string;
  topic: string;
  label: string | null;
  alive: boolean;
  connectedAt: number;
  greetingSent: boolean;
  helloDeadline: NodeJS.Timeout | null;
  tokens: number;
  lastRefill: number;
  seen: Map<string, DispatchOutcome>;
  seenOrder: string[];
  /** Remote address, used to throttle PIN attempts across sockets. */
  remote: string;
  /** Came through the configured public origin; never inherits loopback admin. */
  publicRequest: boolean;
  /** Request id of the command in flight, so a crash still produces an ack. */
  pendingRequestId: string | null;
}

export interface HubOptions {
  store: TournamentStore;
  access: AccessControl;
  deps: DispatchDeps;
  publicState: (scope: SessionScope) => PublicState;
  network: () => NetworkInfo;
  /** Validated PUBLIC_ORIGIN / PUBLIC_HOST_ACCESS, read once at start-up. */
  publicAccess: PublicAccessConfig;
  log?: (message: string) => void;
}

export class WsHub {
  private wss: WebSocketServer | null = null;
  private clients = new Map<string, ClientSession>();
  private messages = 0;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private timerAnchorTimer: NodeJS.Timeout | null = null;
  private networkTimer: NodeJS.Timeout | null = null;
  private lastNetworkKey = '';
  private nextId = 1;
  private pinFailures = new Map<string, PinFailures>();

  constructor(private readonly options: HubOptions) {}

  /** Live sockets from one non-loopback address (the per-IP upgrade cap). */
  private countRemote(remote: string): number {
    let count = 0;

    for (const client of this.clients.values()) {
      if (client.remote === remote && !isLoopback(client.remote)) count += 1;
    }

    return count;
  }

  attach(server: Server, path = '/ws'): void {
    const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES, perMessageDeflate: false });
    this.wss = wss;

    server.on('upgrade', (request: IncomingMessage, socket, head) => {
      let pathname = '/';

      try {
        pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
      } catch {
        socket.destroy();

        return;
      }

      if (pathname !== path) {
        socket.destroy();

        return;
      }

      // A browser always announces the page that opened the socket. An origin
      // that does not name a host this server answers on is a cross-site
      // websocket hijack -- or a DNS-rebound page, which would otherwise be
      // greeted as admin the moment it reached the loopback interface. The
      // HTTP layer applies the same rule to every /api method; non-browser
      // clients (scripts, tests) send no Origin at all and keep working.
      if (crossSiteUpgrade(request, this.options.network, this.options.publicAccess.origin)) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();

        return;
      }

      if (this.clients.size >= MAX_CLIENTS) {
        socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
        socket.destroy();

        return;
      }

      // One device can hold every slot with idle sockets: a single hello keeps
      // a connection alive for good (the protocol auto-pongs), so the global
      // cap alone does not bound one misbehaving client. Per-IP instead, with
      // the host PC exempt -- loopback tooling and tests open sockets freely.
      const remote = normaliseRemoteAddress(request.socket.remoteAddress ?? '');

      if (!isLoopback(remote) && this.countRemote(remote) >= MAX_CLIENTS_PER_IP) {
        socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
        socket.destroy();

        return;
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        this.onConnection(ws, request);
      });
    });

    wss.on('close', () => this.stopTimers());
    this.startTimers();
  }

  private startTimers(): void {
    this.stopTimers();
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients.values()) {
        if (!client.alive) {
          client.socket.terminate();
          continue;
        }

        client.alive = false;

        try {
          client.socket.ping();
        } catch {
          client.socket.terminate();
        }
      }
    }, HEARTBEAT_MS);
    this.timerAnchorTimer = setInterval(() => this.broadcastTimerAnchors(), TIMER_ANCHOR_MS);
    this.networkTimer = setInterval(() => this.checkNetwork(), NETWORK_POLL_MS);

    for (const timer of [this.heartbeatTimer, this.timerAnchorTimer, this.networkTimer]) {
      if (timer) timer.unref();
    }
  }

  private stopTimers(): void {
    for (const timer of [this.heartbeatTimer, this.timerAnchorTimer, this.networkTimer]) {
      if (timer) clearInterval(timer);
    }

    this.heartbeatTimer = null;
    this.timerAnchorTimer = null;
    this.networkTimer = null;
  }

  /* ---------------------------------------------------------------- */
  /* Connection lifecycle                                             */
  /* ---------------------------------------------------------------- */

  private onConnection(ws: WebSocket, request: IncomingMessage): void {
    const id = `c${this.nextId++}`;
    const remote = request.socket.remoteAddress ?? null;
    // cloudflared reaches us from loopback, so the socket cannot decide who the
    // user is. A connection announcing the configured public origin is public
    // and starts as a spectator even though its TCP peer is this machine.
    const publicRequest = isPublicRequest(request.headers, this.options.publicAccess.origin);

    // Host control is a LAN-only privilege: a request arriving through the
    // public tunnel stays read-only even though the tunnel process itself
    // connects from loopback.
    const scope: SessionScope = scopeForDevice(this.options.access, {
      remote,
      publicRequest,
    });

    const session: ClientSession = {
      id,
      socket: ws,
      scope,
      actor: scope.label,
      topic: 'display',
      label: null,
      alive: true,
      connectedAt: Date.now(),
      greetingSent: false,
      helloDeadline: null,
      tokens: RATE_CAPACITY,
      lastRefill: Date.now(),
      seen: new Map(),
      seenOrder: [],
      remote: normaliseRemoteAddress(remote),
      publicRequest,
      pendingRequestId: null,
    };

    this.clients.set(id, session);

    session.helloDeadline = setTimeout(() => {
      if (!session.greetingSent) ws.close(4400, 'hello timeout');
    }, HELLO_TIMEOUT_MS);

    session.helloDeadline.unref();

    ws.on('pong', () => {
      session.alive = true;
    });
    ws.on('message', (data) => {
      session.alive = true;
      // `onMessage` is async and not serialised per socket, so a rejection here
      // would otherwise become an unhandled rejection and the client would sit
      // there until its own timeout expired. Always answer with an ack.
      void this.onMessage(session, String(data)).catch((error) => {
        const requestId = session.pendingRequestId;
        session.pendingRequestId = null;
        this.options.log?.(
          `client ${session.id} message failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        this.send(session, {
          t: 'ack',
          requestId: requestId ?? '',
          ok: false,
          code: 'INTERNAL',
          error: 'The server could not complete that action.',
        });
      });
    });
    ws.on('close', () => this.dropClient(session));
    ws.on('error', () => this.dropClient(session));

    // The session is only greeted once its own hello arrives: the hello may
    // carry a token or a read-only hint that changes the scope, and a client
    // must never be told it is the host and then downgraded a moment later.
  }

  private dropClient(session: ClientSession): void {
    if (session.helloDeadline) clearTimeout(session.helloDeadline);
    this.clients.delete(session.id);
    const release = session.scope.role === 'operator' ? session.scope.fieldId : null;

    if (release) {
      const current = this.options.store.state.fields[release];

      if (current && current.controlledBy === session.actor) {
        try {
          // The field has to be looked up again inside the operation: `apply`
          // hands the engine a draft, so an object captured from the live state
          // would be edited in place and then thrown away.
          this.options.store.apply(
            (state, _c, m) => {
              const field = state.fields[release];

              if (!field || field.controlledBy !== session.actor) return;
              field.controlledBy = null;
              field.controlledSince = null;
              m.fields.add(release);
              m.events.push({
                type: 'FIELD_RELEASED',
                message: `${field.name} control released (${session.actor} disconnected).`,
                fieldId: release,
              });
            },
            this.options.store.createContext('system', 'admin', null),
          );
        } catch {
          /* best effort */
        }
      }
    }

    this.options.log?.(`client ${session.id} disconnected (${this.clients.size} left)`);
  }

  private greet(session: ClientSession): void {
    if (session.greetingSent) return;
    session.greetingSent = true;

    if (session.helloDeadline) {
      clearTimeout(session.helloDeadline);
      session.helloDeadline = null;
    }

    this.send(session, {
      t: 'hello',
      protocol: PROTOCOL_VERSION,
      serverTime: Date.now(),
      role: session.scope.role,
      tokenScope: session.scope.fieldId,
    });
    this.sendState(session);

    // An operator link takes ownership of its field so the host can see who is
    // driving each board, and so a second phone cannot silently take over.
    if (session.scope.role === 'operator' && session.scope.fieldId) {
      const fieldId = session.scope.fieldId;
      // `hello` already downgraded any scope naming a field this tournament
      // does not have, so the lookup cannot miss here -- but it costs one guard
      // to keep the claim path total rather than trusting that invariant from
      // another method.
      const field = this.options.store.state.fields[fieldId];

      if (!field) {
        /* `hello` downgrades this case; nothing left to claim. */
      } else if (field.controlledBy && field.controlledBy !== session.actor) {
        this.send(session, {
          t: 'notify',
          level: 'warn',
          message: `${field.name} is currently controlled by ${field.controlledBy}. Ask the host to release it.`,
        });
      } else {
        try {
          this.options.store.apply(
            (s, c, m) => claimField(s, fieldId, false, c, m),
            this.options.store.createContext(session.actor, 'operator', fieldId),
          );
        } catch {
          /* claim conflicts are reported through the notify above */
        }
      }
    }
  }

  private send(session: ClientSession, message: ServerMessage): void {
    if (session.socket.readyState !== WebSocket.OPEN) return;

    // A client whose TCP window has stalled answers pings at the OS level, so
    // the heartbeat reaper never sees it die -- but its send buffer keeps
    // growing. 1 MB of small deltas is already far past what a phone drains
    // in seconds: past that the socket is wedged for good, so it is dropped
    // and the client's own reconnect + resync does the repair.
    if (session.socket.bufferedAmount > MAX_BUFFERED_BYTES) {
      session.socket.terminate();

      return;
    }

    try {
      session.socket.send(JSON.stringify(message));
      this.messages += 1;
    } catch {
      session.socket.terminate();
    }
  }

  private sendState(session: ClientSession): void {
    this.send(session, {
      t: 'state',
      state: this.options.publicState(session.scope),
    });
  }

  /* ---------------------------------------------------------------- */
  /* Incoming messages                                                */
  /* ---------------------------------------------------------------- */

  private async onMessage(session: ClientSession, raw: string): Promise<void> {
    const parsed = parseClientMessage(raw, MAX_MESSAGE_BYTES);

    if (!parsed.ok) {
      // The validator drops everything it could not fully accept, so the id is
      // recovered from the raw frame. Without it a client whose frame was
      // slightly malformed would wait out its own timeout instead of being told
      // what was wrong.
      const requestId = requestIdOf(raw);
      this.send(session, { t: 'notify', level: 'error', message: parsed.error });

      if (requestId) {
        this.send(session, { t: 'ack', requestId, ok: false, code: 'BAD_REQUEST', error: parsed.error });
      }

      return;
    }

    const message = parsed.value;

    if (message.t === 'hello') {
      if (message.token) {
        const scope = this.options.access.resolveToken(message.token);

        if (scope) {
          session.scope = scope;
        } else {
          this.send(session, {
            t: 'notify',
            level: 'warn',
            code: 'TOKEN_INVALID',
            message: 'That access link is not valid any more. Continue as a read-only spectator.',
          });
          session.scope = this.options.access.spectator();
        }
      }

      // PUBLIC_HOST_ACCESS=false also covers live commands. A valid admin token
      // through the public origin stays read-only; field operators keep their
      // scope, so scoring from a remote tablet still works.
      if (
        session.publicRequest &&
        session.scope.role === 'admin' &&
        !this.options.publicAccess.hostAccessAllowed
      ) {
        this.send(session, {
          t: 'notify',
          level: 'warn',
          code: 'FORBIDDEN',
          message: 'The host interface is not available through the public URL.',
        });
        session.scope = this.options.access.spectator();
      }

      // A control link is a bearer secret, so the optional PIN is a genuine
      // second factor: without it the session is downgraded before it can ever
      // issue a command, and the client is told why. Attempts are throttled per
      // remote address with an escalating lockout, so the four-digit space
      // cannot simply be walked through on the venue WLAN.
      if (session.scope.role === 'operator' && this.options.access.requiresPin()) {
        const lockMs = this.pinLockedFor(session.remote);

        if (lockMs > 0) {
          this.send(session, {
            t: 'notify',
            level: 'error',
            code: 'PIN_LOCKED',
            message: `Too many wrong PIN attempts. This device is locked out for ${Math.ceil(lockMs / 1000)} more seconds.`,
          });
          session.scope = this.options.access.spectator();
        } else if (!message.pin || !this.options.access.checkPin(message.pin)) {
          if (message.pin) {
            const remaining = this.recordPinFailure(session.remote);
            this.options.log?.(
              `wrong operator PIN from ${session.remote} (${remaining} attempt${remaining === 1 ? '' : 's'} before lockout)`,
            );
          }

          this.send(session, {
            t: 'notify',
            level: 'warn',
            code: 'PIN_REQUIRED',
            message: message.pin
              ? 'That PIN is not correct. This control link stays read-only.'
              : 'This control link needs the operator PIN before it can score.',
          });
          session.scope = this.options.access.spectator();
        } else {
          this.clearPinFailures(session.remote);
        }
      }

      // A token can outlive the field it names. `access.json` deliberately lives
      // outside tournament data, and its per-field tokens are never pruned, so a
      // printed `/field/5#t=…` QR code from an eight-field event keeps resolving
      // after the host runs a two-field one -- restoring an older backup does the
      // same. The scope has to be settled here, before `greet` sends the state,
      // or the client is told it is an operator and only downgraded afterwards.
      if (session.scope.role === 'operator' && session.scope.fieldId) {
        if (!this.options.store.state.fields[session.scope.fieldId]) {
          this.send(session, {
            t: 'notify',
            level: 'warn',
            code: 'TOKEN_INVALID',
            message:
              'That control link is for a playing field this tournament does not have. Continue as a read-only spectator.',
          });
          session.scope = this.options.access.spectator();
        }
      }

      // Downgrade only: a display can declare itself read-only, nothing can
      // declare itself admin.
      if (message.readOnly && session.scope.role !== 'spectator') {
        session.scope = this.options.access.spectator();
      }

      session.actor = actorLabel(session.scope, message.clientLabel ?? null);
      session.topic =
        message.topic ?? (session.scope.role === 'operator' ? `field:${session.scope.fieldId}` : 'display');
      session.label = message.clientLabel ?? null;
      this.greet(session);

      return;
    }

    if (message.t === 'ping') {
      this.send(session, { t: 'pong', serverTime: Date.now() });

      return;
    }

    if (message.t === 'resync') {
      this.sendState(session);

      if (message.requestId) {
        this.send(session, { t: 'ack', requestId: message.requestId, ok: true });
      }

      return;
    }

    if (message.t === 'cmd') {
      if (!session.greetingSent) {
        this.send(session, {
          t: 'ack',
          requestId: message.requestId,
          ok: false,
          code: 'BAD_REQUEST',
          error: 'Session not ready yet, retry in a moment.',
        });

        return;
      }

      // The de-duplication lookup comes first: a retried `requestId` is a
      // double tap on a slow phone, and it must get its cached answer without
      // also being charged a rate token -- a burst of score taps on a flaky
      // connection would otherwise push the retry over the limit.
      const cached = session.seen.get(message.requestId);

      if (cached) {
        const ack: AckMessage = { t: 'ack', requestId: message.requestId, ok: cached.ok };

        if (cached.error) ack.error = cached.error;

        if (cached.code) ack.code = cached.code;
        this.send(session, ack);

        return;
      }

      if (!this.consumeToken(session)) {
        this.send(session, {
          t: 'ack',
          requestId: message.requestId,
          ok: false,
          code: 'TOO_MANY_REQUESTS',
          error: 'Too many actions in a row. Slow down for a second.',
        });

        return;
      }

      // Only armed for the dispatch itself, so the failure handler above always has
      // the id of the command that was genuinely in flight.
      session.pendingRequestId = message.requestId;
      let outcome: DispatchOutcome;

      try {
        outcome = await dispatchCommand(
          this.options.deps,
          { scope: session.scope, actor: session.actor },
          message.action,
          message.payload,
        );
      } finally {
        session.pendingRequestId = null;
      }

      this.remember(session, message.requestId, outcome);
      const ack: AckMessage = { t: 'ack', requestId: message.requestId, ok: outcome.ok };

      if (outcome.error) ack.error = outcome.error;

      if (outcome.code) ack.code = outcome.code;

      if (outcome.detail) ack.detail = outcome.detail;
      this.send(session, ack);

      if (outcome.ok && outcome.message) {
        this.send(session, { t: 'notify', level: 'info', message: outcome.message });
      }
    }
  }

  private consumeToken(session: ClientSession): boolean {
    const now = Date.now();
    const elapsed = (now - session.lastRefill) / 1000;
    session.lastRefill = now;
    session.tokens = Math.min(RATE_CAPACITY, session.tokens + elapsed * RATE_REFILL_PER_SEC);

    if (session.tokens < 1) return false;
    session.tokens -= 1;

    return true;
  }

  /** How long `remote` is still locked out, in milliseconds (0 when free). */
  private pinLockedFor(remote: string): number {
    const entry = this.pinFailures.get(remote);

    if (!entry) return 0;

    if (entry.lockedUntil <= Date.now()) return 0;

    return entry.lockedUntil - Date.now();
  }

  /** Count one wrong PIN and return the attempts left before lockout. */
  private recordPinFailure(remote: string): number {
    this.prunePinFailures();
    const entry = this.pinFailures.get(remote) ?? { failures: 0, lockedUntil: 0, lockouts: 0 };
    entry.failures += 1;

    if (entry.failures >= PIN_MAX_FAILURES) {
      // Back off exponentially per lockout, so repeated guessing gets slower.
      // `lockouts` is what makes the exponent move: `failures` is reset below,
      // so deriving the exponent from it would always yield the first step and
      // a flat 30 s no matter how often the lockout repeated.
      entry.lockouts += 1;
      entry.lockedUntil = Date.now() + pinLockoutMs(entry.lockouts);
      entry.failures = 0;
    }

    this.pinFailures.set(remote, entry);

    return Math.max(0, PIN_MAX_FAILURES - entry.failures);
  }

  private clearPinFailures(remote: string): void {
    this.pinFailures.delete(remote);
  }

  /** Drop entries whose lockout has expired, then bound the table's size. */
  private prunePinFailures(): void {
    const now = Date.now();

    for (const [remote, entry] of this.pinFailures) {
      if (entry.lockedUntil <= now && entry.failures === 0) this.pinFailures.delete(remote);
    }

    while (this.pinFailures.size > PIN_TRACKED_CLIENTS) {
      const oldest = this.pinFailures.keys().next();

      if (oldest.done) break;
      this.pinFailures.delete(oldest.value);
    }
  }

  private remember(session: ClientSession, requestId: string, outcome: DispatchOutcome): void {
    session.seen.set(requestId, outcome);
    session.seenOrder.push(requestId);

    while (session.seenOrder.length > DEDUPE_WINDOW) {
      const oldest = session.seenOrder.shift();

      if (oldest) session.seen.delete(oldest);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Broadcasts                                                       */
  /* ---------------------------------------------------------------- */

  broadcastDelta(delta: Delta, mut: Mutation): void {
    if (this.clients.size === 0) return;
    const payload = JSON.stringify({ t: 'delta', delta } satisfies ServerMessage);

    let notify: string | null = null;

    if (mut.notify) {
      const frame: NotifyMessage = { t: 'notify', level: mut.notify.level, message: mut.notify.message };

      if (mut.notify.text) frame.text = mut.notify.text;
      notify = JSON.stringify(frame);
    }

    for (const client of this.clients.values()) {
      if (!client.greetingSent) continue;

      if (client.socket.readyState !== WebSocket.OPEN) continue;

      try {
        client.socket.send(payload);
        this.messages += 1;

        if (notify && client.scope.role !== 'spectator') {
          client.socket.send(notify);
          this.messages += 1;
        }
      } catch {
        client.socket.terminate();
      }
    }
  }

  /**
   * A toast to the host, for conditions that live outside the mutation path --
   * a persistence failure has no delta to carry a notify, and the only person
   * who can act on it is the one at the host PC.
   */
  broadcastNotify(level: 'info' | 'warn' | 'error', message: string): void {
    if (this.clients.size === 0) return;
    const payload = JSON.stringify({ t: 'notify', level, message } satisfies ServerMessage);

    for (const client of this.clients.values()) {
      if (!client.greetingSent || client.scope.role !== 'admin') continue;

      if (client.socket.readyState !== WebSocket.OPEN) continue;

      try {
        client.socket.send(payload);
        this.messages += 1;
      } catch {
        client.socket.terminate();
      }
    }
  }

  private broadcastTimerAnchors(): void {
    if (this.clients.size === 0) return;
    const store = this.options.store;
    const running = Object.values(store.state.matches).filter((match) => match.timer.running);

    if (running.length === 0) return;
    const serverTime = Date.now();

    for (const match of running) {
      const payload = JSON.stringify({
        t: 'timer',
        matchId: match.id,
        timer: match.timer,
        serverTime,
      } satisfies ServerMessage);

      for (const client of this.clients.values()) {
        if (!client.greetingSent || client.socket.readyState !== WebSocket.OPEN) continue;

        try {
          client.socket.send(payload);
        } catch {
          client.socket.terminate();
        }
      }
    }
  }

  private checkNetwork(): void {
    const network = this.options.network();
    const key = `${network.primaryIp}|${network.status}|${network.port}`;

    if (key === this.lastNetworkKey) return;
    const first = this.lastNetworkKey === '';
    this.lastNetworkKey = key;

    if (first) return;
    this.options.log?.(`network change detected: ${network.url ?? 'no LAN address'} (${network.status})`);
    const delta: Delta = { seq: this.options.store.state.seq, updatedAt: Date.now(), network };
    const payload = JSON.stringify({ t: 'delta', delta } satisfies ServerMessage);

    for (const client of this.clients.values()) {
      if (!client.greetingSent || client.socket.readyState !== WebSocket.OPEN) continue;

      try {
        client.socket.send(payload);
      } catch {
        client.socket.terminate();
      }
    }
  }

  invalidateOperatorSessions(): void {
    for (const client of this.clients.values()) {
      if (client.scope.role !== 'operator') continue;
      this.send(client, {
        t: 'notify',
        level: 'warn',
        code: 'TOKEN_INVALID',
        message: 'This tournament was replaced. Reconnect with the new field QR code to control the next event.',
      });

      try {
        client.socket.close(4401, 'tournament replaced');
      } catch {
        client.socket.terminate();
      }
    }
  }

  /** Force every connected client to reload its full state. */
  forceResync(): void {
    for (const client of this.clients.values()) {
      if (client.greetingSent) this.sendState(client);
    }
  }

  clientStats(): ClientStats {
    const byTopic: Record<string, number> = {};

    for (const client of this.clients.values()) {
      byTopic[client.topic] = (byTopic[client.topic] ?? 0) + 1;
    }

    return { total: this.clients.size, byTopic };
  }

  get messageCount(): number {
    return this.messages;
  }

  /**
   * Close every client socket and wait (briefly) for the `close` events to run.
   *
   * A socket's close handler releases its field through `store.apply`, which
   * persists -- so shutdown must let those handlers run *before* the caller
   * flushes and closes the storage adapter, or the last field releases land in
   * a closed database. The per-socket cap keeps a wedged client from delaying
   * shutdown by more than a fraction of a second.
   */
  async shutdown(): Promise<void> {
    this.stopTimers();
    const closing: Promise<void>[] = [];

    for (const client of this.clients.values()) {
      closing.push(
        new Promise<void>((resolve) => {
          const cap = setTimeout(resolve, 250);

          cap.unref();
          client.socket.once('close', () => {
            clearTimeout(cap);
            resolve();
          });

          try {
            client.socket.close(1001, 'server shutting down');
          } catch {
            clearTimeout(cap);
            resolve();
          }
        }),
      );
    }

    this.clients.clear();
    this.pinFailures.clear();
    this.wss?.close();
    await Promise.all(closing);
  }
}

/**
 * The WebSocket half of the cross-site defence. A browser cannot open a socket
 * without an `Origin` header naming the page that asked, so an origin that
 * names a host this server does not answer for is refused before a session
 * exists. Requests without an Origin are not from a browser (scripts, tests)
 * and are allowed through, exactly like the HTTP routes.
 *
 * With a public origin configured, the exact `https://<public-host>` origin is
 * accepted alongside the local ones. Cloudflare terminates TLS and upgrades the
 * socket over the tunnel, so the browser speaks WSS while this server still
 * sees a plain HTTP upgrade on its local port.
 */
function crossSiteUpgrade(
  request: IncomingMessage,
  network: () => NetworkInfo,
  publicOrigin: PublicOrigin | null,
): boolean {
  const origin = headerValue(request.headers.origin) ?? '';
  const hostHeader = headerValue(request.headers.host) ?? '';

  if (hostHeader === '') return true;

  if (publicOrigin) {
    if (isPublicHostHeader(hostHeader, publicOrigin)) {
      // The public hostname paired with its exact https origin is the only
      // combination accepted here. No Origin means a script, which will still
      // be treated as a spectator by `isPublicRequest` below.
      return origin !== '' && origin !== publicOrigin.origin;
    }

    // An https public origin claiming a local Host is an inconsistent pair.
    if (origin === publicOrigin.origin) return true;
  }

  if (origin === '') return false;

  const info = network();
  let url: URL;

  try {
    url = new URL(origin);
  } catch {
    return true;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;
  // An absent port in an Origin means the scheme's default, which is not us
  // unless the server really is listening there.
  const originPort = url.port === '' ? (url.protocol === 'https:' ? 443 : 80) : Number(url.port);

  if (originPort !== info.port) return true;

  return !allowedHostsFor(info).has(url.hostname.toLowerCase());
}

/** Best-effort recovery of the request id from a frame that failed validation. */
function requestIdOf(raw: string): string | null {
  try {
    const parsed: JsonValue = JSON.parse(raw);

    if (!isRecord(parsed)) return null;
    const id = parsed.requestId;

    return isString(id) && id.length > 0 && id.length <= 64 ? id : null;
  } catch {
    return null;
  }
}
