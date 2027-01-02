import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth/store'
import { isApiError } from '@/shared/api'
import { del, get, post, put } from '@/shared/api/client'
import { Badge, Button, ConfirmDialog, Field, Icon, Input, Spinner, Switch, Textarea, toast } from '@/shared/ui'
import type { Mode } from './api'
import { issueText } from './management'
import './management.css'

interface Item { answer: string; aliases: string[] }
interface ManagedBank { id: string; mode: Mode; name: string; builtin: boolean; enabled: boolean; version: number; items: Item[] }
const banks = '/plugins/guess/api/banks'
const toLines = (items: Item[]) => items.map(item => [item.answer, ...item.aliases].join(' | ')).join('\n')
const draftFor = (bank?: ManagedBank) => ({
  selected: bank, name: bank?.name ?? '', enabled: bank?.enabled ?? true, text: toLines(bank?.items ?? []),
})

function parse(text: string, mode: Mode, en: boolean) {
  const items: Item[] = []
  const known = new Map<string, number>()
  let error = ''
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue
    const parts = line.split(/[|｜\t]/).map(value => value.trim())
    const row = index + 1
    if (parts.length > 9 || parts.some(part => !part || part.length > 80)) {
      error = en ? 'Line ' + row + ' needs an answer and up to 8 aliases, each 1–80 characters.' : '第 ' + row + ' 行需要一个答案，最多 8 个别名，每项 1–80 字。'
      break
    }
    for (const part of parts) {
      let id = part.normalize('NFKC').replace(/\s/g, '')
      if (mode === 'block') id = id.toLowerCase().replace(/^minecraft:/, '').replaceAll('_', '')
      if (known.has(id)) {
        error = en ? 'Duplicate on lines ' + known.get(id) + ' and ' + row + ' (' + part + ')' : '第 ' + row + ' 行的「' + part + '」和第 ' + known.get(id) + ' 行重复。'
        break
      }
      known.set(id, row)
    }
    if (error) break
    items.push({ answer: parts[0]!, aliases: parts.slice(1) })
  }
  if (items.length > 300) error = en ? 'Limit each bank to 300 answers.' : '每个题库最多 300 道题。'
  return { items, error }
}

export function BankPanel({ mode: initial, onClose }: { mode: Mode; onClose: () => void }) {
  const en = useTranslation().i18n.language.startsWith('en')
  const t = (zh: string, english: string) => en ? english : zh
  const user = useAuth(s => s.user?.id)
  const qc = useQueryClient()
  const [mode, setMode] = useState(initial)
  const [draft, setDraft] = useState<ReturnType<typeof draftFor>>()
  const [confirm, setConfirm] = useState<'reset' | 'delete'>()
  const [pending, setPending] = useState<() => void>()
  const file = useRef<HTMLInputElement>(null)
  const queryKey = ['guess', 'banks', user, mode]
  const query = useQuery({
    queryKey, queryFn: ({ signal }) => get<ManagedBank[]>(banks, { mode }, signal), retry: false,
  })
  const current = draft ?? draftFor(query.data?.find(bank => bank.builtin))
  const { selected, name, text, enabled } = current
  const parsed = useMemo(() => parse(text, mode, en), [text, mode, en])
  const dirty = name !== (selected?.name ?? '') || text !== toLines(selected?.items ?? []) || enabled !== (selected?.enabled ?? true)
  function open(bank?: ManagedBank) {
    setDraft(draftFor(bank))
    action.reset()
  }
  function leave(next: () => void) {
    if (action.isPending) return
    if (dirty) setPending(() => next)
    else next()
  }
  const action = useMutation({
    mutationFn: async (kind: 'save' | 'delete' | 'reset') => {
      if (kind === 'reset' && selected) {
        return post<ManagedBank>(banks + '/' + selected.id + '/reset', { version: selected.version })
      }
      if (kind === 'delete' && selected) {
        await del(banks + '/' + selected.id, { query: { version: selected.version } })
        return
      }
      const body = { mode, name: name.trim(), enabled, items: parsed.items, version: selected?.version ?? 0 }
      return selected ? put<ManagedBank>(banks + '/' + selected.id, body) : post<ManagedBank>(banks, body)
    },
    onSuccess: (bank, kind) => {
      qc.setQueryData<ManagedBank[]>(queryKey, old => {
        if (!old) return old
        if (!bank) return old.filter(item => item.id !== selected?.id)
        return selected ? old.map(item => item.id === bank.id ? bank : item) : [...old, bank]
      })
      setDraft(bank ? draftFor(bank) : undefined)
      void qc.invalidateQueries({ queryKey: ['guess'] })
      toast.success(kind === 'reset' ? t('已恢复默认题库', 'Default bank restored') :
        bank ? t('题库已保存', 'Bank saved') : t('题库已删除', 'Bank deleted'))
    },
    onError: error => {
      if (isApiError(error) && [404, 409].includes(error.status)) void query.refetch()
    },
    onSettled: () => setConfirm(undefined),
  })
  const latest = query.data?.find(bank => bank.id === selected?.id)
  const stale = selected && query.data && selected.version !== latest?.version
  function confirmChange(kind: 'reset' | 'delete') {
    setDraft(current)
    setConfirm(kind)
  }
  async function addFile(input?: File) {
    if (!input) return
    if (input.size > 1024 * 1024) { toast.error(t('文本文件不能超过 1 MB', 'Text file exceeds 1 MB')); return }
    try {
      setDraft(current)
      const value = await input.text()
      setDraft(old => {
        if (!old || old.selected !== selected) return old
        return { ...old, text: [old.text.trimEnd(), value.trim()].filter(Boolean).join('\n') }
      })
    } catch { toast.error(t('无法读取文件', 'Cannot read this file')) }
  }
  function download() {
    const link = document.createElement('a')
    link.download = (name.trim() || mode) + '.txt'
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1500)
  }
  const formula = mode === 'formula'
  return <div className="guess-banks page">
    <header className="guess-admin-row">
      <Button size="sm" icon="arrowLeft" variant="ghost" onClick={() => leave(onClose)}>{t('返回游戏', 'Back to game')}</Button>
      <h1 className="page__title">{t('题库管理', 'Manage banks')}</h1>
    </header>
    <div className="guess-banks__grid">
      <aside>
        <div className="guess-banks__modes">
          {(['block', 'formula'] as const).map(item => <button type="button" key={item} aria-pressed={item === mode} onClick={() => {
            if (item !== mode) leave(() => { setMode(item); setDraft(undefined); action.reset() })
          }}>{item === 'block' ? t('猜方块', 'Blocks') : t('猜化学式', 'Formulas')}</button>)}
        </div>
        <Button icon="plus" variant="secondary" onClick={() => leave(() => open())}>{t('新建题库', 'New bank')}</Button>
        {query.isPending ? <Spinner /> : query.isError ? <p role="alert">{issueText(query.error)} <Button size="sm" onClick={() => void query.refetch()}>{t('重试', 'Retry')}</Button></p>
          : query.data.length ? <ul>{query.data.map(bank => <li key={bank.id}>
            <button type="button" aria-current={bank.id === selected?.id} onClick={() => leave(() => open(bank))}>
              <strong>{bank.name}</strong>
              <small>{bank.builtin && t('默认 · ', 'Default · ')}{bank.items.length} {t('题', 'answers')} · {bank.enabled ? t('已启用', 'Active') : t('已停用', 'Disabled')}</small>
              <Icon name="chevronRight" size={16} />
            </button>
          </li>)}</ul> : <p className="muted">{t('还没有自定义题库。保存后可在游戏里选用。', 'Save a bank here to make it available in the game.')}</p>}
      </aside>
      {(draft || query.data) && <form onSubmit={event => {
        event.preventDefault()
        if (dirty && !stale && !action.isPending && name.trim() && !parsed.error && parsed.items.length) action.mutate('save')
      }}>
        <div className="guess-admin-row">
          <h2>{selected?.builtin ? t('编辑默认题库', 'Edit default bank') : selected ? t('编辑题库', 'Edit bank') : t('新建题库', 'New bank')}</h2>
          <Badge>{formula ? t('猜化学式', 'Formulas') : t('猜方块', 'Blocks')}</Badge>
          <Switch checked={enabled} label={t('启用', 'Active')} onChange={e => setDraft({ ...current, enabled: e.target.checked })} disabled={action.isPending} />
        </div>
        <Field label={t('题库名称', 'Bank name')}>
          <Input required maxLength={48} placeholder={formula ? t('例如 常见氧化物', 'Common oxides') : t('例如 红石机关', 'Redstone devices')}
            disabled={action.isPending} value={name} onChange={e => setDraft({ ...current, name: e.target.value })} />
        </Field>
        <div className="guess-admin-row">
          <strong>{t('题目', 'Answers')}</strong><span className="muted">{parsed.items.length} / 300</span>
          <Button size="sm" icon="upload" variant="ghost" disabled={action.isPending} onClick={() => file.current?.click()}>{t('追加 TXT', 'Append TXT')}</Button>
          <input type="file" hidden ref={file} accept=".txt,text/plain" onChange={e => { void addFile(e.target.files?.[0]); e.target.value = '' }} />
          <Button size="sm" icon="download" variant="ghost" disabled={!text.trim()} onClick={download}>{t('导出', 'Export')}</Button>
        </div>
        <p className="muted">{t('每行一个答案，用 | 分隔可接受的别名。', 'One answer per line. Separate accepted aliases with |. ')}
          {formula ? t('化学式区分大小写，下标数字和普通数字等效。', 'Formulas are case-sensitive. Subscript digits are accepted.') : t('方块名称忽略空格、下划线和英文大小写。', 'Block names ignore spaces, underscores and case.')}</p>
        <Textarea key={selected?.id ?? mode} aria-label={t('题目与别名', 'Answers and aliases')} spellCheck={false} rows={10} value={text} disabled={action.isPending}
          placeholder={formula ? 'H2O | 水\nCO2 | 二氧化碳\nFe2O3 | 氧化铁' : '红石灯 | redstone_lamp\n活塞 | piston\n侦测器 | observer'}
          onChange={e => setDraft({ ...current, text: e.target.value })} invalid={!!parsed.error} />
        {stale ? <div role="alert" className="guess-admin-row">
          {latest ? t('题库已被其他人修改。', 'Someone else changed this bank.') : t('题库已被删除。', 'This bank was deleted.')}
          <Button size="sm" icon="refresh" onClick={() => leave(() => open(latest))}>{t('重新加载', 'Reload')}</Button>
        </div> : (parsed.error || action.isError) && <p role="alert" className="field__error">{parsed.error || issueText(action.error)}</p>}
        <footer className="guess-admin-row">
          {selected?.builtin ? <Button icon="refresh" variant="ghost" disabled={action.isPending || stale} onClick={() => confirmChange('reset')}>{t('恢复默认', 'Restore defaults')}</Button>
            : selected && <Button icon="trash" variant="ghost" disabled={action.isPending || stale} onClick={() => confirmChange('delete')}>{t('删除', 'Delete')}</Button>}
          <Button type="submit" variant="primary" disabled={!dirty || !name.trim() || !parsed.items.length || !!parsed.error || stale}
            loading={action.isPending && action.variables === 'save'}>{t('保存题库', 'Save bank')}</Button>
        </footer>
      </form>}
    </div>
    <ConfirmDialog open={!!confirm} title={confirm === 'reset' ? t('恢复默认题库？', 'Restore default bank?') : t('删除题库', 'Delete bank')}
      body={confirm === 'reset' ? t('将恢复原始名称和全部原始题目，并启用题库。已保存和未保存的修改都会被覆盖。', 'This restores the original name and questions and enables the bank. All saved and unsaved changes will be lost.') : selected?.name}
      confirmLabel={confirm === 'reset' ? t('恢复默认', 'Restore defaults') : t('删除', 'Delete')} danger loading={action.isPending}
      onClose={() => setConfirm(undefined)} onConfirm={() => confirm && action.mutate(confirm)} />
    <ConfirmDialog open={!!pending} title={t('放弃未保存的修改？', 'Discard unsaved changes?')} danger confirmLabel={t('放弃修改', 'Discard')}
      onClose={() => setPending(undefined)} onConfirm={() => { setPending(undefined); pending?.() }} />
  </div>
}
