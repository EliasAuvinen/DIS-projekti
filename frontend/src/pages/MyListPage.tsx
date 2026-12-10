/**
 * "My list" (roadmap F4.4): titles the watching profile saved.
 * Reads PostgreSQL (watchlist on the account's regional shard) + MongoDB (title cards).
 */
import { api } from '../api/client';
import { TitleCard } from '../components/TitleCard';
import { errorMessage } from '../format';
import { useAsync } from '../hooks/useAsync';
import { useSession } from '../state/session';

/** Renders the saved titles; ones not licensed in the current country are greyed out. */
export function MyListPage() {
  const { profile, demoCountry } = useSession();
  const list = useAsync(() => api.watchlist(), [profile?.id, demoCountry]);

  return (
    <div className="page wide">
      <h1>My list</h1>
      {list.error && <p className="form-error" role="alert">{errorMessage(list.error)}</p>}
      {list.data && list.data.items.length === 0 && <p className="muted">Nothing saved yet. Use “+ My list” on a title page.</p>}
      {list.data && (
        <div className="grid">
          {list.data.items.map((item) => (
            <TitleCard
              key={item.title.id}
              title={item.title}
              dimmed={!item.licensedNow}
              caption={item.licensedNow ? undefined : 'Not available in your country now'}
            />
          ))}
        </div>
      )}
    </div>
  );
}
