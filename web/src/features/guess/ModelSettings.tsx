import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useCan } from '@/features/auth/store'
import { get, post, put } from '@/shared/api/client'
import { Badge, Button, Checkbox, Field, Icon, Input, Spinner, toast } from '@/shared/ui'
import { issueText } from './management'
import './management.css'

interface Config { endpoint: string; model: string; hasKey: boolean; ready: boolean }
const path = '/plugins/guess/api/model'
const key = ['guess', 'model'] as const

export function ModelSettings({ readOnly }: { readOnly: boolean }) {
  const en = useTranslation().i18n.language.startsWith('en')
  const query = useQuery({
    queryKey: key, queryFn: ({ signal }) => get<Config>(path, undefined, signal),
    retry: false, refetchOnWindowFocus: false,
  })
  if (query.isPending) return <Spinner />
  if (query.isError) return <p role="alert">{issueText(query.error)} <Button size="sm" onClick={() => void query.refetch()}>{en ? 'Retry' : '重试'}</Button></p>
  return <SettingsForm config={query.data} readOnly={readOnly} en={en} />
}

function SettingsForm({ config, readOnly, en }: { config: Config; readOnly: boolean; en: boolean }) {
  const qc = useQueryClient()
  const canEdit = useCan('guess.bank.manage')
  const canPlay = useCan('guess.play')
  const canWrite = useCan('site.settings.write') && !readOnly
  const t = (zh: string, english: string) => en ? english : zh
  const [endpoint, setEndpoint] = useState(config.endpoint || 'https://api.openai.com/v1')
  const [model, setModel] = useState(config.model)
  const [secret, setSecret] = useState('')
  const [clearKey, setClearKey] = useState(false)
  const dirty = endpoint.trim() !== config.endpoint || model.trim() !== config.model || !!secret.trim() || clearKey
  const tokenHub = /^https:\/\/tokenhub\.tencentmaas\.com(?:[:/]|$)/i.test(endpoint.trim())
  const test = useMutation({
    mutationFn: () => post<{ ok: boolean }>(path + '/test'),
    retry: false,
  })
  const save = useMutation({
    onMutate: () => test.reset(),
    mutationFn: () => put<Config>(path, {
      endpoint: endpoint.trim(), model: model.trim(), apiKey: clearKey ? null : secret.trim() || null, clearKey,
    }),
    onSuccess: data => {
      setSecret('')
      setClearKey(false)
      setEndpoint(data.endpoint)
      setModel(data.model)
      qc.setQueryData(key, data)
      void qc.invalidateQueries({ queryKey: ['guess'], predicate: q => q.queryKey[1] !== 'model' })
      toast.success(t('模型设置已保存', 'Model settings saved'))
    },
  })
  const busy = save.isPending || test.isPending
  return <form className="guess-model" onSubmit={event => { event.preventDefault(); if (canWrite && !busy) save.mutate() }}>
    <div className="guess-admin-row">
      <Icon name="globe" /><strong>{t('联网判题', 'Web-assisted answers')}</strong>
      <Badge>{dirty ? t('未保存', 'Unsaved') : config.ready ? t('已配置', 'Configured') : t('待配置', 'Not configured')}</Badge>
    </div>
    <p className="muted">{tokenHub
      ? t('模型主动调用检索工具。服务器用方块名查询 Minecraft Wiki，用化学式查询 PubChem，模型根据结果回答是或否。每次独立判题，不发送历史对话。', 'The model requests a Minecraft Wiki or PubChem lookup by target. It answers yes or no from the result without conversation history.')
      : t('使用支持 web_search 的 OpenAI 兼容 Responses 接口。模型每次独立检索后回答是或否，不发送历史对话。', 'Use a Responses endpoint with web_search. Questions are checked independently without conversation history.')}</p>
    <fieldset disabled={!canWrite || busy} onChange={() => { test.reset(); save.reset() }}>
      <Field label={t('接口地址', 'API base URL')} hint={tokenHub && t('TokenHub 需支持 Responses 函数调用，每次判题最多调用模型两次。', 'TokenHub requires Responses function calling. Each question uses up to two model calls.')}>
        <Input type="url" required value={endpoint} placeholder="https://api.openai.com/v1" onChange={e => setEndpoint(e.target.value)} />
      </Field>
      <Field label={t('模型名称', 'Model ID')}>
        <Input value={model} required={!clearKey} placeholder={t('填写服务商提供的模型 ID', 'Model ID from your provider')} onChange={e => setModel(e.target.value)} />
      </Field>
      <Field label="API Key" hint={config.hasKey ? t('留空保留已有密钥。更换服务地址时请重新填写。', 'Leave blank to keep the key. Re-enter it when changing providers.') : t('密钥仅保存在服务端。', 'The key is stored on the server only.')}>
        <Input type="password" autoComplete="new-password" disabled={clearKey} placeholder={config.hasKey && !clearKey ? '••••••••' : ''} value={secret} onChange={e => setSecret(e.target.value)} />
      </Field>
      {config.hasKey && <Checkbox checked={clearKey} label={t('保存时移除密钥并暂停联网判题', 'Remove the key and pause web answers on save')}
        onChange={e => { setClearKey(e.target.checked); setSecret('') }} />}
    </fieldset>
    {save.isError && <p role="alert" className="field__error">{issueText(save.error)}</p>}
    <div className="guess-admin-row">
      {canWrite && <Button type="submit" variant="primary" loading={save.isPending} disabled={busy}>{t('保存模型配置', 'Save model settings')}</Button>}
      {canEdit && canPlay && <a href="/center/guess?manage=1">{t('管理题库', 'Manage banks')} ↗</a>}
    </div>
    {canWrite && <div className="guess-test">
      <div className="guess-admin-row">
        <Button type="button" icon="globe" disabled={!config.ready || dirty || busy} loading={test.isPending}
          onClick={() => { if (config.ready && !dirty && !busy) test.mutate() }}>
          {t('测试联网判题', 'Test web judging')}
        </Button>
        <p className="muted">{dirty || !config.ready
          ? t('请先保存完整的模型配置。', 'Save a complete model configuration first.')
          : t('每次测试会向服务商发送一道测试题，可能产生费用。', 'Each test sends one sample question to your provider and may incur charges.')}</p>
      </div>
      {test.isError && <p role="alert" className="field__error">{issueText(test.error)}</p>}
      {test.isSuccess && (test.data?.ok
        ? <p role="status">{t('测试通过，模型已完成联网搜索并答对测试题。', 'Test passed. The model searched the web and answered correctly.')}</p>
        : <p role="alert" className="field__error">{t('未通过联网判题测试。', 'Web judging test failed.')}</p>)}
    </div>}
  </form>
}
