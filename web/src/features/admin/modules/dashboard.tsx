import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Card, Statistic } from 'tdesign-react'
import { adminApi } from '@/shared/api'
import { pluginsApi } from '@/shared/plugins'
import { formatDate } from '@/shared/i18n'
import { can, useAuth } from '@/features/auth/store'
import { Button, Icon, Skeleton, type IconName } from '@/shared/ui'
import { PageHeader, QueryBoundary, useActionLabel } from '../common'
import { getAdminModules } from '../registry'

const GROUPS = ['class', 'people', 'site'] as const
const DESCRIPTIONS: Record<string, [string, string]> = {
  'class-profile': ['班级简介、口号与创班日期', 'Class introduction, motto and founding date'],
  people: ['管理成员名册、登录账号和访问状态', 'Manage member records, accounts and access'],
  timeline: ['发布和维护班级记录', 'Publish and maintain class milestones'],
  roles: ['分配角色与操作权限', 'Assign roles and permissions'],
  invites: ['管理新成员的加入方式', 'Manage how new members join'],
  settings: ['站点名称、外观与访问规则', 'Site identity, appearance and access rules'],
  plugins: ['启停和配置班级工具', 'Enable and configure class tools'],
  audit: ['查看后台操作记录', 'Review administrative changes'],
  system: ['服务状态与缓存维护', 'Service health and cache maintenance'],
  feedback: ['处理成员反馈并回复', 'Review and reply to member feedback'],
}

function CountCard({ label, path, icon, count }: { label: string; path: string; icon: IconName; count: () => Promise<number> }) {
  const { t } = useTranslation()
  const query = useQuery({ queryKey: ['admin', 'dashboard', 'count', path], queryFn: count, staleTime: 30_000 })
  return <Card className="admin-count">
    <Link to={path}><span>{label}</span><Icon name={icon} size={19} /></Link>
    {query.isPending ? <Skeleton w={48} h={28} /> : query.isError
      ? <Button variant="ghost" size="sm" icon="refresh" onClick={() => void query.refetch()}>{t('common.retry')}</Button>
      : <Statistic value={query.data} />}
  </Card>
}

export default function Dashboard() {
  const { t, i18n } = useTranslation()
  const en = i18n.language.startsWith('en')
  const actionLabel = useActionLabel()
  const user = useAuth((state) => state.user)
  const canAudit = can(user, 'audit.read')
  const unifiedAccounts = can(user, 'users.read') && can(user, 'users.manage')
  const modules = getAdminModules().filter((module) => module.group !== 'overview' && can(user, module.permission))
  const audit = useQuery({
    queryKey: ['admin', 'dashboard', 'audit'],
    queryFn: () => adminApi.auditLogs({ pageSize: 5 }),
    enabled: canAudit,
  })

  return (
    <div className="page admin-overview">
      <PageHeader title={en ? 'Administration overview' : '管理总览'} />
      <div className="admin-counts">
        {can(user, 'users.read') && <CountCard icon="key" label={t('admin.dashboard.users')} path="/admin/people?view=accounts" count={async () => (await adminApi.users({ pageSize: 1 })).total} />}
        {can(user, 'class.members.manage') && <CountCard icon="users" label={t(unifiedAccounts ? 'admin.members.pendingAccounts' : 'admin.nav.members')} path="/admin/people?view=roster" count={async () => (await adminApi.members({ pageSize: 1, account: unifiedAccounts ? 'unlinked' : undefined })).total} />}
        {can(user, 'site.settings.read') && <CountCard icon="grid" label={en ? 'Enabled plugins' : '已启用插件'} path="/admin/plugins" count={async () => (await pluginsApi.list()).filter(plugin => plugin.enabled).length} />}
      </div>
      <div className="admin-overview__groups">
        {GROUPS.map((group) => {
          const items = modules.filter((module) => module.group === group)
          if (!items.length) return null
          return (
            <Card key={group} className="admin-overview__group">
              <h2>{t(`admin.nav.group_${group}`)}</h2>
              <ul>
                {items.map((module) => (
                  <li key={module.id}>
                    <Link to={`/admin/${module.path}`}>
                      <Icon name={module.icon} />
                      <span><strong>{t(module.label)}</strong><small>{DESCRIPTIONS[module.id]?.[en ? 1 : 0]}</small></span>
                      <Icon name="arrowRight" size={16} />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )
        })}
      </div>
      {canAudit && (
        <Card className="page__section admin-overview__recent">
          <div className="row-between">
            <h2 id="d-recent" className="page__h">{t('admin.dashboard.recent')}</h2>
            <Link to="/admin/audit" className="admin-text-link">{en ? 'View all activity' : '查看全部记录'}<Icon name="arrowRight" size={14} /></Link>
          </div>
          <QueryBoundary pending={audit.isPending} error={audit.error} onRetry={() => void audit.refetch()} rows={3}>
            {audit.data?.items.length ? (
              <ul className="feed">
                {audit.data.items.map((item) => (
                  <li key={item.id}>
                    <time className="num" dateTime={item.at}>{formatDate(item.at, { dateStyle: 'short', timeStyle: 'short' })}</time>
                    <span><strong>{item.actor}</strong> · {actionLabel(item.action)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="muted">{t('admin.dashboard.noRecent')}</p>}
          </QueryBoundary>
        </Card>
      )}
    </div>
  )
}
