import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { logout } from './auth/keycloak';
import { TopBar } from './components/TopBar';
import { AccountPage } from './pages/AccountPage';
import { BrowsePage } from './pages/BrowsePage';
import { ClusterPage } from './pages/ClusterPage';
import { HistoryPage } from './pages/HistoryPage';
import { MyListPage } from './pages/MyListPage';
import { ProfilesPage } from './pages/ProfilesPage';
import { TitlePage } from './pages/TitlePage';
import { useSession } from './state/session';

/** Renders the app for a signed-in user. */
export function App() {
  const { me, loading, error, refresh, profile } = useSession();
  const location = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);

  if (loading) return <div className="splash">NORDFLIX</div>;
  if (error || !me) {
    return (
      <div className="splash error">
        <p>{error ?? 'Could not load your account.'}</p>
        <div className="panel-actions">
          <button type="button" className="button primary" onClick={() => void refresh()}>Try again</button>
          <button type="button" className="button" onClick={logout}>Sign out</button>
        </div>
      </div>
    );
  }

  return (
    <>
      <TopBar />
      <main>
        <Routes>
          <Route path="/profiles" element={<ProfilesPage />} />
          {me.demoFeatures && <Route path="/cluster" element={<ClusterPage />} />}
          {profile && <>
            <Route path="/" element={<BrowsePage />} />
            <Route path="/movies" element={<BrowsePage key="movies" fixedType="movie" />} />
            <Route path="/series" element={<BrowsePage key="series" fixedType="series" />} />
            <Route path="/title/:id" element={<TitlePage key={me.catalogueCountry} />} />
            <Route path="/my-list" element={<MyListPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/account" element={<AccountPage />} />
          </>}
          <Route path="*" element={<Navigate to={profile ? '/' : '/profiles'} replace />} />
        </Routes>
      </main>
    </>
  );
}
