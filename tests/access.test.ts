/**
 * Access control over HTTP and WebSocket.
 *
 * These are the tests that matter for a device on the venue Wi-Fi: a spectator
 * or operator token must never be handed a control link, a control link with a
 * PIN must not be able to score before the PIN is supplied, and rotating a
 * token must take the old one out of service immediately.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import {
  PROTOCOL_VERSION,
  type ClientHelloMessage,
  type JoinLink,
  type PublicState,
  type ServerMessage,
} from '../src/shared/types';
import type { CommandPayload } from '../src/shared/commands';
import { AccessControl, scopeForDevice } from '../src/backend/auth/access';
import { startServer, type RunningServer } from '../src/backend/index';
import { buildDemoTournament } from '../src/backend/tournament/demo';
import { readFrame, readJson } from './helpers';

let server: RunningServer;

let dataDir: string;

let clientDir: string;

let baseUrl: string;

let wsUrl: string;

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'tsb-access-'));
  clientDir = mkdtempSync(join(tmpdir(), 'tsb-access-client-'));
  writeFileSync(join(clientDir, 'index.html'), '<!doctype html><title>Tournament Scoreboard</title>');
  server = await startServer({
    port: 0,
    dataDir,
    clientDir,
    quiet: true,
    autoPort: true,
    mdnsName: 'tournament-scoreboard-access-test',
  });
  baseUrl = `http://127.0.0.1:${server.port}`;
  wsUrl = `ws://127.0.0.1:${server.port}/ws`;
  // A tournament with two matches on the fields, so scoring has a target.
  server.store.apply(
    (state, ctx, mut) => buildDemoTournament(state, ctx, mut),
    server.store.createContext('Test host', 'admin', null),
  );
});

afterAll(async () => {
  await server?.close();

  for (const dir of [dataDir, clientDir]) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

type AckResult = { ok: boolean; code?: string; error?: string };

interface Session {
  socket: WebSocket;
  messages: ServerMessage[];
  role: () => string;
  notices: () => string[];
  command: (action: string, payload?: CommandPayload) => Promise<AckResult>;
  close: () => Promise<void>;
}

function open(token: string | null, pin?: string, readOnly?: boolean): Promise<Session> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl);
    const messages: ServerMessage[] = [];
    let role = 'unknown';

    socket.on('message', (raw) => {
      const message = readFrame(raw);
      messages.push(message);

      if (message.t === 'hello') role = message.role;
    });
    socket.on('error', reject);
    socket.once('open', () => {
      const hello: ClientHelloMessage = { t: 'hello', protocol: PROTOCOL_VERSION, token };

      if (pin) hello.pin = pin;

      if (readOnly) hello.readOnly = true;
      socket.send(JSON.stringify(hello));
      // Wait until the greeting landed so the scope is final.
      const started = Date.now();

      const poll = () => {
        const greeted = messages.some((message) => message.t === 'state');

        if (greeted || Date.now() - started > 3000) {
          resolve({
            socket,
            messages,
            role: () => role,
            notices: () =>
              messages.flatMap((message) =>
                message.t === 'notify' ? [message.code ?? message.level] : [],
              ),
            command: (action, payload) =>
              new Promise<AckResult>((done) => {
                const requestId = `r${Math.random().toString(36).slice(2)}`;

                const onMessage = (raw: WebSocket.RawData) => {
                  const message = readFrame(raw);

                  if (message.t === 'ack' && message.requestId === requestId) {
                    socket.off('message', onMessage);

                    const ack: AckResult = { ok: message.ok };

                    if (message.code) ack.code = message.code;

                    if (message.error) ack.error = message.error;
                    done(ack);
                  }
                };

                socket.on('message', onMessage);
                socket.send(JSON.stringify({ t: 'cmd', requestId, action, payload }));
                setTimeout(
                  () => done({ ok: false, code: 'TIMEOUT', error: 'no ack' }),
                  3000,
                );
              }),
            close: () =>
              new Promise((done) => {
                socket.once('close', () => done());
                socket.close();
              }),
          });

          return;
        }

        setTimeout(poll, 25);
      };

      poll();
    });
  });
}

async function hostToken(): Promise<string> {
  const response = await fetch(`${baseUrl}/api/links`);
  const body = await readJson<{ links: JoinLink[] }>(response);
  const token = body.links.find((link) => link.purpose === 'host')?.token;

  if (!token) throw new Error('the host token is missing');

  return token;
}

async function operatorToken(field: 'field-1' | 'field-2'): Promise<string> {
  const response = await fetch(`${baseUrl}/api/links`);
  const body = await readJson<{ links: JoinLink[] }>(response);
  const token = body.links.find((link) => link.purpose === field)?.token;

  if (!token) throw new Error(`${field} token is missing`);

  return token;
}

describe('link exposure', () => {
  it('gives the host every link including the control tokens', async () => {
    const token = await hostToken();
    const session = await open(token);
    const state = session.messages.find((message) => message.t === 'state');

    if (state?.t !== 'state') throw new Error('no state');
    const purposes = state.state.links.map((link) => link.purpose);
    expect(purposes).toContain('general');
    expect(purposes).toContain('field-1');
    expect(purposes).toContain('host');
    expect(state.state.links.some((link) => link.purpose === 'general' && !link.token)).toBe(true);
    await session.close();
  });

  it('never sends a control token to an operator or a spectator', async () => {
    const operator = await operatorToken('field-1');
    const stateResponse = await fetch(`${baseUrl}/api/state?token=${operator}`);
    const asOperator = await readJson<PublicState>(stateResponse);
    const purposes = asOperator.links;
    expect(purposes.every((link) => !link.token)).toBe(true);
    expect(purposes.every((link) => !link.adminOnly)).toBe(true);
    expect(purposes.map((link) => link.purpose)).not.toContain('host');
    // The public links a spectator is allowed to see are still there.
    expect(purposes.map((link) => link.purpose)).toContain('general');
    expect(purposes.map((link) => link.purpose)).toContain('display');
  });
});

describe('operator pin', () => {
  it('keeps a control link read-only until the correct PIN is supplied', async () => {
    const token = await operatorToken('field-2');
    const pinSession = await open(await hostToken());
    const set = await pinSession.command('settings.update', { patch: { operatorPin: '7314' } });
    expect(set.ok).toBe(true);

    const withoutPin = await open(token);
    expect(withoutPin.role()).toBe('spectator');
    expect(withoutPin.notices()).toContain('PIN_REQUIRED');

    const wrongPin = await open(token, '0000');
    expect(wrongPin.role()).toBe('spectator');
    expect(wrongPin.notices()).toContain('PIN_REQUIRED');

    const rightPin = await open(token, '7314');
    expect(rightPin.role()).toBe('operator');

    // A spectator downgrade really does refuse a score command.
    const refused = await withoutPin.command('match.score', { side: 'A', delta: 1, fieldId: '2' });
    expect(refused.ok).toBe(false);
    expect(refused.code).toBe('FORBIDDEN');

    const removed = await pinSession.command('settings.update', { patch: { operatorPin: null } });
    expect(removed.ok).toBe(true);

    await Promise.all([withoutPin.close(), wrongPin.close(), rightPin.close(), pinSession.close()]);
  }, 20000);

  it('keeps the old PIN when the save that carried a new one is refused', async () => {
    const token = await operatorToken('field-2');
    const host = await open(await hostToken());
    const set = await host.command('settings.update', { patch: { operatorPin: '2468' } });
    expect(set.ok).toBe(true);

    // Both changes travel in one patch and the patch is refused: field 2
    // still has a match on it, so shrinking to one field is refused. The PIN
    // is one half of the same save to the operator -- it must not change
    // because the other half failed.
    const refused = await host.command('settings.update', {
      patch: { operatorPin: '9999', fieldNames: ['Only'] },
    });

    expect(refused.ok).toBe(false);

    const oldPin = await open(token, '2468');
    expect(oldPin.role()).toBe('operator');
    const newPin = await open(token, '9999');
    expect(newPin.role()).toBe('spectator');

    const removed = await host.command('settings.update', { patch: { operatorPin: null } });
    expect(removed.ok).toBe(true);
    await Promise.all([host.close(), oldPin.close(), newPin.close()]);
  }, 20000);

  /**
   * The lockout is only a defence if repeating it gets slower. An earlier
   * version derived the backoff exponent from the attempt counter it had just
   * reset, so every lockout lasted the same 30 s and the four-digit space could
   * simply be walked through one lockout at a time. The curve is a pure
   * function for exactly that reason: asserting on it needs no live socket and
   * no real waiting.
   */
  it('backs the lockout off exponentially per completed lockout', async () => {
    const { PIN_LOCK_BASE_MS, PIN_LOCK_MAX_MS, pinLockoutMs } = await import('../src/backend/network/hub');
    expect(pinLockoutMs(0)).toBe(PIN_LOCK_BASE_MS);
    expect(pinLockoutMs(1)).toBe(PIN_LOCK_BASE_MS);
    expect(pinLockoutMs(2)).toBe(PIN_LOCK_BASE_MS * 2);
    expect(pinLockoutMs(3)).toBe(PIN_LOCK_BASE_MS * 4);
    // Capped, so a determined attacker cannot grow it without bound either.
    expect(pinLockoutMs(100)).toBe(PIN_LOCK_MAX_MS);
  });
});

describe('token rotation', () => {
  it('invalidates the old operator token and issues a working replacement', async () => {
    const before = await operatorToken('field-1');

    const response = await fetch(`${baseUrl}/api/access/rotate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'field-1' }),
    });

    const body = await readJson<{ ok: boolean; token?: string }>(response);
    expect(body.ok).toBe(true);
    expect(body.token).toBeTruthy();
    expect(body.token).not.toBe(before);

    const stale = await open(before);
    expect(stale.role()).toBe('spectator');

    const fresh = await open(body.token ?? null);
    expect(fresh.role()).toBe('operator');

    await Promise.all([stale.close(), fresh.close()]);
  }, 20000);
});

describe('tournament creation', () => {
  it('issues fresh field QR codes and retires the previous tournament’s codes', async () => {
    const before = await operatorToken('field-1');
    const connectedOperator = await open(before);
    const disconnected = new Promise<void>((resolve) => connectedOperator.socket.once('close', () => resolve()));
    const host = await open(await hostToken());
    const currentId = server.store.state.tournament?.id;
    expect(currentId).toBeTruthy();

    const payload = {
      name: 'Fresh Codes Cup',
      participants: ['Ana', 'Ben', 'Cleo', 'Dara'],
      format: 'single-elimination',
      thirdPlaceMatch: false,
      seeded: true,
      seedValue: 42,
      settings: { defaultMatchDurationSec: 777, scoringIncrements: [1, 3], autoAssignNext: true },
      expectedTournamentId: currentId,
    };

    const staleConfirmation = await host.command('tournament.create', { ...payload, confirmReplace: true, expectedTournamentId: 'stale' });
    expect(staleConfirmation.ok).toBe(false);
    expect(staleConfirmation.code).toBe('CONFLICT');
    const refused = await host.command('tournament.create', payload);
    expect(refused.ok).toBe(false);
    expect(refused.code).toBe('CONFLICT');
    expect(await operatorToken('field-1')).toBe(before);
    const created = await host.command('tournament.create', { ...payload, confirmReplace: true });
    expect(created.ok).toBe(true);
    await disconnected;
    expect(server.store.state.settings.defaultMatchDurationSec).toBe(777);
    expect(server.store.state.settings.scoringIncrements).toEqual([1, 3]);
    expect(server.store.state.settings.autoAssignNext).toBe(true);

    const after = await operatorToken('field-1');
    expect(after).toBeTruthy();
    expect(after).not.toBe(before);

    const stale = await open(before);
    expect(stale.role()).toBe('spectator');

    const fresh = await open(after);
    expect(fresh.role()).toBe('operator');

    await Promise.all([stale.close(), fresh.close(), host.close()]);
  }, 20000);
});

describe('http surface', () => {
  it('refuses an unknown rotate kind with a readable error', async () => {
    const response = await fetch(`${baseUrl}/api/access/rotate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'everything' }),
    });

    expect(response.status).toBe(400);
    const body = await readJson<{ error: string }>(response);
    expect(body.error).toContain('kind');
  });

  /**
   * Loopback is granted admin without a token so the host PC never types a
   * secret. That makes a page open in a browser on the host PC the interesting
   * attacker, and a plain HTML form is the interesting vector: it needs no
   * preflight, so it would otherwise reach every mutating endpoint.
   */
  it('rejects a cross-site form post to a host-only endpoint', async () => {
    const response = await fetch(`${baseUrl}/api/prune`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: 'https://evil.example',
        'sec-fetch-site': 'cross-site',
      },
      body: 'x=1',
    });

    expect(response.status).toBe(403);
  });

  it('rejects an origin that does not match the host it reached', async () => {
    const response = await fetch(`${baseUrl}/api/prune`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    });

    expect(response.status).toBe(403);
  });

  it('still answers a same-origin post from the host page', async () => {
    const response = await fetch(`${baseUrl}/api/prune`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: baseUrl },
    });

    expect(response.status).toBe(200);
  });

  it('sends the hardening headers the app needs to stay locked down', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    const csp = response.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    // Inline script would defeat the whole policy, so the theme bootstrap has to
    // be a real file.
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
  });

  it('serves exports without leaking stack traces', async () => {
    const results = await fetch(`${baseUrl}/api/export/results.csv`);
    expect(results.status).toBe(200);
    const text = await results.text();
    expect(text).toContain('place,name');
    expect(text).not.toMatch(/at Object\./);
  });

  it('writes and restores a backup document', async () => {
    const backup = await fetch(`${baseUrl}/api/backup`);
    const document = await backup.json();

    // The content type is not decoration: a form post cannot set it without a
    // preflight, which is what keeps this route out of reach of a page on the
    // host PC. The real client always sends it.
    const prune = await fetch(`${baseUrl}/api/prune`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
    });

    expect((await prune.json()).ok).toBe(true);

    const restore = await fetch(`${baseUrl}/api/restore`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(document),
    });

    expect(restore.status).toBe(200);
    expect(server.store.state.tournament).not.toBeNull();

    const broken = await fetch(`${baseUrl}/api/restore`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nope: true }),
    });

    expect(broken.status).toBe(400);
  }, 20000);
});

/**
 * Each field display is switched independently, from a field operator's phone
 * as well as the host's desk, so this is an access-control question and not
 * just a UI one: the operator command must reach the right settings entry, an
 * operator must not flip another field's TV, and a spectator session must not
 * be able to change what any screen shows.
 */
describe('control without a QR code', () => {
  // `dataDir` is created in beforeAll, so this suite needs its own throwaway
  // directory at collection time; the scope helpers never touch the file.
  const access = new AccessControl(mkdtempSync(join(tmpdir(), 'tsb-access-scope-')));
  const lan = '192.168.178.42';

  it('grants a venue-LAN device full control with no token and no QR scan', () => {
    const scope = scopeForDevice(access, { remote: lan, publicRequest: false });

    expect(scope.role).toBe('admin');
    expect(scope.label).toContain('venue LAN');
  });

  it('still grants the host PC admin on loopback', () => {
    const scope = scopeForDevice(access, { remote: '127.0.0.1', publicRequest: false });

    expect(scope.role).toBe('admin');
  });

  it('never grants it through the public origin, even from loopback', () => {
    for (const remote of [lan, '127.0.0.1']) {
      const scope = scopeForDevice(access, { remote, publicRequest: true });

      expect(scope.role, remote).toBe('spectator');
    }
  });
});

describe('display screen switching', () => {
  it('lets a field operator switch the hall display and refuses a spectator', async () => {
    const operator = await open(await operatorToken('field-1'));
    expect(operator.role()).toBe('operator');

    const switched = await operator.command('display.setScreen', { screen: 'pause', message: 'Halbzeit' });
    expect(switched.ok).toBe(true);
    expect(server.store.state.settings.displayScreen).toBe('pause');
    expect(server.store.state.settings.displayMessage).toBe('Halbzeit');

    // Back to the board. A switch that carries no message must not wipe the one
    // the host typed, or clearing the pause text would happen by accident.
    const back = await operator.command('display.setScreen', { screen: 'scores' });
    expect(back.ok).toBe(true);
    expect(server.store.state.settings.displayScreen).toBe('scores');
    expect(server.store.state.settings.displayMessage).toBe('Halbzeit');

    const rejected = await operator.command('display.setScreen', { screen: 'nope' });
    expect(rejected.ok).toBe(false);
    expect(rejected.code).toBe('BAD_REQUEST');

    // A token the server does not know is a spectator; no token at all would be
    // the host PC on loopback, which is granted admin.
    const spectator = await open('not-a-real-token');
    expect(spectator.role()).toBe('spectator');
    const refused = await spectator.command('display.setScreen', { screen: 'standings' });
    expect(refused.ok).toBe(false);
    expect(refused.code).toBe('FORBIDDEN');
    // A refused command changes nothing.
    expect(server.store.state.settings.displayScreen).toBe('scores');

    await Promise.all([operator.close(), spectator.close()]);
  }, 20000);

  it('switches each field display independently', async () => {
    const host = await open(await hostToken());
    const field1 = await open(await operatorToken('field-1'));
    const field2 = await open(await operatorToken('field-2'));
    expect(field1.role()).toBe('operator');
    expect(field2.role()).toBe('operator');

    // Each operator switches their own field's TV between game, clock and
    // standings without touching the other field or the combined display.
    const one = await field1.command('display.setScreen', { screen: 'clock', target: '1' });
    expect(one.ok).toBe(true);
    const two = await field2.command('display.setScreen', { screen: 'standings', target: '2' });
    expect(two.ok).toBe(true);
    expect(server.store.state.settings.displayScreens?.['1']).toBe('clock');
    expect(server.store.state.settings.displayScreens?.['2']).toBe('standings');
    expect(server.store.state.settings.displayScreen).toBe('scores');

    // Per-field messages travel with their own display, and a per-field switch
    // must not disturb the hall-wide one. The global message is set here rather
    // than relied on from an earlier test: these share one server, so an
    // assertion that depended on the previous test's leftovers would pass in a
    // full run and fail under `-t`.
    const hallPause = await host.command('display.setScreen', { screen: 'pause', message: 'Finale' });
    expect(hallPause.ok).toBe(true);
    expect(server.store.state.settings.displayMessage).toBe('Finale');

    const withMessage = await host.command('display.setScreen', {
      screen: 'pause',
      target: '1',
      message: 'Pause auf Feld 1',
    });

    expect(withMessage.ok).toBe(true);
    expect(server.store.state.settings.displayMessages?.['1']).toBe('Pause auf Feld 1');
    expect(server.store.state.settings.displayMessage).toBe('Finale');

    // An operator cannot flip another field's TV.
    const crossing = await field1.command('display.setScreen', { screen: 'scores', target: '2' });
    expect(crossing.ok).toBe(false);
    expect(crossing.code).toBe('FORBIDDEN');
    expect(server.store.state.settings.displayScreens?.['2']).toBe('standings');

    // A spectator cannot switch any display.
    const spectator = await open('not-a-real-token');
    const refused = await spectator.command('display.setScreen', { screen: 'clock', target: '1' });
    expect(refused.ok).toBe(false);
    expect(refused.code).toBe('FORBIDDEN');

    // The host resets both fields back to the game.
    const reset1 = await host.command('display.setScreen', { screen: 'scores', target: '1' });
    const reset2 = await host.command('display.setScreen', { screen: 'scores', target: '2' });
    expect(reset1.ok).toBe(true);
    expect(reset2.ok).toBe(true);
    expect(server.store.state.settings.displayScreens?.['1']).toBe('scores');
    expect(server.store.state.settings.displayScreens?.['2']).toBe('scores');

    await Promise.all([host.close(), field1.close(), field2.close(), spectator.close()]);
  }, 20000);

  it('lets a field operator change the clock style but refuses a spectator', async () => {
    const operator = await open(await operatorToken('field-1'));
    const original = server.store.state.settings.clockStyle ?? 'classic';

    const changed = await operator.command('display.setClockStyle', { style: 'analog' });
    expect(changed.ok).toBe(true);
    expect(server.store.state.settings.clockStyle).toBe('analog');

    const rejected = await operator.command('display.setClockStyle', { style: 'sundial' });
    expect(rejected.ok).toBe(false);
    expect(rejected.code).toBe('BAD_REQUEST');
    expect(server.store.state.settings.clockStyle).toBe('analog');

    const spectator = await open('not-a-real-token');
    const refused = await spectator.command('display.setClockStyle', { style: 'digital' });
    expect(refused.ok).toBe(false);
    expect(refused.code).toBe('FORBIDDEN');
    expect(server.store.state.settings.clockStyle).toBe('analog');

    // Leave the shared server as the other tests found it.
    const host = await open(await hostToken());
    const reset = await host.command('display.setClockStyle', { style: original });
    expect(reset.ok).toBe(true);
    expect(server.store.state.settings.clockStyle).toBe(original);

    await Promise.all([operator.close(), host.close(), spectator.close()]);
  }, 20000);

  it('keeps the public website display separate from the hall displays', async () => {
    const host = await open(await hostToken());
    const operator = await open(await operatorToken('field-1'));
    // These tests share one server; do not assume which screen an earlier test
    // left on the hall. Capture it and assert it never moves.
    const hallBefore = server.store.state.settings.displayScreen;

    // The host publishes the clock to the website without touching the hall.
    const published = await host.command('display.setPublicScreen', { screen: 'clock' });
    expect(published.ok).toBe(true);
    expect(server.store.state.settings.publicDisplayScreen).toBe('clock');
    expect(server.store.state.settings.displayScreen).toBe(hallBefore);

    const hall = await host.command('display.setScreen', { screen: 'standings' });
    expect(hall.ok).toBe(true);
    expect(server.store.state.settings.displayScreen).toBe('standings');
    expect(server.store.state.settings.publicDisplayScreen).toBe('clock');

    // Publishing is a desk decision: a field operator and a spectator are both
    // refused, and a refusal changes nothing.
    const operatorTry = await operator.command('display.setPublicScreen', { screen: 'logo' });
    expect(operatorTry.ok).toBe(false);
    expect(operatorTry.code).toBe('FORBIDDEN');

    const spectator = await open('not-a-real-token');
    const spectatorTry = await spectator.command('display.setPublicScreen', { screen: 'logo' });
    expect(spectatorTry.ok).toBe(false);
    expect(spectatorTry.code).toBe('FORBIDDEN');
    expect(server.store.state.settings.publicDisplayScreen).toBe('clock');

    // Leave the shared server as the other tests found it.
    const reset = await host.command('display.setPublicScreen', { screen: 'scores' });
    const hallReset = await host.command('display.setScreen', { screen: 'scores' });
    expect(reset.ok).toBe(true);
    expect(hallReset.ok).toBe(true);

    await Promise.all([host.close(), operator.close(), spectator.close()]);
  }, 20000);
});
