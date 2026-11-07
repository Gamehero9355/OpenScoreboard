/**
 * The last line of defence between a render throw and a blank wall.
 *
 * The scoreboard's screens are projectors and phones left unattended during a
 * live event, so the cost of one unexpected `undefined` is not a broken panel
 * but a hall full of people staring at nothing. This boundary catches any
 * render error below `App` and keeps the device alive: what remains is a
 * self-contained, dependency-free screen -- no i18n, no live state, nothing
 * that could itself be the thing that threw -- with a reload button, because
 * the most likely cure for a stale client is exactly that.
 *
 * It deliberately lives OUTSIDE the store and the router: a boundary that
 * reads the same state that crashed cannot be trusted to draw its own face.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  // `getDerivedStateFromError` is part of React's component contract rather
  // than a declared member of the base class, so it takes no `override`.
  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // The console is the only witness left: this component intentionally
    // cannot reach the live connection that might also be the culprit.
    // eslint-disable-next-line no-console
    console.error('[ui] render crashed', error, info.componentStack);
  }

  override render() {
    if (!this.state.error) return this.props.children;

    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 'var(--space-4, 16px)',
          padding: 'var(--space-6, 32px)',
          textAlign: 'center',
          background: 'var(--bg, #0e1216)',
          color: 'var(--text, #f2f5f8)',
          fontFamily: 'var(--font-ui, system-ui, sans-serif)',
        }}
      >
        <strong style={{ fontSize: 'var(--step-2, 1.25rem)' }}>Anzeigefehler / Display error</strong>
        <span style={{ opacity: 0.75, maxWidth: '36rem' }}>
          Diese Ansicht konnte nicht gezeichnet werden. Neu laden bringt sie meist zurück.
          <br />
          This view could not be rendered. Reloading usually brings it back.
        </span>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            minHeight: 'var(--touch, 44px)',
            padding: '0 var(--space-4, 16px)',
            fontSize: 'var(--step-0, 0.875rem)',
            borderRadius: 'var(--radius, 10px)',
            border: '1px solid var(--line-strong, #566b83)',
            background: 'var(--surface-2, #1d2832)',
            color: 'var(--text, #f2f5f8)',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Neu laden / Reload
        </button>
      </div>
    );
  }
}
