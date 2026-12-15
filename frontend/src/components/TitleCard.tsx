import { Link } from 'react-router-dom';
import type { TitleCardDto } from '../api/types';
import { formatLength } from '../format';

interface TitleCardProps {
  title: TitleCardDto;
  /** Watched percentage for Continue watching. */
  percent?: number;
  caption?: string;
  dimmed?: boolean;
}

/** Link to a title using its poster or its name. */
export function TitleCard({ title, percent, caption, dimmed }: TitleCardProps) {
  return (
    <Link to={`/title/${title.id}`} className={`title-card ${dimmed ? 'dimmed' : ''}`}>
      <div className="poster">
        {title.posterUrl ? (
          <img src={title.posterUrl} alt="" loading="lazy" />
        ) : (
          <span className="poster-fallback">{title.title}</span>
        )}
        {percent !== undefined && (
          <span className="progress" aria-label={`${percent}% watched`}><span style={{ width: `${percent}%` }} /></span>
        )}
      </div>
      {title.posterUrl && <span className="card-title">{title.title}</span>}
      <span className="card-meta">{caption ?? `${title.year} · ${formatLength(title)}`}</span>
    </Link>
  );
}
