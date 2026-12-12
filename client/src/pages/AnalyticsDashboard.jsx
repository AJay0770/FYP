import { useEffect, useState } from 'react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts'
import api from '../api/axios'
import { Badge, Card, EmptyState, ErrorState, Icon, ProgressBar, StatCard, statusVariant } from '../components/ui'
import { ChartTable, HBarChart, axisProps, legendProps, tooltipProps } from '../components/charts/chartKit'
// ▼ EDIT: chart colours come from styles/designSystem.js (chartColors / chartTheme)
import { chartColors, chartTheme } from '../styles/designSystem'
import { describeDaysLeft, daysUntil, formatDate, formatInt, formatPKR, formatPKRCompact, statusLabel, toNumber } from '../utils/format'
import { scheduleProgress } from '../utils/projectMedia'
import '../styles/dashboard.css'

const violationName = (t) => statusLabel(t)

function SummaryRow({ icon, label, children }) {
  return (
    <div className="summary-row">
      <dt><Icon name={icon} size={15} />{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

/**
 * Project overview dashboard. Same two requests as before (analytics summary
 * + monthly attendance); everything shown is a field of those responses or of
 * the project record, formatted for display. `project` (from the project page)
 * supplies the dates and team for the summary card.
 */
export default function AnalyticsDashboard({ projectId, project }) {
  const [summary, setSummary] = useState(null)
  const [attendance, setAttendance] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const [analyticsRes, attendanceRes] = await Promise.all([
        api.get(`/projects/${projectId}/analytics`),
        api.get(`/projects/${projectId}/attendance?range=monthly`),
      ])
      setSummary(analyticsRes.data)
      setAttendance(attendanceRes.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load analytics')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (projectId) load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  if (loading) {
    return (
      <div className="dash-kpis" aria-busy="true">
        {Array.from({ length: 5 }, (_, i) => <StatCard key={i} label="Loading" loading />)}
      </div>
    )
  }
  if (error) return <Card title="Project analytics"><ErrorState message={error} onRetry={load} compact /></Card>
  if (!summary) return null

  const violationData = summary.safety.byType.map((v) => ({ name: violationName(v.violationType), value: v.count }))
  const cameraData = (summary.safety.byCamera || []).map((c) => ({ name: c.cameraName, value: c.count }))
  const attendanceData = (attendance?.workers || []).map((w) => ({ name: w.name, value: w.daysPresent }))
  const materialData = summary.materials.items.map((m) => ({ name: m.name, received: m.totalReceived, consumed: m.totalConsumed }))
  // Server-computed per material (received quantity x unit cost); summed here for the tile.
  const receivedCost = summary.materials.items.reduce((sum, m) => sum + (toNumber(m.totalCost) || 0), 0)

  const progress = project ? scheduleProgress(project.startDate, project.expectedCompletionDate) : null
  const daysLeft = project ? daysUntil(project.expectedCompletionDate) : null
  const overdue = daysLeft !== null && daysLeft < 0 && project?.status !== 'COMPLETED'
  // Two separate budgets, never synced: the system estimate and the client's.
  const budget = summary.budget || {}

  return (
    <div className="project-dashboard">
      <div className="dash-section-head">
        <div>
          <h2 className="dash-section-head__title">Last 30 days</h2>
          <p className="dash-section-head__sub">{formatDate(summary.range.from)} – {formatDate(summary.range.to)}</p>
        </div>
      </div>

      {/* ▼ EDIT: KPI tiles */}
      <div className="dash-kpis">
        <StatCard icon="clipboard-list" label="Site updates" value={summary.siteUpdates.total} sub="Posted from site" />
        <StatCard
          icon="user-check"
          label="Check-ins"
          value={summary.attendance.totalCheckins}
          sub={`${formatInt(summary.attendance.uniqueWorkers)} unique worker${summary.attendance.uniqueWorkers === 1 ? '' : 's'}`}
        />
        <StatCard
          icon="shield-alert"
          label="Safety violations"
          value={summary.safety.totalViolations}
          tone={summary.safety.totalViolations > 0 ? 'danger' : undefined}
          sub={summary.safety.totalViolations > 0 ? 'Detected by AI monitoring' : 'None detected'}
        />
        <StatCard
          icon="package"
          label="Material discrepancies"
          value={summary.materials.discrepancyCount}
          tone={summary.materials.discrepancyCount > 0 ? 'warning' : undefined}
          sub={summary.materials.discrepancyCount > 0 ? 'Consumed more than received' : 'All balanced'}
        />
        <StatCard
          icon="credit-card"
          label="Materials received"
          value={formatPKRCompact(receivedCost)}
          sub={`${formatPKR(receivedCost)} at unit cost`}
        />
      </div>

      <div className="dash-grid dash-grid--1-2">
        {/* ▼ EDIT: project summary card (schedule, budget, team) */}
        <Card title="Project summary" icon="building-2">
          <dl className="summary-list">
            <SummaryRow icon="activity" label="Status">
              {project ? <Badge variant={statusVariant(project.status)} dot>{statusLabel(project.status)}</Badge> : '—'}
            </SummaryRow>
            <SummaryRow icon="calculator" label="Estimated budget">
              {budget.hasEstimate ? (
                <span className="ds-num summary-money">
                  {formatPKR(budget.estimatedTotal)}{budget.estimateIsDraft && <span className="ds-caption"> (draft)</span>}
                </span>
              ) : (
                <span className="ds-muted">No estimate yet</span>
              )}
            </SummaryRow>
            <SummaryRow icon="banknote" label="Client budget">
              {budget.clientBudget != null ? <span className="ds-num summary-money">{formatPKR(budget.clientBudget)}</span> : <span className="ds-muted">Not set</span>}
            </SummaryRow>
            <SummaryRow icon="receipt" label="Actual spend">
              <span className="ds-num">{formatPKR(budget.actualTotal)}</span>
            </SummaryRow>
            {budget.remaining != null && (
              <SummaryRow icon="wallet" label="Remaining">
                <span className={`ds-num${Number(budget.remaining) < 0 ? ' summary-overdue' : ''}`}>{formatPKR(budget.remaining)}</span>
              </SummaryRow>
            )}
            {project && (
              <>
                <SummaryRow icon="calendar" label="Schedule">
                  {formatDate(project.startDate)} – {formatDate(project.expectedCompletionDate)}
                </SummaryRow>
                <SummaryRow icon="clock" label="Completion">
                  <span className={overdue ? 'summary-overdue' : undefined}>{describeDaysLeft(daysLeft)}</span>
                </SummaryRow>
                <SummaryRow icon="hard-hat" label="Engineers">{formatInt(project.engineers?.length || 0)}</SummaryRow>
              </>
            )}
          </dl>
          {progress !== null && (
            <div className="summary-progress">
              <div className="summary-progress__row">
                <span>Planned time elapsed</span>
                <span className="ds-num">{Math.round(progress * 100)}%</span>
              </div>
              <ProgressBar value={progress} variant={overdue ? 'danger' : 'accent'} label="Share of planned schedule elapsed" />
              <p className="ds-caption summary-progress__note">Based on the start and planned completion dates.</p>
            </div>
          )}
        </Card>

        {/* ▼ EDIT: safety charts (by type, by camera) */}
        <Card title="Safety violations" icon="shield-alert" subtitle="By type and by camera">
          {violationData.length === 0 ? (
            <EmptyState compact icon="circle-check" title="No violations" message="No safety violations were recorded in this period." />
          ) : (
            <div className="dash-grid dash-grid--2 dash-grid--tight">
              <div>
                <h4 className="chart-title">By type</h4>
                <div aria-hidden="true"><HBarChart data={violationData} valueLabel="Violations" labelWidth={96} /></div>
                <ChartTable caption="Safety violations by type" columns={[{ key: 'name', header: 'Type' }, { key: 'value', header: 'Violations' }]} rows={violationData} />
              </div>
              <div>
                <h4 className="chart-title">By camera</h4>
                <div aria-hidden="true"><HBarChart data={cameraData} valueLabel="Violations" labelWidth={96} /></div>
                <ChartTable caption="Safety violations by camera" columns={[{ key: 'name', header: 'Camera' }, { key: 'value', header: 'Violations' }]} rows={cameraData} />
              </div>
            </div>
          )}
        </Card>
      </div>

      {/*
       * Charts need horizontal room for axis labels to stay legible; below
       * 1024px the grid collapses to a single column rather than shrinking
       * both charts until their labels collide.
       */}
      <div className="dash-grid dash-grid--2">
        {/* ▼ EDIT: attendance chart */}
        <Card title="Attendance by worker" icon="user-check" subtitle="Days present, last 30 days">
          {attendanceData.length === 0 ? (
            <EmptyState compact icon="users" title="No attendance yet" message="No check-ins were recorded in this period." />
          ) : (
            <>
              <div aria-hidden="true"><HBarChart data={attendanceData} valueLabel="Days present" /></div>
              <ChartTable caption="Days present per worker, last 30 days" columns={[{ key: 'name', header: 'Worker' }, { key: 'value', header: 'Days present' }]} rows={attendanceData} />
            </>
          )}
        </Card>

        {/* ▼ EDIT: materials chart (received vs consumed colours) */}
        <Card title="Materials: received vs consumed" icon="package" subtitle="Quantities, last 30 days">
          {materialData.length === 0 ? (
            <EmptyState compact icon="package" title="No material entries" message="No deliveries or consumption were logged in this period." />
          ) : (
            <>
              <div aria-hidden="true">
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={materialData} margin={{ top: 8, right: 8, bottom: 4, left: -8 }} barGap={2} barCategoryGap="28%">
                    <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} vertical={false} />
                    <XAxis dataKey="name" {...axisProps} />
                    <YAxis {...axisProps} axisLine={false} />
                    <Tooltip {...tooltipProps} />
                    <Legend {...legendProps} />
                    <Bar dataKey="received" name="Received" fill={chartColors[0]} radius={[4, 4, 0, 0]} maxBarSize={28} />
                    <Bar dataKey="consumed" name="Consumed" fill={chartColors[1]} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <ChartTable
                caption="Materials received and consumed, last 30 days"
                columns={[{ key: 'name', header: 'Material' }, { key: 'received', header: 'Received' }, { key: 'consumed', header: 'Consumed' }]}
                rows={materialData}
              />
            </>
          )}
        </Card>
      </div>
    </div>
  )
}
