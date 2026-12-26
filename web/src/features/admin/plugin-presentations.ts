import type { ComponentType } from 'react'

export interface PluginPresentation {
  id: string
  name: { zh: string; en: string }
  description: { zh: string; en: string }
  Settings?: ComponentType<{ readOnly: boolean }>
}

const presentations = new Map<string, PluginPresentation>()
export function registerPluginPresentation(plugin: PluginPresentation, hot?: ImportMeta['hot']) {
  hot?.data.unregisterPresentation?.()
  if (presentations.has(plugin.id)) throw new Error(`Duplicate plugin presentation: ${plugin.id}`)
  presentations.set(plugin.id, plugin)
  const unregister = () => { if (presentations.get(plugin.id) === plugin) presentations.delete(plugin.id) }
  if (hot) {
    hot.data.unregisterPresentation = unregister
    hot.dispose(unregister)
  }
  return unregister
}
export const pluginPresentation = (id: string) => presentations.get(id)
