/**
 * React provider for the public, read-only data connection.
 *
 * This is intentionally NOT `LiveClient`: no command method, no access token,
 * no host/operator scope. The public site gets its own client, its own snapshot
 * and its own subscription.
 */
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useLocalStorage } from '../lib/hooks';
import { publicViewOptions } from './model';
import { PublicTournamentClient, type PublicClientSnapshot } from './client';

interface PublicSelection {
  stored: string;
  setStored: (value: string) => void;
}

export const DEFAULT_SYNC_ID = 'hall-1';

export function syncIdFromLocation(): string {
  const value = new URLSearchParams(globalThis.location?.search ?? '').get('syncId');

  return value && /^[a-z0-9][a-z0-9-]{2,63}$/.test(value) ? value : DEFAULT_SYNC_ID;
}

const PublicContext = createContext<PublicTournamentClient | null>(null);

const SelectionContext = createContext<PublicSelection | null>(null);

export function PublicTournamentProvider({
  children,
  syncId,
}: {
  children: ReactNode;
  syncId?: string;
}): React.JSX.Element {
  const [client] = useState(() => new PublicTournamentClient({ syncId: syncId ?? syncIdFromLocation() }));
  const [stored, setStored] = useLocalStorage<string>('tsb.public.tournament', '');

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

  return (
    <PublicContext.Provider value={client}>
      <SelectionContext.Provider value={{ stored, setStored }}>{children}</SelectionContext.Provider>
    </PublicContext.Provider>
  );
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

/**
 * Which of the mirrored tournaments the visitor is looking at. The choice is
 * device-local and survives reloads; no command is sent from the public site.
 */
export function usePublicViews() {
  const { publicState } = usePublicSnapshot();
  const selection = useContext(SelectionContext);

  if (!selection) throw new Error('PublicTournamentProvider is missing');

  const options = useMemo(() => (publicState ? publicViewOptions(publicState) : []), [publicState]);

  const selected = options.some((option) => option.key === selection.stored)
    ? selection.stored
    : (options[0]?.key ?? '');

  return { options, selected, setSelected: selection.setStored };
}
