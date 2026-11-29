/**
 * Imagery for project cards and banners.
 *
 * A project's own photo (coverImageUrl from the API: newest media-library
 * image, else newest site-update photo) always wins. Until a project has one,
 * it gets a stock placeholder so the projects page never shows a wall of empty
 * boxes. The stock files live in client/public/media - see CREDITS.md there
 * for sources and licence. To use your own footage, replace those files (same
 * names) or edit the lists below.
 */

// ▼ EDIT: stock placeholder photos (files in client/public/media)
const STOCK_COVERS = [
  '/media/site-1.jpg',
  '/media/site-2.jpg',
  '/media/site-3.jpg',
  '/media/site-4.jpg',
  '/media/site-5.jpg',
  '/media/site-6.jpg',
  '/media/site-7.jpg',
  '/media/site-8.jpg',
]

// ▼ EDIT: the looping video behind the projects page banner, and its still frame
export const HERO_VIDEO = '/media/hero-site.mp4'
export const HERO_POSTER = '/media/hero-site-poster.jpg'

// Stable per project (same photo on every visit and on both the card and the
// banner), rather than random on each render.
function stockFor(id = '') {
  let hash = 0
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return STOCK_COVERS[hash % STOCK_COVERS.length]
}

/** { url, isStock } - isStock lets the UI label placeholders as such. */
export function projectCover(project) {
  if (project?.coverImageUrl) return { url: project.coverImageUrl, isStock: false }
  return { url: stockFor(project?.id), isStock: true }
}

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Share of the planned schedule that has elapsed, 0..1 (null if dates are unusable). */
export function scheduleProgress(startDate, endDate, now = Date.now()) {
  const start = new Date(startDate).getTime()
  const end = new Date(endDate).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null
  return Math.min(1, Math.max(0, (now - start) / (end - start)))
}
