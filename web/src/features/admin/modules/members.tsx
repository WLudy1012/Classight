import { AdminTable } from '../AdminTable'
import { Link, useSearchParams } from 'react-router-dom'
import { useState, type FormEvent } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { adminApi, type AdminMember } from '@/shared/api'
import { useDebounced } from '@/shared/hooks'
import { errorMessage, fieldErrors, formatDate } from '@/shared/i18n'
import { Avatar, Badge, Button, Checkbox, ConfirmDialog, Dialog, Field, Input, Pagination, Select, StateView, Textarea, toast } from '@/shared/ui'
import { dash, QueryBoundary } from '../common'
import { useCan } from '@/features/auth/store'
import { CreateUser, SecretDialog } from './users'

interface Draft {
  displayName: string
  title: string
  joinedOn: string
  intro: string
}
const EMPTY: Draft = { displayName: '', title: '', joinedOn: '', intro: '' }

function MemberForm({ member, onClose }: { member: AdminMember | null; onClose: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [d, setD] = useState<Draft>(
    member
      ? { displayName: member.displayName, title: member.title ?? '', joinedOn: member.joinedOn?.slice(0, 10) ?? '', intro: member.intro ?? '' }
      : EMPTY,
  )
  const [listed, setListed] = useState(member?.listed ?? true)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const m = useMutation({
    mutationFn: () =>
      member
        ? adminApi.updateMember(member.id, { ...d, listed, role: member.role, avatarUrl: member.avatarUrl, joinedOn: d.joinedOn || undefined, version: member.version })
        : adminApi.createMember({ ...d, listed, joinedOn: d.joinedOn || undefined }),
    onSuccess: () => {
      toast.success(t('common.saved'))
      void qc.invalidateQueries({ queryKey: ['admin', 'members'] })
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
      void qc.invalidateQueries({ queryKey: ['class'] })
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
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setD((s) => ({ ...s, [k]: e.target.value }))
  return (
    <Dialog
      open
      onClose={onClose}
      title={member ? t('admin.members.edit') : t('admin.members.add')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="member-form" loading={m.isPending}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="member-form" className="form-stack" onSubmit={submit} noValidate>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <Field hint={member?.linkedUserId ? t('admin.members.linkedName') : undefined} label={t('admin.members.name')} error={fields.displayName}>
          <Input autoFocus readOnly={!!member?.linkedUserId} value={d.displayName} onChange={set('displayName')} invalid={!!fields.displayName} />
        </Field>
        <div className="grid-2">
          <Field label={t('admin.members.role')}>
            <Input value={d.title} onChange={set('title')} />
          </Field>
          <Field label={t('admin.members.joinedOn')}>
            <Input type="date" value={d.joinedOn} onChange={set('joinedOn')} />
          </Field>
        </div>
        <Field label={t('admin.members.intro')}>
          <Textarea value={d.intro} onChange={set('intro')} />
        </Field>
        <Checkbox label={t('admin.members.listed')} checked={listed} onChange={(e) => setListed(e.target.checked)} />
      </form>
    </Dialog>
  )
}

function LinkDialog({ member, onClose }: { member: AdminMember; onClose: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const q = useDebounced(search, 250)
  const users = useQuery({ queryKey: ['admin', 'users', 'claim', q, page], queryFn: () => adminApi.users({ claimable: true, q, page, pageSize: 20 }) })
  const [userId, setUserId] = useState('')
  const selected = users.data?.items.find((user) => user.id === userId && user.canClaimMember && user.memberVersion !== undefined)
  const link = useMutation({
    mutationFn: () => adminApi.linkMember(member.id, { userId, userVersion: selected!.version, sourceVersion: selected!.memberVersion!, version: member.version }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'members'] })
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
      void qc.invalidateQueries({ queryKey: ['class'] })
      onClose()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${t('admin.members.claim')}: ${member.displayName}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={!selected} loading={link.isPending} onClick={() => link.mutate()}>
            {t('admin.members.claim')}
          </Button>
        </>
      }
    >
      <p>{t('admin.members.claimHelp')}</p>
      <Field label={t('common.search')}><Input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); setUserId('') }} /></Field>
      <QueryBoundary pending={users.isPending} error={users.error} onRetry={() => void users.refetch()}>
      <Field label={t('admin.members.linkTo')}>
        <Select value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">—</option>
          {users.data?.items.filter((u) => u.canClaimMember).map((u) => (
            <option key={u.id} value={u.id}>
              {u.displayName} (@{u.username})
            </option>
          ))}
        </Select>
      </Field>
      {users.data && <Pagination page={page} pageSize={20} total={users.data.total} onPage={(next) => { setPage(next); setUserId('') }} />}
      </QueryBoundary>
    </Dialog>
  )
}

export function MembersAdmin({ pendingOnly = false }: { pendingOnly?: boolean } = {}) {
  const { t, i18n } = useTranslation()
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const dq = useDebounced(search, 250)
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<AdminMember | null | undefined>(undefined) // undefined = closed, null = new
  const manage = useCan('users.manage')
  const [params] = useSearchParams()
  const personId = params.get('id') ?? undefined
  const readAccounts = useCan('users.read')
  const [unlinkedOnly, setUnlinked] = useState(false)
  const unlinked = pendingOnly || unlinkedOnly
  const [provision, setProvision] = useState<AdminMember | null>(null)
  const [secret, setSecret] = useState<string | null>(null)
  const [linking, setLinking] = useState<AdminMember | null>(null)
  const [deleting, setDeleting] = useState<AdminMember | null>(null)

  const q = useQuery({
    queryKey: ['admin', 'members', i18n.language, dq, page, unlinked, personId],
    queryFn: () => adminApi.members({ id: personId, q: dq, account: unlinked ? 'unlinked' : undefined, page, pageSize: 15 }),
    placeholderData: keepPreviousData,
  })
  const del = useMutation({
    mutationFn: (member: AdminMember) => adminApi.deleteMember(member.id, member.version),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'members'] })
      void qc.invalidateQueries({ queryKey: ['class'] })
      setDeleting(null)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <section>
      <div className="toolbar">
        {personId && <Link to="/admin/people?view=roster">{t('common.back')}</Link>}
        {!pendingOnly && <Button variant="primary" icon="plus" onClick={() => setEditing(null)}>{t('admin.members.add')}</Button>}
        {!pendingOnly && <Checkbox label={t('admin.members.createProfile')} checked={unlinked} onChange={(e) => { setUnlinked(e.target.checked); setPage(1) }} />}
        <Input
          className="grow"
          type="search"
          placeholder={t('admin.members.search')}
          aria-label={t('common.search')}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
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
                      colKey: 'name', title: t('admin.members.name'),
                      cell: ({ row: m }) => (
                        <span className="rowline admin-name">
                          <Avatar name={m.displayName} src={m.avatarUrl} size={28} />
                          <span>{m.displayName}{!m.listed && <small className="muted"> · {t('admin.members.privateRecord')}</small>}</span>
                        </span>
                      ),
                    },
                    { colKey: 'role', title: t('admin.members.role'), cell: ({ row: m }) => dash(m.title) },
                    { colKey: 'joinedOn', title: t('admin.members.joinedOn'), className: 'num', cell: ({ row: m }) => m.joinedOn ? formatDate(m.joinedOn) : '—' },
                    {
                      colKey: 'linked', title: t('admin.members.linked'),
                      cell: ({ row: m }) => (
                        <>{m.linkedUserId ? <Badge tone="success">{readAccounts ? <Link to={`/admin/people?view=accounts&id=${m.linkedUserId}`}>{t('admin.members.linked')}</Link> : t('admin.members.linked')}</Badge> : <Badge>{t('admin.members.unlinked')}</Badge>}</>
                      ),
                    },
                    {
                      colKey: 'actions', title: t('common.actions'), className: 'col-actions',
                      cell: ({ row: m }) => (
                        <span className="row-actions">
                          {!m.linkedUserId && manage && <Button size="sm" variant="ghost" onClick={() => setProvision(m)}>{t('admin.members.provision')}</Button>}
                          {!m.linkedUserId && manage && readAccounts && <Button size="sm" variant="ghost" onClick={() => setLinking(m)}>{t('admin.members.claim')}</Button>}
                          <Button size="sm" variant="ghost" iconOnly icon="edit" aria-label={t('common.edit')} onClick={() => setEditing(m)} />
                          {!m.linkedUserId && <Button size="sm" variant="ghost" iconOnly icon="trash" aria-label={t('common.delete')} onClick={() => setDeleting(m)} />}
                        </span>
                      ),
                    },
                  ]}
              />
              <Pagination page={page} pageSize={15} total={q.data.total} onPage={setPage} />
            </>
          )
        )}
      </QueryBoundary>

      {provision && <CreateUser member={provision} onClose={() => setProvision(null)} onSecret={setSecret} />}
      {secret && <SecretDialog title={t('admin.users.tempPassword')} password={secret} onClose={() => setSecret(null)} />}
      {editing !== undefined && <MemberForm member={editing} onClose={() => setEditing(undefined)} />}
      {linking && <LinkDialog member={linking} onClose={() => setLinking(null)} />}
      <ConfirmDialog
        open={!!deleting}
        danger
        title={t('admin.members.deleteTitle')}
        body={deleting && t('admin.members.deleteBody', { name: deleting.displayName })}
        confirmLabel={t('common.delete')}
        loading={del.isPending}
        onConfirm={() => deleting && del.mutate(deleting)}
        onClose={() => setDeleting(null)}
      />
    </section>
  )
}
