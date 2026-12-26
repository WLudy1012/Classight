import { useTranslation } from 'react-i18next'
import type { OverviewQuery } from '@/features/class-info/ClassInfoView'
import { Icon, LinkButton, type IconName } from '@/shared/ui'

interface Props {
  overview: OverviewQuery
  visible: boolean
  onOpen: (sectionId?: string) => void
}

export function HomeDock({ overview: q, visible, onOpen }: Props) {
  const { t } = useTranslation()
  if (q.signInRequired) return <nav className="dock dock--private" aria-label={t('info.title')} inert={!visible}>
    <LinkButton icon="lock" to="/login" state={{ from: '/class' }}>{t('info.private')}</LinkButton>
  </nav>
  const s = q.data?.stats
  const cells: { id?: string; icon: IconName; label: string; brief?: string; value: string; compact: string }[] = [
    { icon: 'info', label: t('info.title'), brief: t('info.brief'), value: q.data?.profile.motto?.trim() || t('info.view'), compact: t('info.view') },
    { id: 'ci-members', icon: 'users', label: t('info.members'), value: s ? `${s.memberCount} ${t('info.stats.members')}` : '—', compact: String(s?.memberCount ?? '—') },
    { id: 'ci-timeline', icon: 'timeline', label: t('info.timeline'), value: s ? `${s.timelineCount} ${t('info.stats.events')}` : '—', compact: String(s?.timelineCount ?? '—') },
  ]
  return <nav className="dock" aria-label={t('info.title')} inert={!visible}>
    {cells.map(c => <button key={c.icon} className="dock__cell" data-magnet data-magnet-pad="4" data-magnet-radius="40"
      aria-label={c.label + ' · ' + c.value} title={c.value} onClick={() => onOpen(c.id)}>
      <span className="dock__label">
        <Icon name={c.icon} size={15} />
        <span className="dock__long">{c.label}</span>
        <span className="dock__short">{c.brief ?? c.label}</span>
      </span>
      <span className="dock__value num">
        <span className="dock__long">{c.value}</span>
        <span className="dock__short">{c.compact}</span>
      </span>
      <Icon name="arrowRight" size={16} className="dock__go" />
    </button>)}
  </nav>
}
