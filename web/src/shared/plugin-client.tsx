import { createElement, useEffect, type ComponentType } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth/store'
import { usePluginCatalog } from './plugins'
import { Button, Spinner, StateView } from './ui'

interface Client {
  components: Record<string, ComponentType<object>>
  css: string
}
const devModules: Record<string, () => Promise<unknown>> = import.meta.env.VITE_API_MODE !== 'http' ? import.meta.glob('../plugin-entries/*.ts') : {}

async function load(id: string, generation: string): Promise<Client> {
  if (import.meta.env.VITE_API_MODE !== 'http') {
    const dev = devModules[`../plugin-entries/${id}.ts`]
    if (dev) return { components: await dev() as Client['components'], css: '' }
  }
  await import('./plugin-host')
  const script = document.createElement('script') as HTMLScriptElement & { classightClient?: Client }
  script.src = `/api/v1/plugins/${encodeURIComponent(id)}/ui/client.js?generation=${encodeURIComponent(generation)}`
  return new Promise<Client>((resolve, reject) => {
    script.onload = () => {
      script.remove()
      if (script.classightClient) resolve(script.classightClient)
      else reject(new Error('Plugin frontend is unavailable'))
    }
    script.onerror = () => { script.remove(); reject(new Error('Could not load plugin frontend')) }
    document.head.appendChild(script)
  })
}

export function pluginComponent<P extends object = object>(id: string, entry: string) {
  return function PluginComponent(props: P) {
    const { t } = useTranslation()
    const signedIn = useAuth(state => state.status === 'authenticated')
    const catalog = usePluginCatalog(signedIn)
    const manifest = catalog.data?.find(item => item.id === id)
    const generation = manifest?.generation ?? manifest?.version ?? 'public'
    const available = !signedIn || !!manifest
    const query = useQuery({
      queryKey: ['plugin-client', id, generation], queryFn: () => load(id, generation),
      enabled: available, staleTime: signedIn ? Infinity : 0, retry: false,
    })
    useEffect(() => {
      if (!query.data?.css) return
      const style = document.createElement('style')
      style.textContent = query.data.css
      document.head.appendChild(style)
      return () => style.remove()
    }, [query.data])
    if (entry === 'Overview' && (!available || !query.data?.components[entry])) return null
    if ((signedIn && catalog.isPending) || (available && query.isPending)) return <Spinner />
    const Component = query.data?.components[entry] as ComponentType<P> | undefined
    if (!available || !Component) return <StateView icon="alert" title={t('common.error')} action={<Button onClick={() => { if (signedIn) void catalog.refetch(); if (available) void query.refetch() }}>{t('common.retry')}</Button>} />
    return createElement(Component, props)
  }
}
