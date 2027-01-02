import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth, useCan } from '@/features/auth/store'
import { adminApi, isApiError } from '@/shared/api'
import { get, put } from '@/shared/api/client'
import { useDebounced, useUnsavedChanges } from '@/shared/hooks'
import { errorMessage, fieldErrors } from '@/shared/i18n'
import { Badge, Button, ConfirmDialog, Dialog, Field, Icon, Input, Pagination, StateView, toast } from '@/shared/ui'
import { PageHeader, QueryBoundary } from '../common'
import './sponsors.css'

interface Sponsor {
  userId: string | null
  name: string
  username: string | null
  alias: string
  amount: number
}
interface List { version: number; items: Sponsor[] }
type Draft = Pick<Sponsor, 'alias' | 'amount' | 'userId'>
type Selection = { list: List; index: number }
const path = '/admin/contributors'

function useText() {
  const { t, i18n } = useTranslation()
  const en = i18n.language.startsWith('en')
  return { t, text: (zh: string, english: string) => en ? english : zh }
}

function Editor({ list, index, busy, error, onClose, onSave }: Selection & {
  busy: boolean; error: unknown; onClose: () => void; onSave: (draft: Draft) => void
}) {
  const { text, t } = useText()
  const canSearch = useCan('users.read')
  const item = list.items[index]
  const [alias, setAlias] = useState(item?.alias ?? '')
  const [amount, setAmount] = useState(item ? String(item.amount) : '')
  const [linked, setLinked] = useState(item?.userId ? { id: item.userId, name: item.name, username: item.username } : null)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [discard, setDiscard] = useState(false)
  const term = search.trim()
  const q = useDebounced(term)
  const users = useQuery({
    queryKey: ['admin', 'users', 'sponsors', q, page],
    queryFn: () => adminApi.users({ status: 'active', q, page, pageSize: 6 }),
    enabled: canSearch && !linked && !!q && term === q,
  })
  const linkedId = linked?.id ?? null
  const dirty = alias !== (item?.alias ?? '') || amount !== (item ? String(item.amount) : '') || linkedId !== (item?.userId ?? null)
  useUnsavedChanges(dirty)
  const invalid = !/^\d+(?:\.\d{1,2})?$/.test(amount) || Number(amount) < 0.01 || Number(amount) > 1000000
  const conflict = isApiError(error) && error.status === 409
  const valid = dirty && alias.trim() && !invalid && !conflict
  const requestClose = () => { if (!busy) { if (dirty) setDiscard(true); else onClose() } }
  return <>
    <Dialog open title={item ? text('编辑赞助者', 'Edit sponsor') : text('添加赞助者', 'Add sponsor')} onClose={requestClose}
      footer={<>
        <Button variant="ghost" disabled={busy} onClick={requestClose}>{t('common.cancel')}</Button>
        <Button type="submit" form="sponsor-edit" variant="primary" disabled={!valid} loading={busy}>{t('common.save')}</Button>
      </>}>
      <form id="sponsor-edit" className="form-stack" onSubmit={event => {
        event.preventDefault()
        if (valid && !busy) onSave({ userId: linkedId, alias: alias.trim(), amount: Number(amount) })
      }}>
        <div className="grid-2">
          <Field label={text('公开署名', 'Public name')} hint={text('访客可见，建议使用简称。', 'Visible to visitors. Use a short alias.')}>
            <Input value={alias} maxLength={40} disabled={busy} required onChange={e => setAlias(e.target.value)} />
          </Field>
          <Field label={text('赞助金额（元）', 'Amount (CNY)')} error={amount && invalid ? text('请输入 0.01 至 1,000,000，最多两位小数。', 'Enter 0.01–1,000,000 with up to two decimal places.') : undefined}>
            <Input type="number" inputMode="decimal" value={amount} min="0.01" max="1000000" step="0.01" required disabled={busy} onChange={e => setAmount(e.target.value)} />
          </Field>
        </div>
        <div className="stack-sm">
          <strong>{text('关联账号（可选）', 'Linked account (optional)')}</strong>
          <p className="muted small">{text('名册可见时，关于页会显示真实姓名和账号。未关联或未列入名册时仅显示公开署名。', 'Viewers with roster access see the real name and username. Unlinked and unlisted sponsors use their public name.')}</p>
          {linked ? <div className="sponsors-linked">
            <span>{linked.name} {linked.username && <small>@{linked.username}</small>}</span>
            {canSearch && <Button size="sm" disabled={busy} onClick={() => setLinked(null)}>{text('解除关联', 'Unlink')}</Button>}
          </div> : canSearch ? <>
            <Input type="search" aria-label={text('搜索账号', 'Find account')} value={search} disabled={busy}
              placeholder={text('输入用户名或真实姓名', 'Username or real name')} onChange={e => { setSearch(e.target.value); setPage(1) }} />
            {term && <QueryBoundary pending={term !== q || users.isPending} rows={2} error={users.error} onRetry={() => void users.refetch()}>
              {!users.data?.items.length && <p className="muted">{text('没有匹配的账号', 'No matching accounts')}</p>}
              <div className="sponsors-results">{users.data?.items.map(user => {
                const used = list.items.some((entry, i) => i !== index && entry.userId === user.id)
                return <button key={user.id} type="button" disabled={used || busy} onClick={() => {
                  setLinked({ id: user.id, name: user.realName || user.displayName, username: user.username })
                  setSearch(''); setPage(1)
                }}>
                  <span>{user.realName || user.displayName} <small>@{user.username}</small></span>
                  {used ? <small>{text('已关联', 'In use')}</small> : <Icon name="plus" />}
                </button>
              })}</div>
              {!!users.data && users.data.total > 6 && <Pagination page={page} pageSize={6} total={users.data.total} onPage={setPage} />}
            </QueryBoundary>}
          </> : <p className="muted small">{text('需要查看账号权限才能关联。', 'Linking requires permission to view accounts.')}</p>}
        </div>
        {conflict ? <div role="alert" className="stack-sm">
          <p>{text('其他管理员已更新列表。请刷新后重新编辑。', 'The list changed. Reload before editing again.')}</p>
          <Button disabled={busy} onClick={requestClose}>{text('放弃修改并刷新', 'Discard changes and reload')}</Button>
        </div> : !!error && <p className="form-error" role="alert">{Object.values(fieldErrors(error))[0] || errorMessage(error)}</p>}
      </form>
    </Dialog>
    <ConfirmDialog open={discard} danger title={text('放弃未保存的修改？', 'Discard unsaved changes?')} confirmLabel={text('放弃修改', 'Discard')}
      onClose={() => setDiscard(false)} onConfirm={onClose} />
  </>
}

export default function SponsorsAdmin() {
  const { text, t } = useText()
  const canWrite = useCan('site.settings.write')
  const user = useAuth(state => state.user?.id)
  const qc = useQueryClient()
  const key = ['admin', 'contributors', user]
  const query = useQuery({ queryKey: key, queryFn: ({ signal }) => get<List>(path, undefined, signal), refetchOnWindowFocus: false })
  const [edit, setEdit] = useState<Selection>()
  const [remove, setRemove] = useState<Selection>()
  const list = query.data
  const items = list?.items ?? []
  const total = items.reduce((sum, row) => sum + Math.round(row.amount * 100), 0) / 100
  const money = (value: number) => value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const save = useMutation({
    mutationFn: ({ version, items }: { version: number; items: Draft[] }) =>
      put<List>(path, { version, items: items.map(({ alias, userId, amount }) => ({ alias, userId, amount })) }),
    onSuccess: data => {
      qc.setQueryData(key, data)
      setEdit(undefined); setRemove(undefined)
      toast.success(text('赞助者列表已更新', 'Sponsors updated'))
    },
    onError: error => {
      if (edit) return
      setRemove(undefined)
      toast.error(Object.values(fieldErrors(error))[0] || errorMessage(error))
      if (isApiError(error) && error.status === 409) void query.refetch()
    },
  })
  function move(index: number, delta: number) {
    if (!list || save.isPending || !canWrite) return
    const next = [...list.items]
    next.splice(index + delta, 0, ...next.splice(index, 1))
    save.mutate({ version: list.version, items: next })
  }
  function start(index: number) {
    if (!list || save.isPending || !canWrite) return
    save.reset()
    setEdit({ list, index })
  }
  const deleting = remove && remove.list.items[remove.index]
  return <div className="page sponsors">
    <PageHeader title={t('about.sponsors')} sub={text('保存后立即更新关于页，列表顺序即展示顺序。', 'Changes appear immediately on the About page in this order.')}
      actions={<>
        <a className="sponsors-preview" href="/about" target="_blank" rel="noopener noreferrer">{text('查看关于页', 'View About')} <Icon name="externalLink" size={16} /></a>
        {canWrite ? <Button variant="primary" icon="plus" disabled={!list || save.isPending || items.length >= 200}
          onClick={() => start(items.length)}>{text('添加赞助者', 'Add sponsor')}</Button> : <Badge>{text('只读', 'Read only')}</Badge>}
      </>} />
    <QueryBoundary pending={query.isPending} error={query.error} onRetry={() => void query.refetch()}>
      <div className="sponsors-summary">
        <strong>{text('赞助合计', 'Total received')} <b>¥{money(total)}</b></strong>
        <span className="muted">{items.length} / 200 {text('人', 'sponsors')}</span>
      </div>
      {!items.length ? <StateView icon="star" title={text('还没有赞助者', 'No sponsors yet')} /> :
        <ol className="sponsors-list">{items.map((item, index) => <li key={item.userId ?? index}>
          <span className="sponsors-order">{index + 1}</span>
          <div className="sponsors-person">
            <strong>{item.alias}</strong>
            <small>{item.userId ? item.username ? item.name + ' · @' + item.username : text('已关联，账号未展示', 'Linked, account hidden') : text('未关联账号', 'No linked account')}</small>
          </div>
          <strong className="sponsors-amount">¥{money(item.amount)}</strong>
          {canWrite && <div className="sponsors-actions">
            <Button size="sm" variant="ghost" icon="arrowUp" iconOnly aria-label={text('上移 ', 'Move up ') + item.alias} disabled={save.isPending || index === 0} onClick={() => move(index, -1)} />
            <Button size="sm" variant="ghost" icon="arrowDown" iconOnly aria-label={text('下移 ', 'Move down ') + item.alias} disabled={save.isPending || index === items.length - 1} onClick={() => move(index, 1)} />
            <Button size="sm" icon="edit" disabled={save.isPending} onClick={() => start(index)}>{t('common.edit')}</Button>
            <Button size="sm" variant="ghost" icon="trash" iconOnly aria-label={text('删除 ', 'Delete ') + item.alias} disabled={save.isPending} onClick={() => list && setRemove({ list, index })} />
          </div>}
        </li>)}</ol>}
    </QueryBoundary>
    {canWrite && edit && <Editor {...edit} busy={save.isPending} error={save.error} onClose={() => {
      setEdit(undefined)
      if (isApiError(save.error) && save.error.status === 409) void query.refetch()
    }} onSave={draft => {
      const next: Draft[] = [...edit.list.items]
      next[edit.index] = draft
      save.mutate({ version: edit.list.version, items: next })
    }} />}
    <ConfirmDialog open={!!deleting && canWrite} danger title={text('从赞助者列表中移除？', 'Remove this sponsor?')}
      body={deleting && deleting.alias + ' · ¥' + money(deleting.amount)} confirmLabel={t('common.delete')} loading={save.isPending}
      onClose={() => { if (!save.isPending) setRemove(undefined) }} onConfirm={() => {
        if (remove && canWrite && !save.isPending) save.mutate({ version: remove.list.version, items: remove.list.items.filter((_, i) => i !== remove.index) })
      }} />
  </div>
}
