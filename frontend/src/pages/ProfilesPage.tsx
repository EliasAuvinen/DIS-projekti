/**
 * "Who's watching?" — scenario "Profile selection and management" (Fig 2).
 * Reads and modifies data in PostgreSQL (profiles on the account's regional shard) through
 * /api/profiles: select a profile, create one (max 3), edit name/languages/avatar, delete.
 */
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiRequestError } from '../api/client';
import type { ProfileDto, ProfileInputDto } from '../api/types';
import { Avatar } from '../components/Avatar';
import { AVATARS, LANGUAGE_CODES, LANGUAGE_NAMES } from '../languages';
import { useSession } from '../state/session';

const MAX_PROFILES = 3;

type PanelState = { mode: 'create' } | { mode: 'edit'; profile: ProfileDto } | null;

/** Renders the profile grid and the edit side panel. */
export function ProfilesPage() {
  const { me, refresh, selectProfile } = useSession();
  const navigate = useNavigate();
  const [panel, setPanel] = useState<PanelState>(null);
  if (!me) return null;

  const profiles = me.profiles;
  const limitReached = profiles.length >= MAX_PROFILES;
  const isOwner = me.roles.includes('account_owner');

  const choose = (profile: ProfileDto) => {
    selectProfile(profile.id);
    navigate('/');
  };

  return (
    <div className="profiles-layout">
      <section className="profiles-main">
        <h1>Who's watching?</h1>
        <ul className="profile-grid">
          {profiles.map((profile) => (
            <li key={profile.id} className="profile-tile">
              <button type="button" className="profile-pick" onClick={() => choose(profile)} aria-label={`Watch as ${profile.name}`}>
                <Avatar avatar={profile.avatar} name={profile.name} size={150} />
              </button>
              <span className="profile-name">{profile.name}{profile.isKids ? ' (kids)' : ''}</span>
              {isOwner && (
                <button type="button" className="button small" onClick={() => setPanel({ mode: 'edit', profile })}>✎ Edit</button>
              )}
            </li>
          ))}
          {isOwner && (
            <li className="profile-tile">
              <button
                type="button"
                className="profile-add"
                disabled={limitReached}
                onClick={() => setPanel({ mode: 'create' })}
                aria-describedby="profile-limit"
              >
                <span aria-hidden="true">+</span>
              </button>
              <span className={`profile-name ${limitReached ? 'muted' : ''}`}>Add profile</span>
              <span id="profile-limit" className="hint">
                {limitReached ? `Limit reached (${profiles.length}/${MAX_PROFILES})` : `${profiles.length}/${MAX_PROFILES} profiles`}
              </span>
            </li>
          )}
        </ul>
      </section>

      {panel && (
        <ProfilePanel
          key={panel.mode === 'edit' ? panel.profile.id : 'new'}
          state={panel}
          canDelete={profiles.length > 1}
          onClose={() => setPanel(null)}
          onSaved={async () => { await refresh(); setPanel(null); }}
        />
      )}
    </div>
  );
}

interface ProfilePanelProps {
  state: NonNullable<PanelState>;
  canDelete: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

/** Side panel for creating or editing one profile. */
function ProfilePanel({ state, canDelete, onClose, onSaved }: ProfilePanelProps) {
  const { profile: selected, selectProfile } = useSession();
  const editing = state.mode === 'edit' ? state.profile : null;
  const [form, setForm] = useState<ProfileInputDto>({
    name: editing?.name ?? '',
    avatar: editing?.avatar ?? 'avatar-1',
    displayLanguage: editing?.displayLanguage ?? 'fi',
    subtitleLanguage: editing?.subtitleLanguage ?? null,
    isKids: editing?.isKids ?? false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (changes: Partial<ProfileInputDto>) => setForm((current) => ({ ...current, ...changes }));

  /** Runs an API call, showing the backend's message on failure. */
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onSaved();
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    const input = { ...form, name: form.name.trim() };
    void run(() => (editing ? api.updateProfile(editing.id, input) : api.createProfile(input)));
  };

  const remove = () => {
    if (!editing) return;
    if (!window.confirm(`Delete profile "${editing.name}"? Its watch history and list are deleted too.`)) return;
    void run(async () => {
      await api.deleteProfile(editing.id);
      if (selected?.id === editing.id) selectProfile(null);
    });
  };

  return (
    <aside className="profile-panel" aria-label={editing ? `Edit profile ${editing.name}` : 'New profile'}>
      <h2>{editing ? `Edit profile: ${editing.name}` : 'New profile'}</h2>
      <form onSubmit={save}>
        <div className="avatar-picker" role="radiogroup" aria-label="Avatar">
          {AVATARS.map((avatar) => (
            <button
              key={avatar}
              type="button"
              role="radio"
              aria-checked={form.avatar === avatar}
              className={form.avatar === avatar ? 'selected' : ''}
              onClick={() => update({ avatar })}
            >
              <Avatar avatar={avatar} name={form.name || '?'} size={44} />
            </button>
          ))}
        </div>

        <label>
          Profile name
          <input value={form.name} maxLength={40} required onChange={(event) => update({ name: event.target.value })} />
        </label>

        <label>
          Display language
          <select value={form.displayLanguage} onChange={(event) => update({ displayLanguage: event.target.value })}>
            {LANGUAGE_CODES.map((code) => <option key={code} value={code}>{LANGUAGE_NAMES[code]}</option>)}
          </select>
        </label>

        <label>
          Subtitles
          <select
            value={form.subtitleLanguage ?? ''}
            onChange={(event) => update({ subtitleLanguage: event.target.value === '' ? null : event.target.value })}
          >
            <option value="">Off</option>
            {LANGUAGE_CODES.map((code) => <option key={code} value={code}>{LANGUAGE_NAMES[code]}</option>)}
          </select>
        </label>

        <label className="checkbox">
          <input type="checkbox" checked={form.isKids ?? false} onChange={(event) => update({ isKids: event.target.checked })} />
          Kids profile
        </label>

        {error && <p className="form-error" role="alert">{error}</p>}

        <div className="panel-actions">
          <button type="submit" className="button primary" disabled={busy}>{editing ? 'Save' : 'Create profile'}</button>
          {editing && (
            <button type="button" className="button" disabled={busy || !canDelete} onClick={remove}
              title={canDelete ? undefined : 'An account needs at least one profile'}>
              Delete profile
            </button>
          )}
          <button type="button" className="button link" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </aside>
  );
}
