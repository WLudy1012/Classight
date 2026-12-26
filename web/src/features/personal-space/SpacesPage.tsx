import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useListFilters, usePageLimit } from '@/shared/useListFilters'
import { useDocumentTitle } from '@/shared/hooks'
import { errorMessage } from '@/shared/i18n'
import { Button, Icon, Input, LinkButton, Pagination, Select, Spinner, StateView } from '@/shared/ui'
import { spaceApi, spaceModes, spacePath } from './api'
import './personal-space.css'

/** Public directory of the spaces classmates chose to publish. */
export default function SpacesPage() {
  const { t } = useTranslation()
  const query = useQuery({ queryKey: ['personal-space', 'directory'], queryFn: ({ signal }) => spaceApi.directory(signal), retry: false })
  const { search, filter, setFilter, page, setPage, setSearch, reset, listState } = useListFilters(['all', ...spaceModes] as const, 'all')
  const term = search.trim().toLocaleLowerCase()
  const results = query.data?.filter(item => (filter === 'all' || filter === item.mode)
    && [item.title, item.username, item.displayName, item.intro].some(value => value.toLocaleLowerCase().includes(term)))
  const pageSize = 24
  usePageLimit(page, results?.length, pageSize, setPage)
  useDocumentTitle(t('spaces.title'))
  return <main className="personal-space spaces-directory">
    <nav className="personal-space__nav" aria-label={t('spaces.nav')}>
      <Link to="/"><Icon name="arrowLeft" />{t('spaces.back')}</Link>
      <Link to="/center/space"><Icon name="user" />{t('spaces.mine')}</Link>
    </nav>
    <header className="spaces-directory__head">
      <h1>{t('spaces.title')}</h1>
      <p>{t('spaces.intro')}</p>
    </header>
    {!!query.data?.length && <div className="list-tools">
      <Input type="search" value={search} onChange={event => setSearch(event.target.value)} aria-label={t('spaces.search')} placeholder={t('spaces.search')} maxLength={100} />
      <Select value={filter} onChange={event => setFilter(event.target.value as typeof filter)} aria-label={t('spaces.filter')}>
        <option value="all">{t('spaces.all')}</option>
        {spaceModes.map(mode => <option key={mode} value={mode}>{t('spaces.mode.' + mode)}</option>)}
      </Select>
    </div>}
    {query.isPending ? <div className="personal-space__state" role="status" aria-label={t('common.loading')}><Spinner /></div>
      : query.isError ? <StateView icon="alert" title={errorMessage(query.error)} action={<Button onClick={() => void query.refetch()}>{t('common.retry')}</Button>} />
      : !query.data.length ? <StateView icon="search" title={t('spaces.empty')} body={t('spaces.emptyHint')} action={<LinkButton to="/center/space" variant="secondary">{t('spaces.mine')}</LinkButton>} />
      : !results?.length ? <StateView icon="search" title={t('spaces.noMatch')} action={<Button onClick={reset}>{t('spaces.clear')}</Button>} />
      : <ul className="spaces-grid">
        {results.slice((page - 1) * pageSize, page * pageSize).map((space) => <li key={space.userId}>
          <Link className="spaces-card" to={spacePath(space.username)} state={listState}>
            <span className="spaces-card__heading"><span className="tool-mark" data-tool={space.mode}>
              <Icon name={space.mode === 'html' ? 'web' : space.mode === 'link' ? 'externalLink' : 'user'} size={21} />
            </span><span className="spaces-card__who">
              <strong>{space.title || space.displayName}</strong>
              <small>{space.title ? space.displayName : '@' + space.username}</small>
            </span></span>
            {space.intro && <span className="spaces-card__intro">{space.intro}</span>}
            <span className="spaces-card__meta">
              <span>{t(`spaces.mode.${space.mode}`)}</span>
              {space.mode === 'template' && <><span aria-hidden="true">·</span><span>{t('spaces.template.' + space.template)}</span></>}
              <Icon name="arrowRight" size={15} />
            </span>
          </Link>
        </li>)}
      </ul>}
    {results && results.length > pageSize && <Pagination page={page} pageSize={pageSize} total={results.length} onPage={setPage} />}
  </main>
}
