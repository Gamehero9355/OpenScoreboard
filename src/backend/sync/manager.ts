/**
 * Runtime management of the outbound Public Sync subsystem for the Host UI.
 *
 * Owns the non-secret settings file, delegates the credential to AccessControl
 * (the application's existing secure store), and keeps the agent's lifecycle
 * independent of the local tournament. Nothing here can send a command to the
 * local engine and nothing exposes the credential to a client.
 */
import { join } from 'node:path';
import type { JsonValue, PublicSyncStatus } from '../../shared/types';
import type { AccessControl } from '../auth/access';
import type { TournamentStore } from '../store/store';
import { PublicSyncAgent, type PublicSyncAgentStatus } from './agent';
import {
  buildPublicSyncConfig,
  loadPublicSyncSettings,
  savePublicSyncSettings,
  validatePublicSyncPatch,
  type PublicSyncConfig,
  type PublicSyncPatch,
  type PublicSyncSettings,
} from './config';
import { PublicOutbox } from './outbox';

const EMPTY_AGENT: PublicSyncAgentStatus = {
  publishing: false,
  pending: 0,
  lastSuccessAt: null,
  lastError: null,
  lastSeq: 0,
  lastAckedSeq: 0,
  connection: 'idle',
};

export class PublicSyncManager {
  private settings: PublicSyncSettings = { enabled: false, endpoint: '', tournamentId: '' };
  private config: PublicSyncConfig;
  private agent: PublicSyncAgent | null = null;
  private outbox: PublicOutbox | null = null;

  constructor(
    private readonly dataDir: string,
    private readonly access: AccessControl,
    private readonly store: TournamentStore,
    private readonly log: (message: string) => void,
    private readonly fetchImpl?: typeof fetch,
  ) {
    this.config = buildPublicSyncConfig(this.settings, null);
  }

  async load(): Promise<void> {
    this.settings = await loadPublicSyncSettings(this.dataDir);
    this.config = buildPublicSyncConfig(this.settings, this.access.publicSyncToken);

    if (this.config.enabled) this.agent = this.createAgent();
    this.agent?.start();
  }

  status(): PublicSyncStatus {
    const state = this.agent?.status() ?? EMPTY_AGENT;
    let connection: PublicSyncStatus['connection'] = state.connection;

    if (!this.config.enabled) connection = 'disabled';

    return {
      enabled: this.config.enabled,
      publishing: state.publishing,
      endpoint: this.settings.endpoint,
      tournamentId: this.settings.tournamentId,
      tokenSet: this.access.publicSyncToken !== null,
      connection,
      lastSuccessAt: state.lastSuccessAt,
      lastError: state.lastError,
      pending: state.pending,
      lastSeq: state.lastSeq,
      lastAckedSeq: state.lastAckedSeq,
    };
  }

  /** Validate, persist and apply a Host patch. Returns a sanitised status. */
  async update(raw: JsonValue): Promise<{ ok: true; status: PublicSyncStatus } | { ok: false; error: string }> {
    const parsed = validatePublicSyncPatch(raw);

    if (!parsed.ok) return { ok: false, error: parsed.error };
    const patch: PublicSyncPatch = parsed.value;

    this.settings = {
      enabled: patch.enabled ?? this.settings.enabled,
      endpoint: patch.endpoint ?? this.settings.endpoint,
      tournamentId: patch.tournamentId ?? this.settings.tournamentId,
    };
    await savePublicSyncSettings(this.dataDir, this.settings);

    if (patch.token !== undefined) await this.access.setPublicSyncToken(patch.token);

    this.config = buildPublicSyncConfig(this.settings, this.access.publicSyncToken);

    if (this.config.enabled && !this.agent) this.agent = this.createAgent();
    this.agent?.setConfig(this.config);

    return { ok: true, status: this.status() };
  }

  /** Queue a complete snapshot immediately. */
  triggerSnapshot(): void {
    this.agent?.triggerSnapshot();
  }

  /** Stop publishing and discard unsent public data; local state is untouched. */
  async stop(): Promise<PublicSyncStatus> {
    this.settings = { ...this.settings, enabled: false };
    await savePublicSyncSettings(this.dataDir, this.settings);
    this.config = buildPublicSyncConfig(this.settings, this.access.publicSyncToken);
    this.agent?.setConfig(this.config);
    this.agent?.stopPublishing();
    this.outbox?.clear();

    return this.status();
  }

  close(): void {
    this.agent?.stop();
    this.outbox?.close();
    this.agent = null;
    this.outbox = null;
  }

  private createAgent(): PublicSyncAgent | null {
    const outbox = PublicOutbox.open(join(this.dataDir, 'public-sync.sqlite'));

    if (!outbox) {
      this.log('public sync is enabled but this runtime has no node:sqlite; synchronization is inactive');

      return null;
    }

    this.outbox = outbox;

    return new PublicSyncAgent({
      config: this.config,
      store: this.store,
      outbox,
      log: this.log,
      fetchImpl: this.fetchImpl,
    });
  }
}
