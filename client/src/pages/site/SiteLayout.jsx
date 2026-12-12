import { useContext, useEffect, useRef, useState } from 'react'
import { AuthContext } from '../../context/AuthContext'
import { Icon } from '../../components/ui'
import { Link, useLocation } from '../../router'
import { CATEGORIES, CONTACT_EMAIL, FEATURES } from './siteContent'
import { useRevealAll } from './reveal'
import './site.css'

// ▼ EDIT: top navigation of the public site
const NAV = [
  { to: '/features', label: 'Features', mega: true },
  { to: '/how-it-works', label: 'How it works' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/about', label: 'About' },
  { to: '/contact', label: 'Contact' },
]

/**
 * Shell for every public page: header (transparent over a dark hero, solid
 * once scrolled), the Features mega-menu, a mobile drawer, the footer and a
 * back-to-top button.
 *
 * `overHero` pages start with a dark full-bleed hero, so the header begins
 * transparent with light text; other pages get the solid header from the start.
 */
export default function SiteLayout({ children, overHero = true }) {
  const { user } = useContext(AuthContext)
  const { path } = useLocation()
  const [scrolled, setScrolled] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [megaOpen, setMegaOpen] = useState(false)
  const megaTimer = useRef(null)

  useRevealAll([path])

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // Close menus whenever the page changes.
  useEffect(() => { setMenuOpen(false); setMegaOpen(false) }, [path])

  // Escape closes the drawer / mega-menu; the drawer also locks page scroll.
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { setMenuOpen(false); setMegaOpen(false) } }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = menuOpen ? 'hidden' : ''
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [menuOpen])

  const openMega = () => { clearTimeout(megaTimer.current); setMegaOpen(true) }
  const closeMegaSoon = () => { clearTimeout(megaTimer.current); megaTimer.current = setTimeout(() => setMegaOpen(false), 140) }
  const isActive = (to) => path === to || path.startsWith(`${to}/`)
  const solid = scrolled || !overHero || menuOpen

  return (
    <div className="site">
      <a className="ds-skip-link" href="#main">Skip to main content</a>

      <header className={`site-nav${solid ? ' is-solid' : ''}`}>
        <div className="site-nav__inner">
          <Link to="/" className="site-brand" aria-label="BuildSite 360 home">
            <span className="site-brand__logo" aria-hidden="true"><Icon name="hard-hat" size={20} /></span>
            <span>BuildSite<span className="site-brand__accent">&nbsp;360</span></span>
          </Link>

          <nav className="site-nav__links" aria-label="Main">
            {NAV.map((n) => n.mega ? (
              <div key={n.to} className={`site-nav__mega-wrap${megaOpen ? ' is-open' : ''}`} onMouseEnter={openMega} onMouseLeave={closeMegaSoon}>
                <Link to={n.to} className={`site-nav__link${isActive(n.to) ? ' is-active' : ''}`}>{n.label}</Link>
                <button type="button" className="site-nav__caret" aria-label="Show all features" aria-expanded={megaOpen} onClick={() => setMegaOpen((o) => !o)}>
                  <Icon name="chevron-down" size={15} />
                </button>
                <div className="site-mega" onFocus={openMega} onBlur={closeMegaSoon}>
                  <div className="site-mega__grid">
                    {CATEGORIES.map((c) => (
                      <div key={c.id} className="site-mega__col">
                        <p className="site-mega__heading">{c.label}</p>
                        {FEATURES.filter((f) => f.category === c.id).map((f) => (
                          <Link key={f.slug} to={`/features/${f.slug}`} className="site-mega__item">
                            <span className="site-mega__icon" aria-hidden="true"><Icon name={f.icon} size={17} /></span>
                            <span><strong>{f.title}</strong><small>{f.tagline}</small></span>
                          </Link>
                        ))}
                      </div>
                    ))}
                  </div>
                  <Link to="/features" className="site-mega__all">See all features <Icon name="arrow-right" size={15} /></Link>
                </div>
              </div>
            ) : (
              <Link key={n.to} to={n.to} className={`site-nav__link${isActive(n.to) ? ' is-active' : ''}`}>{n.label}</Link>
            ))}
          </nav>

          <div className="site-nav__actions">
            {user ? (
              <Link to="/app" className="site-btn site-btn--gold site-btn--sm">Dashboard <Icon name="arrow-right" size={15} /></Link>
            ) : (
              <>
                <Link to="/login" className="site-nav__signin">Sign in</Link>
                <Link to="/register" className="site-btn site-btn--gold site-btn--sm">Get started</Link>
              </>
            )}
            <button
              type="button"
              className="site-nav__toggle"
              aria-expanded={menuOpen}
              aria-controls="site-drawer"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <Icon name={menuOpen ? 'x' : 'menu'} size={22} />
            </button>
          </div>
        </div>

        <div id="site-drawer" className={`site-drawer${menuOpen ? ' is-open' : ''}`} hidden={!menuOpen}>
          {NAV.map((n) => <Link key={n.to} to={n.to} className="site-drawer__link">{n.label}<Icon name="chevron-right" size={18} /></Link>)}
          <p className="site-drawer__heading">Features</p>
          <div className="site-drawer__features">
            {FEATURES.map((f) => (
              <Link key={f.slug} to={`/features/${f.slug}`} className="site-drawer__feature">
                <Icon name={f.icon} size={16} />{f.title}
              </Link>
            ))}
          </div>
          <div className="site-drawer__cta">
            {user ? (
              <Link to="/app" className="site-btn site-btn--gold">Go to dashboard</Link>
            ) : (
              <>
                <Link to="/register" className="site-btn site-btn--gold">Get started free</Link>
                <Link to="/login" className="site-btn site-btn--ghost">Sign in</Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main">{children}</main>

      <SiteFooter />
      <BackToTop />
    </div>
  )
}

function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__brand">
          <Link to="/" className="site-brand">
            <span className="site-brand__logo" aria-hidden="true"><Icon name="hard-hat" size={20} /></span>
            <span>BuildSite<span className="site-brand__accent">&nbsp;360</span></span>
          </Link>
          <p>Construction site intelligence: live cameras, AI safety detection, face-recognition attendance, estimates and reports in one platform.</p>
          <a className="site-footer__mail" href={`mailto:${CONTACT_EMAIL}`}><Icon name="mail" size={16} />{CONTACT_EMAIL}</a>
        </div>
        <div className="site-footer__col">
          <p className="site-footer__heading">AI and site</p>
          {FEATURES.filter((f) => f.category === 'AI' || f.category === 'Site').map((f) => <Link key={f.slug} to={`/features/${f.slug}`}>{f.title}</Link>)}
        </div>
        <div className="site-footer__col">
          <p className="site-footer__heading">Management</p>
          {FEATURES.filter((f) => f.category === 'Management' || f.category === 'Collaboration').map((f) => <Link key={f.slug} to={`/features/${f.slug}`}>{f.title}</Link>)}
        </div>
        <div className="site-footer__col">
          <p className="site-footer__heading">Company</p>
          <Link to="/about">About the project</Link>
          <Link to="/how-it-works">How it works</Link>
          <Link to="/pricing">Pricing</Link>
          <Link to="/contact">Contact</Link>
        </div>
        <div className="site-footer__col">
          <p className="site-footer__heading">Account</p>
          <Link to="/login">Sign in</Link>
          <Link to="/register">Create an account</Link>
          <Link to="/features">All features</Link>
        </div>
      </div>
      <div className="site-footer__bottom">
        <p>© {new Date().getFullYear()} BuildSite 360 · Final Year Project, Department of Computer Science, Air University Islamabad</p>
        <p className="site-footer__credit">Site photography: Pexels (placeholders)</p>
      </div>
    </footer>
  )
}

function BackToTop() {
  const [show, setShow] = useState(false)
  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 700)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return (
    <button
      type="button"
      className={`site-top${show ? ' is-shown' : ''}`}
      aria-label="Back to top"
      tabIndex={show ? 0 : -1}
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
    >
      <Icon name="chevron-down" size={20} />
    </button>
  )
}

/** Dark page header for inner pages: photo background, breadcrumb, title. */
export function PageHero({ eyebrow, title, text, image, crumbs = [], children }) {
  return (
    <section className="site-pagehero">
      {image && <img className="site-pagehero__img" src={image} alt="" aria-hidden="true" />}
      <div className="site-pagehero__scrim" aria-hidden="true" />
      <div className="site-container site-pagehero__inner">
        {crumbs.length > 0 && (
          <nav className="site-crumbs" aria-label="Breadcrumb">
            <Link to="/">Home</Link>
            {crumbs.map((c, i) => (
              <span key={c.label}>
                <Icon name="chevron-right" size={13} />
                {c.to && i < crumbs.length - 1 ? <Link to={c.to}>{c.label}</Link> : <span aria-current="page">{c.label}</span>}
              </span>
            ))}
          </nav>
        )}
        {eyebrow && <p className="site-eyebrow site-anim-up">{eyebrow}</p>}
        <h1 className="site-anim-up site-anim-d1">{title}</h1>
        {text && <p className="site-pagehero__text site-anim-up site-anim-d2">{text}</p>}
        {children && <div className="site-anim-up site-anim-d3">{children}</div>}
      </div>
    </section>
  )
}

/** Closing call-to-action band used at the bottom of every page. */
export function CtaBand({ title = 'See your site the way your engineers do.', text = 'Create a free account and set up your first project in minutes.' }) {
  const { user } = useContext(AuthContext)
  return (
    <section className="site-cta">
      <div className="site-container site-cta__inner reveal">
        <div>
          <h2>{title}</h2>
          <p>{text}</p>
        </div>
        <div className="site-cta__actions">
          {user
            ? <Link to="/app" className="site-btn site-btn--dark">Open dashboard <Icon name="arrow-right" size={17} /></Link>
            : <Link to="/register" className="site-btn site-btn--dark">Get started free <Icon name="arrow-right" size={17} /></Link>}
          <Link to="/contact" className="site-btn site-btn--outline-dark">Talk to us</Link>
        </div>
      </div>
    </section>
  )
}
