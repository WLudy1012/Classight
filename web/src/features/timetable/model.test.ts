import { describe, expect, it } from 'vitest'
import { dailyPlan, termDay, activeLesson, conflictingLessons, emptyTimetable, validateTimetable, type Lesson } from './model'

const lesson: Lesson = { id: '1', name: 'Math', teacher: '', room: '', day: 1, startPeriod: 1, endPeriod: 2, startWeek: 1, endWeek: 10, weeks: 'odd' }
describe('timetable weeks and conflicts', () => {
  it('allows alternating weeks but rejects actual overlaps', () => {
    expect(activeLesson(lesson, 3)).toBe(true)
    expect(activeLesson(lesson, 4)).toBe(false)
    expect(conflictingLessons(lesson, { ...lesson, id: '2', weeks: 'even' })).toBe(false)
    expect(conflictingLessons(lesson, { ...lesson, id: '2', weeks: 'all', startPeriod: 2 })).toBe(true)
    expect(conflictingLessons(lesson, { ...lesson, id: '2', startWeek: 11, endWeek: 12 })).toBe(false)
  })
  it('validates period times and course conflicts before saving', () => {
    const data = emptyTimetable()
    expect(validateTimetable({ ...data, lessons: [lesson, { ...lesson, id: '2', weeks: 'all' }] })).toBe('conflict')
    expect(validateTimetable({ ...data, periods: [{ start: '08:00', end: '08:45' }, { start: '08:40', end: '09:00' }] })).toBe('periods')
  })
})

describe('day and week selection', () => {
  const schedule = { ...emptyTimetable(), startDate: '2026-12-21', totalWeeks: 2, lessons: [
    { ...lesson, id: 'later', startPeriod: 4, endPeriod: 4, weeks: 'all' as const },
    lesson,
  ] }
  it('keeps the local calendar date and distinguishes term boundaries', () => {
    expect(termDay(schedule, new Date(2026, 11, 20, 23, 59))).toEqual({ week: 1, day: 1, inTerm: false })
    expect(termDay(schedule, new Date(2026, 11, 27))).toEqual({ week: 1, day: 7, inTerm: true })
    expect(termDay(schedule, new Date(2026, 11, 28))).toEqual({ week: 2, day: 1, inTerm: true })
    expect(termDay(schedule, new Date(2027, 0, 4))).toEqual({ week: 2, day: 7, inTerm: false })
  })
  it('orders lessons and respects multi-period end times and alternating weeks', () => {
    const first = dailyPlan(schedule, 1, 1, new Date(2026, 11, 21, 8, 0))
    expect(first.current).toMatchObject({ id: '1', start: '08:00', end: '09:40' })
    expect(first.upcoming?.id).toBe('later')
    expect(first.lessons.map(item => item.id)).toEqual(['1', 'later'])
    const second = dailyPlan(schedule, 2, 1, new Date(2026, 11, 21, 8))
    expect(second.today).toBe(false)
    expect(second.lessons.map(item => item.id)).toEqual(['later'])
    expect(second.upcoming).toBeUndefined()
    expect(dailyPlan(schedule, 1, 1, new Date(2026, 11, 21, 9, 40)).current).toBeUndefined()
  })
  it('rejects invalid imports and impossible repeat ranges', () => {
    expect(validateTimetable({ ...schedule, term: {} } as never)).toBe('term')
    expect(validateTimetable({ ...schedule, lessons: [null] } as never)).toBe('lessons')
    expect(validateTimetable({ ...schedule, lessons: [{ ...lesson, startWeek: 2, endWeek: 2 }] })).toBe('parity')
  })
})
