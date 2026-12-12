import { useEffect, useRef, useState } from 'react'
import { prefersReducedMotion } from '../../utils/projectMedia'

/**
 * Scroll-triggered entrance animations for the public site, without a library.
 *
 * One IntersectionObserver per page marks every `.reveal` element `is-visible`
 * the first time it scrolls into view; the CSS in site.css does the actual
 * fade/slide. Content is never hidden from users who ask for reduced motion,
 * from browsers without IntersectionObserver, or before JS runs (the hidden
 * state only applies under `.js-reveal`, added here).
 */
export function useRevealAll(deps = []) {
  useEffect(() => {
    const root = document.documentElement
    if (prefersReducedMotion() || !('IntersectionObserver' in window)) {
      root.classList.remove('js-reveal')
      return undefined
    }
    root.classList.add('js-reveal')
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible')
            observer.unobserve(entry.target)
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.12 }
    )
    document.querySelectorAll('.reveal:not(.is-visible)').forEach((el) => observer.observe(el))
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

/** Counts up from 0 the first time the number scrolls into view. */
export function CountUp({ value, suffix = '', duration = 1400 }) {
  const ref = useRef(null)
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? value : 0))

  useEffect(() => {
    const el = ref.current
    if (!el || prefersReducedMotion() || !('IntersectionObserver' in window)) {
      setShown(value)
      return undefined
    }
    let frame
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      const start = performance.now()
      const tick = (now) => {
        const t = Math.min(1, (now - start) / duration)
        setShown(Math.round(value * (1 - Math.pow(1 - t, 3))))
        if (t < 1) frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    }, { threshold: 0.6 })
    observer.observe(el)
    return () => { observer.disconnect(); cancelAnimationFrame(frame) }
  }, [value, duration])

  return <span ref={ref} className="ds-num">{shown}{suffix}</span>
}
