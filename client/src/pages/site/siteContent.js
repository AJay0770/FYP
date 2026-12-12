/**
 * Copy and structure for the public website (home, features, feature detail,
 * how it works, pricing, about, contact).
 *
 * Every claim here must match what the product actually does today - this site
 * is shown to examiners who will try it. In particular: PPE detection covers
 * hard hats (the model's `head` class); safety-vest checks are listed as
 * "in progress" until the detector can produce NO_VEST (see
 * docs/audit/AUDIT_REPORT.md, B-04). No invented customer counts or quotes.
 *
 * Images are the stock placeholders in client/public/media (see CREDITS.md).
 */

// ▼ EDIT: one entry per feature; `slug` becomes /features/<slug>
export const FEATURES = [
  {
    slug: 'safety-detection',
    icon: 'shield-alert',
    title: 'AI safety detection',
    short: 'A YOLOv8 model watches camera feeds for workers without hard hats and raises an alert in seconds.',
    image: '/media/site-8.jpg',
    category: 'AI',
    tagline: 'Spot a missing hard hat before it becomes an incident.',
    intro:
      'Site cameras are analysed frame by frame by a YOLOv8 model trained on construction imagery. When a worker is seen without a hard hat, BuildSite 360 saves the evidence, tries to identify the person by face, and pushes an alert to everyone watching the project.',
    highlights: [
      { icon: 'cctv', title: 'Works on your cameras', text: 'RTSP IP cameras, Android IP-webcam phones, USB webcams or a recorded clip. No special hardware.' },
      { icon: 'bell', title: 'Real-time alerts', text: 'Violations reach the dashboard instantly over WebSockets, with the camera, time and confidence.' },
      { icon: 'image', title: 'Snapshot evidence', text: 'Every alert stores the frame it was raised on, so it can be reviewed and reported later.' },
      { icon: 'user-check', title: 'Linked to the worker', text: 'The face near a violation is matched against enrolled workers; unknown people are recorded as unidentified.' },
    ],
    steps: [
      'Connect a camera to the project and open Live monitoring.',
      'The detector samples frames and draws boxes on the live view: green for hard hats, red for bare heads.',
      'A violation is saved with its snapshot and sent to the project dashboard in real time.',
      'Alerts roll up into safety analytics and the daily and weekly reports.',
    ],
    facts: [
      { value: 'YOLOv8s', label: 'object detector' },
      { value: '3', label: 'classes: helmet, vest, head' },
      { value: '<1s', label: 'alert to dashboard' },
    ],
    note: 'Safety-vest checks are in progress; hard-hat detection is live today.',
    roles: ['Admins and engineers see every alert and its evidence.', 'Clients see the safety picture of their own project.'],
  },
  {
    slug: 'attendance',
    icon: 'user-check',
    title: 'Face-recognition attendance',
    short: 'Workers are enrolled once with a few photos, then checked in by face at a site camera. No cards or registers.',
    image: '/media/site-2.jpg',
    category: 'AI',
    tagline: 'Attendance that no one can sign for a friend.',
    intro:
      'Each worker is enrolled with a handful of photos, which are turned into an ArcFace face embedding. At the start of a shift, an engineer runs a short scan on a site camera and every recognised worker is checked in automatically, once per day.',
    highlights: [
      { icon: 'users', title: 'Quick enrolment', text: 'Upload a few clear photos per worker. Only the numeric face embedding is stored, never shown back.' },
      { icon: 'webcam', title: 'Scan from any site camera', text: 'Point a camera at the entrance and press one button; the scan runs for a few seconds.' },
      { icon: 'shield-check', title: 'One check-in per day', text: 'The database itself prevents duplicate check-ins, even if two frames match at once.' },
      { icon: 'chart-column', title: 'Daily, weekly, monthly', text: 'Attendance tables and charts per worker, included in the project reports.' },
    ],
    steps: [
      'Enrol each worker with their name, employee ID and a few photos.',
      'At shift start, choose the entrance camera and press "Detect & mark attendance".',
      'Recognised faces are checked in and appear live on the attendance page.',
      'Review presence by day, week or month, or in the PDF report.',
    ],
    facts: [
      { value: 'ArcFace', label: 'face embeddings' },
      { value: '1', label: 'check-in per worker per day' },
      { value: '12s', label: 'scan window' },
    ],
    roles: ['Engineers enrol workers and run the scans.', 'Admins see attendance across every project.'],
  },
  {
    slug: 'live-monitoring',
    icon: 'cctv',
    title: 'Live site monitoring',
    short: 'Every camera on every site in one grid, with AI overlays and one-click clip recording.',
    image: '/media/site-4.jpg',
    category: 'Site',
    tagline: 'Be on site without driving there.',
    intro:
      'Live monitoring brings all of a project\'s cameras onto one screen. Streams are relayed through the BuildSite 360 server, so camera addresses and passwords never reach the browser, and anyone on the project can save a short clip into the media library.',
    highlights: [
      { icon: 'layout-grid', title: 'Multi-camera grid', text: 'Entrance, work-area and storage cameras side by side, with online and offline status.' },
      { icon: 'video', title: 'Record clips', text: 'Save a 30-second clip from any camera straight into the project\'s media library.' },
      { icon: 'lock', title: 'Private by design', text: 'Only project members can open a stream. Camera credentials stay on the server.' },
      { icon: 'activity', title: 'AI overlay', text: 'Switch on detection to see hard-hat boxes drawn on the live feed.' },
    ],
    steps: [
      'Add cameras to the project by zone: entrance, work area or storage.',
      'Open Live monitoring to see every feed in a grid.',
      'Record a clip when something needs to be kept or discussed.',
      'Share the clip in chat or a site update.',
    ],
    facts: [
      { value: 'RTSP', label: 'IP cameras, phones, webcams' },
      { value: '30s', label: 'one-click clips' },
      { value: '3', label: 'camera zones' },
    ],
    roles: ['Clients can watch their site and record clips.', 'Engineers add and manage cameras.'],
  },
  {
    slug: 'site-updates',
    icon: 'clipboard-list',
    title: 'Daily site updates',
    short: 'Engineers post progress with photos and video, so clients follow the build without phone calls.',
    image: '/media/site-6.jpg',
    category: 'Site',
    tagline: 'A visual diary of the build, written on site.',
    intro:
      'Engineers post a short description with photos or video at the end of each day. Updates are timestamped and kept in order, giving the client a trustworthy record of progress and the company a history it can refer back to.',
    highlights: [
      { icon: 'image', title: 'Photos and video', text: 'Upload straight from the phone; files go to secure object storage.' },
      { icon: 'clock', title: 'Timestamped timeline', text: 'Every update is dated and attributed to the engineer who posted it.' },
      { icon: 'folder-kanban', title: 'Media library', text: 'All images, videos and recorded clips for a project in one place.' },
      { icon: 'eye', title: 'Client visibility', text: 'Clients see the timeline for their own projects only.' },
    ],
    steps: [
      'An engineer opens Site updates on their assigned project.',
      'They describe the day\'s work and attach photos or video.',
      'The client sees the new entry on the project timeline.',
      'The update count feeds into daily and weekly reports.',
    ],
    facts: [
      { value: 'Photo + video', label: 'per update' },
      { value: '100%', label: 'timestamped' },
      { value: 'Per project', label: 'access control' },
    ],
    roles: ['Engineers post updates for projects they are assigned to.', 'Clients follow progress remotely.'],
  },
  {
    slug: 'project-management',
    icon: 'building-2',
    title: 'Projects and teams',
    short: 'Create a project with its client, location, dates and engineers. Everything else hangs off it.',
    image: '/media/site-1.jpg',
    category: 'Management',
    tagline: 'Every site organised from day one.',
    intro:
      'A project holds the site address and map pin, the client, the planned start and completion dates and the assigned engineers. Cameras, updates, materials, attendance, chat and reports are all scoped to it, so each person only ever sees the projects they belong to.',
    highlights: [
      { icon: 'map-pin', title: 'Site details', text: 'Address, optional GPS location, client and schedule.' },
      { icon: 'users', title: 'Assign engineers', text: 'Admins assign engineers; engineers only see their own sites.' },
      { icon: 'gauge', title: 'Status tracking', text: 'Planning, active, on hold or completed, with schedule progress.' },
      { icon: 'shield-check', title: 'Role-based access', text: 'Admin, engineer and client views, enforced on the server.' },
    ],
    steps: [
      'Create the project and pick or invite the client.',
      'Assign engineers and connect the site cameras.',
      'Track status and schedule from the dashboard.',
      'Close the project when it is handed over.',
    ],
    facts: [
      { value: '3', label: 'roles: admin, engineer, client' },
      { value: 'Server-side', label: 'permission checks' },
      { value: 'Unlimited', label: 'projects on Enterprise' },
    ],
    roles: ['Admins create projects and manage the team.', 'Engineers create and run their own projects.'],
  },
  {
    slug: 'estimation',
    icon: 'calculator',
    title: 'BOQ estimation and budgets',
    short: 'Build the estimate from a Bill of Quantities, then track real spending against it and the client budget.',
    image: '/media/site-3.jpg',
    category: 'Management',
    tagline: 'From plot size to priced estimate, step by step.',
    intro:
      'The estimate wizard starts from the land, structure and rooms, suggests quantities from editable rules, and prices them from the company material catalog. Finalised estimates are versioned, and actual expenses are tracked against them with warnings before a budget is overrun.',
    highlights: [
      { icon: 'ruler', title: 'Guided wizard', text: 'Land, structure, rooms, BOQ, labour, equipment and costs, one step at a time.' },
      { icon: 'tag', title: 'Material catalog', text: 'Company-wide prices with history and per-project overrides.' },
      { icon: 'history', title: 'Versions and revisions', text: 'Finalise an estimate, then revise it with a full comparison.' },
      { icon: 'wallet', title: 'Budget dashboard', text: 'Estimate, client budget and actual spend side by side.' },
    ],
    steps: [
      'Describe the plot, the structure and the rooms.',
      'Review the suggested BOQ and adjust quantities or prices.',
      'Finalise the estimate as a version the client can see.',
      'Record actual expenses and watch the budget dashboard.',
    ],
    facts: [
      { value: 'PKR', label: 'native currency' },
      { value: 'Versioned', label: 'estimates' },
      { value: 'Live', label: 'budget warnings' },
    ],
    roles: ['Engineers prepare estimates.', 'Admins finalise them; clients set their budget.'],
  },
  {
    slug: 'materials',
    icon: 'package',
    title: 'Material tracking',
    short: 'Log what arrives and what is used on site, with costs, so stock and spending are always clear.',
    image: '/media/site-5.jpg',
    category: 'Management',
    tagline: 'Know where every bag of cement went.',
    intro:
      'Engineers log material deliveries and consumption with quantity, unit cost and date. BuildSite 360 keeps a running summary per material, so stock levels and material spend are visible to the whole team.',
    highlights: [
      { icon: 'truck', title: 'Received and consumed', text: 'Two entry types, one running balance per material.' },
      { icon: 'banknote', title: 'Costed entries', text: 'Every entry carries a unit cost for accurate spend totals.' },
      { icon: 'layers', title: 'Linked to the BOQ', text: 'Entries can be tied to an estimate line to compare plan and reality.' },
      { icon: 'chart-column', title: 'In the reports', text: 'Material usage appears in analytics and the PDF reports.' },
    ],
    steps: [
      'Log a delivery when material arrives on site.',
      'Log consumption as work progresses.',
      'Check the summary for stock on hand and spend.',
      'Review usage in the weekly report.',
    ],
    facts: [
      { value: '2', label: 'entry types' },
      { value: 'Per material', label: 'running stock' },
      { value: 'PKR', label: 'cost tracking' },
    ],
    roles: ['Engineers record entries.', 'Clients and admins follow usage and cost.'],
  },
  {
    slug: 'chat',
    icon: 'message-square',
    title: 'Project chat',
    short: 'One real-time conversation per project for the admin, engineers and client, with media sharing.',
    image: '/media/site-7.jpg',
    category: 'Collaboration',
    tagline: 'Decisions in one place, not scattered across phones.',
    intro:
      'Each project has its own chat room for everyone involved. Messages arrive instantly, history is kept, and photos, videos and recorded clips from the media library can be shared in the conversation.',
    highlights: [
      { icon: 'send', title: 'Real time', text: 'Socket.io delivers messages instantly to everyone in the project.' },
      { icon: 'paperclip', title: 'Share media', text: 'Post site photos and camera clips straight into the thread.' },
      { icon: 'lock', title: 'Members only', text: 'Only people on the project can join its room.' },
      { icon: 'history', title: 'Full history', text: 'Scroll back through every decision made on the project.' },
    ],
    steps: [
      'Open Chat on a project.',
      'Write a message or share an item from the media library.',
      'Everyone on the project sees it instantly.',
      'The history stays with the project.',
    ],
    facts: [
      { value: 'Instant', label: 'WebSocket delivery' },
      { value: '1', label: 'room per project' },
      { value: 'Media', label: 'sharing built in' },
    ],
    roles: ['Admins, engineers and the client talk in one place.'],
  },
  {
    slug: 'reports',
    icon: 'file-text',
    title: 'Reports and analytics',
    short: 'Daily and weekly PDF reports and live charts covering progress, attendance, safety and materials.',
    image: '/media/site-6.jpg',
    category: 'Collaboration',
    tagline: 'The whole week on one page.',
    intro:
      'Reports are generated automatically every day and every week, or on demand. Each PDF summarises site updates, attendance, safety violations and material usage, and the analytics dashboard shows the same data as interactive charts.',
    highlights: [
      { icon: 'calendar', title: 'Scheduled', text: 'Daily and weekly reports are generated automatically.' },
      { icon: 'download', title: 'PDF download', text: 'A clean document ready to send to the client or file.' },
      { icon: 'trending-up', title: 'Live analytics', text: 'Charts for attendance, safety by type and camera, and materials.' },
      { icon: 'mail', title: 'Emailed', text: 'Reports can be emailed to the project client.' },
    ],
    steps: [
      'Data flows in from updates, attendance, safety and materials.',
      'The scheduler builds the PDF at the end of each day and week.',
      'Download it, or generate one on demand.',
      'Explore the same data in the analytics dashboard.',
    ],
    facts: [
      { value: 'Daily + weekly', label: 'automatic PDFs' },
      { value: '4', label: 'data sources combined' },
      { value: 'On demand', label: 'generation' },
    ],
    roles: ['Engineers and admins generate reports.', 'Clients read them for their projects.'],
  },
]

export const featureBySlug = (slug) => FEATURES.find((f) => f.slug === slug)

/** A title for use mid-sentence: "Live site monitoring" -> "live site monitoring", but "AI…"/"BOQ…" stay. */
export const inSentence = (title) => (/^[A-Z]{2}/.test(title) ? title : title.charAt(0).toLowerCase() + title.slice(1))

export const CATEGORIES = [
  { id: 'AI', label: 'AI on site', text: 'Computer vision that watches for safety and attendance.' },
  { id: 'Site', label: 'Site visibility', text: 'See the site live and through the eyes of your engineers.' },
  { id: 'Management', label: 'Project control', text: 'Projects, estimates, budgets and materials.' },
  { id: 'Collaboration', label: 'Collaboration', text: 'Keep the team and the client on the same page.' },
]

// ▼ EDIT: home page stats. Facts about the product, not invented usage numbers.
export const STATS = [
  { value: 9, suffix: '', label: 'Integrated modules' },
  { value: 3, suffix: '', label: 'Role-based views' },
  { value: 2, suffix: '', label: 'AI models on site' },
  { value: 24, suffix: '/7', label: 'Access from anywhere' },
]

export const PROCESS = [
  { icon: 'building-2', title: 'Set up the project', text: 'Add the site, the client and your engineers, then connect the cameras.' },
  { icon: 'calculator', title: 'Estimate from a BOQ', text: 'Describe the plot and structure, review the quantities and finalise the estimate.' },
  { icon: 'hard-hat', title: 'Run the site', text: 'Updates, materials, attendance and safety alerts flow in from the field.' },
  { icon: 'file-text', title: 'Report and deliver', text: 'Daily and weekly reports keep the client informed until handover.' },
]

export const ROLES = [
  { icon: 'shield-check', role: 'Admin', text: 'Runs the company account.', points: ['Every project and user', 'Invite engineers', 'Finalise estimates', 'Plan and billing'] },
  { icon: 'hard-hat', role: 'Engineer', text: 'Runs the site day to day.', points: ['Assigned projects', 'Updates and materials', 'Cameras and attendance', 'Estimates and BOQ'] },
  { icon: 'building-2', role: 'Client', text: 'Follows their build remotely.', points: ['Their own projects', 'Live cameras and clips', 'Progress, media and chat', 'Budget and reports'] },
]

export const FAQ = [
  { q: 'Do we need special cameras?', a: 'No. Any RTSP IP camera works, as does an Android phone running an IP-webcam app, a USB webcam, or a recorded video file for testing.' },
  { q: 'How accurate is the safety detection?', a: 'The detector is a YOLOv8 model fine-tuned on construction-site images for hard hats, vests and bare heads. Accuracy depends on camera angle, distance and lighting; we publish our measured results on the About page.' },
  { q: 'What happens to workers\' face data?', a: 'Only a numeric face embedding is stored. It is never returned by the API or shown in the app, and only admins and assigned engineers can enrol workers.' },
  { q: 'Can clients see everything?', a: 'Clients see their own projects only: progress, live cameras, media, chat, budget and reports. Worker identities are kept to the company team.' },
  { q: 'Does it run on a phone?', a: 'Yes. The web app is fully responsive, so engineers can post updates and clients can follow the site from a phone browser.' },
]

export const TECH = ['React', 'Node.js', 'PostgreSQL', 'Socket.io', 'YOLOv8', 'ArcFace', 'OpenCV', 'FastAPI']

// ▼ EDIT: project team (from the proposal)
export const TEAM = [
  { name: 'Arslan Azam', reg: '233089', role: 'Attendance, safety and site monitoring' },
  { name: 'Abdul Jabbar Ahmed', reg: '231547', role: 'Authentication, materials and live monitoring' },
  { name: 'Aimen Hashmi', reg: '211544', role: 'Reports, project management and chat' },
]
export const SUPERVISOR = 'Ma\'am Sara Mishal Sajid'

export const CONTACT_EMAIL = 'hello@buildsite360.example'
