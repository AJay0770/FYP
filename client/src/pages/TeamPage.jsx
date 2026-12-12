import { useCallback, useContext, useEffect, useState } from 'react'
import api from '../api/axios'
import { AuthContext } from '../context/AuthContext'
import {
  Avatar, Badge, Button, Card, ErrorState, Input, Modal, PageHeader, SegmentedControl, Table, ToastRegion, statusVariant, useConfirm, useToasts,
} from '../components/ui'

const ROLE_FILTERS = [
  { value: 'ALL', label: 'All' },
  { value: 'ENGINEER', label: 'Engineers' },
  { value: 'CLIENT', label: 'Clients' },
  { value: 'ADMIN', label: 'Admins' },
]

function statusOf(u) {
  if (!u.isActive) return { label: 'Deactivated', variant: 'danger' }
  if (u.invitePending) return u.inviteExpired ? { label: 'Invite expired', variant: 'warning' } : { label: 'Invite sent', variant: 'info' }
  if (!u.emailVerified) return { label: 'Unverified', variant: 'warning' }
  return { label: 'Active', variant: 'success' }
}

/**
 * Admin-only team management. Engineers are created by invitation: the admin
 * enters a name and email, the engineer gets a one-time link and sets their
 * own password - the admin never sets or sees it.
 */
export default function TeamPage() {
  const { user: me } = useContext(AuthContext)
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('ALL')
  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState({ name: '', email: '' })
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [busyId, setBusyId] = useState(null)
  const { toasts, push, dismiss } = useToasts()
  const { confirm, dialog } = useConfirm()

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.get('/admin/users')
      setUsers(res.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load the team')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const create = async (e) => {
    e?.preventDefault()
    setSaving(true)
    setFormError('')
    try {
      const res = await api.post('/admin/users', { ...form, role: 'ENGINEER' })
      setModalOpen(false)
      setForm({ name: '', email: '' })
      push({
        variant: 'success',
        title: 'Engineer invited',
        message: res.data.invite.sent
          ? `An invitation was emailed to ${res.data.user.email}.`
          : `Account created. Email isn't configured, so the invite link was written to the server log (development only).`,
      })
      await load()
    } catch (err) {
      setFormError(err.response?.data?.error || 'Could not create the engineer')
    } finally {
      setSaving(false)
    }
  }

  const setActive = async (u, isActive) => {
    if (!isActive) {
      const ok = await confirm({
        title: 'Deactivate user',
        message: `${u.name} will be signed out and won't be able to log in until reactivated. Their project history is kept.`,
        confirmLabel: 'Deactivate',
        icon: 'user-x',
      })
      if (!ok) return
    }
    setBusyId(u.id)
    try {
      await api.patch(`/admin/users/${u.id}`, { isActive })
      push({ variant: 'success', title: isActive ? 'User reactivated' : 'User deactivated' })
      await load()
    } catch (err) {
      push({ variant: 'danger', title: err.response?.data?.error || 'Could not update the user' })
    } finally {
      setBusyId(null)
    }
  }

  const resendInvite = async (u) => {
    setBusyId(u.id)
    try {
      const res = await api.post(`/admin/users/${u.id}/resend-invite`)
      push({ variant: 'success', title: 'Invitation resent', message: res.data.invite.sent ? `Sent to ${u.email}.` : 'Email not configured: link written to the server log (development only).' })
      await load()
    } catch (err) {
      push({ variant: 'danger', title: err.response?.data?.error || 'Could not resend the invitation' })
    } finally {
      setBusyId(null)
    }
  }

  const rows = filter === 'ALL' ? users : users.filter((u) => u.role === filter)
  const counts = users.reduce((acc, u) => ({ ...acc, [u.role]: (acc[u.role] || 0) + 1 }), {})

  const columns = [
    {
      key: 'name',
      header: 'Name',
      render: (u) => (
        <span className="users__person">
          <Avatar name={u.name || u.email} size={34} variant={u.role === 'ADMIN' ? 'dark' : u.role === 'ENGINEER' ? 'accent' : 'neutral'} />
          <span><strong>{u.name}</strong><span className="ds-caption">{u.email}</span></span>
        </span>
      ),
    },
    { key: 'role', header: 'Role', render: (u) => <Badge variant={statusVariant(u.role)}>{u.role}</Badge> },
    { key: 'status', header: 'Status', render: (u) => { const s = statusOf(u); return <Badge variant={s.variant} dot>{s.label}</Badge> } },
    {
      key: 'projects',
      header: 'Projects',
      align: 'right',
      render: (u) => (u.role === 'ENGINEER' ? u._count.assignedProjects : u.role === 'CLIENT' ? u._count.clientProjects : '—'),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (u) => (
        <div className="materials__actions">
          {u.invitePending && u.isActive && (
            <Button size="sm" variant="ghost" icon="mail" loading={busyId === u.id} onClick={() => resendInvite(u)}>Resend invite</Button>
          )}
          {u.id !== me?.id && (u.isActive ? (
            <Button size="sm" variant="ghost" icon="user-x" disabled={busyId === u.id} onClick={() => setActive(u, false)}>Deactivate</Button>
          ) : (
            <Button size="sm" variant="secondary" icon="user-check" disabled={busyId === u.id} onClick={() => setActive(u, true)}>Reactivate</Button>
          ))}
        </div>
      ),
    },
  ]

  return (
    <div className="users">
      <ToastRegion toasts={toasts} onDismiss={dismiss} />
      {dialog}
      <PageHeader
        eyebrow="Admin"
        title="Team"
        subtitle="Invite engineers and manage who can sign in. Clients create their own accounts or are added with a project."
        actions={<Button icon="user-plus" onClick={() => { setFormError(''); setModalOpen(true) }}>Create engineer</Button>}
      />

      <Card
        title="Everyone"
        subtitle={`${users.length} account${users.length === 1 ? '' : 's'}`}
        icon="users"
        actions={
          <SegmentedControl
            label="Filter by role"
            value={filter}
            onChange={setFilter}
            options={ROLE_FILTERS.map((o) => ({ ...o, label: o.value === 'ALL' ? o.label : `${o.label} (${counts[o.value] || 0})` }))}
          />
        }
        flush
      >
        {error ? <ErrorState message={error} onRetry={load} /> : <Table columns={columns} rows={rows} loading={loading} empty="No users in this group" />}
      </Card>

      <Modal
        open={modalOpen}
        title="Create engineer"
        onClose={() => !saving && setModalOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)} disabled={saving}>Cancel</Button>
            <Button icon="mail" loading={saving} disabled={!form.name.trim() || !form.email.trim()} onClick={create}>Send invitation</Button>
          </>
        }
      >
        <form onSubmit={create} noValidate>
          <p className="ds-muted">They'll get an email with a one-time link (valid for 72 hours) to set their own password.</p>
          {formError && <p className="ds-field__error" role="alert">{formError}</p>}
          <Input label="Full name" required value={form.name} maxLength={120} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} autoComplete="off" />
          <Input label="Email" type="email" required icon="mail" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} autoComplete="off" />
        </form>
      </Modal>
    </div>
  )
}
