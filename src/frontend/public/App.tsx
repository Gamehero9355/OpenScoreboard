/** Public site router. One field menu, one field page — both read-only. */
import type { JSX, ReactNode } from 'react';
import { useRoute, Link } from '../lib/router';
import { HostLocaleProvider } from '../lib/useI18n';
import { PublicTournamentProvider, usePublicSnapshot } from './PublicTournamentProvider';
import { withQuery } from './model';
import { PublicFieldPage } from './pages';

export function PublicApp(): JSX.Element {
  const route = useRoute();
  const [first, second] = route.segments;

  switch (first) {
    // A stale /public URL from the old Assets redirect opens the first field.
    case undefined:
    case 'public':
      return <PublicFieldPage fieldId={null} />;
    case 'field':
      return <PublicFieldPage fieldId={second ?? null} />;
    // A link saved from the old site still lands on a field page.
    case 'display':
      return <PublicFieldPage fieldId={second ?? null} />;
    default:
      return (
        <div className="empty stack g3" style={{ margin: 'auto' }}>
          <p>There is no public page at {route.path}.</p>
          <Link to={withQuery('/', route.query)}>Back to the fields</Link>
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
