/**
 * Top navigation bar from the wireframes: logo, sections, current country, profile menu.
 * The country dropdown labelled "Demo" is the demo-only country switcher (shown only when the
 * backend has DEMO_FEATURES on); a real service would detect the country automatically.
 */
import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import type { Country } from '../api/types';
import { logout } from '../auth/keycloak';
import { COUNTRIES, COUNTRY_NAMES } from '../languages';
import { useSession } from '../state/session';
import { Avatar } from './Avatar';

/** Renders the bar. */
export function TopBar() {
  const { me, profile, demoCountry, changeDemoCountry, selectProfile } = useSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const navigate = useNavigate();
  if (!me) return null;

  const homeCountry = me.account.homeCountry;
  const shownCountry = demoCountry ?? homeCountry;

  return (
    <header className="topbar">
      <Link to="/" className="logo">NORDFLIX</Link>
      {profile && (
        <nav className="sections" aria-label="Sections">
          <NavLink to="/" end>Home</NavLink>
          <NavLink to="/movies">Movies</NavLink>
          <NavLink to="/series">Series</NavLink>
          <NavLink to="/my-list">My list</NavLink>
        </nav>
      )}
      <div className="topbar-right">
        {me.demoFeatures ? (
          <label className="demo-country" title="Demo feature: pretend to be in another country to see regional licensing">
            <span className="demo-tag">Demo</span>
            <select
              value={shownCountry}
              onChange={(event) => {
                const value = event.target.value as Country;
                changeDemoCountry(value === homeCountry ? null : value);
              }}
            >
              {COUNTRIES.map((country) => (
                <option key={country} value={country}>{country} · {COUNTRY_NAMES[country]}</option>
              ))}
            </select>
          </label>
        ) : (
          <span className="country">{shownCountry}</span>
        )}

        <div className="profile-menu">
          <button type="button" className="profile-button" onClick={() => setMenuOpen((open) => !open)} aria-expanded={menuOpen}>
            {profile ? <Avatar avatar={profile.avatar} name={profile.name} size={32} /> : null}
            <span>{profile?.name ?? me.account.fullName}</span>
            <span aria-hidden="true">▾</span>
          </button>
          {menuOpen && (
            <div className="menu" role="menu" onMouseLeave={() => setMenuOpen(false)}>
              <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); selectProfile(null); navigate('/profiles'); }}>
                Switch profile
              </button>
              <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); navigate('/profiles'); }}>
                Manage profiles
              </button>
              {profile && (
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); navigate('/history'); }}>
                  Viewing history
                </button>
              )}
              <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); navigate('/account'); }}>
                Account
              </button>
              <button type="button" role="menuitem" onClick={logout}>Sign out</button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
