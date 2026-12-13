import { env } from 'cloudflare:workers';
import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import worker from '../src/index';
import { scoreEvent, snapshot, TEST_TOKEN } from './fixtures';

const testEnv = { ...env, INGEST_TOKEN: TEST_TOKEN } as Env;
let sequence = 0;

function syncId(): string {
  sequence += 1;
  return `websocket-${sequence}`;
}

async function call(request: Request): Promise<Response> {
  const ctx = createExecutionContext();
  const response = await worker.fetch(request as Parameters<typeof worker.fetch>[0], testEnv, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}

function ingest(body: unknown): Request {
  return new Request('http://example.test/api/ingest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TEST_TOKEN}` },
    body: JSON.stringify(body),
  });
}

function nextMessage(ws: WebSocket, timeoutMs = 3000): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no message received')), timeoutMs);
    const handler = (event: MessageEvent): void => {
      clearTimeout(timer);
      ws.removeEventListener('message', handler);
      resolve(String(event.data));
    };
    ws.addEventListener('message', handler);
  });
}

describe('public WebSocket (hibernation API)', () => {
  it('accepts an upgrade and broadcasts read-only deltas', async () => {
    const id = syncId();
    expect((await call(ingest(snapshot(id, 20)))).status).toBe(200);

    const response = await call(
      new Request(`http://example.test/ws?syncId=${id}`, { headers: { Upgrade: 'websocket' } }),
    );
    expect(response.status).toBe(101);
    const ws = (response as Response & { webSocket?: WebSocket }).webSocket;
    expect(ws).toBeDefined();
    if (!ws) throw new Error('missing client WebSocket');
    // A Response returned by a direct worker.fetch() call has not gone through
    // the runtime handshake, so the client end must be accepted explicitly.
    ws.accept();
    if (ws.readyState !== 1) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('WebSocket did not open')), 2000);
        ws.addEventListener('open', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }

    // The socket opens with the mirror's current sequence, so a page that has
    // just read the snapshot can skip its catch-up call.
    const greeting = JSON.parse(await nextMessage(ws)) as { type: string; seq: number };
    expect(greeting.type).toBe('hello');
    expect(greeting.seq).toBe(20);

    const delivered = nextMessage(ws);
    expect((await call(ingest(scoreEvent(id, 21, 4)))).status).toBe(200);
    const frame = JSON.parse(await delivered) as { type: string; seq: number };
    expect(frame.type).toBe('event');
    expect(frame.seq).toBe(21);

    const pong = nextMessage(ws);
    ws.send('ping');
    expect(JSON.parse(await pong) as { type: string }).toMatchObject({ type: 'pong' });

    // Any other inbound frame is ignored: a public socket has no write path.
    ws.send(JSON.stringify({ type: 'cmd', action: 'match.score', payload: { delta: 99 } }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    const state = (await (await call(new Request(`http://example.test/api/state?syncId=${id}`))).json()) as {
      seq: number;
    };
    expect(state.seq).toBe(21);

    ws.close();
  });
});
