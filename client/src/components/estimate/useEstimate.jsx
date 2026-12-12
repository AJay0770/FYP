import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import api from '../../api/axios'

/**
 * Loads a project's estimate inputs and exposes small mutators. Saved values
 * always come back from the server (with computed metrics), so the UI never
 * shows a number the server didn't compute.
 */
export function useEstimateInputs(projectId) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(Boolean(projectId))

  const load = useCallback(async () => {
    if (!projectId) return
    setLoading(true)
    setError('')
    try {
      const res = await api.get(`/projects/${projectId}/estimate/inputs`)
      setData(res.data)
    } catch (err) {
      setError(err.response?.status === 404 ? 'Project not found, or you do not have access to it.' : err.response?.data?.error || 'Failed to load the estimate')
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => { load() }, [load])

  const base = `/projects/${projectId}/estimate`
  const patchList = (key, row, remove = false) =>
    setData((d) => (d ? { ...d, [key]: remove ? d[key].filter((x) => x.id !== row.id) : d[key].some((x) => x.id === row.id) ? d[key].map((x) => (x.id === row.id ? row : x)) : [...d[key], row] } : d))

  const api_ = {
    saveLand: async (body) => { const r = await api.put(`${base}/land`, body); setData((d) => ({ ...d, land: r.data })); return r.data },
    saveBuilding: async (body) => { const r = await api.put(`${base}/building`, body); setData((d) => ({ ...d, building: r.data })); return r.data },
    saveSettings: async (body) => { const r = await api.patch(`${base}/settings`, body); setData((d) => ({ ...d, project: { ...d.project, ...r.data } })); return r.data },
    create: async (key, path, body) => { const r = await api.post(`${base}/${path}`, body); patchList(key, r.data); return r.data },
    update: async (key, path, id, body) => { const r = await api.patch(`${base}/${path}/${id}`, body); patchList(key, r.data); return r.data },
    remove: async (key, path, id) => { await api.delete(`${base}/${path}/${id}`); patchList(key, { id }, true) },
    duplicateRoom: async (id) => { const r = await api.post(`${base}/rooms/${id}/duplicate`); patchList('rooms', r.data); return r.data },
  }

  return { data, setData, error, loading, reload: load, ...api_ }
}

/* ------------------------------------------------------------ Autosave */

/**
 * Autosave registry: each editor registers a flush() for its pending change;
 * "Save as draft" flushes them all. Status is aggregated for the header.
 */
const AutosaveContext = createContext({ register: () => () => {}, report: () => {} })

export function AutosaveProvider({ children, onStatus }) {
  const flushers = useRef(new Map())
  const statuses = useRef(new Map())
  const register = useCallback((id, flush) => {
    flushers.current.set(id, flush)
    return () => { flushers.current.delete(id); statuses.current.delete(id) }
  }, [])
  const report = useCallback((id, status) => {
    statuses.current.set(id, status)
    const all = [...statuses.current.values()]
    onStatus?.(all.includes('error') ? 'error' : all.includes('saving') || all.includes('pending') ? 'saving' : all.includes('saved') ? 'saved' : 'idle')
  }, [onStatus])
  const flushAll = useCallback(() => Promise.all([...flushers.current.values()].map((f) => f())), [])
  return <AutosaveContext.Provider value={{ register, report, flushAll }}>{children}</AutosaveContext.Provider>
}

export const useAutosaveRegistry = () => useContext(AutosaveContext)

let nextId = 0

/**
 * Debounced save of `value` via `save(value)`. Returns { status, error, flush }.
 * Skips the initial value; saves only after the user changes something.
 */
export function useAutosave(value, save, { delay = 800, enabled = true } = {}) {
  const { register, report } = useAutosaveRegistry()
  const idRef = useRef(null)
  if (idRef.current === null) idRef.current = `autosave-${nextId++}`
  const id = idRef.current
  const [status, setStatus] = useState('idle') // idle | pending | saving | saved | error
  const [error, setError] = useState('')
  // Compare by content rather than "is this the first run": React StrictMode
  // runs effects twice on mount, which a first-run flag would read as an edit.
  const lastSaved = useRef(JSON.stringify(value))
  const latest = useRef(value)
  const dirty = useRef(false)
  const timer = useRef(null)
  const saveRef = useRef(save)
  saveRef.current = save

  const setBoth = useCallback((s) => { setStatus(s); report(id, s) }, [id, report])

  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    if (!dirty.current) return
    dirty.current = false
    setBoth('saving')
    try {
      const snapshot = latest.current
      await saveRef.current(snapshot)
      lastSaved.current = JSON.stringify(snapshot)
      setError('')
      setBoth('saved')
    } catch (err) {
      setError(err.response?.data?.error || 'Could not save')
      setBoth('error')
    }
  }, [setBoth])

  useEffect(() => register(id, flush), [id, flush, register])

  useEffect(() => {
    if (!enabled) return undefined
    if (JSON.stringify(value) === lastSaved.current) {
      // Edited back to what's saved before the debounce fired: nothing to do.
      if (dirty.current) { dirty.current = false; setBoth('saved') }
      return undefined
    }
    latest.current = value
    dirty.current = true
    setBoth('pending')
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, delay)
    return () => clearTimeout(timer.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  // Save anything pending when the editor unmounts (e.g. switching steps).
  useEffect(() => () => { if (dirty.current) flush() }, [flush])

  // When the server changed the record externally (e.g. a price change
  // re-priced a line), the editor resets its form to the new values; this
  // marks them as already saved so the reset isn't saved back.
  const markSaved = useCallback((v) => { lastSaved.current = JSON.stringify(v); dirty.current = false }, [])

  return { status, error, flush, markSaved }
}

/* ------------------------------------------------------- Field helpers */

/** Client-side mirror of the server's numeric checks, for instant feedback. */
export function numberProblem(value, { min = 0, max, integer = false } = {}) {
  if (value === '' || value === null || value === undefined) return ''
  const n = Number(value)
  if (!Number.isFinite(n)) return 'Enter a number'
  if (integer && !Number.isInteger(n)) return 'Whole number only'
  if (n < min) return `Must be ${min} or more`
  if (max !== undefined && n > max) return `Must be ${max} or less`
  return ''
}

/** API row -> form state: nulls become '' so inputs stay controlled. */
export const toForm = (row, fields) => Object.fromEntries(fields.map((f) => [f, row?.[f] === null || row?.[f] === undefined ? '' : String(row[f])]))

/** Form state -> API body: '' becomes null (clears the field). */
export const toBody = (form) => Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v === '' ? null : v]))
