/**
 * A deliberately tiny path router (no router library - see CLAUDE.md).
 *
 * Public pages need real URLs (`/`, `/login`, emailed `/verify-email?token=`
 * links), and a few admin pages need a typed URL to land on. Everything else
 * inside the signed-in app still switches views through state, as before.
 *
 * navigate() pushes a history entry and notifies subscribers; the browser's
 * back/forward buttons fire popstate, which is wired to the same notification.
 */
import { useEffect, useState } from 'react'

const EVENT = 'buildsite:navigate'

export function navigate(to, { replace = false } = {}) {
  if (to === window.location.pathname + window.location.search) return
  window.history[replace ? 'replaceState' : 'pushState']({}, '', to)
  window.dispatchEvent(new Event(EVENT))
}

function read() {
  return { path: window.location.pathname.replace(/\/+$/, '') || '/', query: new URLSearchParams(window.location.search) }
}

export function useLocation() {
  const [loc, setLoc] = useState(read)
  useEffect(() => {
    const update = () => setLoc(read())
    window.addEventListener('popstate', update)
    window.addEventListener(EVENT, update)
    return () => {
      window.removeEventListener('popstate', update)
      window.removeEventListener(EVENT, update)
    }
  }, [])
  return loc
}

/** An <a> that navigates in-app (keeps real hrefs for new-tab / accessibility). */
export function Link({ to, onClick, children, ...props }) {
  return (
    <a
      href={to}
      onClick={(e) => {
        onClick?.(e)
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
        e.preventDefault()
        navigate(to)
      }}
      {...props}
    >
      {children}
    </a>
  )
}
