import { useEffect } from 'react';
import { api, MOCK_API } from '../api/client';
import { useAsync } from '../hooks/useAsync';

/** Refresh only after the previous check has finished. */
export function ClusterPage() {
  const { data, loading, error, reload } = useAsync(api.cluster, []);
  useEffect(() => {
    if (loading || MOCK_API) return;
    const timer = setTimeout(reload, 2000);
    return () => clearTimeout(timer);
  }, [loading, reload]);

  return (
    <div className="page wide">
      <h1>Cluster status</h1>
      {MOCK_API && <p className="muted">Showing sample data.</p>}
      {loading && !data && <p>Checking the databases…</p>}
      {error && <p className="form-error" role="alert">Update failed. Retrying in two seconds.</p>}
      {data && <>
        {!MOCK_API && <p className="muted">Last check at {new Date(data.checkedAt).toLocaleTimeString()} · Updates every 2 seconds</p>}
        <div className="cluster">
          <table className="table">
            <thead><tr><th>Node</th><th>Status</th><th>Details</th></tr></thead>
            <tbody>{data.nodes.map((node) => (
              <tr key={node.name}>
                <th scope="row">{node.name}</th>
                <td className={node.up ? 'online' : 'form-error'}>{node.up ? 'Up' : 'Down'}</td>
                <td>{node.detail}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </>}
    </div>
  );
}
