import type { ReactNode } from 'react';

/** Hide empty catalogue rows. */
export function Row({ heading, children }: { heading: string; children: ReactNode[] }) {
  if (children.length === 0) return null;
  return (
    <section className="row" aria-label={heading}>
      <h2>{heading}</h2>
      <div className="row-scroller">{children}</div>
    </section>
  );
}
