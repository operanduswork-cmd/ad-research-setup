export const LABELS: Record<string, { name: string; tone: string }> = {
  live_action: { name: "Filmed", tone: "bg-emerald-100 text-emerald-800" },
  ai_video: { name: "AI video", tone: "bg-violet-100 text-violet-800" },
  avatar: { name: "AI avatar", tone: "bg-violet-100 text-violet-800" },
  cg_3d: { name: "3D render", tone: "bg-sky-100 text-sky-800" },
  code_render: { name: "Template / motion graphics", tone: "bg-amber-100 text-amber-800" },
  screen_capture: { name: "Screen recording", tone: "bg-slate-200 text-slate-800" },
  still_motion: { name: "Still image, moving", tone: "bg-rose-100 text-rose-800" },
  static_hold: { name: "Still card", tone: "bg-rose-100 text-rose-800" },
  anim_2d: { name: "2D animation", tone: "bg-pink-100 text-pink-800" },
  stop_motion: { name: "Stop motion", tone: "bg-orange-100 text-orange-800" },
  film_footage: { name: "Film / TV clip", tone: "bg-stone-200 text-stone-800" },
};

export const label = (l?: string | null) => LABELS[l ?? ""] ?? { name: l ?? "?", tone: "bg-slate-100 text-slate-700" };

export const STATUS: Record<string, string> = {
  reviewed: "Breakdown done",
  rewrite: "Script rewritten",
  plan: "Plan ready",
  generating: "Generating",
  final: "Final video",
};

/** Files live in a private Blob store and are served through /f/<key> (password-protected). */
export const fileUrl = (key?: string | null) => (key ? `/f/${key}` : null);

export const secs = (n?: number | null) => (n == null ? "" : `${Number(n).toFixed(1)}s`);
