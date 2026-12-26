import { useEffect } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useDebounced } from './hooks'

export function useListFilters<T extends string>(options: readonly T[], initial: T) {
  const [params, setParams] = useSearchParams()
  const search = (params.get('q') ?? '').slice(0, 100)
  const query = useDebounced(search.trim(), 220)
  const filter = options.find(value => value === params.get('filter')) ?? initial
  const rawPage = Number(params.get('page'))
  const page = Number.isInteger(rawPage) && rawPage > 0 && rawPage <= 1_000_000 ? rawPage : 1
  const change = (q: string, value: T, number: number) => {
    const next = new URLSearchParams(params)
    if (q) next.set('q', q)
    else next.delete('q')
    if (value === initial) next.delete('filter')
    else next.set('filter', value)
    if (number > 1) next.set('page', String(number))
    else next.delete('page')
    setParams(next, { replace: true, preventScrollReset: true })
  }
  return {
    page, filter, search, query, listState: { listSearch: params.toString() },
    setPage: (value: number) => change(search, filter, value),
    setFilter: (value: T) => change(search, value, 1),
    setSearch: (value: string) => change(value, filter, 1),
    reset: () => change('', initial, 1),
  }
}

export function useListOrigin(path: string) {
  const { state } = useLocation()
  const listSearch = typeof state?.listSearch === 'string' ? new URLSearchParams(state.listSearch).toString() : ''
  return { listUrl: listSearch ? path + '?' + listSearch : path, listState: { listSearch } }
}

export function usePageLimit(page: number, total: number | undefined, size: number, onPage: (page: number) => void) {
  const last = total === undefined ? undefined : Math.max(1, Math.ceil(total / size))
  useEffect(() => {
    if (last && page > last) onPage(last)
  }, [last, page, onPage])
}
