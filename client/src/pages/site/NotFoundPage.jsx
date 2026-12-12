import { Icon } from '../../components/ui'
import { Link } from '../../router'
import SiteLayout from './SiteLayout'
import { FEATURES } from './siteContent'

export default function NotFoundPage() {
  return (
    <SiteLayout overHero={false}>
      <section className="site-404">
        <div className="site-container site-narrow">
          <p className="site-404__code site-anim-scale" aria-hidden="true">404</p>
          <h1 className="site-anim-up">This page is still under construction</h1>
          <p className="site-anim-up site-anim-d1">We couldn't find the page you were looking for. It may have moved, or the link may be mistyped.</p>
          <div className="site-404__cta site-anim-up site-anim-d2">
            <Link to="/" className="site-btn site-btn--gold"><Icon name="arrow-left" size={16} />Back to home</Link>
            <Link to="/features" className="site-btn site-btn--light">Browse features</Link>
          </div>
          <div className="site-404__links site-anim-up site-anim-d3">
            {FEATURES.slice(0, 6).map((f) => <Link key={f.slug} to={`/features/${f.slug}`}><Icon name={f.icon} size={15} />{f.title}</Link>)}
          </div>
        </div>
      </section>
    </SiteLayout>
  )
}
