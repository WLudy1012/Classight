import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth/store'
import { del, get, isMockApi, post } from '@/shared/api'
import { errorMessage, formatDate } from '@/shared/i18n'
import { Button, ConfirmDialog, Dialog, Field, Input, Select, toast } from '@/shared/ui'

interface TokenInfo {
  id: string
  name: string
  scopes: string[]
  expiresAt: string | null
  lastUsedAt: string | null
}
interface TokenList { tokens: TokenInfo[]; availableScopes: string[]; scopeRequirements: Record<string, string[]> }
interface Issued { token: TokenInfo; secret: string }
const path = '/me/tokens'
const labels: Record<string, [string, string]> = {
  'profile.read': ['读取我的资料', 'Read my profile'],
  'blog.read': ['阅读博客', 'Read articles'], 'blog.write': ['撰写和管理我的文章', 'Write and manage my articles'],
  'blog.comment': ['发表和撤回我的评论', 'Post and remove my comments'],
  'chat.read': ['读取群聊', 'Read class chat'], 'chat.send': ['发送和撤回我的消息', 'Send and retract my messages'],
  'announcements.read': ['阅读公告', 'Read announcements'],
}

export function PersonalTokensPanel() {
  const userId = useAuth(s => s.user?.id)
  return <TokenManager key={userId} userId={userId} />
}

function TokenManager({ userId }: { userId?: string }) {
  const en = useTranslation().i18n.language.startsWith('en')
  const tr = (zh: string, english: string) => en ? english : zh
  const label = (value: string) => labels[value]?.[en ? 1 : 0] ?? value
  const queryKey = ['personal-tokens', userId]
  const cache = useQueryClient()
  const mock = isMockApi()
  const list = useQuery({ queryKey, queryFn: () => get<TokenList>(path), enabled: !!userId && !mock })
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [days, setDays] = useState('90')
  const [scopes, setScopes] = useState<string[]>(['profile.read'])
  const [secret, setSecret] = useState('')
  const [action, setAction] = useState<{ item: TokenInfo; rotate: boolean }>()
  const refresh = () => void cache.invalidateQueries({ queryKey })
  const create = useMutation({
    mutationFn: () => post<Issued>(path, { name: name.trim(), scopes, expiresAt: days ? new Date(Date.now() + Number(days) * 86_400_000).toISOString() : null }),
    onSuccess: value => { setSecret(value.secret); setEditing(false); refresh() },
    onError: e => toast.error(errorMessage(e)),
    gcTime: 0,
  })
  const change = useMutation({
    mutationFn: async ({ item, rotate }: { item: TokenInfo; rotate: boolean }) => {
      if (rotate) return post<Issued>(`${path}/${item.id}/rotate`)
      await del(`${path}/${item.id}`)
    },
    onSuccess: value => { setAction(undefined); if (value) setSecret(value.secret); refresh() },
    onError: e => toast.error(errorMessage(e)),
    gcTime: 0,
  })
  function select(scope: string, checked: boolean) {
    const required = list.data?.scopeRequirements ?? {}
    setScopes(old => checked ? [...new Set([...old, scope, ...(required[scope] ?? [])])] :
      old.filter(value => value !== scope && !required[value]?.includes(scope)))
  }
  function closeSecret() { setSecret(''); create.reset(); change.reset() }
  return <section className="page__section" aria-labelledby="personal-tokens">
    <div className="row-between">
      <h2 className="page__h" id="personal-tokens">{tr('个人访问令牌', 'Personal access tokens')}</h2>
      {!mock && <Button size="sm" icon="plus" disabled={!list.data} onClick={() => {
        setName(''); setDays('90'); setScopes(['profile.read']); setEditing(true)
      }}>{tr('新建令牌', 'Create token')}</Button>}
    </div>
    <p className="muted">{mock ? tr('连接真实服务器后，可在这里为脚本签发令牌。', 'Connect to a server to issue tokens for scripts.') :
      tr('脚本通过 Authorization: Bearer 请求头使用令牌。每个脚本可以有独立的权限和有效期。', 'Send the token in the Authorization: Bearer header. Give each script its own permissions and expiry.')}</p>
    {list.isError && <p role="alert">{errorMessage(list.error)} <Button onClick={() => void list.refetch()}>{tr('重试', 'Retry')}</Button></p>}
    {list.data?.tokens.length === 0 && <p>{tr('还没有个人令牌。', 'No personal tokens yet.')}</p>}
    {!!list.data?.tokens.length && <ul className="sessions">{list.data.tokens.map(item => <li key={item.id}>
      <div><strong>{item.name}</strong><div>{item.scopes.map(label).join(' · ')}</div><small>
        {item.expiresAt ? tr('到期 ', 'Expires ') + formatDate(item.expiresAt) : tr('长期有效', 'No expiry')} · {item.lastUsedAt ? tr('上次使用 ', 'Last used ') + formatDate(item.lastUsedAt) : tr('尚未使用', 'Never used')}
      </small></div><div className="row-gap">
        <Button size="sm" disabled={!!item.expiresAt && Date.parse(item.expiresAt) <= Date.now()} onClick={() => setAction({ item, rotate: true })}>{tr('轮换', 'Rotate')}</Button>
        <Button size="sm" variant="danger" onClick={() => setAction({ item, rotate: false })}>{tr('撤销', 'Revoke')}</Button>
      </div></li>)}</ul>}
    <Dialog open={editing} onClose={() => { if (!create.isPending) setEditing(false) }} title={tr('新建个人令牌', 'Create personal token')}>
      <form className="form-stack" onSubmit={e => { e.preventDefault(); if (!create.isPending && name.trim() && scopes.length) create.mutate() }}>
        <Field label={tr('用途名称', 'Name')}><Input required maxLength={80} value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label={tr('有效期', 'Expiry')}><Select value={days} onChange={e => setDays(e.target.value)}>
          {[30,90,365].map(n => <option key={n} value={n}>{n}{tr(' 天', ' days')}</option>)}<option value="">{tr('长期有效', 'No expiry')}</option></Select></Field>
        <fieldset className="stack-sm"><legend>{tr('访问范围', 'Permissions')}</legend>
          {list.data?.availableScopes.map(s => <label key={s}><input type="checkbox" checked={scopes.includes(s)} onChange={e => select(s, e.target.checked)} /> {label(s)} <code>{s}</code></label>)}
        </fieldset><Button variant="primary" type="submit" disabled={!name.trim() || !scopes.length} loading={create.isPending}>{tr('创建', 'Create')}</Button>
      </form>
    </Dialog>
    <ConfirmDialog open={!!action} danger title={action?.rotate ? tr('轮换令牌', 'Rotate token') : tr('撤销令牌', 'Revoke token')}
      body={tr('操作生效后，使用「', 'Scripts using “') + (action?.item.name ?? '') + tr('」旧密钥的脚本将无法继续访问。', '” will lose access with the old secret.')}
      loading={change.isPending} onConfirm={() => { if (action && !change.isPending) change.mutate(action) }} onClose={() => { if (!change.isPending) setAction(undefined) }} />
    <Dialog open={!!secret} title={tr('保存新令牌', 'Save your new token')} onClose={closeSecret}>
      <div className="form-stack"><Field label={tr('密钥仅在此处显示一次', 'This secret is displayed once')}><Input readOnly spellCheck={false} value={secret} onFocus={e => e.target.select()} /></Field>
        <Button onClick={async () => {
          try { await navigator.clipboard.writeText(secret); toast.success(tr('已复制', 'Copied')) }
          catch { toast.error(tr('请选中密钥并手动复制', 'Select the secret and copy it manually')) }
        }}>{tr('复制密钥', 'Copy secret')}</Button>
        <Button variant="primary" onClick={closeSecret}>{tr('已保存，关闭', 'Saved, close')}</Button></div>
    </Dialog>
  </section>
}
