import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Card } from 'tdesign-react'
import { useTranslation } from 'react-i18next'
import { PageShell } from '@/app/PageShell'
import { classApi } from '@/shared/api'
import { useDebounced, useDocumentTitle } from '@/shared/hooks'
import { errorMessage } from '@/shared/i18n'
import { useClassName, useSite } from '@/shared/site'
import { Button, Input, LinkButton, Pagination, Skeleton, StateView } from '@/shared/ui'
import { ClassInfoView, MemberList, Timeline, useClassOverview } from './ClassInfoView'
import './class-info.css'

export default function ClassPage() {
  const { t, i18n } = useTranslation()
  const site = useSite().data
  const name = useClassName(site)
  const overviewQuery = useClassOverview()
  const { data: overview, viewer } = overviewQuery
  useDocumentTitle(`${t('info.title')} · ${name}`)
  const [q, setQ] = useState('')
  const dq = useDebounced(q.trim(), 250)
  const [mPage, setMPage] = useState(1)
  const [tPage, setTPage] = useState(1)

  const members = useQuery({
    queryKey: ['class', 'members', viewer, i18n.language, dq, mPage],
    enabled: !!overview,
    queryFn: () => classApi.members({ q: dq, page: mPage, pageSize: 24 }),
    placeholderData: (previous, query) => query?.queryKey[2] === viewer ? previous : undefined,
  })
  const timeline = useQuery({
    queryKey: ['class', 'timeline', viewer, i18n.language, tPage],
    enabled: !!overview,
    queryFn: () => classApi.timeline({ page: tPage, pageSize: 10 }),
    placeholderData: (previous, query) => query?.queryKey[2] === viewer ? previous : undefined,
  })

  return (
    <PageShell back>
      <main className="class-page">
        <div className="class-page__bar">
          <LinkButton to="/" variant="ghost" size="sm" icon="arrowLeft">{t('home.back')}</LinkButton>
          {viewer && <LinkButton to="/spaces" variant="ghost" size="sm" icon="users">{t('spaces.title')}</LinkButton>}
        </div>
        <Card className="class-page__profile"><ClassInfoView overview={overviewQuery} lists={false} heading="h1" /></Card>
        {overview && <div className="class-page__list">
          <section aria-labelledby="cp-members">
            <Card>
            <h2 id="cp-members" className="cinfo__h">
              {t('info.membersAll')}
            </h2>
            <div className="class-page__tools">
              <Input
                type="search"
                maxLength={100}
                placeholder={t('admin.members.search')}
                aria-label={t('common.search')}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value)
                  setMPage(1)
                }}
              />
            </div>
            {members.isPending ? (
              <Skeleton h={120} />
            ) : members.isError ? (
              <StateView icon="alert" title={t('common.error')} body={errorMessage(members.error)} action={<Button onClick={() => void members.refetch()}>{t('common.retry')}</Button>} />
            ) : members.data.items.length === 0 ? (
              <StateView icon={dq ? 'search' : 'users'} title={t(dq ? 'common.noResults' : 'info.emptyMembers')} action={dq ? <Button onClick={() => { setQ(''); setMPage(1) }}>{t('common.clearSearch')}</Button> : undefined} />
            ) : (
              <>
                <MemberList members={members.data.items} />
                {members.data.total > 24 && <Pagination page={mPage} pageSize={24} total={members.data.total} onPage={setMPage} />}
              </>
            )}
            </Card>
          </section>
          <section aria-labelledby="cp-timeline">
            <Card>
            <h2 id="cp-timeline" className="cinfo__h">
              {t('info.timelineAll')}
            </h2>
            {timeline.isPending ? (
              <Skeleton h={160} />
            ) : timeline.isError ? (
              <StateView icon="alert" title={t('common.error')} body={errorMessage(timeline.error)} action={<Button onClick={() => void timeline.refetch()}>{t('common.retry')}</Button>} />
            ) : (
              timeline.data.items.length === 0 ? <StateView icon="timeline" title={t('info.emptyTimeline')} /> : <>
                <Timeline events={timeline.data.items} heading="h3" />
                {timeline.data.total > 10 && <Pagination page={tPage} pageSize={10} total={timeline.data.total} onPage={setTPage} />}
              </>
            )}
            </Card>
          </section>
        </div>}
      </main>
    </PageShell>
  )
}
