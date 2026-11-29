import { useEffect, useRef, useState } from 'react'
import Sidebar from './Sidebar'
import TopBar from './TopBar'
import './layout.css'

const COLLAPSE_KEY = 'bs360.sidebarCollapsed'
const DRAWER_QUERY = '(max-width: 1023px)'

// A layout preference only - never auth state (that stays in memory).
function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === '1'
  } catch {
    return false
  }
}

function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mql = window.matchMedia(query)
    const onChange = () => setMatches(mql.matches)
    onChange()
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [query])
  return matches
}

/**
 * Signed-in layout: sidebar + sticky top bar + content. Below 1024px the
 * sidebar becomes an off-canvas drawer opened from the top bar.
 */
export default function AppShell({ sidebarProps, topBarProps, children }) {
  const isDrawer = useMediaQuery(DRAWER_QUERY)
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [navOpen, setNavOpen] = useState(false)
  const sidebarRef = useRef(null)
  const menuReturnRef = useRef(null)

  const toggleCollapsed = () => {
    const next = !collapsed
    setCollapsed(next)
    try {
      localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0')
    } catch {
      /* storage blocked: the preference just won't persist */
    }
  }

  useEffect(() => {
    if (!isDrawer) setNavOpen(false)
  }, [isDrawer])

  // Drawer: Escape closes, focus moves in on open and back to the menu button on close.
  useEffect(() => {
    if (!navOpen) return undefined
    menuReturnRef.current = document.activeElement
    sidebarRef.current?.querySelector('button')?.focus()
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setNavOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      menuReturnRef.current?.focus?.()
    }
  }, [navOpen])

  const onNavigate = (dest) => {
    setNavOpen(false)
    sidebarProps.onNavigate(dest)
  }

  const rail = collapsed && !isDrawer

  return (
    <div className={`app-shell${rail ? ' app-shell--rail' : ''}`}>
      <aside
        id="app-sidebar"
        ref={sidebarRef}
        className={`app-shell__sidebar${navOpen ? ' is-open' : ''}`}
        aria-label="Sidebar"
      >
        <Sidebar
          {...sidebarProps}
          onNavigate={onNavigate}
          collapsed={collapsed}
          onToggleCollapsed={toggleCollapsed}
          isDrawer={isDrawer}
        />
      </aside>
      {isDrawer && navOpen && <div className="app-shell__scrim" onClick={() => setNavOpen(false)} aria-hidden="true" />}

      <div className="app-shell__body">
        <TopBar {...topBarProps} navOpen={navOpen} onOpenNav={() => setNavOpen(true)} />
        <main id="main" className="app-main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  )
}
