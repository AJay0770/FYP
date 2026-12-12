import { useCallback, useEffect, useState } from 'react'
import api from '../../api/axios'

/**
 * The signed-in user's projects for the top bar's switcher and search.
 * Same endpoint and access rules as the Projects page (GET /projects is
 * role-scoped server-side). Refreshed when a menu opens, so a project created
 * or renamed elsewhere shows up without a reload.
 */
export default function useProjectList(enabled) {
  const [projects, setProjects] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.get('/projects')
      setProjects(res.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load projects')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (enabled) refresh()
    else setProjects([])
  }, [enabled, refresh])

  return { projects, loading, error, refresh }
}
