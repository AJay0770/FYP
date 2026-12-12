import { Icon } from '../../components/ui'
import { formatPKR } from '../../utils/format'
import { Link } from '../../router'
import SiteLayout, { CtaBand, PageHero } from './SiteLayout'
import { Faq, PlanCards, SectionHead, usePlans } from './parts'
import { FEATURES } from './siteContent'

const PRICING_FAQ = [
  { q: 'What counts as an open project?', a: 'Any project that is planning, active or on hold. Completed projects stay available to read but do not count toward the plan limit.' },
  { q: 'Do I pay per user?', a: 'No. Every plan includes as many engineers and clients as your projects need.' },
  { q: 'Are the AI features extra?', a: 'No. Safety detection and face-recognition attendance are part of every plan.' },
  { q: 'How do I pay?', a: 'Plans are paid monthly in PKR through Easypaisa from the Billing page. In this release payments run in Easypaisa\'s sandbox.' },
  { q: 'Can I change plans later?', a: 'Yes. An admin can move to a bigger plan from the Billing page; the new limit applies once the payment is confirmed.' },
]

export default function PricingPage() {
  const plans = usePlans()
  const label = (p) => p.plan.charAt(0) + p.plan.slice(1).toLowerCase()

  return (
    <SiteLayout>
      <PageHero
        eyebrow="Pricing"
        title="Simple plans in PKR"
        text="Every plan includes every module. Choose by how many projects you run at the same time."
        image="/media/site-5.jpg"
        crumbs={[{ label: 'Pricing' }]}
      />

      <section className="site-section">
        <div className="site-container">
          <PlanCards plans={plans} />
        </div>
      </section>

      <section className="site-section site-section--muted">
        <div className="site-container">
          <SectionHead eyebrow="Included in every plan" title="All nine modules, no add-ons" center />
          <div className="pricing-includes">
            {FEATURES.map((f, i) => (
              <Link key={f.slug} to={`/features/${f.slug}`} className="pricing-include reveal" style={{ '--d': `${(i % 3) * 70}ms` }}>
                <Icon name={f.icon} size={18} />{f.title}<Icon name="arrow-right" size={14} />
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section">
        <div className="site-container">
          <SectionHead eyebrow="Compare" title="Plans side by side" center />
          <div className="site-table-wrap reveal">
            <table className="site-table site-table--center">
              <thead>
                <tr><th scope="col">&nbsp;</th>{plans.map((p) => <th key={p.plan} scope="col">{label(p)}</th>)}</tr>
              </thead>
              <tbody>
                <tr><th scope="row">Monthly price</th>{plans.map((p) => <td key={p.plan} className="ds-num">{formatPKR(p.price)}</td>)}</tr>
                <tr><th scope="row">Open projects</th>{plans.map((p) => <td key={p.plan}>{p.projectLimit === 'unlimited' ? 'Unlimited' : p.projectLimit}</td>)}</tr>
                {['All nine modules', 'AI safety detection', 'Face-recognition attendance', 'Unlimited engineers and clients', 'Daily and weekly PDF reports'].map((row) => (
                  <tr key={row}><th scope="row">{row}</th>{plans.map((p) => <td key={p.plan} className="is-full"><Icon name="check" size={17} /><span className="sr-only">Included</span></td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="site-section site-section--muted">
        <div className="site-container site-narrow">
          <SectionHead eyebrow="Questions" title="About plans and billing" center />
          <Faq items={PRICING_FAQ} />
        </div>
      </section>

      <CtaBand title="Start with the plan that fits today." text="Create an account, set up a project, and choose a plan when you are ready." />
    </SiteLayout>
  )
}
