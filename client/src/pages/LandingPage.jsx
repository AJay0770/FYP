import { useContext, useEffect, useState } from 'react'
import api from '../api/axios'
import { AuthContext } from '../context/AuthContext'
import { Button, Icon } from '../components/ui'
import MediaBanner from '../components/MediaBanner'
import { HERO_POSTER, HERO_VIDEO } from '../utils/projectMedia'
import { formatPKR } from '../utils/format'
import { Link, navigate } from '../router'
import './LandingPage.css'

// ▼ EDIT: landing page copy (features, steps, roles)
const FEATURES = [
  { icon: 'clipboard-list', title: 'Site monitoring & daily updates', text: 'Engineers post progress with photos and video; clients follow along without phone calls.' },
  { icon: 'calculator', title: 'BOQ-based estimation & budget control', text: 'Build the estimate line by line from a Bill of Quantities, then track it against the client budget.' },
  { icon: 'package', title: 'Material tracking', text: 'Log deliveries and consumption. Consumption above what was received is flagged as a discrepancy.' },
  { icon: 'cctv', title: 'Live cameras', text: 'Watch every site camera from one screen and record clips straight into the project media library.' },
  { icon: 'shield-alert', title: 'AI PPE safety detection', text: 'Helmet and vest violations are detected on live feeds and raised as real-time alerts.' },
  { icon: 'user-check', title: 'Facial-recognition attendance', text: 'Workers check in by face at the site entrance - no cards, no paper registers.' },
  { icon: 'message-square', title: 'Real-time project chat', text: 'One conversation per project for admins, engineers and the client, with file sharing.' },
  { icon: 'file-text', title: 'Automated PDF reports', text: 'Daily and weekly reports are generated and emailed automatically.' },
]

const STEPS = [
  { title: 'Set up the project', text: 'Add the site, the client and your engineers. Cameras can be connected in minutes.' },
  { title: 'Estimate from a BOQ', text: 'Describe the land, rooms and structure, review the suggested quantities, and finalize the estimate.' },
  { title: 'Run the site', text: 'Daily updates, materials, attendance and AI safety alerts flow in from the field.' },
  { title: 'Stay on budget', text: 'Actual spend is compared with the estimate and the client budget, with warnings before overruns.' },
]

const ROLES = [
  { icon: 'shield-check', role: 'Admin', points: ['Every project and user', 'Invite engineers', 'Approve and finalize estimates', 'Billing and plan'] },
  { icon: 'hard-hat', role: 'Engineer', points: ['Assigned projects', 'Daily updates and materials', 'BOQ, quantities and prices', 'Cameras, safety and attendance'] },
  { icon: 'building-2', role: 'Client', points: ['Their own projects', 'Progress, media and chat', 'Set the client budget', 'Estimate vs actual dashboard'] },
]

// Shown if the public plan list can't be loaded. Mirrors server/src/routes/billing.js.
const FALLBACK_PLANS = [
  { plan: 'BASIC', price: 5000, currency: 'PKR', projectLimit: 5 },
  { plan: 'PRO', price: 15000, currency: 'PKR', projectLimit: 20 },
  { plan: 'ENTERPRISE', price: 40000, currency: 'PKR', projectLimit: 'unlimited' },
]

const NAV = [
  { href: '#features', label: 'Features' },
  { href: '#how-it-works', label: 'How it works' },
  { href: '#pricing', label: 'Pricing' },
  { href: '#contact', label: 'Contact' },
]

export default function LandingPage() {
  const { user } = useContext(AuthContext)
  const [menuOpen, setMenuOpen] = useState(false)
  const [plans, setPlans] = useState(FALLBACK_PLANS)

  useEffect(() => {
    api.get('/billing/plans').then((res) => Array.isArray(res.data) && res.data.length && setPlans(res.data)).catch(() => {})
  }, [])

  // Smooth in-page scrolling only on this page, and never for reduced-motion users (tokens.css handles that).
  useEffect(() => {
    const root = document.documentElement
    const previous = root.style.scrollBehavior
    root.style.scrollBehavior = 'smooth'
    return () => { root.style.scrollBehavior = previous }
  }, [])

  const primaryCta = user
    ? <Button size="lg" iconRight="arrow-right" onClick={() => navigate('/app')}>Go to dashboard</Button>
    : <Button size="lg" iconRight="arrow-right" onClick={() => navigate('/register')}>Get started</Button>

  return (
    <div className="landing">
      <a className="ds-skip-link" href="#main">Skip to main content</a>

      {/* ▼ EDIT: landing navbar */}
      <header className="landing-nav">
        <div className="landing-nav__inner">
          <a href="#top" className="landing-nav__brand" aria-label="BuildSite 360 home">
            <span className="landing-nav__logo" aria-hidden="true"><Icon name="hard-hat" size={20} /></span>
            BuildSite&nbsp;360
          </a>
          <nav className={`landing-nav__links${menuOpen ? ' is-open' : ''}`} id="landing-menu" aria-label="Page sections">
            {NAV.map((n) => <a key={n.href} href={n.href} onClick={() => setMenuOpen(false)}>{n.label}</a>)}
            {!user && <Link to="/register" className="landing-nav__signup landing-nav__signup--menu">Sign up</Link>}
          </nav>
          <div className="landing-nav__actions">
            {user ? (
              <Button size="sm" onClick={() => navigate('/app')}>Go to dashboard</Button>
            ) : (
              <>
                <Link to="/register" className="landing-nav__signup">Sign up</Link>
                <Button size="sm" onClick={() => navigate('/login')}>Login</Button>
              </>
            )}
            <button
              type="button"
              className="landing-nav__toggle"
              aria-expanded={menuOpen}
              aria-controls="landing-menu"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <Icon name={menuOpen ? 'x' : 'menu'} size={22} />
            </button>
          </div>
        </div>
      </header>

      <main id="main">
        {/* ▼ EDIT: hero */}
        <section id="top" className="landing-hero">
          <MediaBanner videoSrc={HERO_VIDEO} poster={HERO_POSTER} className="landing-hero__banner">
            <div className="landing-hero__content">
              <div className="ds-eyebrow">Construction site intelligence</div>
              <h1>Less paperwork. More building.</h1>
              <p>
                BuildSite 360 takes the daily load off construction companies: estimates, budgets, materials,
                cameras, safety and attendance for every site, in one place.
              </p>
              <div className="landing-hero__cta">
                {primaryCta}
                {!user && <Button size="lg" variant="secondary" onClick={() => navigate('/login')}>Login</Button>}
              </div>
            </div>
          </MediaBanner>
        </section>

        <section id="features" className="landing-section" aria-labelledby="features-title">
          <div className="landing-section__head">
            <div className="ds-eyebrow">Features</div>
            <h2 id="features-title">Everything a site needs, from estimate to handover</h2>
          </div>
          <ul className="landing-features">
            {FEATURES.map((f) => (
              <li key={f.title} className="landing-feature">
                <span className="landing-feature__icon" aria-hidden="true"><Icon name={f.icon} size={20} /></span>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="how-it-works" className="landing-section landing-section--dark" aria-labelledby="how-title">
          <div className="landing-section__head">
            <div className="ds-eyebrow">How it works</div>
            <h2 id="how-title">Four steps from first estimate to final bill</h2>
          </div>
          <ol className="landing-steps">
            {STEPS.map((s, i) => (
              <li key={s.title} className="landing-step">
                <span className="landing-step__num" aria-hidden="true">{i + 1}</span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="roles" className="landing-section" aria-labelledby="roles-title">
          <div className="landing-section__head">
            <div className="ds-eyebrow">Built for the whole team</div>
            <h2 id="roles-title">The right view for every role</h2>
          </div>
          <div className="landing-roles">
            {ROLES.map((r) => (
              <article key={r.role} className="landing-role">
                <span className="landing-feature__icon" aria-hidden="true"><Icon name={r.icon} size={20} /></span>
                <h3>{r.role}</h3>
                <ul>{r.points.map((p) => <li key={p}><Icon name="check" size={15} />{p}</li>)}</ul>
              </article>
            ))}
          </div>
        </section>

        <section id="pricing" className="landing-section landing-section--muted" aria-labelledby="pricing-title">
          <div className="landing-section__head">
            <div className="ds-eyebrow">Pricing</div>
            <h2 id="pricing-title">Simple monthly plans</h2>
            <p>Every plan includes all features. Plans differ by how many projects can run at once.</p>
          </div>
          <div className="landing-pricing">
            {plans.map((p) => (
              <article key={p.plan} className={`landing-plan${p.plan === 'PRO' ? ' landing-plan--featured' : ''}`}>
                {p.plan === 'PRO' && <span className="landing-plan__tag">Most popular</span>}
                <h3>{p.plan.charAt(0) + p.plan.slice(1).toLowerCase()}</h3>
                <p className="landing-plan__price"><span className="ds-num">{formatPKR(p.price)}</span><span> / month</span></p>
                <p className="landing-plan__limit">
                  {p.projectLimit === 'unlimited' ? 'Unlimited open projects' : `Up to ${p.projectLimit} open projects`}
                </p>
              </article>
            ))}
          </div>
        </section>

        <section id="contact" className="landing-cta" aria-labelledby="contact-title">
          <h2 id="contact-title">Ready to take the load off your sites?</h2>
          <p>Create an account in a minute, or get in touch and we'll walk you through it.</p>
          <div className="landing-hero__cta">
            {primaryCta}
            <a className="ds-btn ds-btn--secondary ds-btn--lg" href="mailto:hello@buildsite360.example">
              <span className="ds-btn__label"><Icon name="mail" size={20} />Contact us</span>
            </a>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer__inner">
          <span className="landing-nav__brand"><span className="landing-nav__logo" aria-hidden="true"><Icon name="hard-hat" size={18} /></span>BuildSite&nbsp;360</span>
          <nav aria-label="Footer">
            {NAV.map((n) => <a key={n.href} href={n.href}>{n.label}</a>)}
            <Link to="/login">Login</Link>
          </nav>
          <p className="landing-footer__copy">© {new Date().getFullYear()} BuildSite 360</p>
        </div>
      </footer>
    </div>
  )
}
