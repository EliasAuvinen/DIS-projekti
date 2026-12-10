/** A titled, horizontally scrolling row of cards (Fig 3: "Continue watching", "Popular in ..."). */
import type { ReactNode } from 'react';

/** Renders the row; nothing if it has no children. */
export function Row({ heading, children, empty }: { heading: string; children: ReactNode[]; empty?: string }) {
  if (children.length === 0 && !empty) return null;
  return (
    <section className="row" aria-label={heading}>
      <h2>{heading}</h2>
      {children.length === 0 ? <p className="muted">{empty}</p> : <div className="row-scroller">{children}</div>}
    </section>
  );
}
