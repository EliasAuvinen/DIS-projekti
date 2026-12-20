/** Profile picture: a coloured square with the profile's initial (no image assets needed). */

const AVATAR_COLOURS: Record<string, string> = {
  'avatar-1': '#3d6fd6',
  'avatar-2': '#d6573d',
  'avatar-3': '#2f9e6e',
  'avatar-4': '#b54fc4',
  'avatar-5': '#d1a22c',
  'avatar-6': '#4b5563',
};

interface AvatarProps {
  /** Avatar id, e.g. "avatar-2". */
  avatar: string;
  /** Profile name; its first letter is shown. */
  name: string;
  /** Edge length in pixels. */
  size?: number;
}

/** Renders the avatar square. */
export function Avatar({ avatar, name, size = 40 }: AvatarProps) {
  return (
    <span
      className="avatar"
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: size * 0.45, background: AVATAR_COLOURS[avatar] ?? AVATAR_COLOURS['avatar-6'] }}
    >
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}
