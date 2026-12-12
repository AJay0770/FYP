import { useEffect, useState } from 'react'
import api from '../../api/axios'
import { Icon } from '../../components/ui'
import { formatPKR } from '../../utils/format'
import { Link } from '../../router'

export const screenFor = (slug) => `/media/screens/${slug}.jpg`

/** A real product screenshot inside a minimal browser window. */
export function BrowserFrame({ src, alt, url = 'app.buildsite360', className = '' }) {
  return (
    <figure className={`site-browser ${className}`}>
      <div className="site-browser__bar" aria-hidden="true">
        <span /><span /><span />
        <em><Icon name="lock" size={11} />{url}</em>
      </div>
      <img src={src} alt={alt} loading="lazy" decoding="async" />
    </figure>
  )
}

export function PhoneFrame({ src, alt, className = '' }) {
  return (
    <figure className={`site-phone ${className}`}>
      <span className="site-phone__notch" aria-hidden="true" />
      <img src={src} alt={alt} loading="lazy" decoding="async" />
    </figure>
  )
}

/** Feature summary card. The whole card is one link to the feature's page. */
export function FeatureCard({ feature, index = 0 }) {
  return (
    <Link to={`/features/${feature.slug}`} className="site-fcard reveal" style={{ '--d': `${(index % 3) * 80}ms` }}>
      <span className="site-fcard__icon" aria-hidden="true"><Icon name={feature.icon} size={22} /></span>
      <span className="site-fcard__tag">{feature.category === 'AI' ? 'AI powered' : feature.category}</span>
      <h3>{feature.title}</h3>
      <p>{feature.short}</p>
      <span className="site-fcard__more">Learn more <Icon name="arrow-right" size={15} /></span>
    </Link>
  )
}

// Shown if the public plan list can't be loaded. Mirrors server/src/routes/billing.js.
export const FALLBACK_PLANS = [
  { plan: 'BASIC', price: 5000, currency: 'PKR', projectLimit: 5 },
  { plan: 'PRO', price: 15000, currency: 'PKR', projectLimit: 20 },
  { plan: 'ENTERPRISE', price: 40000, currency: 'PKR', projectLimit: 'unlimited' },
]

export function usePlans() {
  const [plans, setPlans] = useState(FALLBACK_PLANS)
  useEffect(() => {
    api.get('/billing/plans').then((res) => Array.isArray(res.data) && res.data.length && setPlans(res.data)).catch(() => {})
  }, [])
  return plans
}

const PLAN_BLURB = {
  BASIC: 'For a small contractor running a few sites.',
  PRO: 'For growing companies with several active sites.',
  ENTERPRISE: 'For large firms with many sites at once.',
}

export function PlanCards({ plans }) {
  return (
    <div className="site-plans">
      {plans.map((p, i) => {
        const featured = p.plan === 'PRO'
        return (
          <article key={p.plan} className={`site-plan reveal${featured ? ' site-plan--featured' : ''}`} style={{ '--d': `${i * 90}ms` }}>
            {featured && <span className="site-plan__tag">Most popular</span>}
            <h3>{p.plan.charAt(0) + p.plan.slice(1).toLowerCase()}</h3>
            <p className="site-plan__blurb">{PLAN_BLURB[p.plan]}</p>
            <p className="site-plan__price"><span className="ds-num">{formatPKR(p.price)}</span><small> / month</small></p>
            <ul>
              <li><Icon name="check" size={16} />{p.projectLimit === 'unlimited' ? 'Unlimited open projects' : `Up to ${p.projectLimit} open projects`}</li>
              <li><Icon name="check" size={16} />Every module included</li>
              <li><Icon name="check" size={16} />AI safety and attendance</li>
              <li><Icon name="check" size={16} />Unlimited engineers and clients</li>
            </ul>
            <Link to="/register" className={`site-btn ${featured ? 'site-btn--gold' : 'site-btn--light'} site-btn--block`}>Start with {p.plan.charAt(0) + p.plan.slice(1).toLowerCase()}</Link>
          </article>
        )
      })}
    </div>
  )
}

/** Accessible accordion on native <details>, animated open in CSS. */
export function Faq({ items }) {
  return (
    <div className="site-faq">
      {items.map((item, i) => (
        <details key={item.q} className="site-faq__item reveal" style={{ '--d': `${i * 60}ms` }}>
          <summary>{item.q}<span className="site-faq__icon" aria-hidden="true"><Icon name="plus" size={18} /></span></summary>
          <p>{item.a}</p>
        </details>
      ))}
    </div>
  )
}

export function SectionHead({ eyebrow, title, text, center = false, light = false }) {
  return (
    <div className={`site-head reveal${center ? ' site-head--center' : ''}${light ? ' site-head--light' : ''}`}>
      {eyebrow && <p className="site-eyebrow">{eyebrow}</p>}
      <h2>{title}</h2>
      {text && <p className="site-head__text">{text}</p>}
    </div>
  )
}
