import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { chartColors, chartTheme, typography } from '../../styles/designSystem'

/*
 * Shared chart styling so every chart reads as one system: recessive grid and
 * axes, text in text inks (never the series colour), 4px rounded data ends,
 * and a tooltip on every bar. Single-series charts carry no legend - the card
 * title names the series.
 */

export const axisProps = {
  stroke: chartTheme.grid,
  tick: { fill: chartTheme.text, fontSize: 12 },
  tickLine: false,
}

export const tooltipProps = {
  contentStyle: {
    background: chartTheme.tooltipBg,
    border: `1px solid ${chartTheme.tooltipBorder}`,
    borderRadius: 8,
    fontSize: 13,
    fontFamily: typography.fontFamily,
    boxShadow: '0 6px 20px rgba(22, 23, 27, 0.08)',
  },
  labelStyle: { color: chartTheme.tooltipText, fontWeight: 600, marginBottom: 2 },
  itemStyle: { color: chartTheme.tooltipText },
  cursor: { fill: chartTheme.cursor },
}

export const legendProps = {
  iconType: 'circle',
  iconSize: 8,
  wrapperStyle: { fontSize: 12, color: chartTheme.text, paddingTop: 4 },
}

/**
 * Horizontal single-series bar chart for category -> count data (labels stay
 * readable however long they are). data: [{ name, value }].
 */
export function HBarChart({ data, valueLabel, color = chartColors[0], labelWidth = 120 }) {
  const height = Math.max(120, data.length * 36 + 32)
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 4 }} barCategoryGap={10}>
        <CartesianGrid horizontal={false} stroke={chartTheme.grid} />
        <XAxis type="number" allowDecimals={false} {...axisProps} />
        <YAxis type="category" dataKey="name" width={labelWidth} {...axisProps} axisLine={false} />
        <Tooltip {...tooltipProps} formatter={(v) => [v, valueLabel]} />
        <Bar dataKey="value" name={valueLabel} fill={color} radius={[0, 4, 4, 0]} maxBarSize={18} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  )
}

/** The table view of a chart, for screen readers (the chart itself is aria-hidden). */
export function ChartTable({ caption, columns, rows }) {
  return (
    <table className="ds-visually-hidden">
      <caption>{caption}</caption>
      <thead>
        <tr>{columns.map((c) => <th key={c.key} scope="col">{c.header}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>{columns.map((c) => <td key={c.key}>{r[c.key]}</td>)}</tr>
        ))}
      </tbody>
    </table>
  )
}
