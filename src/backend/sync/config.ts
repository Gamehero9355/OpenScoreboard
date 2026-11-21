/**
 * Public Sync configuration.
 *
 * Follows the project convention used by `loadPublicAccess`: read once at
 * start-up, validate strictly, fail loudly on a bad value. The whole feature
 * is off by default, so an offline installation makes no network calls and
 * creates no extra files.
 *
 * The Host can now change configuration at runtime. Non-secret settings live in
 * `<dataDir>/public-sync.json`; the credential lives in `access.json` through
 * `AccessControl`, next to the other install secrets. Neither is part of a
 * tournament backup or a committed file.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { JsonValue } from '../../shared/types';
import { isBoolean, isRecord, isString } from '../../shared/types';

export interface PublicSyncConfig {
  enabled: boolean;
  /** Full HTTPS ingestion URL, e.g. https://worker.example.com/api/ingest. */
  endpoint: string;
  /** Public channel id; this is the configured tournament id. */
  tournamentId: string;
  /** Bearer credential. Never logged or persisted in the outbox. */
  token: string;
  retryBaseMs: number;
  retryMaxMs: number;
}

const SYNC_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,63}$/;

function parseFlag(raw: string | undefined): boolean {
  const value = (raw ?? '').trim().toLowerCase();

  if (value === '') return false;

  if (value === 'true' || value === '1' || value === 'yes' || value === 'on') return true;

  if (value === 'false' || value === '0' || value === 'no' || value === 'off') return false;
  throw new Error('PUBLIC_SYNC_ENABLED must be true or false');
}

function parseEndpoint(raw: string | undefined): string {
  const value = (raw ?? '').trim();

  if (!value) throw new Error('PUBLIC_SYNC_ENDPOINT is required when public sync is enabled');
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error('PUBLIC_SYNC_ENDPOINT must be an absolute HTTPS URL');
  }

  if (url.protocol !== 'https:') throw new Error('PUBLIC_SYNC_ENDPOINT must use https://');

  if (url.username || url.password) throw new Error('PUBLIC_SYNC_ENDPOINT must not contain credentials');

  if (url.search !== '' || url.hash !== '') throw new Error('PUBLIC_SYNC_ENDPOINT must not contain a query or fragment');

  if (!url.pathname.endsWith('/api/ingest')) {
    throw new Error('PUBLIC_SYNC_ENDPOINT must end with /api/ingest');
  }

  return url.toString();
}

function parseTournamentId(raw: string | undefined): string {
  const value = (raw ?? '').trim().toLowerCase();

  if (!SYNC_ID_PATTERN.test(value)) {
    throw new Error('PUBLIC_SYNC_TOURNAMENT_ID must be 3-64 lowercase letters, digits or hyphens, starting with one');
  }

  return value;
}

function parsePositiveInt(raw: string | undefined, name: string, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);

  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${name} must be a positive integer`);

  return value;
}

/** Load and validate configuration. Disabled by default. */
export function loadPublicSyncConfig(env: NodeJS.ProcessEnv = process.env): PublicSyncConfig {
  const enabled = parseFlag(env.PUBLIC_SYNC_ENABLED);

  if (!enabled) {
    return {
      enabled: false,
      endpoint: '',
      tournamentId: '',
      token: '',
      retryBaseMs: 1000,
      retryMaxMs: 60_000,
    };
  }

  const endpoint = parseEndpoint(env.PUBLIC_SYNC_ENDPOINT);
  const tournamentId = parseTournamentId(env.PUBLIC_SYNC_TOURNAMENT_ID);
  const token = (env.PUBLIC_SYNC_TOKEN ?? '').trim();

  if (!token) throw new Error('PUBLIC_SYNC_TOKEN is required when public sync is enabled');
  const retryBaseMs = parsePositiveInt(env.PUBLIC_SYNC_RETRY_BASE_MS, 'PUBLIC_SYNC_RETRY_BASE_MS', 1000);
  const retryMaxMs = parsePositiveInt(env.PUBLIC_SYNC_RETRY_MAX_MS, 'PUBLIC_SYNC_RETRY_MAX_MS', 60_000);

  if (retryMaxMs < retryBaseMs) throw new Error('PUBLIC_SYNC_RETRY_MAX_MS must be >= PUBLIC_SYNC_RETRY_BASE_MS');

  return {
    enabled: true,
    endpoint,
    tournamentId,
    token,
    retryBaseMs,
    retryMaxMs,
  };
}

/* ------------------------------------------------------------------ */
/* Runtime configuration owned by the Host settings page                */
/* ------------------------------------------------------------------ */

export interface PublicSyncSettings {
  enabled: boolean;
  endpoint: string;
  tournamentId: string;
}

export interface PublicSyncPatch {
  enabled?: boolean;
  endpoint?: string;
  tournamentId?: string;
  /** null clears the stored credential. */
  token?: string | null;
}

export type PatchResult = { ok: true; value: PublicSyncPatch } | { ok: false; error: string };

const SETTINGS_FILE = 'public-sync.json';

function settingsPath(dataDir: string): string {
  return join(dataDir, SETTINGS_FILE);
}

/** Strict validation of the Host's JSON patch. No secret is ever echoed. */
export function validatePublicSyncPatch(raw: JsonValue | undefined): PatchResult {
  if (!isRecord(raw)) return { ok: false, error: 'Expected a JSON object.' };

  for (const key of Object.keys(raw)) {
    if (!['enabled', 'endpoint', 'tournamentId', 'token'].includes(key)) {
      return { ok: false, error: `Unknown setting: ${key}` };
    }
  }

  const value: PublicSyncPatch = {};

  if (raw.enabled !== undefined) {
    if (!isBoolean(raw.enabled)) return { ok: false, error: 'enabled must be a boolean' };
    value.enabled = raw.enabled;
  }

  if (raw.endpoint !== undefined) {
    if (!isString(raw.endpoint)) return { ok: false, error: 'endpoint must be a string' };

    try {
      value.endpoint = parseEndpoint(raw.endpoint);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Invalid endpoint' };
    }
  }

  if (raw.tournamentId !== undefined) {
    if (!isString(raw.tournamentId)) return { ok: false, error: 'tournamentId must be a string' };

    try {
      value.tournamentId = parseTournamentId(raw.tournamentId);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Invalid tournament id' };
    }
  }

  if (raw.token !== undefined) {
    if (raw.token === null) value.token = null;
    else if (!isString(raw.token)) return { ok: false, error: 'token must be a string or null' };
    else if (raw.token.trim().length < 1 || raw.token.trim().length > 256) {
      return { ok: false, error: 'token must be 1..256 characters' };
    } else value.token = raw.token.trim();
  }

  if (Object.keys(value).length === 0) return { ok: false, error: 'No settings supplied.' };

  return { ok: true, value };
}

export const DEFAULT_SYNC_SETTINGS: PublicSyncSettings = { enabled: false, endpoint: '', tournamentId: '' };

/** Read the non-secret settings. A damaged file reads as defaults, never as a crash. */
export async function loadPublicSyncSettings(dataDir: string): Promise<PublicSyncSettings> {
  let raw: string;

  try {
    raw = await readFile(settingsPath(dataDir), 'utf8');
  } catch {
    return { ...DEFAULT_SYNC_SETTINGS };
  }

  let parsed: JsonValue;

  try {
    // SAFETY: JSON.parse yields an arbitrary JSON value; the checks below
    // establish every field before the result is returned.
    parsed = JSON.parse(raw) as JsonValue;
  } catch {
    return { ...DEFAULT_SYNC_SETTINGS };
  }

  if (!isRecord(parsed) || !isBoolean(parsed.enabled) || !isString(parsed.endpoint) || !isString(parsed.tournamentId)) {
    return { ...DEFAULT_SYNC_SETTINGS };
  }

  try {
    return {
      enabled: parsed.enabled,
      endpoint: parseEndpoint(parsed.endpoint),
      tournamentId: parseTournamentId(parsed.tournamentId),
    };
  } catch {
    return { ...DEFAULT_SYNC_SETTINGS };
  }
}

/** Atomic write of the non-secret settings, in the same style as access.json. */
export async function savePublicSyncSettings(dataDir: string, settings: PublicSyncSettings): Promise<void> {
  const target = settingsPath(dataDir);
  await mkdir(dataDir, { recursive: true });
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
  await rename(temp, target);
}

/** Turn persisted settings plus the stored secret into a runtime config. */
export function buildPublicSyncConfig(
  settings: PublicSyncSettings,
  token: string | null,
  env: NodeJS.ProcessEnv = process.env,
): PublicSyncConfig {
  const retryBaseMs = parsePositiveInt(env.PUBLIC_SYNC_RETRY_BASE_MS, 'PUBLIC_SYNC_RETRY_BASE_MS', 1000);
  const retryMaxMs = parsePositiveInt(env.PUBLIC_SYNC_RETRY_MAX_MS, 'PUBLIC_SYNC_RETRY_MAX_MS', 60_000);

  if (!settings.enabled || !settings.endpoint || !settings.tournamentId || !token) {
    return { enabled: false, endpoint: settings.endpoint, tournamentId: settings.tournamentId, token: '', retryBaseMs, retryMaxMs };
  }

  return {
    enabled: true,
    endpoint: parseEndpoint(settings.endpoint),
    tournamentId: parseTournamentId(settings.tournamentId),
    token,
    retryBaseMs,
    retryMaxMs,
  };
}
