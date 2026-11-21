/** HTTP helpers shared by the Worker routes. No secrets are ever echoed. */

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

export function jsonResponse(
  body: unknown,
  status = 200,
  options: { publicRead?: boolean; headers?: Record<string, string> } = {},
): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...(options.publicRead ? CORS_HEADERS : {}),
    ...(options.headers ?? {}),
  };
  return new Response(JSON.stringify(body), { status, headers });
}

export function errorResponse(error: unknown, options: { publicRead?: boolean } = {}): Response {
  if (error instanceof HttpError) {
    return jsonResponse(
      { ok: false, code: error.code, error: error.message, ...error.extra },
      error.status,
      options,
    );
  }
  return jsonResponse({ ok: false, code: 'INTERNAL', error: 'The request could not be completed.' }, 500, options);
}

/** Read a JSON body with a hard byte ceiling. */
export async function readJson(request: Request, maxBytes: number): Promise<unknown> {
  const declared = request.headers.get('content-length');
  if (declared !== null && /^[0-9]+$/.test(declared) && Number(declared) > maxBytes) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', `Bodies larger than ${maxBytes} bytes are rejected.`);
  }
  const text = await request.text();
  const bytes = new TextEncoder().encode(text).byteLength;
  if (bytes > maxBytes) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', `Bodies larger than ${maxBytes} bytes are rejected.`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, 'MALFORMED_JSON', 'The body is not valid JSON.');
  }
}

/**
 * Compare a bearer token without early exit. The expected value is read from a
 * Worker secret (or `.dev.vars` locally); a missing value fails closed.
 */
export function authorize(request: Request, expected: string | undefined): void {
  if (!expected) {
    throw new HttpError(503, 'NOT_CONFIGURED', 'Ingestion is not configured on this service.');
  }
  const header = request.headers.get('Authorization') ?? '';
  const match = /^Bearer ([^\s]+)$/.exec(header);
  if (!match || !tokensEqual(match[1] ?? '', expected)) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Invalid ingestion credentials.');
  }
}

function tokensEqual(provided: string, expected: string): boolean {
  const a = new TextEncoder().encode(provided);
  const b = new TextEncoder().encode(expected);
  let diff = a.length === b.length ? 0 : 1;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}
