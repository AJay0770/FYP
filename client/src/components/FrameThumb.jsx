import { useState } from 'react'

/**
 * Evidence thumbnail for an alert/visitor snapshot. Falls back to text when the
 * image is missing or can't load (object storage down, or a seeded row whose
 * file was never uploaded) instead of a broken-image box.
 */
export default function FrameThumb({ src, alt, width = 72 }) {
  const [failed, setFailed] = useState(false)
  if (!src) return <span className="ds-muted">none</span>
  if (failed) return <span className="ds-muted">unavailable</span>
  return (
    <a href={src} target="_blank" rel="noreferrer">
      <img src={src} alt={alt} width={width} onError={() => setFailed(true)} style={{ borderRadius: 'var(--radius-sm)', display: 'block' }} />
    </a>
  )
}
