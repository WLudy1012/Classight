import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDocumentTitle } from '@/shared/hooks'
import { errorMessage } from '@/shared/i18n'
import { permissionGroups } from '@/shared/permission-labels'
import { Button, Input, Skeleton, StateView } from '@/shared/ui'
import { useMemberPermissions } from './permissions'
import './permissions.css'

export default function MemberIdentityPage() {
  const { t, i18n } = useTranslation()
  const en = i18n.language.startsWith('en')
  useDocumentTitle(t('memberIdentity.title'))
  const query = useMemberPermissions()
  const [search, setSearch] = useState('')
  const codes = query.data?.permissions ?? []
  const term = search.trim().toLowerCase()
  const groups = permissionGroups([{
    module: en ? 'Other plugins' : '其他插件', permissions: codes.map(code => ({ code })),
  }], [], en).map(group => ({
    title: group.title,
    items: group.items.filter(item => [group.title, item.code, item.label].some(text => text.toLowerCase().includes(term))),
  })).filter(group => group.items.length > 0)
  const hint = en ? 'Search by name or code' : '搜索权限名称或代码'
  return <div className="member-permission-page">
    <p className="muted small">{t('memberIdentity.explanation')}</p>
    <section className="member-access">
      <div className="row-between">
        <h2 className="page__h">{t('memberIdentity.currentPermissions')} <span className="muted small num" role="status">
          {term && groups.reduce((total, group) => total + group.items.length, 0) + ' / '}{codes.length || ''}
        </span></h2>
        {!!codes.length && <Input type="search" aria-label={hint} placeholder={hint} maxLength={100} value={search} onChange={e => setSearch(e.target.value)} />}
      </div>
      {query.isPending && <Skeleton w="100%" h={44} />}
      {query.isError && <StateView icon="alert" title={t('common.error')} body={errorMessage(query.error)} action={<Button onClick={() => void query.refetch()}>{t('common.retry')}</Button>} />}
      {query.isSuccess && !groups.length && <StateView icon={term ? 'search' : 'shield'} title={t(term ? 'common.noResults' : 'memberIdentity.empty')}
        action={term && <Button size="sm" onClick={() => setSearch('')}>{t('common.clearSearch')}</Button>} />}
      {groups.map(group => <section key={group.title} className="member-access__group">
        <h3>{group.title}</h3>
        <ul className="member-permissions">
          {group.items.map(({ code, label }) => <li key={code}>
            {label !== code && <span>{label}</span>}
            <code>{code}</code>
          </li>)}
        </ul>
      </section>)}
    </section>
  </div>
}
