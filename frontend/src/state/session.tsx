/**
 * App-wide session state: the signed-in account (from GET /api/me), the selected profile
 * ("Who's watching?") and the demo country. The selected profile and demo country are remembered
 * per browser in localStorage, which is a per-device convenience, not shared state.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, setDemoCountry, setProfileId as setApiProfileId } from '../api/client';
import type { Country, MeResponse, ProfileDto } from '../api/types';

const PROFILE_KEY = 'nordflix.profileId';
const COUNTRY_KEY = 'nordflix.demoCountry';

/** localStorage access that never throws (private mode, blocked storage). */
const storage = {
  get(key: string): string | null {
    try { return window.localStorage.getItem(key); } catch { return null; }
  },
  set(key: string, value: string | null): void {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch { /* ignore */ }
  },
};

interface Session {
  me: MeResponse | null;
  loading: boolean;
  error: string | null;
  /** Re-reads /api/me (after profile changes, country switch, ...). */
  refresh: () => Promise<void>;
  /** The profile currently watching, or null if none is selected yet. */
  profile: ProfileDto | null;
  selectProfile: (profileId: string | null) => void;
  /** Country override from the demo switcher, null = home country. */
  demoCountry: Country | null;
  changeDemoCountry: (country: Country | null) => void;
}

const SessionContext = createContext<Session | null>(null);

/** Provides the session to the component tree. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<string | null>(() => storage.get(PROFILE_KEY));
  const [demoCountry, setDemoCountryState] = useState<Country | null>(() => storage.get(COUNTRY_KEY) as Country | null);

  // The API client must know the demo country before the first request.
  setDemoCountry(demoCountry);

  const refresh = useCallback(async () => {
    try {
      setMe(await api.me());
      setError(null);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const selectProfile = useCallback((id: string | null) => {
    setProfileId(id);
    storage.set(PROFILE_KEY, id);
  }, []);

  const changeDemoCountry = useCallback((country: Country | null) => {
    setDemoCountryState(country);
    setDemoCountry(country);
    storage.set(COUNTRY_KEY, country);
    void refresh();
  }, [refresh]);

  // A remembered profile that no longer exists (deleted on another device) is forgotten.
  const profile = me?.profiles.find((candidate) => candidate.id === profileId) ?? null;
  // Per-profile API calls send this profile in X-Profile-Id.
  setApiProfileId(profile?.id ?? null);

  const value = useMemo<Session>(() => ({
    me, loading, error, refresh, profile, selectProfile,
    demoCountry: me?.demoFeatures ? demoCountry : null, changeDemoCountry,
  }), [me, loading, error, refresh, profile, selectProfile, demoCountry, changeDemoCountry]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** @returns the session; must be used inside SessionProvider. */
export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside SessionProvider');
  return session;
}
