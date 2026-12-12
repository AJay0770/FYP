import { useContext } from 'react'
import { AuthContext } from '../context/AuthContext'
import { Icon } from '../components/ui'
import MediaBanner from '../components/MediaBanner'
import { HERO_POSTER, HERO_VIDEO } from '../utils/projectMedia'
import { Link } from '../router'
import SiteLayout, { CtaBand } from './site/SiteLayout'
import { BrowserFrame, FeatureCard, Faq, PhoneFrame, PlanCards, SectionHead, screenFor, usePlans } from './site/parts'
import { CountUp } from './site/reveal'
import { FAQ, FEATURES, PROCESS, ROLES, STATS, TECH, featureBySlug, inSentence } from './site/siteContent'

// ▼ EDIT: trust & security points (each one is true of the current code)
const TRUST = [
  { icon: 'shield-check', title: 'Role-based access', text: 'Admin, engineer and client permissions, checked on the server for every request.' },
  { icon: 'lock', title: 'Hashed passwords', text: 'bcrypt-hashed passwords, verified email addresses and signed session tokens.' },
  { icon: 'eye-off', title: 'Biometric privacy', text: 'Face embeddings are never returned by the API or shown in the app.' },
  { icon: 'cctv', title: 'Private camera links', text: 'Camera addresses and passwords stay on the server; streams are relayed.' },
  { icon: 'layers', title: 'Isolated AI service', text: 'The AI service only talks to our own server, over a shared-secret channel.' },
  { icon: 'folder-kanban', title: 'Per-project data', text: 'People only ever see the projects they belong to.' },
]

const SPOTLIGHT = ['safety-detection', 'attendance']

export default function LandingPage() {
  const { user } = useContext(AuthContext)
  const plans = usePlans()

  return (
    <SiteLayout>
      {/* ▼ EDIT: hero */}
      <MediaBanner videoSrc={HERO_VIDEO} poster={HERO_POSTER} className="home-hero">
        <div className="site-container home-hero__inner">
          <div className="home-hero__copy">
            <p className="site-eyebrow site-anim-up"><span className="home-hero__pulse" aria-hidden="true" />Construction site intelligence</p>
            <h1 className="site-anim-up site-anim-d1">Every site. Every worker. <span className="site-gold-text">One live view.</span></h1>
            <p className="home-hero__lead site-anim-up site-anim-d2">
              BuildSite 360 brings live cameras, AI safety detection, face-recognition attendance, estimates and reports into one
              platform, so clients see progress and companies keep control without driving to every site.
            </p>
            <div className="home-hero__cta site-anim-up site-anim-d3">
              {user
                ? <Link to="/app" className="site-btn site-btn--gold site-btn--lg">Go to dashboard <Icon name="arrow-right" size={18} /></Link>
                : <Link to="/register" className="site-btn site-btn--gold site-btn--lg">Get started free <Icon name="arrow-right" size={18} /></Link>}
              <Link to="/features" className="site-btn site-btn--glass site-btn--lg">Explore features</Link>
            </div>
            <ul className="home-hero__checks site-anim-up site-anim-d4">
              <li><Icon name="circle-check" size={17} />Works with ordinary IP cameras</li>
              <li><Icon name="circle-check" size={17} />Built for Pakistani contractors (PKR)</li>
              <li><Icon name="circle-check" size={17} />Runs in any browser, on any phone</li>
            </ul>
          </div>

          <div className="home-hero__visual site-anim-scale" aria-label="BuildSite 360 product preview">
            <BrowserFrame src={screenFor('dashboard')} alt="BuildSite 360 dashboard with projects, budgets and recent safety alerts" className="home-hero__browser" />
            <PhoneFrame src={screenFor('phone-live')} alt="Live camera view on a phone" className="home-hero__phone" />
            <div className="home-float home-float--alert" aria-hidden="true">
              <span className="home-float__icon home-float__icon--danger"><Icon name="shield-alert" size={18} /></span>
              <span><strong>No hard hat detected</strong><small>Work area camera · just now</small></span>
            </div>
            <div className="home-float home-float--checkin" aria-hidden="true">
              <span className="home-float__icon home-float__icon--success"><Icon name="user-check" size={18} /></span>
              <span><strong>Ali Hassan checked in</strong><small>Face match · 08:02</small></span>
            </div>
          </div>
        </div>
        <a href="#platform" className="home-hero__scroll" aria-label="Scroll to features"><Icon name="chevron-down" size={22} /></a>
      </MediaBanner>

      {/* ▼ EDIT: technology marquee */}
      <section className="home-marquee" aria-label="Built with">
        <p>Built with</p>
        <div className="home-marquee__track">
          <div className="home-marquee__row">
            {[...TECH, ...TECH].map((t, i) => <span key={`${t}-${i}`} aria-hidden={i >= TECH.length}>{t}</span>)}
          </div>
        </div>
      </section>

      {/* ▼ EDIT: stats */}
      <section className="home-stats" aria-label="BuildSite 360 at a glance">
        <div className="site-container home-stats__grid">
          {STATS.map((s, i) => (
            <div key={s.label} className="home-stat reveal" style={{ '--d': `${i * 90}ms` }}>
              <p className="home-stat__value"><CountUp value={s.value} suffix={s.suffix} /></p>
              <p className="home-stat__label">{s.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ▼ EDIT: platform grid */}
      <section id="platform" className="site-section">
        <div className="site-container">
          <SectionHead
            eyebrow="The platform"
            title="Everything a construction site needs, connected"
            text="Nine modules that share one project, one team and one source of truth. Pick any of them to see how it works."
            center
          />
          <div className="site-fgrid">
            {FEATURES.map((f, i) => <FeatureCard key={f.slug} feature={f} index={i} />)}
          </div>
          <div className="site-center-link reveal">
            <Link to="/features" className="site-link-arrow">Compare all features <Icon name="arrow-right" size={16} /></Link>
          </div>
        </div>
      </section>

      {/* ▼ EDIT: AI spotlight */}
      <section className="site-section site-section--dark">
        <div className="site-container">
          <SectionHead
            eyebrow="AI on site"
            title="Two AI models that work while you are not there"
            text="Computer vision runs on your existing camera feeds. No wearables, no special hardware."
            light
          />
          {SPOTLIGHT.map((slug, i) => {
            const f = featureBySlug(slug)
            return (
              <div key={slug} className={`home-spot${i % 2 ? ' home-spot--flip' : ''}`}>
                <div className="home-spot__media reveal reveal--left">
                  <BrowserFrame src={screenFor(slug)} alt={`${f.title} in BuildSite 360`} />
                </div>
                <div className="home-spot__copy reveal reveal--right">
                  <span className="site-fcard__icon site-fcard__icon--dark" aria-hidden="true"><Icon name={f.icon} size={22} /></span>
                  <h3>{f.title}</h3>
                  <p>{f.intro}</p>
                  <ul className="site-checklist site-checklist--light">
                    {f.highlights.slice(0, 3).map((h) => <li key={h.title}><Icon name="check" size={16} /><span><strong>{h.title}.</strong> {h.text}</span></li>)}
                  </ul>
                  <Link to={`/features/${slug}`} className="site-btn site-btn--gold">How {inSentence(f.title)} works <Icon name="arrow-right" size={16} /></Link>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* ▼ EDIT: process */}
      <section className="site-section">
        <div className="site-container">
          <SectionHead eyebrow="How it works" title="From first estimate to final report" center />
          <ol className="site-steps">
            {PROCESS.map((s, i) => (
              <li key={s.title} className="site-step reveal" style={{ '--d': `${i * 110}ms` }}>
                <span className="site-step__num">{String(i + 1).padStart(2, '0')}</span>
                <span className="site-step__icon" aria-hidden="true"><Icon name={s.icon} size={22} /></span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
          <div className="site-center-link reveal">
            <Link to="/how-it-works" className="site-link-arrow">Walk through a day on site <Icon name="arrow-right" size={16} /></Link>
          </div>
        </div>
      </section>

      {/* ▼ EDIT: roles */}
      <section className="site-section site-section--muted">
        <div className="site-container">
          <SectionHead eyebrow="Built for the whole team" title="The right view for every role" center />
          <div className="site-roles">
            {ROLES.map((r, i) => (
              <article key={r.role} className="site-role reveal" style={{ '--d': `${i * 100}ms` }}>
                <span className="site-fcard__icon" aria-hidden="true"><Icon name={r.icon} size={22} /></span>
                <h3>{r.role}</h3>
                <p>{r.text}</p>
                <ul className="site-checklist">{r.points.map((p) => <li key={p}><Icon name="check" size={16} />{p}</li>)}</ul>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ▼ EDIT: trust */}
      <section className="site-section">
        <div className="site-container home-trust">
          <SectionHead
            eyebrow="Trust and security"
            title="Site data is sensitive. We treat it that way."
            text="Faces, camera feeds and budgets deserve more than a login screen. These protections are built into the platform."
          />
          <div className="home-trust__grid">
            {TRUST.map((t, i) => (
              <div key={t.title} className="home-trust__item reveal" style={{ '--d': `${i * 60}ms` }}>
                <Icon name={t.icon} size={20} />
                <div><h3>{t.title}</h3><p>{t.text}</p></div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ▼ EDIT: pricing teaser */}
      <section className="site-section site-section--muted">
        <div className="site-container">
          <SectionHead eyebrow="Pricing" title="Simple monthly plans in PKR" text="Every plan includes every module. Plans differ only by how many projects run at once." center />
          <PlanCards plans={plans} />
          <div className="site-center-link reveal">
            <Link to="/pricing" className="site-link-arrow">Compare plans in detail <Icon name="arrow-right" size={16} /></Link>
          </div>
        </div>
      </section>

      {/* ▼ EDIT: FAQ */}
      <section className="site-section">
        <div className="site-container site-narrow">
          <SectionHead eyebrow="Questions" title="Frequently asked" center />
          <Faq items={FAQ} />
          <p className="site-muted-center reveal">Still curious? <Link to="/contact">Get in touch</Link> or read <Link to="/about">about the project</Link>.</p>
        </div>
      </section>

      <CtaBand />
    </SiteLayout>
  )
}
