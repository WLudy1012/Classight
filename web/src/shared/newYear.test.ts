import { expect, it } from 'vitest'
import { celebrationYear } from './newYear'

it('changes theme at midnight in Beijing and keeps one year across New Year’s Eve', () => {
  expect(celebrationYear('auto', Date.parse('2026-12-25T15:59:59Z'))).toBeNull()
  expect(celebrationYear(undefined, Date.parse('2026-12-25T16:00:00Z'))).toBe(2027)
  expect(celebrationYear('auto', Date.parse('2027-01-05T15:59:59Z'))).toBe(2027)
  expect(celebrationYear('auto', Date.parse('2027-01-05T16:00:00Z'))).toBeNull()
  expect(celebrationYear('always', Date.parse('2027-06-01T00:00:00Z'))).toBe(2027)
  expect(celebrationYear('off', Date.parse('2027-01-01T00:00:00Z'))).toBeNull()
})
