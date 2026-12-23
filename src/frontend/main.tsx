import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles/tokens.css';
import './styles/app.css';
import './styles/operator.css';
import './styles/display-base.css';
import './styles/display-scores.css';
import './styles/display-pause.css';
import './styles/display-logo.css';
import './styles/display-clock.css';
import './styles/display-standings.css';
import './styles/display-results.css';
import './styles/display-rotation.css';
import './styles/bracket.css';
import './styles/print.css';

const container = document.getElementById('root');

if (!container) {
  throw new Error('The #root element is missing from index.html');
}

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
