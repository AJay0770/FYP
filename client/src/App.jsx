import { lazy, Suspense, useEffect, useState, useContext } from 'react'
import { AuthProvider, AuthContext } from './context/AuthContext'
import api from './api/axios'
import { Badge, Icon, Spinner } from './components/ui'
import RegisterPage from './pages/RegisterPage'
import LoginPage from './pages/LoginPage'
import LandingPage from './pages/LandingPage'
import FeaturesPage from './pages/site/FeaturesPage'
import FeatureDetailPage from './pages/site/FeatureDetailPage'
import HowItWorksPage from './pages/site/HowItWorksPage'
import PricingPage from './pages/site/PricingPage'
import AboutPage from './pages/site/AboutPage'
import ContactPage from './pages/site/ContactPage'
import NotFoundPage from './pages/site/NotFoundPage'
import VerifyEmailPage from './pages/VerifyEmailPage'
import AcceptInvitePage from './pages/AcceptInvitePage'
import ForgotPasswordPage from './pages/ForgotPasswordPage'
import ResetPasswordPage from './pages/ResetPasswordPage'
import ProjectListPage from './pages/ProjectListPage'
import DashboardPage from './pages/DashboardPage'
import ProjectDetailPage from './pages/ProjectDetailPage'
import EstimateWizard from './pages/EstimateWizard'
import BillingPage from './pages/BillingPage'
import TeamPage from './pages/TeamPage'
import CatalogPage from './pages/CatalogPage'
import EstimationRulesPage from './pages/EstimationRulesPage'
import RoleRoute from './components/auth/RoleRoute'
import MediaBanner from './components/MediaBanner'
import AppShell from './components/layout/AppShell'
import useProjectList from './components/layout/useProjectList'
import { sectionMeta } from './components/layout/navigation'
import { HERO_POSTER, HERO_VIDEO } from './utils/projectMedia'
import { Link, navigate, useLocation } from './router'
import './App.css'

// Admin-only, so it's split into its own chunk and only fetched for admins.
const ComponentGallery = lazy(() => import('./pages/ComponentGallery'))

// ▼ EDIT: signed-in URLs. Views still swap in place; the URL just mirrors them
// so a page can be reloaded or typed in (and guarded) directly.
const VIEW_PATHS = {
  dashboard: '/app',
  list: '/app/projects',
  create: '/app/projects/new',
  billing: '/app/billing',
  users: '/app/team',
  catalog: '/app/catalog',
  rules: '/app/estimation-rules',
  gallery: '/app/design-system',
}

function viewFromPath(path) {
  const entry = Object.entries(VIEW_PATHS).find(([, p]) => p === path)
  if (entry) return { view: entry[0], projectId: null }
  const m = path.match(/^\/app\/projects\/([0-9a-f-]{36})$/i)
  if (m) return { view: 'detail', projectId: m[1] }
  const w = path.match(/^\/app\/projects\/([0-9a-f-]{36})\/estimate$/i)
  if (w) return { view: 'estimate', projectId: w[1] }
  return null
}

const PUBLIC_PATHS = ['/', '/login', '/register', '/verify-email', '/accept-invite', '/forgot-password', '/reset-password']

// ▼ EDIT: public marketing pages (pages/site). Shown signed in or out.
const SITE_PAGES = {
  '/': LandingPage,
  '/features': FeaturesPage,
  '/how-it-works': HowItWorksPage,
  '/pricing': PricingPage,
  '/about': AboutPage,
  '/contact': ContactPage,
}

function sitePage(path) {
  const Page = SITE_PAGES[path]
  if (Page) return <Page />
  const feature = path.match(/^\/features\/([a-z0-9-]+)$/)
  if (feature) return <FeatureDetailPage key={feature[1]} slug={feature[1]} />
  return null
}

/** The split-screen used by login, sign-up, verification and invitation pages. */
function AuthLayout({ apiStatus, children }) {
  return (
    <>
      <a className="ds-skip-link" href="#main">Skip to main content</a>
      {/* ▼ EDIT: login / register screen. Styles: App.css "Auth screen" */}
      <main id="main" className="auth">
        <MediaBanner videoSrc={HERO_VIDEO} poster={HERO_POSTER} className="auth__hero">
          <Link to="/" className="auth__brand">
            <span className="auth__logo" aria-hidden="true"><Icon name="hard-hat" size={22} /></span>
            BuildSite&nbsp;360
          </Link>
          <div className="ds-eyebrow">Construction site intelligence</div>
          <h1>Every site, one view.</h1>
          <p>
            Site monitoring with real-time safety detection, material tracking, and attendance.
          </p>
          <ul className="auth__features">
            <li><Icon name="shield-alert" size={16} />AI helmet detection on live camera feeds</li>
            <li><Icon name="user-check" size={16} />Face-recognition attendance</li>
            <li><Icon name="calculator" size={16} />BOQ-based estimates and budget control</li>
            <li><Icon name="file-text" size={16} />Daily and weekly PDF reports</li>
          </ul>
        </MediaBanner>

        <section className="auth__panel" aria-label="Account">
          <div className="auth__panel-top">
            <Link to="/" className="auth__home"><Icon name="arrow-left" size={15} /> Home</Link>
            <Badge variant={apiStatus === 'connected' ? 'success' : 'danger'} dot>
              {apiStatus === 'connected' ? 'API connected' : apiStatus === 'checking' ? 'Checking…' : 'API disconnected'}
            </Badge>
          </div>
          <div className="auth__forms">{children}</div>
        </section>
      </main>
    </>
  )
}

function Redirect({ to }) {
  useEffect(() => { navigate(to, { replace: true }) }, [to])
  return null
}

function AppContent() {
  const { user, logout, initializing } = useContext(AuthContext)
  const { path, query } = useLocation()
  const [apiStatus, setApiStatus] = useState('checking')
  // Which part of the open project is shown (sidebar). See ProjectDetailPage.
  const [section, setSection] = useState('overview')
  // The open project as last loaded/edited by ProjectDetailPage, for the shell's labels.
  const [currentProject, setCurrentProject] = useState(null)
  const projectList = useProjectList(Boolean(user))

  const route = viewFromPath(path)
  const view = route?.view
  const selectedProjectId = route?.projectId || null

  useEffect(() => {
    api.get('/health')
      .then(() => setApiStatus('connected'))
      .catch(() => setApiStatus('disconnected'))
  }, [])

  // Views swap in place, so the browser keeps the previous view's scroll
  // offset. Start each newly shown view from the top instead.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [path, section])

  if (initializing) {
    return <div className="app-boot" aria-busy="true"><Spinner size={28} label="Loading" /></div>
  }

  // ---- Public pages ----
  const site = sitePage(path)
  if (site) return site
  if (path === '/login' || path === '/register') {
    if (user) return <Redirect to="/app" />
    return (
      <AuthLayout apiStatus={apiStatus}>
        {path === '/login' ? <LoginPage onSignedIn={() => navigate('/app')} /> : <RegisterPage onSignedIn={() => navigate('/app')} />}
      </AuthLayout>
    )
  }
  if (path === '/verify-email') return <AuthLayout apiStatus={apiStatus}><VerifyEmailPage token={query.get('token')} /></AuthLayout>
  if (path === '/accept-invite') return <AuthLayout apiStatus={apiStatus}><AcceptInvitePage token={query.get('token')} /></AuthLayout>
  if (path === '/forgot-password') return <AuthLayout apiStatus={apiStatus}><ForgotPasswordPage /></AuthLayout>
  if (path === '/reset-password') return <AuthLayout apiStatus={apiStatus}><ResetPasswordPage token={query.get('token')} /></AuthLayout>

  // ---- Everything else is behind auth ----
  // Anything outside the app that isn't a known public page is a 404, not a
  // bounce to the login screen.
  if (!path.startsWith('/app') && !PUBLIC_PATHS.includes(path)) return <NotFoundPage />
  if (!user) return <Redirect to={PUBLIC_PATHS.includes(path) ? path : '/login'} />
  if (!route) return <Redirect to="/app" />

  const setView = (next) => navigate(VIEW_PATHS[next] || '/app')

  const handleSelectProject = (projectId, nextSection = 'overview') => {
    if (projectId !== selectedProjectId) setCurrentProject(projectList.projects.find((p) => p.id === projectId) || null)
    setSection(nextSection)
    navigate(`/app/projects/${projectId}`)
  }

  const handleBackToList = () => {
    setCurrentProject(null)
    setView('list')
  }

  const goDashboard = () => setView('dashboard')

  const handleLogout = async () => {
    await logout()
    setCurrentProject(null)
    setSection('overview')
    navigate('/')
  }

  // Sidebar destinations: the same views the old header buttons and project tabs opened.
  const onNavigate = (dest) => {
    if (dest.view === 'list') handleBackToList()
    else if (dest.view === 'detail') handleSelectProject(selectedProjectId, dest.section)
    else setView(dest.view)
  }

  const projectName = currentProject?.name || 'Project'
  const crumbs = {
    dashboard: [{ label: 'Dashboard' }],
    list: [{ label: 'Projects' }],
    create: [{ label: 'Projects', onClick: handleBackToList }, { label: 'New project' }],
    estimate: [
      { label: 'Projects', onClick: handleBackToList },
      { label: projectName, onClick: () => handleSelectProject(selectedProjectId) },
      { label: 'Estimate wizard' },
    ],
    detail: [
      { label: 'Projects', onClick: handleBackToList },
      ...(section === 'overview'
        ? [{ label: projectName }]
        : [{ label: projectName, onClick: () => setSection('overview') }, { label: sectionMeta(section).label }]),
    ],
    users: [{ label: 'Administration' }, { label: 'Team' }],
    billing: [{ label: 'Administration' }, { label: 'Billing & plan' }],
    gallery: [{ label: 'Administration' }, { label: 'Design system' }],
    catalog: [{ label: 'Material catalog' }],
    rules: [{ label: 'Administration' }, { label: 'Estimation rules' }],
  }[view]

  return (
    <>
      <a className="ds-skip-link" href="#main">Skip to main content</a>
      <AppShell
        sidebarProps={{
          user,
          view,
          section,
          project: selectedProjectId ? currentProject || { name: 'Loading project…' } : null,
          onNavigate,
        }}
        topBarProps={{
          user,
          apiStatus,
          crumbs,
          projectList,
          currentProject: selectedProjectId ? { name: 'Loading project…', ...currentProject, id: selectedProjectId } : null,
          onOpenProject: (id) => handleSelectProject(id),
          onAllProjects: handleBackToList,
          onOpenAlerts: () => selectedProjectId && handleSelectProject(selectedProjectId, 'monitoring'),
          onLogout: handleLogout,
        }}
      >
        {/* ▼ EDIT: which page shows for each view (dashboard / list / create / detail / billing / users / gallery) */}
        {view === 'dashboard' && (
          <DashboardPage onOpenProject={handleSelectProject} onCreateProject={() => setView('create')} />
        )}
        {view === 'list' && (
          <ProjectListPage onSelectProject={handleSelectProject} onCreateProject={() => setView('create')} />
        )}
        {view === 'create' && (
          <EstimateWizard
            onExit={handleBackToList}
            onProjectCreated={(project) => {
              setCurrentProject(project)
              navigate(`/app/projects/${project.id}/estimate?step=2`)
            }}
            onOpenBilling={() => setView('billing')}
          />
        )}
        {view === 'estimate' && (
          <EstimateWizard
            key={selectedProjectId}
            projectId={selectedProjectId}
            step={Number(query.get('step')) || 1}
            onStepChange={(n) => navigate(`/app/projects/${selectedProjectId}/estimate?step=${n}`, { replace: true })}
            onExit={() => handleSelectProject(selectedProjectId, 'estimate')}
            onProjectChange={setCurrentProject}
            onOpenDashboard={() => handleSelectProject(selectedProjectId, 'budget')}
          />
        )}
        {view === 'detail' && (
          <ProjectDetailPage
            // Remount per project (as leaving to the list used to): panels
            // keep per-project state such as the selected camera.
            key={selectedProjectId}
            projectId={selectedProjectId}
            section={section}
            onOpenSection={setSection}
            onProjectChange={setCurrentProject}
            onBack={handleBackToList}
            onOpenEstimate={(step) => navigate(`/app/projects/${selectedProjectId}/estimate?step=${step || 1}`)}
          />
        )}
        {view === 'billing' && <RoleRoute allowedRoles={['ADMIN']} onBack={goDashboard}><BillingPage /></RoleRoute>}
        {view === 'users' && <RoleRoute allowedRoles={['ADMIN']} onBack={goDashboard}><TeamPage /></RoleRoute>}
        {view === 'catalog' && <RoleRoute allowedRoles={['ADMIN', 'ENGINEER']} onBack={goDashboard}><CatalogPage /></RoleRoute>}
        {view === 'rules' && <RoleRoute allowedRoles={['ADMIN']} onBack={goDashboard}><EstimationRulesPage /></RoleRoute>}
        {view === 'gallery' && (
          <RoleRoute allowedRoles={['ADMIN']} onBack={goDashboard}>
            <Suspense fallback={<Spinner size={24} label="Loading" />}>
              <ComponentGallery onBack={handleBackToList} />
            </Suspense>
          </RoleRoute>
        )}
      </AppShell>
    </>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  )
}
