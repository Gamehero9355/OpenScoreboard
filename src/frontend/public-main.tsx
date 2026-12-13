import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicRoot } from './public/App';
import { muteLogoCatalogue } from './lib/logos';
import './styles/tokens.css';
import './styles/app.css';
import './styles/display.css';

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
