import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useCan } from '@/features/auth/store'
import { Tabs, TabPanel, useTabsId } from '@/shared/ui'
import { UsersAdmin } from './users'
import { MembersAdmin } from './members'

export default function PeopleAdmin() {
  const { t } = useTranslation()
  const id = useTabsId()
  const [params, setParams] = useSearchParams()
  const accounts = useCan('users.read')
  const roster = useCan('class.members.manage')
  const manageAccounts = useCan('users.manage')
  const unified = accounts && manageAccounts
  const tabs = [
    ...(accounts ? [{ key: 'accounts', label: t('admin.dashboard.users') }] : []),
    ...(roster ? [{ key: 'roster', label: t(unified && !params.get('id') ? 'admin.members.pendingAccounts' : 'admin.nav.members') }] : []),
  ]
  const selected = tabs.find((tab) => tab.key === params.get('view')) ?? (roster && !manageAccounts ? tabs.find(tab => tab.key === 'roster') : tabs[0])
  if (!selected) return null
  return <div className="page">
    <h1 className="page__title">{t('admin.nav.peopleDirectory')}</h1>
    <Tabs tabs={tabs} value={selected.key} onChange={(view) => setParams({ view })} idBase={id} label={t('admin.nav.peopleDirectory')} />
    <TabPanel idBase={id} tabKey={selected.key} value={selected.key}>
      {selected.key === 'roster' ? <MembersAdmin pendingOnly={unified && !params.get('id')} /> : <UsersAdmin />}
    </TabPanel>
  </div>
}
