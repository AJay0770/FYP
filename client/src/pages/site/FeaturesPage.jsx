import { useState } from 'react'
import { Icon } from '../../components/ui'
import { Link } from '../../router'
import SiteLayout, { CtaBand, PageHero } from './SiteLayout'
import { FeatureCard, SectionHead } from './parts'
import { CATEGORIES, FEATURES } from './siteContent'

// ▼ EDIT: what each role can do per feature (mirrors the server's role checks)
const ACCESS = {
  'safety-detection': ['Full', 'Full', 'View'],
  attendance: ['Full', 'Full', '—'],
  'live-monitoring': ['Full', 'Full', 'Watch + clips'],
  'site-updates': ['View', 'Post', 'View'],
  'project-management': ['Full', 'Own projects', 'View'],
  estimation: ['Finalise', 'Prepare', 'View + budget'],
  materials: ['Full', 'Full', 'View'],
  chat: ['Full', 'Full', 'Full'],
  reports: ['Full', 'Full', 'View'],
}

export default function FeaturesPage() {
  const [filter, setFilter] = useState('all')
  const groups = CATEGORIES.filter((c) => filter === 'all' || c.id === filter)

  return (
    <SiteLayout>
      <PageHero
        eyebrow="Features"
        title="One platform for the whole site"
        text="Nine modules, from AI cameras to PDF reports, all tied to the same project and the same team."
        image="/media/site-1.jpg"
        crumbs={[{ label: 'Features' }]}
      />

      <section className="site-section">
        <div className="site-container">
          <div className="site-chips reveal" role="group" aria-label="Filter features">
            <button type="button" className={`site-chip${filter === 'all' ? ' is-active' : ''}`} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
              All <span>{FEATURES.length}</span>
            </button>
            {CATEGORIES.map((c) => (
              <button key={c.id} type="button" className={`site-chip${filter === c.id ? ' is-active' : ''}`} aria-pressed={filter === c.id} onClick={() => setFilter(c.id)}>
                {c.label} <span>{FEATURES.filter((f) => f.category === c.id).length}</span>
              </button>
            ))}
          </div>

          {groups.map((c) => (
            <div key={c.id} className="features-group">
              <div className="features-group__head reveal">
                <h2>{c.label}</h2>
                <p>{c.text}</p>
              </div>
              <div className="site-fgrid">
                {FEATURES.filter((f) => f.category === c.id).map((f, i) => <FeatureCard key={f.slug} feature={f} index={i} />)}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="site-section site-section--muted">
        <div className="site-container">
          <SectionHead eyebrow="Access by role" title="Who can do what" text="Permissions are enforced by the server on every request, not just hidden in the interface." center />
          <div className="site-table-wrap reveal">
            <table className="site-table">
              <thead>
                <tr><th scope="col">Feature</th><th scope="col">Admin</th><th scope="col">Engineer</th><th scope="col">Client</th></tr>
              </thead>
              <tbody>
                {FEATURES.map((f) => (
                  <tr key={f.slug}>
                    <th scope="row"><Link to={`/features/${f.slug}`}><Icon name={f.icon} size={16} />{f.title}</Link></th>
                    {ACCESS[f.slug].map((v, i) => (
                      <td key={i} className={v === '—' ? 'is-none' : v === 'Full' ? 'is-full' : ''}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <CtaBand />
    </SiteLayout>
  )
}
