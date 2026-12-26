import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { adminApi, api, authApi, type AdminDatabaseProvider, type AdminSystemOptions } from '@/shared/api'
import { can, useAuth } from '@/features/auth/store'
import { errorMessage } from '@/shared/i18n'
import { Badge, Button, ConfirmDialog, Field, Input, Select, Switch, Textarea, toast } from '@/shared/ui'
import { PageHeader, QueryBoundary } from '../common'

function uptime(s: number) {
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  return [d && `${d}d`, (d || h) && `${h}h`, `${m}m`].filter(Boolean).join(' ')
}

function SystemConfig() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const query = useQuery({ queryKey: ['admin', 'system', 'config'], queryFn: adminApi.systemConfig, retry: false })
  const [provider, setProvider] = useState<AdminDatabaseProvider>('PostgreSql')
  const [connectionString, setConnectionString] = useState('')
  const [autoMigrate, setAutoMigrate] = useState(true)
  const [testResult, setTestResult] = useState('')
  const [confirmDatabase, setConfirmDatabase] = useState(false)
  const [confirmRotate, setConfirmRotate] = useState(false)
  const [options, setOptions] = useState<AdminSystemOptions>({ jwtIssuer: 'classight', jwtAudience: 'classight-web', mongoEnabled: false, mongoConnectionString: '', mongoDatabase: '', redisEnabled: false, redisConnectionString: '' })
  const data = query.data

  useEffect(() => {
    if (!data) return
    setProvider(data.database.provider)
    setConnectionString(data.database.connectionString)
    setAutoMigrate(data.database.autoMigrate)
    setOptions({
      jwtIssuer: data.jwt.issuer, jwtAudience: data.jwt.audience,
      mongoEnabled: data.mongo.enabled, mongoConnectionString: data.mongo.connectionString, mongoDatabase: data.mongo.database,
      redisEnabled: data.redis.enabled, redisConnectionString: data.redis.connectionString,
    })
  }, [data])

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin', 'system'] })
    void qc.invalidateQueries({ queryKey: ['admin', 'system', 'config'] })
  }
  const test = useMutation({
    mutationFn: () => adminApi.testSystemDatabase({ provider, connectionString }),
    onSuccess: (r) => setTestResult(`${r.message}${r.serverVersion ? ` · ${r.serverVersion}` : ''}`),
    onError: (e) => { setTestResult(''); toast.error(errorMessage(e)) },
  })
  const apply = useMutation({
    mutationFn: () => adminApi.applySystemDatabase({ provider, connectionString, autoMigrate }),
    onSuccess: () => { setConfirmDatabase(false); setTestResult(''); toast.success(t('admin.system.databaseApplied')); refresh(); void qc.invalidateQueries() },
    onError: (e) => { setConfirmDatabase(false); toast.error(errorMessage(e)) },
  })
  const rotate = useMutation({
    mutationFn: adminApi.rotateJwtKey,
    onSuccess: async () => {
      setConfirmRotate(false)
      toast.success(t('admin.system.rotated'))
      try { const r = await authApi.refresh(); api.setAccessToken(r.accessToken) } catch { /* the next sign-in restores the session */ }
      refresh()
    },
    onError: (e) => { setConfirmRotate(false); toast.error(errorMessage(e)) },
  })
  const saveOptions = useMutation({
    mutationFn: () => adminApi.saveSystemOptions(options),
    onSuccess: () => { toast.success(t('admin.system.optionsSaved')); refresh() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const submitOptions = (e: FormEvent) => { e.preventDefault(); saveOptions.mutate() }
  const setOption = <K extends keyof AdminSystemOptions>(key: K, value: AdminSystemOptions[K]) => setOptions((current) => ({ ...current, [key]: value }))

  return (
    <QueryBoundary pending={query.isPending} error={query.error} onRetry={() => void query.refetch()} rows={5}>
      {data && (
        <div className="admin-form admin-system-config">
          <h2>{t('admin.system.lowLevel')}</h2>
          <section className="admin-form__section">
            <h3>{t('admin.system.database')}</h3>
            <p className="admin-form__note">{t('admin.system.lowLevelNote')}</p>
            <form className="admin-form" onSubmit={(e) => { e.preventDefault(); setConfirmDatabase(true) }}>
              <div className="grid-2">
                <Field label={t('admin.system.provider')} hint={data.database.allowSqlite ? undefined : t('admin.system.sqliteHint')}>
                  <Select value={provider} onChange={(e) => setProvider(e.target.value as AdminDatabaseProvider)} aria-label={t('admin.system.provider')}>
                    <option value="PostgreSql">PostgreSQL</option>
                    <option value="MySql">MySQL</option>
                    {data.database.allowSqlite && <option value="Sqlite">SQLite</option>}
                  </Select>
                </Field>
                <Field label={t('admin.system.connectionString')} hint={t('admin.system.connectionHint')}>
                  <Textarea rows={2} value={connectionString} onChange={(e) => setConnectionString(e.target.value)} maxLength={2000} spellCheck={false} autoComplete="off" aria-label={t('admin.system.connectionString')} style={{ fontFamily: 'var(--font-mono, ui-monospace, monospace)', fontSize: '.82rem' }} />
                </Field>
              </div>
              <Switch label={t('admin.system.autoMigrate')} checked={autoMigrate} onChange={(e) => setAutoMigrate(e.target.checked)} />
              <p className="admin-form__note">
                {t('admin.system.databaseConnected', { provider: data.database.provider === 'PostgreSql' ? 'PostgreSQL' : data.database.provider, state: data.database.connected ? t('admin.system.connected') : t('admin.system.disconnected') })}
                {' · '}{t('admin.system.databaseSafety')}
              </p>
              <div className="row-actions">
                <Button variant="secondary" loading={test.isPending} onClick={() => test.mutate()}>{t('admin.system.testConnection')}</Button>
                <Button type="submit" variant="primary" loading={apply.isPending} disabled={!connectionString.trim()}>{t('admin.system.applyDatabase')}</Button>
              </div>
              {testResult && <p role="status" className="muted small">{testResult}</p>}
            </form>
          </section>

          <section className="admin-form__section">
            <h3>{t('admin.system.jwtConfig')}</h3>
            <div className="admin-form__note">{t('admin.system.keyStatus')}: <Badge tone={data.jwt.usingDefaultKey ? 'danger' : 'success'}>{data.jwt.usingDefaultKey ? t('admin.system.keyDefault') : t('admin.system.keyCustom')}</Badge></div>
            <div>
              <Button variant="danger" size="sm" onClick={() => setConfirmRotate(true)}>{t('admin.system.rotateKey')}</Button>
            </div>
          </section>

          <section className="admin-form__section">
            <h3>{t('admin.system.services')}</h3>
            <form className="admin-form" onSubmit={submitOptions}>
              <div className="grid-2">
                <Field label={t('admin.system.jwtIssuer')}><Input value={options.jwtIssuer} onChange={(e) => setOption('jwtIssuer', e.target.value)} maxLength={200} aria-label={t('admin.system.jwtIssuer')} /></Field>
                <Field label={t('admin.system.jwtAudience')}><Input value={options.jwtAudience} onChange={(e) => setOption('jwtAudience', e.target.value)} maxLength={200} aria-label={t('admin.system.jwtAudience')} /></Field>
              </div>
              <Switch label={t('admin.system.mongoEnabled')} checked={options.mongoEnabled} onChange={(e) => setOption('mongoEnabled', e.target.checked)} />
              <div className="grid-2">
                <Field label={t('admin.system.mongoConnection')}><Textarea rows={2} value={options.mongoConnectionString} onChange={(e) => setOption('mongoConnectionString', e.target.value)} maxLength={2000} spellCheck={false} autoComplete="off" aria-label={t('admin.system.mongoConnection')} style={{ fontFamily: 'var(--font-mono, ui-monospace, monospace)', fontSize: '.82rem' }} /></Field>
                <Field label={t('admin.system.mongoDatabase')}><Input value={options.mongoDatabase} onChange={(e) => setOption('mongoDatabase', e.target.value)} maxLength={100} aria-label={t('admin.system.mongoDatabase')} /></Field>
              </div>
              <Switch label={t('admin.system.redisEnabled')} checked={options.redisEnabled} onChange={(e) => setOption('redisEnabled', e.target.checked)} />
              <Field label={t('admin.system.redisConnection')}><Textarea rows={2} value={options.redisConnectionString} onChange={(e) => setOption('redisConnectionString', e.target.value)} maxLength={2000} spellCheck={false} autoComplete="off" aria-label={t('admin.system.redisConnection')} style={{ fontFamily: 'var(--font-mono, ui-monospace, monospace)', fontSize: '.82rem' }} /></Field>
              <p className="admin-form__note">{t('admin.system.restartNote')}</p>
              <div>
                <Button type="submit" variant="primary" loading={saveOptions.isPending}>{t('common.save')}</Button>
              </div>
            </form>
          </section>

          <section className="admin-form__section">
            <h3>{t('admin.system.environmentInfo')}</h3>
            <dl style={{ margin: 0, borderTop: '1px solid var(--line)' }}>
              <div className="statusrow"><dt>{t('admin.system.environment')}</dt><dd>{data.environment}</dd></div>
              <div className="statusrow"><dt>{t('admin.system.contentRoot')}</dt><dd className="mono small" style={{ overflowWrap: 'anywhere' }}>{data.contentRoot}</dd></div>
              <div className="statusrow"><dt>{t('admin.system.configPath')}</dt><dd className="mono small" style={{ overflowWrap: 'anywhere' }}>{data.configPath} <Badge>{data.configExists ? t('admin.system.configExists') : t('admin.system.configMissing')}</Badge></dd></div>
            </dl>
          </section>

          <ConfirmDialog open={confirmDatabase} title={t('admin.system.applyDatabaseTitle')} body={t('admin.system.applyDatabaseBody')} loading={apply.isPending}
            confirmLabel={t('admin.system.applyDatabase')} onConfirm={() => apply.mutate()} onClose={() => setConfirmDatabase(false)} />
          <ConfirmDialog open={confirmRotate} danger title={t('admin.system.rotateKeyTitle')} body={t('admin.system.rotateKeyBody')} loading={rotate.isPending}
            confirmLabel={t('admin.system.rotateKey')} onConfirm={() => rotate.mutate()} onClose={() => setConfirmRotate(false)} />
        </div>
      )}
    </QueryBoundary>
  )
}

export default function SystemAdmin() {
  const { t } = useTranslation()
  const user = useAuth((s) => s.user)
  const q = useQuery({ queryKey: ['admin', 'system'], queryFn: adminApi.systemStatus, refetchInterval: 15_000 })
  const clear = useMutation({
    mutationFn: adminApi.clearCache,
    onSuccess: () => toast.success(t('admin.system.cacheCleared')),
    onError: (e) => toast.error(errorMessage(e)),
  })
  const s = q.data

  const health = (enabled: boolean, healthy: boolean) =>
    !enabled ? (
      <Badge>{t('admin.system.notEnabled')}</Badge>
    ) : healthy ? (
      <Badge tone="success">{t('admin.system.healthy')}</Badge>
    ) : (
      <Badge tone="danger">{t('admin.system.unhealthy')}</Badge>
    )

  return (
    <div className="page">
      <PageHeader
        title={t('admin.system.title')}
        sub={s?.runtime.startsWith('Mock') ? t('admin.system.mockNote') : undefined}
        actions={
          can(user, 'system.manage') && (
            <Button icon="refresh" loading={clear.isPending} onClick={() => clear.mutate()}>
              {t('admin.system.clearCache')}
            </Button>
          )
        }
      />
      <QueryBoundary pending={q.isPending} error={q.error} onRetry={() => void q.refetch()} rows={5}>
        {s && (
          <dl style={{ margin: 0, maxWidth: 640, borderTop: '1px solid var(--line)' }}>
            <div className="statusrow">
              <dt>{t('admin.system.version')}</dt>
              <dd className="num">{s.version}</dd>
            </div>
            <div className="statusrow">
              <dt>{t('admin.system.runtime')}</dt>
              <dd>{s.runtime}</dd>
            </div>
            <div className="statusrow">
              <dt>{t('admin.system.uptime')}</dt>
              <dd className="num">{uptime(s.uptimeSeconds)}</dd>
            </div>
            <div className="statusrow">
              <dt>{t('admin.system.database')}</dt>
              <dd>
                {s.database.provider} {health(true, s.database.healthy)} <span className="muted small mono">{s.database.migrationVersion}</span>
              </dd>
            </div>
            <div className="statusrow">
              <dt>{t('admin.system.mongo')}</dt>
              <dd>{health(s.mongo.enabled, s.mongo.healthy)}</dd>
            </div>
            <div className="statusrow">
              <dt>{t('admin.system.redis')}</dt>
              <dd>{health(s.redis.enabled, s.redis.healthy)}</dd>
            </div>
          </dl>
        )}
      </QueryBoundary>
      {can(user, 'system.manage') && <SystemConfig />}
    </div>
  )
}
