import { useEffect, useRef, useState } from 'react'
import { Icon } from './ui'
import { prefersReducedMotion } from '../utils/projectMedia'

/**
 * Charcoal banner with a photo or looping video behind the content.
 *
 * The media is decorative (aria-hidden): the heading/text in `children`
 * carries the meaning. Video is muted and inline so browsers allow autoplay;
 * it has a pause control (moving content longer than 5s must be pausable) and
 * is never started for users who ask for reduced motion - they get the poster.
 */
export default function MediaBanner({ videoSrc, imageSrc, poster, badge, children, className = '' }) {
  const videoRef = useRef(null)
  const [reduced] = useState(prefersReducedMotion)
  const [playing, setPlaying] = useState(!reduced)
  const showVideo = Boolean(videoSrc) && !reduced

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    if (playing) {
      // play() rejects if the browser blocks autoplay; the poster stays up then.
      video.play().catch(() => setPlaying(false))
    } else {
      video.pause()
    }
  }, [playing])

  return (
    <section className={`media-banner ${className}`}>
      <div className="media-banner__media" aria-hidden="true">
        {showVideo ? (
          <video ref={videoRef} src={videoSrc} poster={poster} muted loop playsInline autoPlay preload="metadata" />
        ) : (
          <img src={imageSrc || poster} alt="" />
        )}
      </div>
      <div className="media-banner__scrim" aria-hidden="true" />
      {badge && <span className="media-banner__badge">{badge}</span>}
      <div className="media-banner__content">{children}</div>
      {showVideo && (
        <button
          type="button"
          className="media-banner__toggle"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? 'Pause background video' : 'Play background video'}
        >
          <Icon name={playing ? 'pause' : 'play'} size={15} />
        </button>
      )}
    </section>
  )
}
