import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { adminApi, type RegistrationApplication } from '@/shared/api'
import { useDebounced } from '@/shared/hooks'
import { errorMessage, formatDate } from '@/shared/i18n'
import { Badge, Button, ConfirmDialog, Dialog, Field, Input, Pagination, Select, StateView, Textarea, toast } from '@/shared/ui'
import { AdminTable } from '../AdminTable'
import { PageHeader, QueryBoundary } from '../common'

type Filter = RegistrationApplication['status'] | 'all'

export default function RegistrationsAdmin() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [page, setPage] = useState(1)
  const [filter, setFilter] = useState<Filter>('pending')
  const [search, setSearch] = useState('')
  const dq = useDebounced(search, 250)
  const [approving, setApproving] = useState<RegistrationApplication | null>(null)
  const [rejecting, setRejecting] = useState<RegistrationApplication | null>(null)
  const [note, setNote] = useState('')

  const q = useQuery({
    queryKey: ['admin', 'registration-applications', page, filter, dq],
    queryFn: () => adminApi.registrationApplications({
      page, pageSize: 15, status: filter === 'all' ? undefined : filter, q: dq || undefined,
    }),
    placeholderData: keepPreviousData,
  })

  const approve = useMutation({
    mutationFn: (item: RegistrationApplication) => adminApi.approveRegistrationApplication(item.id, { version: item.version }),
    onSuccess: () => {
      toast.success(t('admin.registrations.approvedToast'))
      setApproving(null)
      void qc.invalidateQueries({ queryKey: ['admin', 'registration-applications'] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const reject = useMutation({
    mutationFn: ({ item, reason }: { item: RegistrationApplication; reason: string }) =>
      adminApi.rejectRegistrationApplication(item.id, { version: item.version, note: reason.trim() || undefined }),
    onSuccess: () => {
      toast.success(t('admin.registrations.rejectedToast'))
      setRejecting(null)
      setNote('')
      void qc.invalidateQueries({ queryKey: ['admin', 'registration-applications'] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const statusLabel = (status: RegistrationApplication['status']) => t(`admin.registrations.${status}`)
  const statusTone = (status: RegistrationApplication['status']) =>
    status === 'approved' ? 'success' as const : status === 'rejected' ? 'danger' as const : undefined

  return (
    <div className="page">
      <PageHeader title={t('admin.registrations.title')} sub={t('admin.registrations.sub')} />
      <div className="toolbar">
        <Input
          className="grow"
          type="search"
          placeholder={t('admin.users.search')}
          aria-label={t('common.search')}
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1) }}
        />
        <Select
          aria-label={t('admin.registrations.filter')}
          value={filter}
          onChange={(e) => { setFilter(e.target.value as Filter); setPage(1) }}
        >
          <option value="pending">{t('admin.registrations.pending')}</option>
          <option value="approved">{t('admin.registrations.approved')}</option>
          <option value="rejected">{t('admin.registrations.rejected')}</option>
          <option value="all">{t('admin.registrations.all')}</option>
        </Select>
      </div>
      <QueryBoundary pending={q.isPending} error={q.error} onRetry={() => void q.refetch()}>
        {q.data && q.data.items.length === 0 ? (
          <StateView icon="users" title={t('admin.registrations.empty')} />
        ) : q.data && (
          <>
            <AdminTable
              data={q.data.items}
              columns={[
                {
                  colKey: 'applicant', title: t('admin.registrations.applicant'),
                  cell: ({ row: a }) => (
                    <span className="rowline">
                      <span>
                        {a.displayName}
                        {a.realName && a.realName !== a.displayName && <span className="muted small"> · {a.realName}</span>}
                        <div className="muted small">{t('admin.registrations.applicantMeta', { username: a.username })}</div>
                        {a.email && <div className="muted small">{a.email}</div>}
                      </span>
                    </span>
                  ),
                },
                {
                  colKey: 'status', title: t('admin.registrations.status'),
                  cell: ({ row: a }) => <Badge tone={statusTone(a.status)}>{statusLabel(a.status)}</Badge>,
                },
                {
                  colKey: 'createdAt', title: t('admin.registrations.submittedAt'), className: 'num',
                  cell: ({ row: a }) => formatDate(a.createdAt),
                },
                {
                  colKey: 'reviewedAt', title: t('admin.registrations.reviewedAt'), className: 'num',
                  cell: ({ row: a }) => a.reviewedAt ? formatDate(a.reviewedAt) : '—',
                },
                {
                  colKey: 'note', title: t('admin.registrations.reviewNote'),
                  cell: ({ row: a }) => a.reviewNote ? <span className="muted small">{a.reviewNote}</span> : '—',
                },
                {
                  colKey: 'actions', title: t('admin.registrations.actions'), className: 'col-actions',
                  cell: ({ row: a }) => a.status === 'pending' ? (
                    <span className="rowline">
                      <Button size="sm" variant="primary" onClick={() => setApproving(a)}>{t('admin.registrations.approve')}</Button>
                      <Button size="sm" variant="ghost" onClick={() => { setNote(''); setRejecting(a) }}>{t('admin.registrations.reject')}</Button>
                    </span>
                  ) : '—',
                },
              ]}
            />
            <Pagination page={page} pageSize={15} total={q.data.total} onPage={setPage} />
          </>
        )}
      </QueryBoundary>
      <ConfirmDialog
        open={!!approving}
        title={t('admin.registrations.approveTitle')}
        body={approving && t('admin.registrations.approveBody', { username: approving.username, name: approving.displayName })}
        confirmLabel={t('admin.registrations.approve')}
        loading={approve.isPending}
        onConfirm={() => approving && approve.mutate(approving)}
        onClose={() => { if (!approve.isPending) setApproving(null) }}
      />
      <Dialog
        open={!!rejecting}
        onClose={() => { if (!reject.isPending) setRejecting(null) }}
        title={t('admin.registrations.rejectTitle')}
        footer={(
          <>
            <Button variant="ghost" onClick={() => setRejecting(null)} disabled={reject.isPending}>{t('common.cancel')}</Button>
            <Button variant="primary" loading={reject.isPending} disabled={!rejecting}
              onClick={() => rejecting && reject.mutate({ item: rejecting, reason: note })}>
              {t('admin.registrations.reject')}
            </Button>
          </>
        )}
      >
        {rejecting && (
          <div className="form-stack">
            <p className="muted">{t('admin.registrations.rejectBody')}</p>
            <p><strong>{rejecting.displayName}</strong> <span className="muted">@{rejecting.username}</span></p>
            <Field label={t('admin.registrations.noteLabel')}>
              <Textarea rows={3} maxLength={500} placeholder={t('admin.registrations.notePlaceholder')} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
        )}
      </Dialog>
    </div>
  )
}
