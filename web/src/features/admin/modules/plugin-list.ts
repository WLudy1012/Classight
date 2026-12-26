import type { PluginManifest, PluginState } from '@/shared/plugins'
import { pluginPresentation } from '../plugin-presentations'

export function pluginRows(plugins: PluginState[], catalog: PluginManifest[], language: 'zh' | 'en') {
  const manifests = new Map(catalog.map(item => [item.id, item]))
  const active = new Set(plugins.filter(item => item.enabled).map(item => item.id))
  const dependents = new Map<string, string[]>()
  for (const item of plugins) {
    if (!item.enabled) continue
    for (const id of item.dependencies ?? []) {
      if (!dependents.has(id)) dependents.set(id, [])
      dependents.get(id)!.push(item.id)
    }
  }
  const name = (id: string) => pluginPresentation(id)?.name[language] ?? manifests.get(id)?.name ?? id
  const collator = new Intl.Collator(language, { numeric: true, sensitivity: 'base' })
  return plugins.map(item => {
    const manifest = manifests.get(item.id)
    const details = pluginPresentation(item.id)
    const dependencies = item.dependencies ?? []
    const blockedBy = item.enabled ? dependents.get(item.id) ?? [] : dependencies.filter(id => !active.has(id))
    const keywords = [item.id, details?.name.zh, details?.name.en, details?.description.zh, details?.description.en,
      manifest?.name, manifest?.description, manifest?.version, ...dependencies, ...dependencies.map(name)].join(' ').toLocaleLowerCase()
    return {
      ...item, manifest, name: name(item.id), description: details?.description[language] ?? manifest?.description,
      Settings: details?.Settings, blockedBy: blockedBy.map(name), requires: dependencies.map(name), keywords,
    }
  }).sort((a, b) => collator.compare(a.name, b.name))
}

export function filterPlugins(rows: ReturnType<typeof pluginRows>, query: string, filter: string) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/)
  return rows.filter(row => {
    if (filter === 'enabled' && !row.enabled || filter === 'disabled' && row.enabled || filter === 'configurable' && !row.Settings) return false
    return terms.every(term => row.keywords.includes(term))
  })
}
