import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { errorMessage, formatClock } from '../format';
import { useAsync } from '../hooks/useAsync';
import { useSession } from '../state/session';

/** "YYYY-MM" of the month `offset` months before now. */
function monthKey(offset: number): string {
  const date = new Date();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - offset);
  return date.toISOString().slice(0, 7);
}

/** Renders the month picker and the entries. */
export function HistoryPage() {
  const { profile } = useSession();
  const [month, setMonth] = useState(monthKey(0));
  const history = useAsync(() => api.history(month), [profile?.id, month]);
  const months = Array.from({ length: 12 }, (_, index) => monthKey(index));

  return (
    <div className="page wide history">
      <h1>Viewing history · {profile?.name}</h1>
      <label className="inline">
        Month
        <select value={month} onChange={(event) => setMonth(event.target.value)}>
          {months.map((value) => (
            <option key={value} value={value}>
              {new Date(value).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
            </option>
          ))}
        </select>
      </label>
      {history.loading && <p className="muted">Loading history…</p>}
      {history.error && <p className="form-error" role="alert">{errorMessage(history.error)}</p>}
      {history.data && history.data.entries.length === 0 && <p className="muted">Nothing watched this month.</p>}
      {history.data && history.data.entries.length > 0 && (
        <table className="table">
          <thead><tr><th>When</th><th>Title</th><th>Position</th><th>Device</th><th>Country</th></tr></thead>
          <tbody>
            {history.data.entries.map((entry) => (
              <tr key={`${entry.watchedAt}|${entry.titleId}|${entry.episodeId}`}>
                <td>{new Date(entry.watchedAt).toLocaleString()}</td>
                <td>{entry.title ? <Link to={`/title/${entry.titleId}`}>{entry.title}</Link> : 'Unavailable title'}{entry.label ? ` · ${entry.label}` : ''}</td>
                <td>{formatClock(entry.positionSec)} / {formatClock(entry.durationSec)}</td>
                <td>{entry.device}</td>
                <td>{entry.country}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
