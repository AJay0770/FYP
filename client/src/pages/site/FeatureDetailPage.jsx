import { Icon } from '../../components/ui'
import { Link } from '../../router'
import SiteLayout, { CtaBand, PageHero } from './SiteLayout'
import { BrowserFrame, FeatureCard, SectionHead, screenFor } from './parts'
import { FEATURES, featureBySlug, inSentence } from './siteContent'
import NotFoundPage from './NotFoundPage'

/** /features/<slug>: the detailed page each feature card links to. */
export default function FeatureDetailPage({ slug }) {
  const feature = featureBySlug(slug)
  if (!feature) return <NotFoundPage />

  const index = FEATURES.indexOf(feature)
  const prev = FEATURES[(index - 1 + FEATURES.length) % FEATURES.length]
  const next = FEATURES[(index + 1) % FEATURES.length]
  // Same category first, then the rest, so "related" is actually related.
  const related = [
    ...FEATURES.filter((f) => f.category === feature.category && f.slug !== slug),
    ...FEATURES.filter((f) => f.category !== feature.category),
  ].slice(0, 3)

  return (
    <SiteLayout>
      <PageHero
        eyebrow={feature.category === 'AI' ? 'AI powered feature' : 'Feature'}
        title={feature.title}
        text={feature.tagline}
        image={feature.image}
        crumbs={[{ label: 'Features', to: '/features' }, { label: feature.title }]}
      >
        <div className="site-pagehero__cta">
          <Link to="/register" className="site-btn site-btn--gold">Try it free <Icon name="arrow-right" size={16} /></Link>
          <a href="#overview" className="site-btn site-btn--glass">See how it works</a>
        </div>
      </PageHero>

      <div className="site-container">
        <dl className="fd-facts">
          {feature.facts.map((f, i) => (
            <div key={f.label} className="reveal" style={{ '--d': `${i * 90}ms` }}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <section id="overview" className="site-section">
        <div className="site-container fd-overview">
          <div className="fd-overview__copy reveal reveal--left">
            <p className="site-eyebrow">Overview</p>
            <h2>What it does</h2>
            <p className="fd-lead">{feature.intro}</p>
            {feature.note && <p className="fd-note"><Icon name="info" size={17} />{feature.note}</p>}
          </div>
          <div className="reveal reveal--right">
            <BrowserFrame src={screenFor(feature.slug)} alt={`${feature.title} screen in BuildSite 360`} />
            <p className="fd-caption">The real {inSentence(feature.title)} screen, with demo data.</p>
          </div>
        </div>
      </section>

      <section className="site-section site-section--muted">
        <div className="site-container">
          <SectionHead eyebrow="Highlights" title="Built for how sites really work" center />
          <div className="fd-highlights">
            {feature.highlights.map((h, i) => (
              <article key={h.title} className="fd-highlight reveal" style={{ '--d': `${i * 80}ms` }}>
                <span className="site-fcard__icon" aria-hidden="true"><Icon name={h.icon} size={22} /></span>
                <h3>{h.title}</h3>
                <p>{h.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section">
        <div className="site-container fd-flow">
          <SectionHead eyebrow="Step by step" title="How it works" />
          <ol className="fd-timeline">
            {feature.steps.map((s, i) => (
              <li key={s} className="reveal" style={{ '--d': `${i * 100}ms` }}>
                <span className="fd-timeline__num">{i + 1}</span>
                <p>{s}</p>
              </li>
            ))}
          </ol>
          <aside className="fd-roles reveal">
            <h3><Icon name="users" size={18} />Who uses it</h3>
            <ul className="site-checklist">{feature.roles.map((r) => <li key={r}><Icon name="check" size={16} />{r}</li>)}</ul>
            <Link to="/features" className="site-link-arrow">Compare access by role <Icon name="arrow-right" size={15} /></Link>
          </aside>
        </div>
      </section>

      <section className="site-section site-section--muted">
        <div className="site-container">
          <SectionHead eyebrow="Keep exploring" title="Works hand in hand with" center />
          <div className="site-fgrid">
            {related.map((f, i) => <FeatureCard key={f.slug} feature={f} index={i} />)}
          </div>
          <nav className="fd-pager reveal" aria-label="More features">
            <Link to={`/features/${prev.slug}`} className="fd-pager__link">
              <Icon name="arrow-left" size={18} /><span><small>Previous</small>{prev.title}</span>
            </Link>
            <Link to={`/features/${next.slug}`} className="fd-pager__link fd-pager__link--next">
              <span><small>Next</small>{next.title}</span><Icon name="arrow-right" size={18} />
            </Link>
          </nav>
        </div>
      </section>

      <CtaBand title={`Put ${inSentence(feature.title)} to work on your site.`} />
    </SiteLayout>
  )
}
