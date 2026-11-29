import { useEffect, useState, useContext } from 'react'
import { AuthProvider, AuthContext } from './context/AuthContext'
import api from './api/axios'
import { Badge, Icon, Tabs } from './components/ui'
import RegisterPage from './pages/RegisterPage'
import LoginPage from './pages/LoginPage'
import ProjectListPage from './pages/ProjectListPage'
import DashboardPage from './pages/DashboardPage'
import ProjectDetailPage from './pages/ProjectDetailPage'
import NewProjectPage from './pages/NewProjectPage'
import BillingPage from './pages/BillingPage'
import UsersPage from './pages/UsersPage'
import ComponentGallery from './pages/ComponentGallery'
import MediaBanner from './components/MediaBanner'
import AppShell from './components/layout/AppShell'
import useProjectList from './components/layout/useProjectList'
import { sectionMeta } from './components/layout/navigation'
import { HERO_POSTER, HERO_VIDEO } from './utils/projectMedia'
import './App.css'

function AppContent() {
  const { user, logout } = useContext(AuthContext)
  const [apiStatus, setApiStatus] = useState('checking')
  // Signed-in users land on the portfolio dashboard.
  const [view, setView] = useState('dashboard') // dashboard | list | create | detail | billing | users | gallery
  const [selectedProjectId, setSelectedProjectId] = useState(null)
  // Which part of the open project is shown (sidebar). See ProjectDetailPage.
  const [section, setSection] = useState('overview')
  // The open project as last loaded/edited by ProjectDetailPage, for the shell's labels.
  const [currentProject, setCurrentProject] = useState(null)
  const projectList = useProjectList(Boolean(user))
  const [authTab, setAuthTab] = useState('login')

  useEffect(() => {
    api.get('/health')
      .then(() => setApiStatus('connected'))
      .catch(() => setApiStatus('disconnected'))
  }, [])

  // Views swap in place (no router), so the browser keeps the previous view's
  // scroll offset. Start each newly shown view from the top instead.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [view, selectedProjectId, section])

  const handleSelectProject = (projectId, nextSection = 'overview') => {
    if (projectId !== selectedProjectId) setCurrentProject(projectList.projects.find((p) => p.id === projectId) || null)
    setSelectedProjectId(projectId)
    setSection(nextSection)
    setView('detail')
  }

  const handleBackToList = () => {
    setSelectedProjectId(null)
    setCurrentProject(null)
    setView('list')
  }

  const handleLogout = async () => {
    await logout()
    setView('dashboard')
    setSelectedProjectId(null)
    setCurrentProject(null)
    setSection('overview')
  }

  // Sidebar destinations: the same views the old header buttons and project tabs opened.
  const navigate = (dest) => {
    if (dest.view === 'list') handleBackToList()
    else if (dest.view === 'detail') handleSelectProject(selectedProjectId, dest.section)
    else setView(dest.view)
  }

  const projectName = currentProject?.name || 'Project'
  const crumbs = {
    dashboard: [{ label: 'Dashboard' }],
    list: [{ label: 'Projects' }],
    create: [{ label: 'Projects', onClick: handleBackToList }, { label: 'New project' }],
    detail: [
      { label: 'Projects', onClick: handleBackToList },
      ...(section === 'overview'
        ? [{ label: projectName }]
        : [{ label: projectName, onClick: () => setSection('overview') }, { label: sectionMeta(section).label }]),
    ],
    users: [{ label: 'Administration' }, { label: 'Users' }],
    billing: [{ label: 'Administration' }, { label: 'Billing & plan' }],
    gallery: [{ label: 'Design system' }],
  }[view]

  if (!user) {
    return (
      <>
        <a className="ds-skip-link" href="#main">Skip to main content</a>
        {/* ▼ EDIT: login / register screen. Styles: App.css "Auth screen" */}
        <main id="main" className="auth">
          <MediaBanner videoSrc={HERO_VIDEO} poster={HERO_POSTER} className="auth__hero">
            <div className="auth__brand">
              <span className="auth__logo" aria-hidden="true"><Icon name="hard-hat" size={22} /></span>
              BuildSite&nbsp;360
            </div>
            <div className="ds-eyebrow">Construction site intelligence</div>
            <h1>Every site, one view.</h1>
            <p>
              Site monitoring with real-time safety detection, material tracking, and attendance.
            </p>
            <ul className="auth__features">
              <li><Icon name="shield-alert" size={16} />AI helmet detection on live camera feeds</li>
              <li><Icon name="user-check" size={16} />Face-recognition attendance</li>
              <li><Icon name="package" size={16} />Material deliveries and consumption</li>
              <li><Icon name="file-text" size={16} />Daily and weekly PDF reports</li>
            </ul>
          </MediaBanner>

          <section className="auth__panel" aria-label="Sign in">
            <div className="auth__panel-top">
              <span className="auth__panel-brand">BuildSite&nbsp;360</span>
              <Badge variant={apiStatus === 'connected' ? 'success' : 'danger'} dot>
                {apiStatus === 'connected' ? 'API connected' : apiStatus === 'checking' ? 'Checking…' : 'API disconnected'}
              </Badge>
            </div>
            <div className="auth__forms">
              <Tabs
                label="Account"
                tabs={[{ id: 'login', label: 'Log in' }, { id: 'register', label: 'Create account' }]}
                value={authTab}
                onChange={setAuthTab}
              />
              {/* Both stay mounted so switching tabs never loses what was typed. */}
              <div hidden={authTab !== 'login'}><LoginPage /></div>
              <div hidden={authTab !== 'register'}><RegisterPage /></div>
            </div>
          </section>
        </main>
      </>
    )
  }

  return (
    <>
      <a className="ds-skip-link" href="#main">Skip to main content</a>
      <AppShell
        sidebarProps={{
          user,
          view,
          section,
          project: selectedProjectId ? currentProject || { name: 'Loading project…' } : null,
          onNavigate: navigate,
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
          <NewProjectPage
            onCancel={handleBackToList}
            onCreated={(project) => handleSelectProject(project.id)}
            onOpenBilling={() => setView('billing')}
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
          />
        )}
        {view === 'billing' && <BillingPage />}
        {view === 'users' && <UsersPage />}
        {view === 'gallery' && <ComponentGallery onBack={handleBackToList} />}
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
