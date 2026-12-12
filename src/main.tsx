import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/figtree';
import './styles.css';
import App from './App';

// The widget page is its own small screen, loaded only when a widget link opens it.
const WidgetPage = lazy(() => import('./components/WidgetPage').then((module) => ({ default: module.WidgetPage })));
const isWidget = new URLSearchParams(window.location.search).has('widget');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isWidget ? (
      <Suspense fallback={null}>
        <WidgetPage />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);
