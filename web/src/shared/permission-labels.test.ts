import { expect, it } from 'vitest'
import { permissionGroups } from './permission-labels'

it('shares readable permission names while retaining plugin codes, unknown descriptions and unloaded grants', () => {
  const catalog = [{ module: 'External', permissions: [
    { code: 'class.profile.write' }, { code: 'class.profile.write' },
    { code: 'demo.read', description: 'Read demo' }, { code: 'custom.code' },
  ] }]
  const result = permissionGroups(catalog, ['former.write'], false)
  expect(result[0]?.items).toEqual([{ code: 'class.profile.write', label: '编辑班级资料', available: true }])
  expect(result[1]?.items.map(x => x.label)).toEqual(['custom.code', 'Read demo'])
  expect(result[2]?.items[0]?.available).toBe(false)
  expect(permissionGroups(catalog, [], true)[0]?.items[0]?.label).toBe('Edit class profile')
})
