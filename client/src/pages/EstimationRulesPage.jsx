import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios'
import { Button, Card, ErrorState, PageHeader, Skeleton, ToastRegion, useToasts } from '../components/ui'
import { formatDate, humanize } from '../utils/format'

/**
 * Admin-only editor for the coefficients behind every suggested quantity
 * (bricks per cft, mortar ratios, paint coverage, marla size, wastage
 * defaults, warning thresholds...). Seeded values are editable defaults.
 */
export default function EstimationRulesPage() {
  const [rules, setRules] = useState(null)
  const [canEdit, setCanEdit] = useState(false)
  const [error, setError] = useState('')
  const [drafts, setDrafts] = useState({})
  const [savingKey, setSavingKey] = useState(null)
  const { toasts, push, dismiss } = useToasts()

  const load = useCallback(async () => {
    setError('')
    try {
      const res = await api.get('/estimation-rules')
      setRules(res.data.rules)
      setCanEdit(res.data.canEdit)
      setDrafts({})
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load estimation rules')
    }
  }, [])

  useEffect(() => { load() }, [load])

  const save = async (rule) => {
    setSavingKey(rule.key)
    try {
      await api.put(`/estimation-rules/${rule.key}`, { value: drafts[rule.key] })
      push({ variant: 'success', title: 'Rule updated', message: `${rule.label}: ${drafts[rule.key]} ${rule.unit || ''}` })
      await load()
    } catch (err) {
      push({ variant: 'danger', title: err.response?.data?.error || 'Could not save the rule' })
    } finally {
      setSavingKey(null)
    }
  }

  const groups = (rules || []).reduce((acc, r) => ({ ...acc, [r.category]: [...(acc[r.category] || []), r] }), {})

  return (
    <div className="rules">
      <ToastRegion toasts={toasts} onDismiss={dismiss} />
      <PageHeader
        eyebrow="Administration"
        title="Estimation rules"
        subtitle="Every coefficient used to suggest BOQ quantities and raise warnings. The seeded values are editable defaults - adjust them to your region and practice. Changes apply to new suggestions and estimates; finalized versions keep the values they were built with."
      />
      {error && <Card><ErrorState message={error} onRetry={load} /></Card>}
      {!rules && !error && <Card><Skeleton lines={6} height={20} /></Card>}
      {Object.entries(groups).map(([category, list]) => (
        <Card key={category} title={humanize(category)} icon="sliders-horizontal" flush>
          <ul className="rules__list">
            {list.map((r) => {
              const draft = drafts[r.key]
              const dirty = draft !== undefined && draft !== '' && Number(draft) !== Number(r.value)
              return (
                <li key={r.key} className="rules__item">
                  <div className="rules__text">
                    <label htmlFor={`rule-${r.key}`} className="rules__label">{r.label}</label>
                    {r.description && <span className="ds-caption">{r.description}</span>}
                    <span className="ds-caption">Updated {formatDate(r.updatedAt)} · <code>{r.key}</code></span>
                  </div>
                  <div className="rules__edit">
                    <input
                      id={`rule-${r.key}`}
                      className="ds-input rules__input"
                      type="number"
                      min="0"
                      step="any"
                      disabled={!canEdit}
                      value={draft ?? Number(r.value)}
                      onChange={(e) => setDrafts((d) => ({ ...d, [r.key]: e.target.value }))}
                    />
                    <span className="rules__unit">{r.unit}</span>
                    {canEdit && <Button size="sm" disabled={!dirty} loading={savingKey === r.key} onClick={() => save(r)}>Save</Button>}
                  </div>
                </li>
              )
            })}
          </ul>
        </Card>
      ))}
    </div>
  )
}
