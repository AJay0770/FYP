import { useEffect, useState } from 'react'
import api from '../../api/axios'
import { Badge, Button, Card, EmptyState, ErrorState, Icon, Modal, ProgressBar, Skeleton, Table } from '../ui'
import { formatDate, formatPKR, formatPKR2, formatPct, formatQty, formatSignedPKR, humanize, toNumber } from '../../utils/format'

export const STATUS_VARIANT = { DRAFT: 'info', FINALIZED: 'success', SUPERSEDED: 'neutral' }
const CAUSE_LABEL = { RATE: 'Price change', QUANTITY: 'Quantity change', QUANTITY_AND_RATE: 'Quantity and price', ADDED: 'Added', REMOVED: 'Removed', AMOUNT: 'Amount change' }

/** "Material prices changed since this estimate was finalized" + one-click revision. */
export function PriceImpactBanner({ impact, canRevise, onRevise, busy }) {
  if (!impact || toNumber(impact.delta) === 0) return null
  const up = toNumber(impact.delta) > 0
  return (
    <div className={`est-banner est-banner--${up ? 'warning' : 'info'}`} role="status">
      <Icon name="triangle-alert" size={20} />
      <div className="est-banner__text">
        <strong>Prices changed since v{impact.versionNumber} was finalized.</strong>
        <span> At today's prices the estimate would be {formatPKR(impact.currentPricesTotal)} ({formatSignedPKR(impact.delta)}, {formatPct(impact.pct, { signed: true })}). The finalized version stays at {formatPKR(impact.finalizedTotal)}.</span>
        {impact.changedItems?.length > 0 && (
          <ul className="est-banner__list">
            {impact.changedItems.slice(0, 5).map((c) => <li key={c.key}>{c.name}: {formatPKR2(c.previousRate)} → {formatPKR2(c.currentRate)} ({formatSignedPKR(c.delta)})</li>)}
          </ul>
        )}
      </div>
      {canRevise && <Button size="sm" icon="git-compare" loading={busy} onClick={onRevise}>Create revision with current prices</Button>}
    </div>
  )
}

export function DiffModal({ projectId, open, fromId, toId, onClose }) {
  const [diff, setDiff] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setDiff(null); setError('')
    api.get(`/projects/${projectId}/versions/diff`, { params: { from: fromId, to: toId } })
      .then((r) => setDiff(r.data)).catch((err) => setError(err.response?.data?.error || 'Could not compare versions'))
  }, [open, projectId, fromId, toId])
  return (
    <Modal open={open} title={diff ? `v${diff.from.versionNumber} → v${diff.to.versionNumber}` : 'Compare versions'} onClose={onClose} footer={<Button onClick={onClose}>Close</Button>}>
      {error && <ErrorState compact message={error} />}
      {!diff && !error && <Skeleton lines={5} height={18} />}
      {diff && (
        <div className="est-diff">
          <div className="est-diff__head">
            <div><span className="ds-caption">Previous (v{diff.from.versionNumber})</span><strong className="ds-num">{formatPKR(diff.previousTotal)}</strong></div>
            <Icon name="arrow-right" size={18} />
            <div><span className="ds-caption">Revised (v{diff.to.versionNumber})</span><strong className="ds-num">{formatPKR(diff.revisedTotal)}</strong></div>
            <Badge variant={toNumber(diff.difference) > 0 ? 'warning' : 'success'}>{formatSignedPKR(diff.difference)}</Badge>
          </div>
          {diff.to.reason && <p><strong>Reason:</strong> {diff.to.reason}</p>}
          <h4 className="est-minihead">By category</h4>
          {diff.categories.length === 0 ? <p className="ds-muted">No category changed.</p> : (
            <ul className="est-diff__cats">{diff.categories.map((c) => <li key={c.category}><span>{humanize(c.category)}</span><span className="ds-num">{formatSignedPKR(c.delta)}</span></li>)}</ul>
          )}
          <h4 className="est-minihead">Items that caused it (largest first)</h4>
          <Table hover={false} rows={diff.items.slice(0, 25)} getRowKey={(i) => i.key}
            emptyState={<EmptyState compact title="No line changed" message="Only contingency or tax changed." />}
            columns={[
              { key: 'name', header: 'Item', render: (i) => <span className="materials__stack"><strong>{i.name}</strong><span className="ds-caption">{humanize(i.category)}</span></span> },
              { key: 'cause', header: 'Cause', render: (i) => <Badge variant={i.cause === 'RATE' ? 'warning' : 'neutral'}>{CAUSE_LABEL[i.cause] || i.cause}</Badge> },
              { key: 'detail', header: 'Detail', render: (i) => (i.cause === 'RATE' ? `${formatPKR2(i.previousRate)} → ${formatPKR2(i.revisedRate)}` : i.cause === 'QUANTITY' ? `${formatQty(i.previousQuantity)} → ${formatQty(i.revisedQuantity)}` : '—') },
              { key: 'delta', header: 'Impact', align: 'right', render: (i) => <span className="ds-num">{formatSignedPKR(i.delta)}</span> },
            ]} />
        </div>
      )}
    </Modal>
  )
}

export function VersionTimeline({ projectId, versions, compact = false }) {
  const [compare, setCompare] = useState(null)
  if (!versions?.length) return <EmptyState compact icon="history" title="No versions yet" message="Generate the estimate to create version 1." />
  return (
    <>
      <ol className={`est-timeline${compact ? ' est-timeline--compact' : ''}`}>
        {versions.map((v, i) => {
          const prev = versions[i + 1]
          return (
            <li key={v.id} className={`est-timeline__item est-timeline__item--${v.status.toLowerCase()}`}>
              <div className="est-timeline__dot" aria-hidden="true" />
              <div className="est-timeline__body">
                <div className="est-timeline__head">
                  <strong>v{v.versionNumber}</strong>
                  <Badge variant={STATUS_VARIANT[v.status]} dot>{humanize(v.status)}</Badge>
                  <span className="ds-num est-timeline__total">{formatPKR(v.estimatedTotal)}</span>
                  {prev && <span className="ds-caption">{formatSignedPKR(toNumber(v.estimatedTotal) - toNumber(prev.estimatedTotal))} vs v{prev.versionNumber}</span>}
                </div>
                <div className="ds-caption">
                  Created {formatDate(v.createdAt)}{v.createdBy ? ` by ${v.createdBy}` : ''}
                  {v.finalizedAt && ` · finalized ${formatDate(v.finalizedAt)}${v.finalizedBy ? ` by ${v.finalizedBy}` : ''}`}
                </div>
                {v.reason && <div className="est-timeline__reason">“{v.reason}”</div>}
                {!compact && prev && <Button size="sm" variant="ghost" icon="git-compare" onClick={() => setCompare({ from: prev.id, to: v.id })}>Compare with v{prev.versionNumber}</Button>}
              </div>
            </li>
          )
        })}
      </ol>
      <DiffModal projectId={projectId} open={Boolean(compare)} fromId={compare?.from} toId={compare?.to} onClose={() => setCompare(null)} />
    </>
  )
}

const PHASE_LABEL = { ARCHITECTURE_PLANNING: 'Architecture & planning', GREY_STRUCTURE: 'Grey structure', FINISHING: 'Finishing' }

/** Headline figures + breakdowns of one totals object (version or working). */
export function EstimateBreakdown({ totals, snapshot }) {
  if (!totals) return null
  const byPhaseType = Object.fromEntries((totals.byPhase || []).map((p) => [p.type, p.total]))
  const misc = (totals.byExpenseCategory || []).filter((c) => ['MISCELLANEOUS', 'OTHER'].includes(c.category)).reduce((s, c) => s + (toNumber(c.amount) || 0), 0)
  const headline = [
    ['Material', totals.materialTotal], ['Labor', totals.laborTotal], ['Machinery', totals.machineryTotal], ['Transport', totals.transportTotal],
    ['Architecture & planning', byPhaseType.ARCHITECTURE_PLANNING], ['Grey structure', byPhaseType.GREY_STRUCTURE], ['Finishing', byPhaseType.FINISHING],
    ['Miscellaneous', misc], [`Contingency (${formatPct(totals.contingencyPct)})`, totals.contingencyAmount], [`Tax (${formatPct(totals.taxPct)})`, totals.taxAmount],
  ]
  const items = [...(snapshot?.items || []), ...(snapshot?.labor || []), ...(snapshot?.equipment || []), ...(snapshot?.expenses || [])]
    .sort((a, b) => toNumber(b.amount) - toNumber(a.amount)).slice(0, 12)
  const subtotal = toNumber(totals.subtotal) || 0
  return (
    <div className="est-breakdown">
      <div className="est-breakdown__headline">
        {headline.map(([l, v]) => <div key={l} className="est-breakdown__fig"><span>{l}</span><strong className="ds-num">{formatPKR(v || 0)}</strong></div>)}
        <div className="est-breakdown__fig est-breakdown__fig--grand"><span>Grand total (PKR)</span><strong className="ds-num">{formatPKR(totals.grandTotal)}</strong></div>
      </div>
      <div className="est-breakdown__grid">
        <Card title="By phase" icon="layers" flush>
          <Table hover={false} rows={totals.byPhase || []} getRowKey={(p) => p.phaseId}
            columns={[
              { key: 'name', header: 'Phase', render: (p) => PHASE_LABEL[p.type] || p.name },
              { key: 'total', header: 'Amount', align: 'right', render: (p) => <span className="ds-num">{formatPKR(p.total)}</span> },
              { key: 'share', header: 'Share', render: (p) => <span className="est-share"><ProgressBar value={(toNumber(p.total) || 0) / (subtotal || 1)} label={`${PHASE_LABEL[p.type]} share`} />{formatPct(p.sharePct ?? 0)}</span> },
            ]} />
        </Card>
        <Card title="By material category" icon="package" flush>
          <Table hover={false} rows={(totals.byCategory || []).slice(0, 12)} getRowKey={(c) => c.category} empty="No BOQ lines"
            columns={[
              { key: 'category', header: 'Category', render: (c) => humanize(c.category) },
              { key: 'amount', header: 'Amount', align: 'right', render: (c) => <span className="ds-num">{formatPKR(c.amount)}</span> },
            ]} />
        </Card>
        <Card title="By labor trade" icon="hammer" flush>
          <Table hover={false} rows={totals.byLaborTrade || []} getRowKey={(c) => c.trade} empty="No labor"
            columns={[
              { key: 'trade', header: 'Trade', render: (c) => (c.trade === 'BOQ_LABOR' ? 'Labor lines in BOQ' : humanize(c.trade)) },
              { key: 'amount', header: 'Amount', align: 'right', render: (c) => <span className="ds-num">{formatPKR(c.amount)}</span> },
            ]} />
        </Card>
        <Card title="By expense category" icon="receipt" flush>
          <Table hover={false} rows={totals.byExpenseCategory || []} getRowKey={(c) => c.category} empty="No other expenses"
            columns={[
              { key: 'category', header: 'Category', render: (c) => humanize(c.category) },
              { key: 'amount', header: 'Amount', align: 'right', render: (c) => <span className="ds-num">{formatPKR(c.amount)}</span> },
            ]} />
        </Card>
      </div>
      {items.length > 0 && (
        <Card title="Largest items" icon="list" flush>
          <Table hover={false} rows={items} getRowKey={(i) => i.key}
            columns={[
              { key: 'name', header: 'Item', render: (i) => <span className="materials__stack"><strong>{i.name}</strong><span className="ds-caption">{humanize(i.category)}{i.isApproximate ? ' · approximate' : ''}</span></span> },
              { key: 'qty', header: 'Quantity', align: 'right', render: (i) => (i.totalQuantity ? `${formatQty(i.totalQuantity)} ${i.unit || ''}` : '—') },
              { key: 'rate', header: 'Rate', align: 'right', render: (i) => (i.rate ? formatPKR2(i.rate) : '—') },
              { key: 'amount', header: 'Amount', align: 'right', render: (i) => <span className="ds-num">{formatPKR(i.amount)}</span> },
            ]} />
        </Card>
      )}
    </div>
  )
}
