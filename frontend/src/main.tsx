import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { ApiError, askAgain } from './lib/api';
import { retryPause } from './lib/connection';
import { AuthProvider } from './lib/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { App } from './App';
import { Toaster } from './components/Toast';
import { ConnectionNotice } from './components/ConnectionNotice';
import { initialLanguage, setLanguage } from './i18n';
import { initInstall, registerServiceWorker } from './lib/install';
import { SPLASH_MAX_MS, hideSplash } from './lib/splash';
import './index.css';

initInstall();
registerServiceWorker();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: askAgain,
      retryDelay: (count, err) => (err instanceof ApiError && err.unreachable ? retryPause(count) : 1000 * 2 ** count),
    },
  },
});

// The language of this device (or browser) is loaded before the first paint; after signing in the
// account's own language takes over.
const language = initialLanguage();
const ready = language === 'en' ? Promise.resolve() : setLanguage(language).catch(() => undefined);

// The opening screen never stays longer than this, whatever is still loading (or failed).
setTimeout(() => hideSplash(), SPLASH_MAX_MS);

void ready.then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider>
            <App />
            <ConnectionNotice />
            <Toaster />
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
));
