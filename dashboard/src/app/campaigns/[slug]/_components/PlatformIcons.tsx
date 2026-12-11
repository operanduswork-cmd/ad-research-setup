import { PLATFORM_NAMES } from "@/lib/adStats";

/**
 * Small monochrome glyphs for Meta placements. Simple geometric marks (not the brands' logo artwork),
 * drawn in currentColor so they work on dark gradients and in table rows. No hooks: server or client.
 */
const S = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

const GLYPHS: Record<string, React.ReactNode> = {
  // Circle with a lowercase f.
  FACEBOOK: (
    <>
      <circle cx="12" cy="12" r="9.5" {...S} />
      <path d="M13.5 21.5V11.5c0-1.7.8-2.5 2.5-2.5M10.5 13h5" {...S} />
    </>
  ),
  // Rounded square, lens and a dot.
  INSTAGRAM: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="5" {...S} />
      <circle cx="12" cy="12" r="4" {...S} />
      <circle cx="17.3" cy="6.7" r="1.1" fill="currentColor" />
    </>
  ),
  // Speech bubble with a zigzag.
  MESSENGER: (
    <>
      <path d="M12 3c-5 0-9 3.7-9 8.4 0 2.6 1.2 4.9 3.2 6.4V21l3-1.7c.9.3 1.8.4 2.8.4 5 0 9-3.7 9-8.3S17 3 12 3Z" {...S} />
      <path d="m7.5 13.5 3-3 2.5 2 3.5-3" {...S} />
    </>
  ),
  // A looped "@"-like mark.
  THREADS: (
    <>
      <path d="M16 12a4 4 0 1 1-1.2-2.9" {...S} />
      <path d="M16 9v4.2c0 1.6 1 2.6 2.3 2.6 1.6 0 2.7-1.7 2.7-3.8A9 9 0 1 0 15.6 20.3" {...S} />
    </>
  ),
  // Round bubble with a tail and a handset.
  WHATSAPP: (
    <>
      <path d="M3.5 20.5 5 16.3A8.8 8.8 0 1 1 7.8 19.2Z" {...S} />
      <path d="M9 8.5c0 3.4 3 6.5 6.5 6.5l.9-1.6-2-1-1 .8a5 5 0 0 1-2.6-2.6l.8-1-1-2Z" fill="currentColor" stroke="none" />
    </>
  ),
  // Three linked nodes.
  AUDIENCE_NETWORK: (
    <>
      <circle cx="6" cy="17" r="2.5" {...S} />
      <circle cx="18" cy="17" r="2.5" {...S} />
      <circle cx="12" cy="6" r="2.5" {...S} />
      <path d="M8.5 17h7M7.3 14.8l3.4-6.5M16.7 14.8l-3.4-6.5" {...S} />
    </>
  ),
};

export function PlatformIcons({ platforms, size = 14 }: { platforms: string[]; size?: number }) {
  if (!platforms.length) return null;
  return (
    <span className="inline-flex items-center gap-1 align-middle">
      {platforms.map((p) => {
        const name = PLATFORM_NAMES[p] ?? p.replace(/_/g, " ").toLowerCase();
        return (
          <svg key={p} role="img" aria-label={name} width={size} height={size} viewBox="0 0 24 24" className="shrink-0">
            <title>{name}</title>
            {GLYPHS[p] ?? <circle cx="12" cy="12" r="4" fill="currentColor" />}
          </svg>
        );
      })}
    </span>
  );
}
