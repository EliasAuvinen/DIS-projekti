import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { initAuth } from './auth/keycloak';
import { SessionProvider } from './state/session';
import './styles.css';

const root = createRoot(document.getElementById('root')!);

initAuth()
  .then(() => {
    root.render(
      <StrictMode>
        <BrowserRouter>
          <SessionProvider>
            <App />
          </SessionProvider>
        </BrowserRouter>
      </StrictMode>,
    );
  })
  .catch((error: unknown) => {
    console.error(error);
    root.render(
      <div className="splash error">
        <p>Could not sign you in.</p>
        <button type="button" className="button" onClick={() => window.location.reload()}>Try again</button>
      </div>,
    );
  });
