/**
 * One frame of a 9-frame horizontal strip (a single jpg, frames side by side), filling its parent box.
 * The parent must be `relative` and have the ad's aspect ratio, because the frame is stretched to the box.
 * Frame 0 sits at 0%, frame 8 at 100%: each step is 12.5%.
 */
export const STRIP_FRAMES = 9;

export function FramePoster({
  strip,
  frame = 0,
  alt,
  className = "",
}: {
  strip: string | null;
  frame?: number;
  alt: string;
  className?: string;
}) {
  if (!strip) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`absolute inset-0 flex items-center justify-center bg-[linear-gradient(135deg,#ecebe6,#dcdad3)] text-[var(--muted)] ${className}`}
      >
        <svg viewBox="0 0 24 24" className="h-1/4 max-h-8 w-1/4 max-w-8 opacity-50" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
          <rect x="3" y="5" width="18" height="14" rx="3" />
          <path d="M10 9.5v5l4.5-2.5z" fill="currentColor" stroke="none" />
        </svg>
      </div>
    );
  }
  const f = Math.min(STRIP_FRAMES - 1, Math.max(0, Math.round(frame)));
  return (
    <div
      role="img"
      aria-label={alt}
      className={`absolute inset-0 bg-[#e4e2dc] bg-no-repeat ${className}`}
      style={{
        backgroundImage: `url("${strip}")`,
        backgroundSize: `${STRIP_FRAMES * 100}% 100%`,
        backgroundPosition: `${(f * 100) / (STRIP_FRAMES - 1)}% 0`,
      }}
    />
  );
}
