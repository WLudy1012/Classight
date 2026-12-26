import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { classApi, isApiError, isMockApi, type MemberPublic, type TimelineEvent } from '@/shared/api'
import { useAuth } from '@/features/auth/store'
import { useSiteAccess } from '@/shared/site'
import { CoverImage } from '@/shared/CoverImage'
import { formatDate, errorMessage } from '@/shared/i18n'
import { Avatar, Button, LinkButton, Skeleton, StateView } from '@/shared/ui'
import './class-info.css'

export function useClassOverview() {
  const { i18n } = useTranslation()
  const site = useSiteAccess()
  const viewer = useAuth(s => s.user?.id ?? null)
  const booting = useAuth(s => s.status === 'booting')
  const locked = !viewer && site.data?.classInfoPublic === false
  const enabled = !booting && (!!viewer || (!!site.data && !locked))
  const query = useQuery({
    queryKey: ['class', 'overview', i18n.language, viewer],
    queryFn: ({ signal }) => classApi.overview(signal),
    enabled,
    retry: (attempts, error) => attempts < 1 && !(isApiError(error) && error.status === 401),
    staleTime: 60_000,
  })
  if (!viewer && site.isError) return { ...site, viewer, signInRequired: false, data: undefined }
  const signInRequired = locked || (!viewer && isApiError(query.error) && query.error.status === 401)
  return { ...query, viewer, signInRequired, data: enabled && !signInRequired ? query.data : undefined }
}

export type OverviewQuery = ReturnType<typeof useClassOverview>

export function MemberList({ members }: { members: MemberPublic[] }) {
  return (
    <ul className="members">
      {members.map((m) => (
        <li key={m.id} className="members__item">
          <Avatar name={m.displayName} src={m.avatarUrl} size={30} />
          <span className="members__name">{m.displayName}</span>
          {m.title && <span className="members__title">{m.title}</span>}
        </li>
      ))}
    </ul>
  )
}

function TimelineDetails({ id }: { id: string }) {
  const { i18n, t } = useTranslation()
  const viewer = useAuth(s => s.user?.id ?? null)
  const [open, setOpen] = useState(false)
  const en = i18n.language === 'en'
  const detail = useQuery({ queryKey: ['class', 'timeline-event', id, i18n.language, viewer], queryFn: () => classApi.timelineEvent(id), enabled: open })
  return (
    <details className="tline__details" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{en ? 'Event details' : '事件详情'}</summary>
      {open && (detail.isPending ? <p>{t('common.loading')}</p> : detail.isError ? (
        <div><p role="alert">{errorMessage(detail.error)}</p><Button size="sm" onClick={() => void detail.refetch()}>{t('common.retry')}</Button></div>
      ) : (
        <p className="tline__body">{detail.data.body || (en ? 'No additional details.' : '暂无更多详情。')}</p>
      ))}
    </details>
  )
}

export function Timeline({ events, heading: Heading = 'h4' }: { events: TimelineEvent[]; heading?: 'h3' | 'h4' }) {
  return (
    <ol className="tline">
      {events.map((ev) => (
        <li key={ev.id} className="tline__item">
          <time className="tline__date num" dateTime={ev.occurredOn}>
            {formatDate(ev.occurredOn)}
          </time>
          <div>
            <Heading className="tline__title">{ev.title}</Heading>
            {ev.summary && <p className="tline__summary">{ev.summary}</p>}
            <CoverImage url={ev.coverUrl} className="tline__cover" />
            {!!ev.tags?.length && <ul className="tline__tags">{ev.tags.map(tag => <li key={tag}>{tag}</li>)}</ul>}
            <TimelineDetails id={ev.id} />
          </div>
        </li>
      ))}
    </ol>
  )
}

export function ClassInfoSkeleton() {
  return (
    <div className="cinfo" aria-busy="true">
      <Skeleton w="62%" h={34} />
      <Skeleton w="38%" h={14} style={{ marginTop: 14 }} />
      <Skeleton w="100%" h={14} style={{ marginTop: 28 }} />
      <Skeleton w="88%" h={14} style={{ marginTop: 10 }} />
      <Skeleton w="94%" h={14} style={{ marginTop: 10 }} />
    </div>
  )
}

/** The class story. Used inside the home sheet and on the /class page. */
export function ClassInfoView({ overview: q, footer, lists = true, heading: Heading = 'h2' }: {
  overview: OverviewQuery
  footer?: React.ReactNode
  lists?: boolean
  heading?: 'h1' | 'h2'
}) {
  const { t } = useTranslation()

  if (q.signInRequired) return <div className="cinfo">
    <Heading className="page__title">{t('info.title')}</Heading>
    <StateView icon="lock" title={t('info.private')} action={<LinkButton to="/login" state={{ from: '/class' }} variant="primary">{t('home.login')}</LinkButton>} />
  </div>
  if (q.isPending) return <ClassInfoSkeleton />
  if (q.isError)
    return (
      <StateView
        icon="alert"
        title={t('info.loadError')}
        body={errorMessage(q.error)}
        action={
          <Button size="sm" onClick={() => void q.refetch()}>
            {t('common.retry')}
          </Button>
        }
      />
    )

  if (!q.data) return <ClassInfoSkeleton />
  const { profile, stats, membersPreview, latestTimeline } = q.data
  return (
    <div className="cinfo">
      <header className="cinfo__head">
        <Heading className="cinfo__motto">{profile.motto?.trim() || profile.name?.trim() || t('info.title')}</Heading>
        <p className="cinfo__meta num">
          <span>{t('info.founded', { date: formatDate(profile.foundedOn, { year: 'numeric', month: 'long' }) })}</span>
          <span aria-hidden="true">·</span>
          <span>
            {stats.memberCount} {t('info.stats.members')}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {stats.timelineCount} {t('info.stats.events')}
          </span>
          {stats.foundedYears > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                {stats.foundedYears} {t('info.stats.years')}
              </span>
            </>
          )}
        </p>
      </header>

      <CoverImage url={profile.coverUrl} className="cinfo__cover" />
      {profile.intro && <p className="cinfo__intro">{profile.intro}</p>}

      {lists && (
      <div className="cinfo__cols">
        <section aria-labelledby="ci-members">
          <h3 id="ci-members" className="cinfo__h">
            {t('info.members')}
            <LinkButton size="sm" variant="ghost" to="/spaces">{t('info.spaces')}</LinkButton>
          </h3>
          {membersPreview.length ? <MemberList members={membersPreview} /> : <p className="muted small">{t('info.emptyMembers')}</p>}
        </section>
        <section aria-labelledby="ci-timeline">
          <h3 id="ci-timeline" className="cinfo__h">
            {t('info.timeline')}
          </h3>
          {latestTimeline.length ? <Timeline events={latestTimeline} /> : <p className="muted small">{t('info.emptyTimeline')}</p>}
        </section>
      </div>
      )}

      {(isMockApi() || footer) && <footer className="cinfo__foot">
        {isMockApi() && <span className="cinfo__note">{t('info.synthetic')}</span>}
        {footer}
      </footer>}
    </div>
  )
}
