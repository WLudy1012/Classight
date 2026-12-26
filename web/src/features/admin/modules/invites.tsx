import { CopyButton } from '@/shared/CopyButton'
import { AdminTable } from '../AdminTable'
import { useState, type FormEvent } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { adminApi, type Invite } from '@/shared/api'
import { errorMessage, fieldErrors, formatDate } from '@/shared/i18n'
import { Badge, Button, ConfirmDialog, Dialog, Field, Input, Pagination, Select, StateView, toast } from '@/shared/ui'
import { PageHeader, QueryBoundary } from '../common'

function CreateInvite({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const roles = useQuery({ queryKey: ['admin', 'assignable-roles'], queryFn: adminApi.assignableRoles })
  const [d, setD] = useState({ code: '', role: '', maxUses: '1', expiresAt: '' })
  const role = d.role || (roles.data?.find(group => group.name === '同学')?.name ?? roles.data?.find(group => group.name === 'Member')?.name ?? '')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const m = useMutation({
    mutationFn: () =>
      adminApi.createInvite({
        code: d.code.trim() || undefined,
        role,
        maxUses: Number(d.maxUses) || 1,
        expiresAt: d.expiresAt ? new Date(d.expiresAt + 'T23:59:59').toISOString() : undefined,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'invites'] })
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
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('admin.invites.add')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="invite-form" loading={m.isPending} disabled={!role}>
            {t('common.create')}
          </Button>
        </>
      }
    >
      <form id="invite-form" className="form-stack" onSubmit={submit} noValidate>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <Field label={t('admin.invites.code')} hint={t('admin.invites.codeHint')} error={fields.code}>
          <Input autoFocus value={d.code} onChange={(e) => setD((s) => ({ ...s, code: e.target.value }))} invalid={!!fields.code} />
        </Field>
        <div className="grid-2">
          <Field label={t('admin.invites.role')}>
            <Select value={role} onChange={(e) => setD((s) => ({ ...s, role: e.target.value }))}>
              {!role && <option value="" disabled>{t('admin.users.setRoles')}</option>}
              {roles.data?.map((r) => (
                <option key={r.id} value={r.name}>
                  {r.name}
                </option>
              ))}
            </Select>
            {roles.error && <span role="alert" className="form-error">{errorMessage(roles.error)}</span>}
          </Field>
          <Field label={t('admin.invites.maxUses')}>
            <Input type="number" min={1} value={d.maxUses} onChange={(e) => setD((s) => ({ ...s, maxUses: e.target.value }))} />
          </Field>
        </div>
        <Field label={t('admin.invites.expires')} hint={t('admin.invites.never')}>
          <Input type="date" value={d.expiresAt} onChange={(e) => setD((s) => ({ ...s, expiresAt: e.target.value }))} />
        </Field>
      </form>
    </Dialog>
  )
}

export default function InvitesAdmin() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<Invite | null>(null)
  const q = useQuery({ queryKey: ['admin', 'invites', page], queryFn: () => adminApi.invites({ page, pageSize: 15 }), placeholderData: keepPreviousData })
  const del = useMutation({
    mutationFn: (id: string) => adminApi.deleteInvite(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'invites'] })
      setDeleting(null)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const expired = (i: Invite) => !!i.expiresAt && new Date(i.expiresAt) < new Date()

  return (
    <div className="page">
      <PageHeader
        title={t('admin.invites.title')}
        actions={
          <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
            {t('admin.invites.add')}
          </Button>
        }
      />
      <QueryBoundary pending={q.isPending} error={q.error} onRetry={() => void q.refetch()}>
        {q.data && q.data.items.length === 0 ? (
          <StateView icon="ticket" title={t('common.noResults')} />
        ) : (
          q.data && (
            <>
              <AdminTable data={q.data.items}
                  columns={[
                    { colKey: 'code', title: t('admin.invites.code'), className: 'mono', cell: ({ row: i }) => <div className="row-gap"><code>{i.code}</code><CopyButton value={i.code} iconOnly label={t('common.copy') + ' ' + t('admin.invites.code')} /></div> },
                    { colKey: 'role', title: t('admin.invites.role'), cell: ({ row: i }) => i.role },
                    { colKey: 'used', title: t('admin.invites.used'), className: 'num', cell: ({ row: i }) => <>{i.usedCount} / {i.maxUses}</> },
                    {
                      colKey: 'expires', title: t('admin.invites.expires'), className: 'num',
                      cell: ({ row: i }) => (
                        <>{i.expiresAt ? formatDate(i.expiresAt) : t('admin.invites.never')} {expired(i) && <Badge tone="danger">{t('admin.invites.expired')}</Badge>}</>
                      ),
                    },
                    {
                      colKey: 'actions', title: t('common.actions'), className: 'col-actions',
                      cell: ({ row: i }) => (
                        <Button size="sm" variant="ghost" iconOnly icon="trash" aria-label={t('common.delete')} onClick={() => setDeleting(i)} />
                      ),
                    },
                  ]}
              />
              <Pagination page={page} pageSize={15} total={q.data.total} onPage={setPage} />
            </>
          )
        )}
      </QueryBoundary>
      {creating && <CreateInvite onClose={() => setCreating(false)} />}
      <ConfirmDialog
        open={!!deleting}
        danger
        title={t('admin.invites.deleteTitle')}
        body={deleting && t('admin.invites.deleteBody', { name: deleting.code })}
        confirmLabel={t('common.delete')}
        loading={del.isPending}
        onConfirm={() => deleting && del.mutate(deleting.id)}
        onClose={() => setDeleting(null)}
      />
    </div>
  )
}
