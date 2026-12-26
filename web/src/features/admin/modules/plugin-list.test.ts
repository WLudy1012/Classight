import { describe, expect, it } from 'vitest'
import { registerPluginPresentation } from '../plugin-presentations'
import { filterPlugins, pluginRows } from './plugin-list'

describe('plugin catalog', () => {
  it('sorts numbering naturally and searches across a large catalog', () => {
    const catalog = Array.from({ length: 1200 }, (_, index) => ({
      id: 'course-' + (1200 - index), name: '课程 ' + (1200 - index), description: '排课工具', version: '3.1.7',
    }))
    const plugins = catalog.map(({ id }, index) => ({ id, enabled: index % 2 === 0 }))
    const rows = pluginRows(plugins, catalog, 'zh')
    expect(rows[9]?.name).toBe('课程 10')
    expect(filterPlugins(rows, ' 3.1.7  COUrse-1200 工具 ', 'enabled').map(item => item.id)).toEqual(['course-1200'])
    expect(filterPlugins(rows, '课程', 'disabled')).toHaveLength(600)
    expect(filterPlugins(rows, '课程', 'configurable')).toHaveLength(0)
  })

  it('only blocks disabling dependencies that have enabled consumers', () => {
    const unregister = registerPluginPresentation({
      id: 'library', name: { zh: '资料库', en: 'Library' }, description: { zh: '资源', en: 'Resources' }, Settings: () => null,
    })
    try {
      const rows = pluginRows([
        { id: 'new', enabled: false, dependencies: ['library', 'files'] },
        { id: 'library', enabled: true },
        { id: 'reader', enabled: true, dependencies: ['library'] },
        { id: 'files', enabled: false },
      ], [], 'zh')
      expect(filterPlugins(rows, 'Library 资源', 'configurable')[0]?.blockedBy).toEqual(['reader'])
      expect(filterPlugins(rows, '资料库', 'disabled')[0]?.blockedBy).toEqual(['files'])
      expect(filterPlugins(rows, 'reader', 'enabled')[0]?.requires).toEqual(['资料库'])
    } finally {
      unregister()
    }
  })
})
