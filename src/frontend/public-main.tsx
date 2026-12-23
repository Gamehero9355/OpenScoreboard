import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicRoot } from './public/App';
import { muteLogoCatalogue } from './lib/logos';
import './styles/tokens.css';
import './styles/app.css';
import './styles/display-base.css';
import './styles/display-scores.css';
import './styles/display-pause.css';
import './styles/display-logo.css';
import './styles/display-clock.css';
import './styles/display-standings.css';
import './styles/display-results.css';
import './styles/display-rotation.css';
import './styles/bracket.css';

// The mirror holds no crest files. Muting the catalogue keeps the empty answer
// from costing a request on every load of the public site.
muteLogoCatalogue();

const container = document.getElementById('root');

if (!container) throw new Error('The #root element is missing from public.html');

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary>
      <PublicRoot />
    </ErrorBoundary>
  </StrictMode>,
);
