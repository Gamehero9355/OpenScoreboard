/**
 * React provider for the public, read-only data connection.
 *
 * This is intentionally NOT `LiveClient`: no command method, no access token,
 * no host/operator scope. The public site gets its own client, its own snapshot
 * and its own subscription.
 */
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { PublicTournamentClient, type PublicClientSnapshot } from './client';

export const DEFAULT_SYNC_ID = 'hall-1';

export function syncIdFromLocation(): string {
  const value = new URLSearchParams(globalThis.location?.search ?? '').get('syncId');

  return value && /^[a-z0-9][a-z0-9-]{2,63}$/.test(value) ? value : DEFAULT_SYNC_ID;
}

const PublicContext = createContext<PublicTournamentClient | null>(null);

export function PublicTournamentProvider({
  children,
  syncId,
}: {
  children: ReactNode;
  syncId?: string;
}): React.JSX.Element {
  const [client] = useState(() => new PublicTournamentClient({ syncId: syncId ?? syncIdFromLocation() }));

  useEffect(() => {
    void client.start();

    // A failed first fetch must not leave the screen on "Connecting…" forever:
    // keep polling the public API until a snapshot arrives, then re-anchor.
    const dataTimer = window.setInterval(() => void client.refresh(), 10_000);

    const onOnline = () => client.revive();

    const onVisible = () => {
      if (document.visibilityState === 'visible') client.revive();
    };

    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.clearInterval(dataTimer);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      client.stop();
    };
  }, [client]);

  return <PublicContext.Provider value={client}>{children}</PublicContext.Provider>;
}

export function usePublicClient(): PublicTournamentClient {
  const client = useContext(PublicContext);

  if (!client) throw new Error('PublicTournamentProvider is missing');

  return client;
}

export function usePublicSnapshot(): PublicClientSnapshot {
  const client = usePublicClient();

  return useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
}
