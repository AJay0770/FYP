import { Icon } from '../../components/ui'
import { Link } from '../../router'
import SiteLayout, { CtaBand, PageHero } from './SiteLayout'
import { SectionHead } from './parts'
import { PROCESS, featureBySlug } from './siteContent'

// ▼ EDIT: which features belong to each phase of PROCESS (same order)
const PHASE_FEATURES = [
  ['project-management', 'live-monitoring'],
  ['estimation', 'materials'],
  ['site-updates', 'attendance', 'safety-detection'],
  ['reports', 'chat'],
]

const PHASE_DETAIL = [
  'An admin or engineer creates the project with the site address, the client and the planned dates. Engineers are assigned, the client gets an account, and the site cameras are added by zone.',
  'The estimate wizard turns plot size, structure and rooms into a Bill of Quantities, priced from the company material catalog. Once finalised, it becomes the baseline for the budget.',
  'Every day the engineer runs the attendance scan, posts progress, and logs materials. Cameras feed the AI detector, which raises safety alerts the moment a hard hat is missing.',
  'Reports are generated every day and every week, the budget dashboard compares actual spend with the estimate, and the client stays in the loop through chat.',
]

// ▼ EDIT: "a day on site" timeline
const DAY = [
  { time: '07:45', title: 'Gate check-in', text: 'The engineer runs a face scan at the entrance camera; the crew is checked in.', slug: 'attendance' },
  { time: '08:00', title: 'Cameras live', text: 'Live monitoring is opened in the site office and the AI starts checking frames.', slug: 'live-monitoring' },
  { time: '10:20', title: 'Hard-hat alert', text: 'A worker without a hard hat is spotted; the alert and snapshot reach the dashboard.', slug: 'safety-detection' },
  { time: '12:30', title: 'Cement delivered', text: '200 bags are logged as received, with the unit cost.', slug: 'materials' },
  { time: '15:00', title: 'Client question', text: 'The client asks about the slab in chat and gets a clip from the camera as the answer.', slug: 'chat' },
  { time: '17:30', title: 'Daily update', text: 'The engineer posts photos of the day\'s work to the project timeline.', slug: 'site-updates' },
  { time: '00:00', title: 'Report ready', text: 'The daily PDF report is generated with progress, attendance, safety and materials.', slug: 'reports' },
]

export default function HowItWorksPage() {
  return (
    <SiteLayout>
      <PageHero
        eyebrow="How it works"
        title="From first estimate to final report"
        text="Four phases, one platform. Here is how a project runs on BuildSite 360, and what a normal day on site looks like."
        image="/media/site-3.jpg"
        crumbs={[{ label: 'How it works' }]}
      />

      <section className="site-section">
        <div className="site-container">
          {PROCESS.map((p, i) => (
            <article key={p.title} className={`hiw-phase reveal${i % 2 ? ' hiw-phase--flip' : ''}`}>
              <div className="hiw-phase__num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</div>
              <div className="hiw-phase__body">
                <p className="site-eyebrow">Phase {i + 1}</p>
                <h2><Icon name={p.icon} size={26} />{p.title}</h2>
                <p>{PHASE_DETAIL[i]}</p>
                <div className="hiw-phase__links">
                  {PHASE_FEATURES[i].map((slug) => {
                    const f = featureBySlug(slug)
                    return <Link key={slug} to={`/features/${slug}`} className="hiw-pill"><Icon name={f.icon} size={15} />{f.title}<Icon name="arrow-right" size={14} /></Link>
                  })}
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="site-section site-section--dark">
        <div className="site-container">
          <SectionHead eyebrow="A day on site" title="What happens between 7 am and midnight" light center />
          <ol className="hiw-day">
            {DAY.map((d, i) => (
              <li key={d.time} className="reveal" style={{ '--d': `${i * 70}ms` }}>
                <time>{d.time}</time>
                <Link to={`/features/${d.slug}`} className="hiw-day__card">
                  <strong>{d.title}</strong>
                  <span>{d.text}</span>
                  <em>{featureBySlug(d.slug).title} <Icon name="arrow-right" size={13} /></em>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="site-section">
        <div className="site-container">
          <SectionHead
            eyebrow="Under the hood"
            title="Three services, one secure boundary"
            text="The browser only ever talks to our API. The AI service and the cameras stay behind it, so access control lives in one place."
            center
          />
          <div className="hiw-arch reveal" role="img" aria-label="Architecture: browser connects to the Node.js API; the API connects to PostgreSQL, object storage, cameras and the Python AI service.">
            <div className="hiw-arch__node"><Icon name="layout-dashboard" size={24} /><strong>Web app</strong><span>React · any browser or phone</span></div>
            <div className="hiw-arch__link"><span>HTTPS + WebSockets</span></div>
            <div className="hiw-arch__node hiw-arch__node--core"><Icon name="layers" size={24} /><strong>BuildSite API</strong><span>Node.js · Express · Socket.io</span></div>
            <div className="hiw-arch__link"><span>Internal, shared secret</span></div>
            <div className="hiw-arch__node"><Icon name="activity" size={24} /><strong>AI service</strong><span>Python · YOLOv8 · ArcFace</span></div>
          </div>
          <div className="hiw-arch__below reveal">
            <span><Icon name="folder-kanban" size={16} />PostgreSQL database</span>
            <span><Icon name="image" size={16} />S3-compatible storage</span>
            <span><Icon name="cctv" size={16} />RTSP / IP cameras</span>
            <span><Icon name="mail" size={16} />Email (verification, reports)</span>
          </div>
        </div>
      </section>

      <CtaBand />
    </SiteLayout>
  )
}
