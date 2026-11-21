import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PublicRoot } from './public/App';
import './styles/tokens.css';
import './styles/app.css';
import './styles/display.css';

const container = document.getElementById('root');

if (!container) throw new Error('The #root element is missing from public.html');

createRoot(container).render(
  <StrictMode>
    <ErrorBoundary>
      <PublicRoot />
    </ErrorBoundary>
  </StrictMode>,
);
