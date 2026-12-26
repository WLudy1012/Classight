import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { pluginsApi, type PluginRuntimeStatus } from '@/shared/plugins'
import { isMockApi } from '@/shared/api'
import { errorMessage, formatDate } from '@/shared/i18n'
import { Badge, Button, Icon } from '@/shared/ui'

const failed = (item: PluginRuntimeStatus) => !!item.error || ['failed', 'error', 'load_failed', 'reload_failed'].includes(item.state)

export function PluginRuntimePanel() {
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  const [issuesOnly, setIssuesOnly] = useState(false)
  const en = useTranslation().i18n.language.startsWith('en')
  const q = useQuery({ queryKey: ['admin', 'plugins', 'runtime'], queryFn: pluginsApi.runtime, refetchInterval: () => document.hidden ? false : 3_000 })
  const labels: Record<string, string> = en ? { active: 'Loaded', loaded: 'Loaded', load_failed: 'Load failed', failed: 'Load failed', reload_failed: 'Reload failed', error: 'Reload failed', reloading: 'Reloading', unloaded: 'Unloaded', removed: 'Removed' } : { active: '已加载', loaded: '已加载', load_failed: '加载失败', failed: '加载失败', reload_failed: '重载失败', error: '重载失败', reloading: '重载中', unloaded: '已卸载', removed: '已移除' }
  const count = q.data?.filter(failed).length ?? 0
  const loaded = q.data?.filter(item => !failed(item) && ['active', 'loaded'].includes(item.state)).length ?? 0
  const entries = (q.data ?? []).filter(item => !count || !issuesOnly || failed(item))
    .sort((a, b) => Number(failed(b)) - Number(failed(a)) || a.fileName.localeCompare(b.fileName))
  const title = en ? 'DLL runtime' : 'DLL 运行状态'
  return <section className="plugin-runtime" aria-label={title}>
    <div className="plugin-runtime__head">
      <h2><button type="button" aria-controls={id} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <Icon name={count ? 'alert' : 'server'} size={17} /><span>{title}</span>
        {!q.isPending && !q.isError && <small>{isMockApi() ? en ? 'Demo' : '演示模式'
          : en ? loaded + ' loaded' : '已加载 ' + loaded}</small>}
        {!!count && <Badge tone="danger">{en ? count + ' issues' : count + ' 个异常'}</Badge>}
        <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={15} />
      </button></h2>
      <Button variant="ghost" size="sm" icon="refresh" iconOnly aria-label={en ? 'Refresh runtime' : '刷新运行状态'}
        title={en ? 'Refresh' : '刷新'} loading={q.isPending} onClick={() => void q.refetch()} />
    </div>
    {q.isError && <div className="form-error" role="alert">{errorMessage(q.error)}</div>}
    <div id={id} hidden={!expanded} className="plugin-runtime__details">
      <p className="muted small">{isMockApi() ? (en ? 'Demo mode does not watch files.' : '演示模式不监视 DLL 文件。') :
        (en ? 'ClassightDaemon reloads changed DLLs in the plugin directory.' : 'ClassightDaemon 会自动重载同目录 plugin 文件夹中有变更的 DLL。')}</p>
      {!!count && <Button variant="ghost" size="sm" aria-pressed={issuesOnly} onClick={() => setIssuesOnly(!issuesOnly)}>
        {issuesOnly ? en ? 'Show all' : '显示全部' : en ? 'Show issues only' : '只看异常'}
      </Button>}
      {expanded && entries.map(item => <div key={item.fileName} className="plugin-runtime__row">
      <div><strong>{item.fileName}</strong><span className="muted small">{item.pluginIds.join(', ')}{item.version ? ` · ${item.version}` : ''}{item.loadedAt ? ` · ${formatDate(item.loadedAt)}` : ''}</span>{item.error && <p className="plugin-runtime__error" role="status">{item.error}</p>}</div>
      <Badge tone={failed(item) ? 'danger' : ['active', 'loaded'].includes(item.state) ? 'success' : undefined}>{labels[item.state] ?? item.state}</Badge>
      <span className="muted small">{en ? `${item.reloadCount} reloads` : `重载 ${item.reloadCount} 次`}</span>
    </div>)}
    {q.data?.length === 0 && !isMockApi() && <p className="muted small">{en ? 'No plugin DLL has been discovered. Place plugin packages in the plugin directory.' : '尚未发现插件 DLL，请将插件文件放入 plugin 目录。'}</p>}
    </div>
  </section>
}
