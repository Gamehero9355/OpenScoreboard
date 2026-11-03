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
          gap: '1rem',
          padding: '2rem',
          textAlign: 'center',
          background: '#101418',
          color: '#e8eaed',
          fontFamily: 'system-ui, sans-serif',
        }}
      >
        <strong style={{ fontSize: '1.2rem' }}>Anzeigefehler / Display error</strong>
        <span style={{ opacity: 0.75, maxWidth: '36rem' }}>
          Diese Ansicht konnte nicht gezeichnet werden. Neu laden bringt sie meist zurück.
          <br />
          This view could not be rendered. Reloading usually brings it back.
        </span>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            padding: '0.55rem 1.4rem',
            fontSize: '1rem',
            borderRadius: '8px',
            border: '1px solid #3a4048',
            background: '#1b2129',
            color: '#e8eaed',
            cursor: 'pointer',
          }}
        >
          Neu laden / Reload
        </button>
      </div>
    );
  }
}
