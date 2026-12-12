import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts'
import api from '../../api/axios'
import { joinProjectRoom } from '../../api/socket'
import { AuthContext } from '../../context/AuthContext'
import { Badge, Button, Card, EmptyState, ErrorState, Icon, ProgressBar, Skeleton, StatCard, Table, ToastRegion, useToasts } from '../ui'
import { ChartTable, axisProps, legendProps, tooltipProps } from '../charts/chartKit'
import { chartColors, chartTheme } from '../../styles/designSystem'
import { VersionTimeline } from './versions'
import ActualExpensesPanel from './ActualExpensesPanel'
import { formatPKR, formatPKRCompact, formatPct, formatQty, humanize, toNumber } from '../../utils/format'
import './estimate.css'

// Estimated vs actual: the project's validated two-series pair (gold, steel).
const EST = chartColors[0]
const ACT = chartColors[1]
const PHASE_LABEL = { ARCHITECTURE_PLANNING: 'Architecture', GREY_STRUCTURE: 'Grey structure', FINISHING: 'Finishing' }
const money = (v) => formatPKRCompact(v)

function Warnings({ warnings }) {
  if (!warnings?.length) {
    return <div className="est-banner est-banner--info" role="status"><Icon name="circle-check" size={20} /><div className="est-banner__text"><strong>No budget warnings.</strong> Spend is within the estimate, client budget and phase caps.</div></div>
  }
  return (
    <div className="est-warnings" role="alert">
      {warnings.map((w) => (
        <div key={`${w.code}-${w.phase || ''}`} className={`est-banner est-banner--${w.level === 'danger' ? 'danger' : 'warning'}`}>
          <Icon name={w.level === 'danger' ? 'shield-alert' : 'triangle-alert'} size={20} />
          <div className="est-banner__text"><strong>{w.level === 'danger' ? 'Alert' : 'Warning'}:</strong> {w.message}</div>
        </div>
      ))}
    </div>
  )
}

function ComparisonChart({ title, data, caption }) {
  const empty = data.every((d) => !d.estimated && !d.actual)
  return (
    <Card title={title} icon="chart-column">
      {empty ? <EmptyState compact icon="chart-column" title="Nothing to compare yet" message="Generate the estimate and record spend to see this chart." /> : (
        <>
          <div aria-hidden="true">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={data} margin={{ top: 8, right: 8, bottom: 4, left: 8 }} barGap={2} barCategoryGap="28%">
                <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
                <XAxis dataKey="name" {...axisProps} />
                <YAxis {...axisProps} axisLine={false} tickFormatter={money} width={72} />
                <Tooltip {...tooltipProps} formatter={(v) => formatPKR(v)} />
                <Legend {...legendProps} />
                <Bar dataKey="estimated" name="Estimated" fill={EST} radius={[4, 4, 0, 0]} maxBarSize={30} />
                <Bar dataKey="actual" name="Actual" fill={ACT} radius={[4, 4, 0, 0]} maxBarSize={30} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <ChartTable caption={caption} columns={[{ key: 'name', header: 'Group' }, { key: 'estimatedText', header: 'Estimated' }, { key: 'actualText', header: 'Actual' }]}
            rows={data.map((d) => ({ ...d, estimatedText: formatPKR(d.estimated), actualText: formatPKR(d.actual) }))} />
        </>
      )}
    </Card>
  )
}

/**
 * Project budget dashboard: estimated cost, client-approved budget, actual
 * spend and what's left; actuals by type, phase and month; estimated vs actual
 * per phase/category and per BOQ material; warnings (also pushed live).
 */
export default function BudgetDashboard({ projectId, visible = true }) {
  const { token } = useContext(AuthContext)
  const [dash, setDash] = useState(null)
  const [error, setError] = useState('')
  const { toasts, push, dismiss } = useToasts(8000)
  const seen = useRef(new Set())

  const load = useCallback(async () => {
    setError('')
    try {
      const res = await api.get(`/projects/${projectId}/budget/dashboard`)
      setDash(res.data)
      res.data.warnings.forEach((w) => seen.current.add(`${w.code}-${w.phase || ''}`))
    } catch (err) { setError(err.response?.data?.error || 'Failed to load the budget dashboard') }
  }, [projectId])
  useEffect(() => { if (visible) load() }, [load, visible])

  // Live: spend recorded by anyone on the project re-evaluates warnings on the
  // server, which pushes them here. New ones become toasts.
  useEffect(() => {
    if (!token || !projectId) return undefined
    const { socket, stopRejoining } = joinProjectRoom(token, projectId)
    const onWarnings = (payload) => {
      if (payload.projectId !== projectId) return
      payload.warnings.forEach((w) => {
        const key = `${w.code}-${w.phase || ''}`
        if (seen.current.has(key)) return
        seen.current.add(key)
        push({ variant: w.level === 'danger' ? 'danger' : 'warning', title: 'Budget warning', message: w.message })
      })
      load()
    }
    socket.on('budget:warnings', onWarnings)
    return () => { socket.off('budget:warnings', onWarnings); stopRejoining() }
  }, [token, projectId, push, load])

  if (error) return <Card><ErrorState message={error} onRetry={load} /></Card>
  if (!dash) return <div className="dash-kpis" aria-busy="true">{Array.from({ length: 4 }, (_, i) => <StatCard key={i} label="Loading" loading />)}</div>

  const o = dash.overview
  const util = toNumber(o.utilizationPct)
  const a = dash.actualByBucket
  const phaseData = dash.byPhase.map((p) => ({ name: PHASE_LABEL[p.type] || p.name, estimated: toNumber(p.estimated), actual: toNumber(p.actual), cap: p.allocatedBudget }))
  const catData = dash.byCategory.map((c) => ({ name: humanize(c.bucket), estimated: toNumber(c.estimated), actual: toNumber(c.actual) }))
  const monthData = dash.monthly.map((m) => ({ name: m.month, value: toNumber(m.amount) }))

  return (
    <div className="est-dashboard">
      <ToastRegion toasts={toasts} onDismiss={dismiss} />
      <div className="dash-kpis">
        <StatCard icon="calculator" label="Estimated cost" value={o.hasEstimate ? money(o.estimatedTotal) : 'None yet'} sub={o.hasEstimate ? `${formatPKR(o.estimatedTotal)} · ${dash.estimateLabel}` : 'No estimate yet'} />
        <StatCard icon="banknote" label="Client-approved budget" value={o.clientBudget != null ? money(o.clientBudget) : 'Not set'} sub={o.clientBudget != null ? formatPKR(o.clientBudget) : 'Set in the estimate wizard'} />
        <StatCard icon="receipt" label="Actual expenses" value={money(o.actualTotal)} sub={formatPKR(o.actualTotal)} tone={dash.warnings.some((w) => w.level === 'danger') ? 'danger' : undefined} />
        <StatCard icon="wallet" label="Remaining budget" value={o.remaining != null ? money(o.remaining) : '—'} tone={toNumber(o.remaining) < 0 ? 'danger' : undefined} sub={o.remaining != null ? formatPKR(o.remaining) : 'Needs a client budget'} />
      </div>

      <Warnings warnings={dash.warnings} />

      <div className="dash-grid dash-grid--1-2">
        <Card title="Budget utilization" icon="gauge" subtitle={`Warnings at ${dash.thresholds.approachingPct}% and ${dash.thresholds.exceededPct}%`}>
          <div className="est-util">
            <span className="est-util__pct ds-num">{util === null ? '—' : `${util}%`}</span>
            <span className="ds-caption">of the client budget spent</span>
            <ProgressBar value={(util || 0) / 100} variant={util >= toNumber(dash.thresholds.exceededPct) ? 'danger' : util >= toNumber(dash.thresholds.approachingPct) ? 'warning' : 'accent'} label="Client budget used" />
            <span className="ds-caption">{o.estimateUtilizationPct != null ? `${o.estimateUtilizationPct}% of the estimate` : 'No estimate to compare'}</span>
          </div>
          <dl className="boq-totals__list est-util__split">
            <div><dt>Materials (deliveries + recorded)</dt><dd className="ds-num">{formatPKR(a.material)}</dd></div>
            <div><dt>Labor</dt><dd className="ds-num">{formatPKR(a.labor)}</dd></div>
            <div><dt>Machinery</dt><dd className="ds-num">{formatPKR(a.machinery)}</dd></div>
            <div><dt>Transport</dt><dd className="ds-num">{formatPKR(a.transport)}</dd></div>
            <div><dt>Other</dt><dd className="ds-num">{formatPKR(a.other)}</dd></div>
          </dl>
        </Card>
        <ComparisonChart title="Estimated vs actual by phase" data={phaseData} caption="Estimated and actual spend per phase" />
      </div>

      <div className="dash-grid dash-grid--2">
        <ComparisonChart title="Estimated vs actual by category" data={catData} caption="Estimated and actual spend per cost category" />
        <Card title="Actual spend by month" icon="calendar">
          {monthData.length === 0 ? <EmptyState compact icon="calendar" title="No spend recorded" message="Material deliveries and recorded expenses appear here by month." /> : (
            <>
              <div aria-hidden="true">
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={monthData} margin={{ top: 8, right: 8, bottom: 4, left: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
                    <XAxis dataKey="name" {...axisProps} />
                    <YAxis {...axisProps} axisLine={false} tickFormatter={money} width={72} />
                    <Tooltip {...tooltipProps} formatter={(v) => [formatPKR(v), 'Actual spend']} />
                    <Bar dataKey="value" name="Actual spend" fill={ACT} radius={[4, 4, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <ChartTable caption="Actual spend per month" columns={[{ key: 'name', header: 'Month' }, { key: 'text', header: 'Actual spend' }]} rows={monthData.map((m) => ({ ...m, text: formatPKR(m.value) }))} />
            </>
          )}
        </Card>
      </div>

      <Card title="Phases" icon="layers" flush subtitle="Estimated share vs actual spend, against the optional cap">
        <Table hover={false} rows={dash.byPhase} getRowKey={(p) => p.phaseId}
          columns={[
            { key: 'name', header: 'Phase', render: (p) => <span className="materials__stack"><strong>{p.name}</strong><span className="ds-caption">{humanize(p.status)}</span></span> },
            { key: 'estimated', header: 'Estimated', align: 'right', render: (p) => <span className="ds-num">{formatPKR(p.estimated)}</span> },
            { key: 'actual', header: 'Actual', align: 'right', render: (p) => <span className="ds-num">{formatPKR(p.actual)}</span> },
            { key: 'cap', header: 'Cap', align: 'right', render: (p) => (p.allocatedBudget ? formatPKR(p.allocatedBudget) : <span className="ds-muted">None</span>) },
            { key: 'used', header: 'Used of cap', render: (p) => (p.allocatedBudget ? <span className="est-share"><ProgressBar value={toNumber(p.actual) / toNumber(p.allocatedBudget)} variant={toNumber(p.actual) >= toNumber(p.allocatedBudget) ? 'danger' : 'accent'} label="Used of cap" />{formatPct((toNumber(p.actual) / toNumber(p.allocatedBudget)) * 100)}</span> : '—') },
          ]} />
        {toNumber(dash.unassignedActual) > 0 && <p className="ds-caption est-pad">{formatPKR(dash.unassignedActual)} of spend isn't linked to a phase (deliveries without a BOQ link, or expenses without a phase).</p>}
      </Card>

      <Card title="Materials: estimated vs received vs consumed" icon="package" flush
        subtitle="Per BOQ material category. Deliveries are matched by their BOQ link, else by name. Over-consumption = consumed beyond the estimated quantity (incl. planned wastage).">
        <Table hover={false} rows={dash.materials} getRowKey={(m) => m.category}
          emptyState={<EmptyState compact icon="package" title="No BOQ materials" message="Add material lines to the BOQ to compare with deliveries and consumption." />}
          rowClassName={(m) => (toNumber(m.overConsumption) > 0 || m.discrepancy ? 'ds-row-danger' : undefined)}
          columns={[
            { key: 'category', header: 'Material', render: (m) => <span className="materials__stack"><strong>{humanize(m.category)}</strong><span className="ds-caption">{m.unit} · {m.entriesMatched} entr{m.entriesMatched === 1 ? 'y' : 'ies'} matched</span></span> },
            { key: 'est', header: 'Estimated', align: 'right', render: (m) => formatQty(m.estimatedQuantity) },
            { key: 'rec', header: 'Received', align: 'right', render: (m) => formatQty(m.receivedQuantity) },
            { key: 'con', header: 'Consumed', align: 'right', render: (m) => formatQty(m.consumedQuantity) },
            { key: 'waste', header: 'Wastage (planned / actual)', align: 'right', render: (m) => `${m.plannedWastagePct != null ? formatPct(m.plannedWastagePct) : '—'} / ${m.actualWastagePct != null ? formatPct(m.actualWastagePct) : '—'}` },
            { key: 'flag', header: 'Status', render: (m) => (toNumber(m.overConsumption) > 0
              ? <Badge variant="danger" icon="triangle-alert">Over by {formatQty(m.overConsumption)}</Badge>
              : m.discrepancy ? <Badge variant="warning" icon="triangle-alert">Consumed &gt; received</Badge>
                : <Badge variant="success" icon="circle-check">Within estimate</Badge>) },
          ]} />
      </Card>

      <ActualExpensesPanel projectId={projectId} onChanged={load} />

      <Card title="Estimate versions" icon="history"><VersionTimeline projectId={projectId} versions={dash.versions} /></Card>
    </div>
  )
}
