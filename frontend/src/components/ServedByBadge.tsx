/**
 * Demo feature: footer badge showing which database nodes served the latest API call
 * (from the X-Served-By header), e.g. "pg-fi-primary". Makes partitioning and failover visible.
 */
import { useEffect, useState } from 'react';
import { onServedBy } from '../api/client';

/** Renders the badge once the first response with an X-Served-By header has arrived. */
export function ServedByBadge() {
  const [latest, setLatest] = useState<{ nodes: string; path: string } | null>(null);
  useEffect(() => onServedBy((nodes, path) => setLatest({ nodes, path })), []);
  if (!latest) return null;
  return (
    <footer className="served-by" title="Demo feature: which database nodes answered the last request">
      <span className="demo-tag">Demo</span> {latest.path} served by <strong>{latest.nodes}</strong>
    </footer>
  );
}
