import { useMemo, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { can, useAuth } from '@/features/auth/store'
import { errorMessage, fieldErrors } from '@/shared/i18n'
import { pluginsApi, type PluginId } from '@/shared/plugins'
import { Badge, Button, Icon, Input, isIconName, Pagination, Select, StateView, toast } from '@/shared/ui'
import { PageHeader, QueryBoundary } from '../common'
import { PluginRuntimePanel } from '../PluginRuntimePanel'
import { filterPlugins, pluginRows } from './plugin-list'
import '../plugin-config'
import '../plugin-config/plugins.css'

const PAGE_SIZE = 20
const filters = ['all', 'enabled', 'disabled', 'configurable']

export default function PluginsAdmin() {
  const { i18n } = useTranslation()
  const en = i18n.language.startsWith('en')
  const text = (zh: string, english: string) => en ? english : zh
  const [params, setParams] = useSearchParams()
  const search = params.get('q') ?? ''
  const filter = filters.find(key => key === params.get('state')) ?? 'all'
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1)
  const selected = params.get('config')
  const list = useRef<HTMLDivElement>(null)
  const user = useAuth(s => s.user)
  const canWrite = can(user, 'site.settings.write')
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['admin', 'plugins'], queryFn: pluginsApi.list, refetchInterval: 3_000 })
  const catalog = useQuery({ queryKey: ['plugins', 'catalog'], queryFn: pluginsApi.catalog, refetchInterval: 3_000 })
  const update = useMutation({
    mutationFn: ({ id, enabled }: { id: PluginId; enabled: boolean }) => pluginsApi.set(id, enabled),
    onSuccess: async (_, { enabled }) => {
      toast.success(enabled ? text('插件已启用', 'Plugin enabled') : text('插件已停用', 'Plugin disabled'))
      await Promise.all([qc.invalidateQueries({ queryKey: ['admin', 'plugins'] }), qc.invalidateQueries({ queryKey: ['plugins'] })])
    },
    onError: error => {
      const fields = fieldErrors(error)
      toast.error(fields.config ?? fields.dependencies ?? errorMessage(error))
    },
  })
  const rows = useMemo(() => pluginRows(q.data ?? [], catalog.data ?? [], en ? 'en' : 'zh'), [q.data, catalog.data, en])
  const enabledCount = rows.filter(plugin => plugin.enabled).length
  const matches = useMemo(() => filterPlugins(rows, search, filter), [rows, search, filter])
  const currentPage = Math.min(page, Math.max(1, Math.ceil(matches.length / PAGE_SIZE)))
  const visible = matches.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const chosen = rows.find(row => row.id === selected)
  const Config = chosen?.Settings
  const filtered = search || filter !== 'all'

  function change(values: Record<string, string>, replace = true) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace, preventScrollReset: true })
  }
  function select(id: string) {
    change({ config: selected === id ? '' : id }, false)
    if (selected !== id) requestAnimationFrame(() => document.getElementById('plugin-settings')?.focus())
  }
  const clear = () => change({ q: '', state: '', page: '' })

  return <div className="page plugins-admin">
    <PageHeader title={text('插件管理', 'Plugin management')} sub={text('配置已安装的插件，管理成员可用的功能。', 'Configure installed plugins and manage access to class tools.')} />
    <PluginRuntimePanel />
    <QueryBoundary pending={q.isPending} error={q.error} onRetry={() => void q.refetch()} rows={4}>
      <div className="plugin-toolbar">
        <div className="plugin-toolbar__summary">
          <span>{text('已安装', 'Installed')} <strong className="num">{rows.length}</strong></span>
          <span>{text('已启用', 'Enabled')} <strong className="num">{enabledCount}</strong></span>
        </div>
        <div className="plugin-toolbar__controls">
          <Input type="search" maxLength={120} aria-label={text('搜索插件', 'Search plugins')} placeholder={text('搜索名称、ID 或描述', 'Search name, ID or description')}
            value={search} onChange={event => change({ q: event.target.value, page: '' })} />
          <Select aria-label={text('筛选插件', 'Filter plugins')} value={filter} onChange={event => change({ state: event.target.value === 'all' ? '' : event.target.value, page: '' })}>
            <option value="all">{text('全部插件', 'All plugins')}</option>
            <option value="enabled">{text('已启用', 'Enabled')}</option>
            <option value="disabled">{text('已停用', 'Disabled')}</option>
            <option value="configurable">{text('可配置', 'Configurable')}</option>
          </Select>
        </div>
      </div>
      {catalog.isError && <p className="form-error row-gap" role="alert">{errorMessage(catalog.error)}<Button size="sm" onClick={() => void catalog.refetch()}>{text('重试', 'Retry')}</Button></p>}
      {filtered && matches.length > 0 && <div className="plugin-results" role="status">
        {en ? matches.length + ' results' : '找到 ' + matches.length + ' 个插件'}
        <Button variant="ghost" size="sm" onClick={clear}>{text('清除筛选', 'Clear filters')}</Button>
      </div>}
      {Config && chosen && <section id="plugin-settings" className="plugin-item__settings" aria-labelledby="plugin-selected" tabIndex={-1}>
        <div className="plugin-settings-heading"><h2 className="page__h" id="plugin-selected">{chosen.name}</h2>
          <Button size="sm" variant="ghost" icon="close" onClick={() => select(chosen.id)}>{text('收起', 'Close')}</Button>
        </div>
        <Config key={chosen.id} readOnly={!canWrite} />
      </section>}
      <div ref={list} className="plugin-list">
        {visible.map(plugin => {
          const { id, manifest, enabled } = plugin
          const path = manifest?.workspacePath?.replace(/^\/?center\//, '').replace(/^\//, '')
          const canOpen = enabled && path && /^[\w-]+(?:\/[\w-]+)*$/.test(path)
            && (!manifest?.permission || user?.permissions.some(permission => permission === manifest.permission))
          const icon = isIconName(manifest?.icon) ? manifest.icon : id === 'captcha' ? 'shield' : 'grid'
          return <section key={id} className="plugin-item" aria-label={plugin.name} data-enabled={enabled}>
            <span className="tool-mark" data-tool={id}><Icon name={icon} size={21} /></span>
            <div className="plugin-row__text">
              <div className="row-gap">
                <h2>{plugin.name}</h2>
                <Badge tone={enabled ? 'success' : undefined}>{enabled ? text('已启用', 'Enabled') : text('已停用', 'Disabled')}</Badge>
              </div>
              {plugin.description && <p>{plugin.description}</p>}
              <small>{id}{manifest?.version && ' · ' + manifest.version}</small>
              {plugin.requires.length > 0 && <small>{text('依赖插件 ', 'Requires ')}{plugin.requires.join(' · ')}</small>}
              {plugin.blockedBy.length > 0 && <small className="plugin-dependency">
                {enabled ? text('需先停用 ', 'Disable first ') : text('需先启用 ', 'Enable first ')}{plugin.blockedBy.join(' · ')}
              </small>}
            </div>
            <div className="plugin-row__actions">
              {canOpen && <a className="btn btn-sm btn-ghost plugin-launch" href={'/center/' + path}>{text('打开界面', 'Open')}<Icon name="externalLink" size={14} /></a>}
              {plugin.Settings && <Button size="sm" aria-expanded={selected === id} aria-controls={selected === id ? 'plugin-settings' : undefined} onClick={() => select(id)}>
                {selected === id ? text('收起', 'Close') : text('配置', 'Configure')}
              </Button>}
              {canWrite && <Button size="sm" variant={enabled ? 'secondary' : 'primary'} loading={update.isPending && update.variables?.id === id}
                disabled={update.isPending || !!plugin.blockedBy.length} onClick={() => update.mutate({ id, enabled: !enabled })}>
                {enabled ? text('停用', 'Disable') : text('启用', 'Enable')}
              </Button>}
            </div>
          </section>
        })}
      </div>
      {!matches.length && <StateView icon={filtered ? 'search' : 'layers'}
        title={rows.length ? text('没有符合条件的插件', 'No matching plugins') : text('尚未安装插件', 'No plugins installed')}
        action={filtered ? <Button size="sm" onClick={clear}>{text('清除筛选', 'Clear filters')}</Button> : undefined} />}
      {matches.length > PAGE_SIZE && <Pagination page={currentPage} pageSize={PAGE_SIZE} total={matches.length} onPage={value => {
        change({ page: value === 1 ? '' : String(value) }, false)
        list.current?.scrollIntoView({ block: 'start' })
      }} />}
    </QueryBoundary>
  </div>
}
