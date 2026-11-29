import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Open/close state for a top-bar menu: closes on an outside click or Escape,
 * and returns focus to the trigger (marked data-popover-trigger) on Escape so
 * keyboard users are not dropped at the top of the page.
 */
export default function usePopover() {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      ref.current?.querySelector('[data-popover-trigger]')?.focus()
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const close = useCallback(() => setOpen(false), [])
  const toggle = useCallback(() => setOpen((o) => !o), [])
  return { open, setOpen, close, toggle, ref }
}
