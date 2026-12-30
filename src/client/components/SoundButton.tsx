import type { Sound } from "../lib/sound";

/** The mute button. The drawing is made of squares, like the pixel type. */
export function SoundButton({ sound: { on, toggle }, className = "" }: { sound: Sound; className?: string }) {
  const label = on ? "Mute sound" : "Turn sound on";
  return (
    <button type="button" className={`bar-btn ${className}`} onClick={toggle} aria-label={label} title={label}>
      <svg viewBox="0 0 16 16" width="24" height="24" fill="currentColor" shapeRendering="crispEdges" aria-hidden="true">
        <path d="M1 6h2v4H1zM3 5h2v6H3zM5 3h2v10H5zM7 1h1v14H7z" />
        {on
          ? <path d="M10 6h1v4h-1zM12 4h1v8h-1zM14 2h1v12h-1z" />
          : <path d="M10 5h1v1h-1zM11 6h1v1h-1zM12 7h1v1h-1zM13 8h1v1h-1zM14 9h1v1h-1zM14 5h1v1h-1zM13 6h1v1h-1zM11 8h1v1h-1zM10 9h1v1h-1z" />}
      </svg>
    </button>
  );
}
