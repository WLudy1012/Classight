import { useState, type ComponentType } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { PageHeader, QueryBoundary } from '@/shared/page'
import { useAuth } from '@/features/auth/store'
import { isApiError } from '@/shared/api/errors'
import { useDocumentTitle } from '@/shared/hooks'
import { errorMessage, fieldErrors, formatDate } from '@/shared/i18n'
import { Badge, Button, Field, Icon, Input, LinkButton, Pagination, Select, StateView, Textarea, toast } from '@/shared/ui'
import { feedbackApi, feedbackCategories, feedbackFields, feedbackStatuses, type FeedbackCategory, type FeedbackDetail, type FeedbackInput, type FeedbackStatus } from './api'
import './feedback.css'

const pageSize = 15
export const listKey = (userId: string, admin: boolean) => ['feedback', userId, admin ? 'admin' : 'mine', 'list'] as const
export const detailKey = (userId: string, admin: boolean, id: string) => ['feedback', userId, admin ? 'admin' : 'mine', 'detail', id] as const
const dateTime: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }

function updateParams(current: URLSearchParams, changes: Record<string, string | undefined>) {
  const next = new URLSearchParams(current)
  for (const [key, value] of Object.entries(changes)) {
    if (value) next.set(key, value)
    else next.delete(key)
  }
  return next
}

function useFeedbackLocation() {
  const [params, setParams] = useSearchParams()
  const go = (changes: Record<string, string | undefined>) => setParams(updateParams(params, changes))
  const target = (changes: Record<string, string | undefined>) => `?${updateParams(params, changes).toString()}`
  return { params, go, target }
}

function FeedbackStatusBadge({ status }: { status: FeedbackStatus }) {
  const { t } = useTranslation()
  return <Badge tone={status === 'resolved' ? 'success' : status === 'in_progress' ? 'solid' : undefined}>{t(`feedback.statuses.${status}`)}</Badge>
}

function FeedbackList({ admin, userId }: { admin: boolean; userId: string }) {
  const { t } = useTranslation()
  const { params, go, target } = useFeedbackLocation()
  const category = feedbackCategories.find((value) => value === params.get('category'))
  const status = feedbackStatuses.find((value) => value === params.get('status'))
  const requestedPage = Number(params.get('page') ?? 1)
  const page = Number.isSafeInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 100_000 ? requestedPage : 1
  const query = useQuery({
    queryKey: [...listKey(userId, admin), category, status, page],
    queryFn: ({ signal }) => feedbackApi.list(admin, { category, status, page, pageSize }, signal),
  })
  const data = query.data

  return <>
    <PageHeader title={t(admin ? 'feedback.admin' : 'feedback.title')} sub={t(admin ? 'feedback.adminDescription' : 'feedback.description')}
      actions={!admin && <LinkButton to={target({ new: '1' })} variant="primary" icon="plus">{t('feedback.create')}</LinkButton>} />
    <div className="feedback__filters">
      <Field label={t('feedback.categoryLabel')}>
        <Select value={category ?? ''} onChange={(event) => go({ category: event.currentTarget.value, page: undefined })}>
          <option value="">{t('feedback.allCategories')}</option>
          {feedbackCategories.map((value) => <option key={value} value={value}>{t(`feedback.categories.${value}`)}</option>)}
        </Select>
      </Field>
      <Field label={t('feedback.statusLabel')}>
        <Select value={status ?? ''} onChange={(event) => go({ status: event.currentTarget.value, page: undefined })}>
          <option value="">{t('feedback.allStatuses')}</option>
          {feedbackStatuses.map((value) => <option key={value} value={value}>{t(`feedback.statuses.${value}`)}</option>)}
        </Select>
      </Field>
    </div>
    <QueryBoundary pending={query.isPending} error={query.error} onRetry={() => void query.refetch()}>
      {data && (data.items.length ? <ul className="feedback__list">
        {data.items.map((item) => <li key={item.id}>
          <Link to={target({ id: item.id })} className="feedback__row">
            <span className="feedback__row-title">
              <strong>{item.title}</strong>
              <span className="muted">{t(`feedback.categories.${item.category}`)}{admin && ` · ${item.authorName}`}</span>
            </span>
            <FeedbackStatusBadge status={item.status} />
            <time dateTime={item.updatedAt} className="muted feedback__list-date">{formatDate(item.updatedAt)}</time>
            <Icon name="chevronRight" size={16} />
          </Link>
        </li>)}
      </ul> : <StateView icon="chat" title={t(!admin && !status && !category && page === 1 ? 'feedback.empty' : 'feedback.noMatch')} />)}
      {data && (data.total > pageSize || page > 1) && <Pagination page={page} pageSize={pageSize} total={data.total}
        onPage={(next) => go({ page: next > 1 ? String(next) : undefined })} />}
    </QueryBoundary>
  </>
}

function FeedbackCreate({ userId }: { userId: string }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { target } = useFeedbackLocation()
  const [draft, setDraft] = useState<FeedbackInput>({ category: 'feature', title: '', body: '' })
  const mutation = useMutation({
    mutationFn: feedbackApi.create,
    onSuccess: (value) => {
      queryClient.setQueryData(detailKey(userId, false, value.id), value)
      void queryClient.invalidateQueries({ queryKey: listKey(userId, false) })
      toast.success(t('feedback.submitted'))
      navigate(target({ new: undefined, id: value.id }), { replace: true })
    },
  })
  const errors = fieldErrors(mutation.error)
  const canSubmit = !!draft.title.trim() && !!draft.body.trim()
  return <>
    <div className="feedback__back"><LinkButton to={target({ new: undefined })} icon="arrowLeft" variant="ghost" size="sm">{t('feedback.back')}</LinkButton></div>
    <PageHeader title={t('feedback.createTitle')} sub={t('feedback.privateHint')} />
    <form className="feedback__form" onSubmit={(event) => {
      event.preventDefault()
      if (canSubmit && !mutation.isPending) mutation.mutate({ ...draft, title: draft.title.trim(), body: draft.body.trim() })
    }}>
      <Field label={t('feedback.categoryLabel')} error={errors.category}>
        <Select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.currentTarget.value as FeedbackCategory })}>
          {feedbackCategories.map((value) => <option key={value} value={value}>{t(`feedback.categories.${value}`)}</option>)}
        </Select>
      </Field>
      <Field label={t('feedback.titleLabel')} error={errors.title}>
        <Input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.currentTarget.value })} required maxLength={feedbackFields.title} invalid={!!errors.title} />
      </Field>
      <Field label={t('feedback.bodyLabel')} hint={t('feedback.bodyHint')} error={errors.body}>
        <Textarea value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.currentTarget.value })} required maxLength={feedbackFields.body} rows={7} invalid={!!errors.body} />
      </Field>
      {mutation.error && <p role="alert" className="form-error">{errorMessage(mutation.error)}</p>}
      <Button type="submit" variant="primary" loading={mutation.isPending} disabled={!canSubmit}>{t('feedback.submit')}</Button>
    </form>
  </>
}

type ResponseForm = ComponentType<{ value: FeedbackDetail; userId: string; reload: () => Promise<{ data?: FeedbackDetail; isSuccess: boolean }> }>

function FeedbackDetails({ response: Response, id, userId }: { response?: ResponseForm; id: string; userId: string }) {
  const { t } = useTranslation()
  const { target } = useFeedbackLocation()
  const admin = !!Response
  const query = useQuery({ queryKey: detailKey(userId, admin, id), queryFn: ({ signal }) => feedbackApi.detail(admin, id, signal) })
  const value = query.data
  return <>
    <div className="feedback__back"><LinkButton to={target({ id: undefined })} icon="arrowLeft" variant="ghost" size="sm">{t('feedback.back')}</LinkButton></div>
    {isApiError(query.error) && query.error.status === 404 ? <StateView icon="chat" title={t('feedback.notFound')} /> :
      <QueryBoundary pending={query.isPending} error={value ? null : query.error} onRetry={() => void query.refetch()} rows={3}>
        {value && <>
          <PageHeader title={value.title} actions={<FeedbackStatusBadge status={value.status} />} />
          <div className="feedback__meta muted">
            <span>{t(`feedback.categories.${value.category}`)}</span>
            {admin && <span>{t('feedback.author')} · {value.authorName}</span>}
            <time dateTime={value.updatedAt}>{t('feedback.updatedAt')} · {formatDate(value.updatedAt, dateTime)}</time>
          </div>
          <p className="feedback__text feedback__content">{value.body}</p>
          <section className="feedback__replies" aria-labelledby="feedback-replies">
            <h2 id="feedback-replies" className="page__h">{t('feedback.replies')}</h2>
            {value.replies.length ? <ul>
              {value.replies.map((reply) => <li key={reply.id}>
                <header><strong>{reply.authorName}</strong><time dateTime={reply.createdAt} className="muted">{formatDate(reply.createdAt, dateTime)}</time></header>
                <p className="feedback__text">{reply.body}</p>
              </li>)}
            </ul> : <p className="muted">{t('feedback.noReplies')}</p>}
          </section>
          {Response && <Response key={id} value={value} userId={userId} reload={query.refetch} />}
        </>}
      </QueryBoundary>}
  </>
}

export default function FeedbackPage({ response }: { response?: ResponseForm }) {
  const admin = !!response
  const { t } = useTranslation()
  const userId = useAuth((state) => state.user?.id)
  const [params] = useSearchParams()
  const id = params.get('id')
  useDocumentTitle(t(admin ? 'feedback.admin' : 'feedback.title'))
  if (!userId) return null
  return <div className="page feedback">
    {id ? <FeedbackDetails response={response} id={id} userId={userId} /> : !admin && params.has('new')
      ? <FeedbackCreate userId={userId} /> : <FeedbackList admin={admin} userId={userId} />}
  </div>
}
