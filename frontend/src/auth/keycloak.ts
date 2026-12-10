/**
 * Keycloak login (Fig 1). The app redirects to the Keycloak sign-in page (which also has
 * "Register"), receives tokens via the OAuth 2.0 authorization-code flow with PKCE, and
 * refreshes the access token before it expires.
 */
import Keycloak from 'keycloak-js';

export const keycloak = new Keycloak({
  url: import.meta.env.VITE_KEYCLOAK_URL ?? 'http://localhost:8080',
  realm: import.meta.env.VITE_KEYCLOAK_REALM ?? 'nordflix',
  clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID ?? 'nordflix-web',
});

/**
 * Initialises Keycloak and forces a login if the user is not signed in yet.
 * @returns resolves once the user is authenticated (the page redirects otherwise)
 */
export async function initAuth(): Promise<void> {
  if (MOCK_AUTH) return; // development mock mode: no Keycloak
  await keycloak.init({ onLoad: 'login-required', pkceMethod: 'S256', checkLoginIframe: false });
}

/** VITE_MOCK_API=true also skips Keycloak (development only, see api/mock.ts). */
const MOCK_AUTH = import.meta.env.VITE_MOCK_API === 'true';

/**
 * Returns a valid access token, refreshing it if it expires within 30 seconds.
 * @returns the bearer token for API calls
 */
export async function accessToken(): Promise<string> {
  if (MOCK_AUTH) return 'mock-token';
  try {
    await keycloak.updateToken(30);
  } catch {
    await keycloak.login();
  }
  if (!keycloak.token) throw new Error('Not signed in');
  return keycloak.token;
}

/** Signs out of Keycloak and returns to the app's start page. */
export function logout(): void {
  if (MOCK_AUTH) {
    window.location.assign('/');
    return;
  }
  void keycloak.logout({ redirectUri: `${window.location.origin}/` });
}
