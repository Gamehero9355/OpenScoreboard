/** Public site router. Only four read-only spectator surfaces exist. */
import type { JSX, ReactNode } from 'react';
import { useRoute, Link } from '../lib/router';
import { HostLocaleProvider } from '../lib/useI18n';
import { PublicTournamentProvider, usePublicSnapshot } from './PublicTournamentProvider';
import { PublicBracketPage, PublicDisplayPage, PublicGamesPage, PublicResultsPage } from './pages';

export function PublicApp(): JSX.Element {
  const route = useRoute();
  const [first, second] = route.segments;

  switch (first) {
    case undefined:
    // A stale /public URL from the old Assets redirect shows the field displays.
    case 'public':
      return <PublicDisplayPage view="both" />;
    case 'display':
      return <PublicDisplayPage view={second && /^[1-8]$/.test(second) ? second : 'both'} />;
    case 'bracket':
      return <PublicBracketPage />;
    case 'games':
      return <PublicGamesPage />;
    case 'results':
      return <PublicResultsPage />;
    default:
      return (
        <div className="empty stack g3" style={{ margin: 'auto' }}>
          <p>There is no public page at {route.path}.</p>
          <Link to="/display">Back to the scoreboard</Link>
        </div>
      );
  }
}

/**
 * The public site has no local `live` client, so `useI18n()` cannot see the
 * host's language on its own. Bridge it from the public snapshot into the
 * shared hook: every spectator component, including the shared display and
 * scoreboard components, then follows the host setting like a local screen.
 */
function PublicLocaleBridge({ children }: { children: ReactNode }): JSX.Element {
  const { state } = usePublicSnapshot();

  return <HostLocaleProvider language={state?.settings.language ?? null}>{children}</HostLocaleProvider>;
}

export function PublicRoot(): JSX.Element {
  return (
    <PublicTournamentProvider>
      <PublicLocaleBridge>
        <PublicApp />
      </PublicLocaleBridge>
    </PublicTournamentProvider>
  );
}
