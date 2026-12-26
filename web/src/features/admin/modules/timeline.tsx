import { AdminTable } from '../AdminTable'
import { dateString } from '@/shared/calendar'
import { validCoverUrl } from '@/shared/CoverImage'
import { useState, type FormEvent } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { adminApi, type AdminTimelineEvent } from '@/shared/api'
import { errorMessage, fieldErrors, formatDate } from '@/shared/i18n'
import { Badge, Button, ConfirmDialog, Dialog, Field, Input, Pagination, StateView, Textarea, toast } from '@/shared/ui'
import { PageHeader, QueryBoundary } from '../common'

function EventForm({ event, onClose }: { event: AdminTimelineEvent | null; onClose: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [d, setD] = useState({
    title: event?.title ?? '',
    summary: event?.summary ?? '',
    body: event?.body ?? '',
    occurredOn: event?.occurredOn.slice(0, 10) ?? dateString(new Date()),
    coverUrl: event?.coverUrl ?? '',
    tags: event?.tags.join(', ') ?? '',
  })
  const [fields, setFields] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const m = useMutation({
    mutationFn: () => {
      const tags = [...new Set(d.tags.split(/[,，]/).map(x => x.trim()).filter(Boolean))]
      const body = { ...d, title: d.title.trim(), tags, coverUrl: d.coverUrl.trim() || undefined, media: event?.media ?? [] }
      return event ? adminApi.updateTimeline(event.id, { ...body, version: event.version }) : adminApi.createTimeline(body)
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      void qc.invalidateQueries({ queryKey: ['admin', 'timeline'] })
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
    if (m.isPending) return
    setError('')
    const issues: Record<string, string> = {}
    if (!d.title.trim()) issues.title = t('errors.required')
    if (!d.occurredOn) issues.occurredOn = t('errors.required')
    if (!validCoverUrl(d.coverUrl)) issues.coverUrl = t('info.invalidCover')
    setFields(issues)
    if (!Object.keys(issues).length) m.mutate()
  }
  const set = (k: keyof typeof d) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setD((s) => ({ ...s, [k]: e.target.value }))
  return (
    <Dialog
      open
      onClose={() => { if (!m.isPending) onClose() }}
      title={event ? t('admin.timeline.edit') : t('admin.timeline.add')}
      footer={
        <>
          <Button variant="ghost" disabled={m.isPending} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" type="submit" form="event-form" loading={m.isPending}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id="event-form" className="form-stack" onSubmit={submit} noValidate>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <Field label={t('admin.timeline.eventTitle')} error={fields.title}>
          <Input autoFocus required maxLength={200} value={d.title} onChange={set('title')} invalid={!!fields.title} />
        </Field>
        <Field label={t('admin.timeline.date')} error={fields.occurredOn}>
          <Input type="date" required value={d.occurredOn} onChange={set('occurredOn')} invalid={!!fields.occurredOn} />
        </Field>
        <Field label={t('admin.timeline.summary')} error={fields.summary}>
          <Input value={d.summary} onChange={set('summary')} invalid={!!fields.summary} />
        </Field>
        <Field label={t('admin.timeline.body')} error={fields.body}>
          <Textarea maxLength={100000} value={d.body} onChange={set('body')} invalid={!!fields.body} />
        </Field>
        <Field label={t('admin.timeline.tags')} error={fields.tags}>
          <Input value={d.tags} onChange={set('tags')} invalid={!!fields.tags} />
        </Field>
        <Field label={t('info.cover')} hint={t('info.coverHint')} error={fields.coverUrl}>
          <Input inputMode="url" maxLength={2048} value={d.coverUrl} onChange={set('coverUrl')} />
        </Field>
      </form>
    </Dialog>
  )
}

export default function TimelineAdmin() {
  const { t, i18n } = useTranslation()
  const qc = useQueryClient()
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<AdminTimelineEvent | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<AdminTimelineEvent | null>(null)
  const q = useQuery({
    queryKey: ['admin', 'timeline', i18n.language, page],
    queryFn: () => adminApi.timeline({ page, pageSize: 12 }),
    placeholderData: keepPreviousData,
  })
  const del = useMutation({
    mutationFn: (id: string) => adminApi.deleteTimeline(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'timeline'] })
      void qc.invalidateQueries({ queryKey: ['class'] })
      if (page > 1 && q.data?.items.length === 1) setPage(page - 1)
      setDeleting(null)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <div className="page">
      <PageHeader
        title={t('admin.timeline.title')}
        actions={
          <Button variant="primary" icon="plus" onClick={() => setEditing(null)}>
            {t('admin.timeline.add')}
          </Button>
        }
      />
      <QueryBoundary pending={q.isPending} error={q.error} onRetry={() => void q.refetch()}>
        {q.data && q.data.items.length === 0 ? (
          <StateView icon="timeline" title={t('info.emptyTimeline')} />
        ) : (
          q.data && (
            <>
              <AdminTable data={q.data.items}
                  columns={[
                    { colKey: 'date', title: t('admin.timeline.date'), className: 'num', cell: ({ row: ev }) => formatDate(ev.occurredOn) },
                    {
                      colKey: 'eventTitle', title: t('admin.timeline.eventTitle'),
                      cell: ({ row: ev }) => (
                        <>
                          <strong>{ev.title}</strong>
                          <div className="muted small">{ev.summary}</div>
                        </>
                      ),
                    },
                    {
                      colKey: 'tags', title: t('admin.timeline.tags'),
                      cell: ({ row: ev }) => (
                        <span className="row-gap">
                          {ev.tags.map((tag) => (
                            <Badge key={tag}>{tag}</Badge>
                          ))}
                        </span>
                      ),
                    },
                    {
                      colKey: 'actions', title: t('common.actions'), className: 'col-actions',
                      cell: ({ row: ev }) => (
                        <span className="row-actions">
                          <Button size="sm" variant="ghost" iconOnly icon="edit" aria-label={t('common.edit')} onClick={() => setEditing(ev)} />
                          <Button size="sm" variant="ghost" iconOnly icon="trash" aria-label={t('common.delete')} onClick={() => setDeleting(ev)} />
                        </span>
                      ),
                    },
                  ]}
              />
              {q.data.total > 12 && <Pagination page={page} pageSize={12} total={q.data.total} onPage={setPage} />}
            </>
          )
        )}
      </QueryBoundary>
      {editing !== undefined && <EventForm event={editing} onClose={() => setEditing(undefined)} />}
      <ConfirmDialog
        open={!!deleting}
        danger
        title={t('admin.timeline.deleteTitle')}
        body={deleting && t('admin.timeline.deleteBody', { name: deleting.title })}
        confirmLabel={t('common.delete')}
        loading={del.isPending}
        onConfirm={() => deleting && del.mutate(deleting.id)}
        onClose={() => setDeleting(null)}
      />
    </div>
  )
}
