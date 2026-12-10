/**
 * Entry point: signs the user in with Keycloak first (redirect to the login page if needed),
 * then renders the app.
 */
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
    root.render(
      <div className="splash error">
        <p>Could not reach the login service (Keycloak). Is the stack running?</p>
        <pre>{String(error)}</pre>
      </div>,
    );
  });
