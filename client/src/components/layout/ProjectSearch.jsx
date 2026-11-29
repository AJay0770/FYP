import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Badge, Icon, statusVariant } from '../ui'
import usePopover from './usePopover'

const MAX_RESULTS = 8

/**
 * Searches the user's projects by name, address or client - the only thing
 * the app can search (there is no search endpoint), so it says "projects"
 * rather than implying more. Ctrl/Cmd+K opens it from anywhere.
 */
export default function ProjectSearch({ projects, loading, onOpenProject, onRefresh }) {
  const pop = usePopover()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef(null)
  const listId = useId()
  const { open, setOpen } = pop
  const openRef = useRef(open)
  openRef.current = open

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!openRef.current) onRefresh()
        setOpen(!openRef.current)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [setOpen, onRefresh])

  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
      inputRef.current?.focus()
    }
  }, [open])

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    const match = (p) =>
      [p.name, p.address, p.client?.name, p.client?.email].some((v) => v && v.toLowerCase().includes(q))
    return (q ? projects.filter(match) : projects).slice(0, MAX_RESULTS)
  }, [projects, query])

  const choose = (project) => {
    setOpen(false)
    onOpenProject(project.id)
  }

  const onInputKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => Math.min(results.length - 1, i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter' && results[active]) {
      e.preventDefault()
      choose(results[active])
    }
  }

  const optionId = (i) => `${listId}-opt-${i}`

  return (
    <div className="topbar-pop" ref={pop.ref}>
      <button
        type="button"
        className="topbar-search"
        data-popover-trigger
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (!open) onRefresh()
          pop.toggle()
        }}
      >
        <Icon name="search" size={16} />
        <span className="topbar-search__text">Search projects</span>
        <kbd className="topbar-search__kbd">Ctrl K</kbd>
      </button>

      {open && (
        <div className="topbar-menu topbar-menu--search" role="dialog" aria-label="Search projects">
          <div className="topbar-search__field">
            <Icon name="search" size={16} />
            <input
              ref={inputRef}
              type="search"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={results[active] ? optionId(active) : undefined}
              aria-autocomplete="list"
              aria-label="Search projects by name, address or client"
              placeholder="Name, address or client…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setActive(0)
              }}
              onKeyDown={onInputKeyDown}
            />
          </div>
          <ul id={listId} role="listbox" className="topbar-menu__list" aria-label="Matching projects">
            {results.map((p, i) => (
              <li
                key={p.id}
                id={optionId(i)}
                role="option"
                aria-selected={i === active}
                className={`topbar-menu__item${i === active ? ' topbar-menu__item--active' : ''}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(p)}
              >
                <Icon name="building-2" size={16} />
                <span className="topbar-menu__item-main">
                  <span className="topbar-menu__item-title">{p.name}</span>
                  <span className="topbar-menu__item-sub">{[p.address, p.client?.name].filter(Boolean).join(' · ')}</span>
                </span>
                <Badge variant={statusVariant(p.status)} dot>{p.status.replace('_', ' ')}</Badge>
              </li>
            ))}
          </ul>
          {results.length === 0 && (
            <p className="topbar-menu__note">
              {loading ? 'Loading projects…' : query.trim() ? `No projects match “${query.trim()}”.` : 'No projects yet.'}
            </p>
          )}
          <div className="topbar-menu__footer">
            <span><kbd>↑</kbd> <kbd>↓</kbd> to move</span>
            <span><kbd>Enter</kbd> to open</span>
            <span><kbd>Esc</kbd> to close</span>
          </div>
        </div>
      )}
    </div>
  )
}
