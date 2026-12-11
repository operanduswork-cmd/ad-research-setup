/**
 * Hover-to-play for many small muted videos without loading them all.
 * Each <video> renders with preload="none", no src, and the URL in data-src. Only `playVideo` sets src,
 * and `stopVideo` pauses, drops the src and calls load() so the browser frees the buffer.
 * While a video is actually playing it carries data-on, so CSS (`data-[on]:opacity-100`) can fade it
 * over the poster with no React state per row.
 */

export function playVideo(v: HTMLVideoElement | null | undefined) {
  if (!v) return;
  const src = v.dataset.src;
  if (!src) return;
  if (v.getAttribute("src") !== src) v.src = src;
  v.play().catch(() => {});
}

export function stopVideo(v: HTMLVideoElement | null | undefined) {
  if (!v) return;
  v.pause();
  delete v.dataset.on;
  if (v.getAttribute("src")) {
    v.removeAttribute("src");
    v.load();
  }
}

/** onPlaying / onPause handlers, shared by every row (no per-row closures). */
export const markPlaying = (e: { currentTarget: HTMLVideoElement }) => {
  e.currentTarget.dataset.on = "";
};
export const markPaused = (e: { currentTarget: HTMLVideoElement }) => {
  delete e.currentTarget.dataset.on;
};
