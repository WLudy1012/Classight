import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { can, useAuth } from '@/features/auth/store'
import { errorMessage, formatDate } from '@/shared/i18n'
import { Button, ConfirmDialog, Field, Skeleton, StateView, Textarea, toast } from '@/shared/ui'
import { blogApi } from './api'

export function BlogComments({ postId }: { postId: string }) {
  const { t } = useTranslation()
  const user = useAuth((state) => state.user)
  const cache = useQueryClient()
  const [page, setPage] = useState(1)
  const [body, setBody] = useState('')
  const [removeId, setRemoveId] = useState<string>()
  const queryKey = ['blog', user?.id, 'comments', postId]
  const query = useQuery({ queryKey: [...queryKey, page], queryFn: ({ signal }) => blogApi.comments(postId, page, signal) })
  const lastPage = query.data ? Math.max(1, Math.ceil(query.data.total / query.data.pageSize)) : undefined
  useEffect(() => {
    if (lastPage !== undefined && page > lastPage) setPage(lastPage)
  }, [lastPage, page])
  const add = useMutation({
    mutationFn: (value: string) => blogApi.addComment(postId, value),
    onSuccess: () => {
      setBody('')
      setPage(1)
      void cache.invalidateQueries({ queryKey })
      toast.success(t('blog.commentAdded'))
    },
  })
  const remove = useMutation({
    mutationFn: (id: string) => blogApi.removeComment(postId, id),
    onSuccess: () => {
      setRemoveId(undefined)
      void cache.invalidateQueries({ queryKey })
      toast.success(t('blog.commentRemoved'))
    },
    onError: (error) => { setRemoveId(undefined); toast.error(errorMessage(error)); void query.refetch() },
  })
  return <section className="blog-comments" aria-labelledby="blog-comments-title">
    <h2 id="blog-comments-title">{t('blog.comments')}{!query.isError && query.data && <span className="blog-comments__count num">{query.data.total}</span>}</h2>
    {can(user, 'blog.comment') && !query.isError && <form onSubmit={(event) => {
      event.preventDefault()
      if (body.trim() && !add.isPending) add.mutate(body.trim())
    }}>
      <Field label={t('blog.writeComment')} error={add.isError ? errorMessage(add.error) : undefined}>
        <Textarea rows={3} maxLength={1000} required value={body} readOnly={add.isPending} onChange={(event) => { setBody(event.target.value); if (add.isError) add.reset() }} />
      </Field>
      <div className="blog-comments__actions"><span className="num">{body.length} / 1000</span>
        <Button type="submit" size="sm" variant="primary" loading={add.isPending} disabled={!body.trim()}>{t('blog.sendComment')}</Button>
      </div>
    </form>}
    {query.isPending && <div aria-busy="true"><Skeleton h={54} /></div>}
    {query.isError && <StateView icon="alert" title={t('common.error')} body={errorMessage(query.error)} action={<Button onClick={() => void query.refetch()}>{t('common.retry')}</Button>} />}
    {query.isSuccess && <>
      {query.data.total === 0 && <p className="blog-comments__empty">{t('blog.noComments')}</p>}
      <ol className="blog-comment-list">
        {query.data.items.map((item) => <li key={item.id}>
          <div className="blog-comment-list__meta"><strong>{item.authorName}</strong>
            <time dateTime={item.createdAt}>{formatDate(item.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</time>
            {(item.authorId === user?.id || can(user, 'blog.moderate')) && <Button size="sm" variant="ghost" icon="trash" iconOnly aria-label={t('blog.deleteCommentBy', { name: item.authorName })} onClick={() => setRemoveId(item.id)} />}
          </div>
          <p>{item.body}</p>
        </li>)}
      </ol>
      {lastPage !== undefined && lastPage > 1 && <nav className="blog-pagination" aria-label={t('blog.comments')}>
        <Button size="sm" variant="ghost" icon="chevronLeft" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('blog.previous')}</Button>
        <span className="num">{page} / {lastPage}</span>
        <Button size="sm" variant="ghost" iconRight="chevronRight" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>{t('blog.next')}</Button>
      </nav>}
    </>}
    <ConfirmDialog open={!!removeId} danger title={t('blog.deleteComment')} body={t('blog.deleteCommentPrompt')}
      loading={remove.isPending} onConfirm={() => { if (removeId) remove.mutate(removeId) }} onClose={() => setRemoveId(undefined)} />
  </section>
}
