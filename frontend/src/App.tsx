/**
 * Routes and page frame. Until a profile is chosen, every route leads to "Who's watching?" (Fig 2).
 * Home/Movies/Series = Fig 3, /title/:id = Fig 4.
 */
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { logout } from './auth/keycloak';
import { ServedByBadge } from './components/ServedByBadge';
import { TopBar } from './components/TopBar';
import { AccountPage } from './pages/AccountPage';
import { BrowsePage } from './pages/BrowsePage';
import { HistoryPage } from './pages/HistoryPage';
import { MyListPage } from './pages/MyListPage';
import { ProfilesPage } from './pages/ProfilesPage';
import { TitlePage } from './pages/TitlePage';
import { useSession } from './state/session';

/** Renders the app for a signed-in user. */
export function App() {
  const { me, loading, error, refresh, profile } = useSession();
  const location = useLocation();

  if (loading) return <div className="splash">NORDFLIX</div>;
  if (error || !me) {
    return (
      <div className="splash error">
        <p>Could not load your account: {error ?? 'unknown error'}</p>
        <div className="panel-actions">
          <button type="button" className="button primary" onClick={() => void refresh()}>Try again</button>
          <button type="button" className="button" onClick={logout}>Sign out</button>
        </div>
      </div>
    );
  }

  const needsProfile = !profile && location.pathname !== '/profiles';

  return (
    <div className="app">
      <TopBar />
      <main>
        {needsProfile ? (
          <Navigate to="/profiles" replace />
        ) : (
          <Routes>
            <Route path="/profiles" element={<ProfilesPage />} />
            <Route path="/" element={<BrowsePage />} />
            <Route path="/movies" element={<BrowsePage key="movies" fixedType="movie" />} />
            <Route path="/series" element={<BrowsePage key="series" fixedType="series" />} />
            <Route path="/title/:id" element={<TitlePage />} />
            <Route path="/my-list" element={<MyListPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/account" element={<AccountPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        )}
      </main>
      {me.demoFeatures && <ServedByBadge />}
    </div>
  );
}
