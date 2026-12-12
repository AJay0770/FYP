/**
 * Navigation model for the app shell. Every entry maps onto a view or project
 * section that already exists - nothing here adds a destination of its own.
 *
 * Project sections are views of ONE mounted ProjectDetailPage (see there): the
 * panels inside stay mounted while hidden, so live streams, sockets, polling
 * and half-filled forms survive switching sections.
 */

// Grouping only; `group: null` sits directly under the project heading.
export const SECTION_GROUPS = [
  { id: 'operations', label: 'Site operations' },
  { id: 'estimation', label: 'Estimation & budget' },
  { id: 'resources', label: 'Resources' },
  { id: 'collaboration', label: 'Collaboration' },
]

export const PROJECT_SECTIONS = [
  { id: 'overview', label: 'Overview', icon: 'building-2', group: null },
  // Cameras, AI detection and the alert log stay on one page: the detection
  // panel is driven by the webcam assignment made on the camera tiles.
  { id: 'monitoring', label: 'Live monitoring', icon: 'cctv', group: 'operations' },
  { id: 'attendance', label: 'Attendance', icon: 'user-check', group: 'operations' },
  { id: 'updates', label: 'Site updates', icon: 'clipboard-list', group: 'operations' },
  { id: 'estimate', label: 'Estimate & budget', icon: 'calculator', group: 'estimation' },
  { id: 'budget', label: 'Budget dashboard', icon: 'gauge', group: 'estimation' },
  { id: 'materials', label: 'Materials', icon: 'package', group: 'resources' },
  { id: 'media', label: 'Media', icon: 'image', group: 'resources' },
  { id: 'chat', label: 'Chat', icon: 'message-square', group: 'collaboration' },
  { id: 'reports', label: 'Reports', icon: 'file-text', group: 'collaboration' },
]

export const sectionMeta = (id) => PROJECT_SECTIONS.find((s) => s.id === id) || PROJECT_SECTIONS[0]
export const groupLabel = (id) => SECTION_GROUPS.find((g) => g.id === id)?.label || 'Project'

/** Role gates mirror the checks the pages already make (the server stays authoritative). */
export const canCreateProject = (user) => user?.role === 'ADMIN' || user?.role === 'ENGINEER'
export const isAdmin = (user) => user?.role === 'ADMIN'
