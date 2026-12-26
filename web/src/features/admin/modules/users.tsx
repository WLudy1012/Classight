import { AdminTable } from '../AdminTable'
import { Link, useSearchParams } from 'react-router-dom'
import { useRef, useState, type FormEvent } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { adminApi, type AccountRoster, type AdminMember, type AdminUser } from '@/shared/api'
import { useAuth, useCan } from '@/features/auth/store'
import { useDebounced } from '@/shared/hooks'
import { errorMessage, fieldErrors, formatDate } from '@/shared/i18n'
import { Avatar, Badge, Button, Checkbox, ConfirmDialog, Dialog, Field, Input, Pagination, Select, StateView, Textarea, toast } from '@/shared/ui'
import { QueryBoundary, dash } from '../common'

export function SecretDialog({ title, password, expiresAt, onClose }: { title: string; password: string; expiresAt?: string; onClose: () => void }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState(false)
  const secret = useRef<HTMLElement>(null)
  return (
    <Dialog open onClose={onClose} title={title} footer={<Button variant="primary" onClick={onClose}>{t('common.close')}</Button>}>
      <p className="muted small" style={{ marginBottom: 12 }}>
        {t('admin.users.tempPasswordNote')}
      </p>
      {expiresAt && <p className="muted small num" style={{ marginBottom: 12 }}>{formatDate(expiresAt, { dateStyle: 'medium', timeStyle: 'short' })}</p>}
      <div className="secret">
        <code ref={secret} tabIndex={-1}>{password}</code>
        <Button
          size="sm"
          icon={copied ? 'check' : 'copy'}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(password)
              setCopied(true)
              setManual(false)
            } catch {
              setCopied(false)
              setManual(true)
              if (secret.current) {
                secret.current.focus()
                const selection = window.getSelection()
                const range = document.createRange()
                range.selectNodeContents(secret.current)
                selection?.removeAllRanges()
                selection?.addRange(range)
              }
            }
          }}
        >
          {copied ? t('common.copied') : t('common.copy')}
        </Button>
      </div>
      {manual && <p role="status">{t('admin.users.copyManually')}</p>}
    </Dialog>
  )
}

function classFields(source?: Pick<AccountRoster, 'title' | 'joinedOn' | 'intro' | 'listed'> | null) {
  return { title: source?.title ?? '', joinedOn: source?.joinedOn ?? '', intro: source?.intro ?? '', listed: source?.listed ?? false }
}

type ClassFields = ReturnType<typeof classFields>

function ClassProfileFields({ value, onChange }: { value: ClassFields; onChange: (fields: ClassFields) => void }) {
  const { t } = useTranslation()
  return <>
    <div className="grid-2">
      <Field label={t('admin.members.role')}><Input maxLength={100} value={value.title} onChange={e => onChange({ ...value, title: e.target.value })} /></Field>
      <Field label={t('admin.members.joinedOn')}><Input type="date" value={value.joinedOn} onChange={e => onChange({ ...value, joinedOn: e.target.value })} /></Field>
    </div>
    <Field label={t('admin.members.directoryIntro')}><Textarea maxLength={2000} value={value.intro} onChange={e => onChange({ ...value, intro: e.target.value })} /></Field>
    <Checkbox label={t('admin.members.listed')} checked={value.listed} onChange={e => onChange({ ...value, listed: e.target.checked })} />
  </>
}

export function CreateUser({ member, onClose, onSecret }: { member?: AdminMember; onClose: () => void; onSecret: (p: string, expiresAt?: string) => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const roles = useQuery({ queryKey: ['admin', 'assignable-roles'], queryFn: adminApi.assignableRoles })
  const editRoster = useCan('class.members.manage')
  const [roster, setRoster] = useState(() => classFields(member))
  const [bio, setBio] = useState('')
  const [d, setD] = useState({ username: '', displayName: member?.displayName ?? '', realName: '', email: '', password: '' })
  const [selection, setSelection] = useState<string[] | null>(null)
  const defaultRole = roles.data?.find(role => role.name === '同学')?.name ?? roles.data?.find(role => role.name === 'Member')?.name
  const picked = selection ?? (defaultRole ? [defaultRole] : [])
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const m = useMutation({
    mutationFn: () => adminApi.createUser({ ...d, bio, roster: editRoster ? roster : undefined, memberId: member?.id, memberVersion: member?.version, email: d.email || undefined, password: d.password || undefined, roles: picked }),
    onSuccess: (u) => {
      toast.success(t('admin.users.created_ok'))
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
      void qc.invalidateQueries({ queryKey: ['admin', 'members'] })
      void qc.invalidateQueries({ queryKey: ['class'] })
      if (u.temporaryPassword) onSecret(u.temporaryPassword, u.temporaryPasswordExpiresAt)
      onClose()
    },
    onError: (e) => {
      setError(errorMessage(e))
      setFields(fieldErrors(e))
    },
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setFields({})
    m.mutate()
  }
  const set = (k: keyof typeof d) => (e: React.ChangeEvent<HTMLInputElement>) => setD((s) => ({ ...s, [k]: e.target.value }))
  return (
    <Dialog
      open
      onClose={onClose}
      title={member ? t('admin.members.provision') : t('admin.users.add')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="user-form" loading={m.isPending} disabled={!d.username || !d.displayName || !picked.length}>
            {t('common.create')}
          </Button>
        </>
      }
    >
      <form id="user-form" className="form-stack" onSubmit={submit} noValidate>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="grid-2">
          <Field label={t('admin.users.username')} error={fields.username}>
            <Input autoFocus autoComplete="off" value={d.username} onChange={set('username')} invalid={!!fields.username} />
          </Field>
          <Field label={t('admin.users.displayName')} error={fields.displayName}>
            <Input readOnly={!!member} value={d.displayName} onChange={set('displayName')} invalid={!!fields.displayName} />
          </Field>
        </div>
        <Field label={t('admin.users.realName')} error={fields.realName}>
          <Input autoComplete="name" maxLength={100} value={d.realName} onChange={set('realName')} invalid={!!fields.realName} />
        </Field>
        <Field label={t('admin.users.email')}>
          <Input type="email" value={d.email} onChange={set('email')} />
        </Field>
        <Field label={t('console.bio')}><Textarea maxLength={2000} value={bio} onChange={e => setBio(e.target.value)} /></Field>
        {editRoster && <ClassProfileFields value={roster} onChange={setRoster} />}
        <Field label={t('admin.users.password')} hint={t('admin.users.passwordHint')} error={fields.password}>
          <Input type="password" autoComplete="new-password" value={d.password} onChange={set('password')} />
        </Field>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="field__label" style={{ marginBottom: 8 }}>
            {t('admin.users.roles')}
          </legend>
          <div className="row-gap" style={{ gap: 16 }}>
            {roles.data?.map((r) => (
              <Checkbox
                key={r.id}
                label={r.name}
                checked={picked.includes(r.name)}
                onChange={(e) => setSelection(e.target.checked ? [...picked, r.name] : picked.filter(name => name !== r.name))}
              />
            ))}
          </div>
        </fieldset>
        {roles.error && <p role="alert" className="form-error">{errorMessage(roles.error)}</p>}
      </form>
    </Dialog>
  )
}

function RolesDialog({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const roles = useQuery({ queryKey: ['admin', 'assignable-roles'], queryFn: adminApi.assignableRoles })
  const [picked, setPicked] = useState<string[]>(user.roles)
  const m = useMutation({
    mutationFn: () => adminApi.setUserRoles(user.id, roles.data!.filter((r) => picked.includes(r.name)).map((r) => r.id), user.version),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
      onClose()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${t('admin.users.setRoles')}: ${user.displayName}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={m.isPending} disabled={!picked.length || !roles.data} onClick={() => m.mutate()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="stack-sm">
        {roles.data?.map((r) => (
          <Checkbox
            key={r.id}
            label={r.name}
            checked={picked.includes(r.name)}
            onChange={(e) => setPicked((p) => (e.target.checked ? [...p, r.name] : p.filter((x) => x !== r.name)))}
          />
        ))}
      </div>
    </Dialog>
  )
}

function EditAccount({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [displayName, setName] = useState(user.displayName)
  const [realName, setRealName] = useState(user.realName ?? '')
  const [email, setEmail] = useState(user.email ?? '')
  const [bio, setBio] = useState(user.bio ?? '')
  const [roster, setRoster] = useState(() => classFields(user.roster))
  const [rosterDirty, setRosterDirty] = useState(false)
  const save = useMutation({
    onError: () => { void qc.invalidateQueries({ queryKey: ['admin', 'users'] }) },
    mutationFn: () => adminApi.updateUser(user.id, { displayName, realName, email, bio, roster: rosterDirty && user.roster ? { ...roster, version: user.roster.version } : undefined, version: user.version }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
      void qc.invalidateQueries({ queryKey: ['admin', 'members'] })
      void qc.invalidateQueries({ queryKey: ['class'] })
      onClose()
    },
  })
  return <Dialog open onClose={onClose} title={`${t('common.edit')} · @${user.username}`}>
    <form className="form-stack" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <Field label={t('admin.users.displayName')}><Input autoFocus required value={displayName} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label={t('admin.users.realName')}><Input autoComplete="name" maxLength={100} value={realName} onChange={(e) => setRealName(e.target.value)} /></Field>
      <Field label={t('admin.users.email')}><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label={t('console.bio')}><Textarea maxLength={2000} value={bio} onChange={e => setBio(e.target.value)} /></Field>
      {user.roster && <ClassProfileFields value={roster} onChange={value => { setRoster(value); setRosterDirty(true) }} />}
      {save.error && <p role="alert">{errorMessage(save.error)}</p>}
      <Button type="submit" variant="primary" loading={save.isPending}>{t('common.save')}</Button>
    </form>
  </Dialog>
}

export function UsersAdmin() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const manage = useCan('users.manage')
  const [editing, setEditing] = useState<AdminUser | null>(null)
  const [params] = useSearchParams()
  const personId = params.get('id') ?? undefined
  const me = useAuth((s) => s.user)
  const [search, setSearch] = useState('')
  const dq = useDebounced(search, 250)
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const [rolesFor, setRolesFor] = useState<AdminUser | null>(null)
  const [deleting, setDeleting] = useState<AdminUser | null>(null)
  const [confirm, setConfirm] = useState<{ user: AdminUser; action: 'reset' | 'toggle' }>()
  const [secret, setSecret] = useState<{ password: string; expiresAt?: string } | null>(null)

  const roles = useQuery({ queryKey: ['admin', 'assignable-roles'], queryFn: adminApi.assignableRoles, enabled: manage })
  const grantableNames = new Set(roles.data?.map(group => group.name))
  const q = useQuery({
    queryKey: ['admin', 'users', dq, role, status, page, personId],
    queryFn: () => adminApi.users({ id: personId, q: dq, role, status, page, pageSize: 15 }),
    placeholderData: keepPreviousData,
  })
  const inval = () => qc.invalidateQueries({ queryKey: ['admin', 'users'] })
  const toggle = useMutation({
    mutationFn: (u: AdminUser) => (u.status === 'active' ? adminApi.disableUser(u.id, u.version) : adminApi.enableUser(u.id, u.version)),
    onSuccess: () => { setConfirm(undefined); void inval(); toast.success(t('common.saved')) },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const reset = useMutation({
    mutationFn: (user: AdminUser) => adminApi.resetPassword(user.id, user.version),
    onSuccess: (r) => { setConfirm(undefined); setSecret({ password: r.temporaryPassword, expiresAt: r.temporaryPasswordExpiresAt }); void inval() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const del = useMutation({
    mutationFn: (user: AdminUser) => adminApi.deleteUser(user.id, user.version),
    onSuccess: () => {
      void inval()
      void qc.invalidateQueries({ queryKey: ['admin', 'members'] })
      void qc.invalidateQueries({ queryKey: ['class'] })
      setDeleting(null)
    },
    onError: (e) => {
      toast.error(errorMessage(e))
      setDeleting(null)
    },
  })

  return (
    <section>
      <div className="toolbar">
        {personId && <Link to="/admin/people?view=accounts">{t('common.back')}</Link>}
        {manage && <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>{t('admin.users.add')}</Button>}
      </div>
      <div className="toolbar">
        <Input
          className="grow"
          type="search"
          placeholder={t('admin.users.search')}
          aria-label={t('common.search')}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
        {manage && <Select aria-label={t('admin.users.roles')} value={role} onChange={(e) => (setRole(e.target.value), setPage(1))}>
          <option value="">{t('admin.users.allRoles')}</option>
          {roles.data?.map((r) => (
            <option key={r.id} value={r.name}>
              {r.name}
            </option>
          ))}
        </Select>}
        <Select aria-label={t('admin.users.status')} value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))}>
          <option value="">{t('admin.users.allStatus')}</option>
          <option value="active">{t('admin.users.active')}</option>
          <option value="disabled">{t('admin.users.disabled')}</option>
        </Select>
      </div>
      <QueryBoundary pending={q.isPending} error={q.error} onRetry={() => void q.refetch()}>
        {q.data && q.data.items.length === 0 ? (
          <StateView icon="users" title={t('common.noResults')} />
        ) : (
          q.data && (
            <>
              <AdminTable data={q.data.items}
                  columns={[
                    {
                      colKey: 'displayName', title: t('admin.users.displayName'),
                      cell: ({ row: u }) => (
                        <span className="rowline admin-name">
                          <Avatar name={u.displayName} src={u.avatarUrl} size={28} />
                          <span>
                            {u.displayName}
                            {u.realName && u.realName !== u.displayName && <span className="muted small"> · {u.realName}</span>}
                            <span className="muted small"> @{u.username}</span>
                            <div className="muted small">{dash(u.email)}</div>
                            {u.roster?.title && <div className="muted small">{u.roster.title}</div>}
                          </span>
                        </span>
                      ),
                    },
                    {
                      colKey: 'roles', title: t('admin.users.roles'),
                      cell: ({ row: u }) => (
                        <span className="row-gap">
                          {u.roles.map((r) => (
                            <Badge key={r}>{r}</Badge>
                          ))}
                        </span>
                      ),
                    },
                    {
                      colKey: 'status', title: t('admin.users.status'),
                      cell: ({ row: u }) => (
                        <>{u.status === 'active' ? <Badge tone="success">{t('admin.users.active')}</Badge> : <Badge tone="danger">{t('admin.users.disabled')}</Badge>}</>
                      ),
                    },
                    { colKey: 'lastLogin', title: t('admin.users.lastLogin'), className: 'num', cell: ({ row: u }) => <>{u.lastLoginAt ? formatDate(u.lastLoginAt, { dateStyle: 'medium', timeStyle: 'short' }) : '—'}</> },
                    {
                      colKey: 'actions', title: t('common.actions'), className: 'col-actions',
                      cell: ({ row: u }) => (
                        <>{manage && roles.isSuccess && u.roles.every(name => grantableNames.has(name)) && <span className="row-actions">
                          <Button size="sm" variant="ghost" iconOnly icon="edit" aria-label={t('common.edit')} onClick={() => setEditing(u)} />
                          <Button size="sm" variant="ghost" iconOnly icon="shield" aria-label={t('admin.users.setRoles')} disabled={u.roles.includes('SuperAdmin')}
                            onClick={() => setRolesFor(u)} />
                          <Button size="sm" variant="ghost" iconOnly icon="key" aria-label={t('admin.users.resetPassword')} disabled={reset.isPending} onClick={() => setConfirm({ user: u, action: 'reset' })} />
                          <Button size="sm" variant="ghost" disabled={u.id === me?.id || u.roles.includes('SuperAdmin')} onClick={() => setConfirm({ user: u, action: 'toggle' })}>
                            {u.status === 'active' ? t('admin.users.disable') : t('admin.users.enable')}
                          </Button>
                          <Button size="sm" variant="ghost" iconOnly icon="trash" aria-label={t('common.delete')} disabled={u.id === me?.id || u.roles.includes('SuperAdmin')} onClick={() => setDeleting(u)} />
                        </span>}</>
                      ),
                    },
                  ]}
              />
              <Pagination page={page} pageSize={15} total={q.data.total} onPage={setPage} />
            </>
          )
        )}
      </QueryBoundary>

      {confirm && <ConfirmDialog open
        title={t(confirm.action === 'reset' ? 'admin.users.resetPassword' : confirm.user.status === 'active' ? 'admin.users.disable' : 'admin.users.enable')}
        body={t(confirm.action === 'reset' ? 'admin.users.confirmReset' : confirm.user.status === 'active' ? 'admin.users.confirmDisable' : 'admin.users.confirmEnable',
          { name: confirm.user.displayName, account: confirm.user.username })}
        danger={confirm.action === 'toggle' && confirm.user.status === 'active'} loading={reset.isPending || toggle.isPending}
        onClose={() => { if (!reset.isPending && !toggle.isPending) setConfirm(undefined) }}
        onConfirm={() => {
          if (reset.isPending || toggle.isPending) return
          if (confirm.action === 'reset') reset.mutate(confirm.user)
          else toggle.mutate(confirm.user)
        }} />}
      {editing && <EditAccount user={editing} onClose={() => setEditing(null)} />}
      {creating && <CreateUser onClose={() => setCreating(false)} onSecret={(password, expiresAt) => setSecret({ password, expiresAt })} />}
      {rolesFor && <RolesDialog user={rolesFor} onClose={() => setRolesFor(null)} />}
      {secret && <SecretDialog key={secret.password} title={t('admin.users.tempPassword')} password={secret.password} expiresAt={secret.expiresAt} onClose={() => setSecret(null)} />}
      <ConfirmDialog
        open={!!deleting}
        danger
        title={t('admin.users.deleteTitle')}
        body={deleting && t('admin.users.deleteBody', { name: deleting.username })}
        confirmLabel={t('common.delete')}
        loading={del.isPending}
        onConfirm={() => deleting && del.mutate(deleting)}
        onClose={() => setDeleting(null)}
      />
    </section>
  )
}
