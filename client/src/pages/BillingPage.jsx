import { useEffect, useState } from 'react'
import api from '../api/axios'
import { Badge, Button, Card, ErrorState, Icon, PageHeader, ProgressBar, Skeleton, statusVariant } from '../components/ui'
import { formatDate, formatInt, statusLabel } from '../utils/format'

// Plan prices come with their own currency code from the API (PKR today).
function formatPrice(amount, currency) {
  try {
    return new Intl.NumberFormat('en-PK', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount)
  } catch {
    return `${Number(amount).toLocaleString()} ${currency}`
  }
}

const providerLabel = (p) => (p === 'EASYPAISA' ? 'EasyPaisa' : p || '—')

export default function BillingPage() {
  const [plans, setPlans] = useState([])
  const [current, setCurrent] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const [plansRes, subRes] = await Promise.all([
        api.get('/billing/plans'),
        api.get('/billing/subscription'),
      ])
      setPlans(plansRes.data)
      setCurrent(subRes.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load billing information')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const subscribe = async (plan) => {
    setMessage('')
    try {
      const res = await api.post('/billing/checkout', { plan, provider: 'EASYPAISA' })
      window.open(res.data.checkoutUrl, '_blank', 'noopener')
      setMessage(`Sandbox checkout opened for ${plan} (order ${res.data.orderRef}).`)
    } catch (err) {
      setMessage(err.response?.data?.error || 'Checkout failed')
    }
  }

  const subscription = current?.subscription
  const unlimited = current?.projectLimit === 'unlimited'
  const usage = subscription && !unlimited && current.projectLimit ? current.projectCount / current.projectLimit : null
  const atLimit = usage !== null && usage >= 1

  return (
    <div className="billing">
      <PageHeader
        eyebrow="Administration"
        title="Billing & plan"
        subtitle="Your subscription, project allowance and the available plans."
      />

      {error && <Card><ErrorState message={error} onRetry={load} /></Card>}

      {!error && (
        <>
          {/* ▼ EDIT: current subscription panel */}
          <Card
            title="Current subscription"
            icon="credit-card"
            subtitle="Sandbox mode — no real payments are processed"
            actions={<Badge variant="warning">Sandbox</Badge>}
          >
            {loading ? (
              <Skeleton lines={3} />
            ) : subscription ? (
              <div className="billing__current">
                <dl className="billing__facts">
                  <div>
                    <dt>Plan</dt>
                    <dd className="billing__plan-name">{statusLabel(subscription.plan)}</dd>
                  </div>
                  <div>
                    <dt>Status</dt>
                    <dd><Badge variant={statusVariant(subscription.status)} dot>{subscription.status}</Badge></dd>
                  </div>
                  <div>
                    <dt>Next billing date</dt>
                    <dd>{formatDate(subscription.nextBillingDate)}</dd>
                  </div>
                  <div>
                    <dt>Payment provider</dt>
                    <dd>{providerLabel(subscription.provider)}</dd>
                  </div>
                </dl>

                <div className={`billing__usage${atLimit ? ' billing__usage--full' : ''}`}>
                  <div className="billing__usage-row">
                    <span>Open projects</span>
                    <strong className="ds-num">
                      {formatInt(current.projectCount)} <span className="ds-muted">/ {unlimited ? 'unlimited' : formatInt(current.projectLimit)}</span>
                    </strong>
                  </div>
                  {usage !== null && <ProgressBar value={usage} variant={atLimit ? 'danger' : 'accent'} label="Open projects used of the plan's limit" />}
                  <p className="ds-caption">
                    Completed projects don&apos;t count.
                    {atLimit && ' The limit is reached: new projects need a bigger plan.'}
                  </p>
                </div>
              </div>
            ) : (
              <p className="ds-muted">No active subscription.</p>
            )}
          </Card>

          {/* ▼ EDIT: plan cards and the Subscribe buttons (layout: App.css "Plans") */}
          <Card title="Plans" icon="layers" subtitle="Prices per month. Checkout opens the EasyPaisa sandbox in a new tab.">
            {message && <p className="billing__message" role="status"><Icon name="info" size={16} />{message}</p>}
            <div className="plan-grid">
              {loading && [0, 1, 2].map((i) => <Skeleton key={i} height={220} radius={12} />)}
              {!loading && plans.map((p) => {
                const isCurrent = subscription?.plan === p.plan && subscription?.status === 'ACTIVE'
                return (
                  <div className={`plan-card${isCurrent ? ' plan-card--current' : ''}`} key={p.plan}>
                    {isCurrent && <span className="plan-card__ribbon">Current plan</span>}
                    <h4 className="plan-card__name">{statusLabel(p.plan)}</h4>
                    <div className="plan-card__price">
                      <span className="ds-num">{formatPrice(p.price, p.currency)}</span>
                      <span className="plan-card__period">/ month</span>
                    </div>
                    <ul className="plan-card__features">
                      <li>
                        <Icon name="circle-check" size={16} />
                        {p.projectLimit === 'unlimited' ? 'Unlimited open projects' : `Up to ${p.projectLimit} open projects`}
                      </li>
                      <li><Icon name="circle-check" size={16} />Completed projects don&apos;t count</li>
                    </ul>
                    <Button
                      fullWidth
                      variant={isCurrent ? 'secondary' : 'primary'}
                      disabled={isCurrent}
                      onClick={() => subscribe(p.plan)}
                    >
                      {isCurrent ? 'Current plan' : `Subscribe to ${p.plan}`}
                    </Button>
                  </div>
                )
              })}
            </div>
          </Card>
        </>
      )}
    </div>
  )
}
