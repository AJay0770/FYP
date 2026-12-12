import { Avatar, Icon } from '../../components/ui'
import { Link } from '../../router'
import SiteLayout, { CtaBand, PageHero } from './SiteLayout'
import { SectionHead } from './parts'
import { SUPERVISOR, TEAM } from './siteContent'

// ▼ EDIT: problem statement and objectives (from the project proposal)
const PROBLEMS = [
  { icon: 'eye-off', title: 'Clients can\'t see their site', text: 'Owners have little visibility into daily work, which makes progress and timelines hard to verify.' },
  { icon: 'clipboard-list', title: 'Tracking is manual', text: 'Labour, materials and progress are tracked on paper and phones: slow, error-prone and easy to dispute.' },
  { icon: 'shield-alert', title: 'Safety is hard to enforce', text: 'No supervisor can watch every corner of a site, so missing PPE goes unnoticed until something happens.' },
  { icon: 'message-square', title: 'Communication is scattered', text: 'Decisions live in personal chats and calls, so there is no shared record when questions come up.' },
]

const STACK = [
  { group: 'Web app', icon: 'layout-dashboard', items: ['React 18 + Vite', 'Socket.io client', 'Recharts', 'Hand-built design system'] },
  { group: 'API', icon: 'layers', items: ['Node.js 20 + Express', 'Prisma ORM', 'Socket.io realtime', 'node-cron + PDFKit'] },
  { group: 'AI service', icon: 'activity', items: ['Python + FastAPI', 'YOLOv8 (Ultralytics)', 'DeepFace / ArcFace', 'OpenCV + ffmpeg'] },
  { group: 'Data', icon: 'folder-kanban', items: ['PostgreSQL 15', 'S3-compatible storage', 'JWT + bcrypt auth', 'Email via SMTP'] },
]

const LIMITS = [
  'Detection and face-recognition accuracy depend on camera quality, angle and lighting.',
  'Live monitoring needs a stable internet connection on site.',
  'Progress is only as current as the updates engineers post.',
  'Safety-vest detection is still being added; hard-hat detection is live.',
]

export default function AboutPage() {
  return (
    <SiteLayout>
      <PageHero
        eyebrow="About the project"
        title="Where every brick is accounted for"
        text="BuildSite 360 is our Final Year Project at Air University Islamabad: a single platform that makes construction sites transparent, safer and easier to run."
        image="/media/site-7.jpg"
        crumbs={[{ label: 'About' }]}
      />

      <section className="site-section">
        <div className="site-container">
          <SectionHead eyebrow="The problem" title="Construction runs on trust, and trust needs visibility" text="Talking to people who run construction sites, the same four problems came up again and again." center />
          <div className="about-problems">
            {PROBLEMS.map((p, i) => (
              <article key={p.title} className="about-problem reveal" style={{ '--d': `${i * 80}ms` }}>
                <span className="about-problem__icon" aria-hidden="true"><Icon name={p.icon} size={22} /></span>
                <h3>{p.title}</h3>
                <p>{p.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section site-section--dark">
        <div className="site-container about-solution">
          <div className="reveal reveal--left">
            <p className="site-eyebrow">Our answer</p>
            <h2>One place for the whole site</h2>
            <p>
              Engineers post daily updates with photos and video. Clients watch progress and live cameras from anywhere.
              Computer vision checks for missing hard hats and recognises workers at the gate. Materials, estimates and
              budgets are tracked against each other, and reports write themselves every day and every week.
            </p>
            <Link to="/features" className="site-btn site-btn--gold">Explore the features <Icon name="arrow-right" size={16} /></Link>
          </div>
          <ul className="about-objectives reveal reveal--right">
            {['A centralised platform for managing many projects', 'Daily site updates with images and video', 'Remote monitoring through a web dashboard and live cameras', 'Helmet detection with computer vision', 'Facial-recognition labour attendance', 'Built-in chat for clients, engineers and the company', 'Automated daily and weekly reports'].map((o) => (
              <li key={o}><Icon name="circle-check" size={18} />{o}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="site-section">
        <div className="site-container">
          <SectionHead eyebrow="The team" title="Built by three students, one module at a time" center />
          <div className="about-team">
            {TEAM.map((m, i) => (
              <article key={m.name} className="about-member reveal" style={{ '--d': `${i * 100}ms` }}>
                <Avatar name={m.name} size={72} />
                <h3>{m.name}</h3>
                <p className="about-member__reg">Reg. {m.reg}</p>
                <p>{m.role}</p>
              </article>
            ))}
          </div>
          <p className="about-supervisor reveal"><Icon name="shield-check" size={18} />Supervised by <strong>{SUPERVISOR}</strong> · Department of Computer Science, Air University Islamabad</p>
        </div>
      </section>

      <section className="site-section site-section--muted">
        <div className="site-container">
          <SectionHead eyebrow="Technology" title="What it is built with" text="A three-service architecture: a React web app, a Node.js API, and a Python AI service that never faces the internet directly." center />
          <div className="about-stack">
            {STACK.map((s, i) => (
              <article key={s.group} className="about-stack__col reveal" style={{ '--d': `${i * 80}ms` }}>
                <h3><Icon name={s.icon} size={20} />{s.group}</h3>
                <ul>{s.items.map((it) => <li key={it}>{it}</li>)}</ul>
              </article>
            ))}
          </div>
          <div className="site-center-link reveal">
            <Link to="/how-it-works" className="site-link-arrow">See how the pieces fit together <Icon name="arrow-right" size={16} /></Link>
          </div>
        </div>
      </section>

      <section className="site-section">
        <div className="site-container site-narrow">
          <SectionHead eyebrow="Being honest" title="Known limitations" text="Every system has limits. These are ours, and we design around them." center />
          <ul className="about-limits reveal">
            {LIMITS.map((l) => <li key={l}><Icon name="info" size={18} />{l}</li>)}
          </ul>
        </div>
      </section>

      <CtaBand />
    </SiteLayout>
  )
}
