/** Poster card for a title (Fig 3 rows and grids), optionally with a progress bar. */
import { Link } from 'react-router-dom';
import type { TitleCardDto } from '../api/types';

interface TitleCardProps {
  title: TitleCardDto;
  /** 0-100: draws a progress bar (Continue watching). */
  percent?: number;
  /** Small line under the title, e.g. "S1 E3 · 20:24 left". */
  caption?: string;
  /** Greyed out, e.g. not licensed in the current country. */
  dimmed?: boolean;
}

/** Renders the card; clicking opens the title page. */
export function TitleCard({ title, percent, caption, dimmed }: TitleCardProps) {
  const meta = title.type === 'movie' ? `${title.year} · ${title.durationMin ?? '?'} min` : `${title.year} · ${title.seasonCount ?? 0} season${title.seasonCount === 1 ? '' : 's'}`;
  return (
    <Link to={`/title/${title.id}`} className={`title-card ${dimmed ? 'dimmed' : ''}`} title={title.title}>
      <div className="poster">
        {title.posterUrl ? (
          <img src={title.posterUrl} alt="" loading="lazy" />
        ) : (
          <span className="poster-fallback" aria-hidden="true">{title.title}</span>
        )}
        {percent !== undefined && (
          <span className="progress" aria-label={`${percent}% watched`}><span style={{ width: `${percent}%` }} /></span>
        )}
      </div>
      <span className="card-title">{title.title}</span>
      <span className="card-meta">{caption ?? meta}</span>
    </Link>
  );
}
