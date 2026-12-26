import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { get } from '@/shared/api/client'
import { useMediaQuery } from '@/shared/hooks'
import { Badge, Button, Icon, LinkButton, Select, StateView } from '@/shared/ui'
import { activeLesson, dailyPlan, dateAt, dateString, termDay, type Timetable } from './model'
import './timetable.css'

export function useTimetable() {
  return useQuery({ queryKey: ['timetable'], queryFn: () => get<Timetable>('/timetable') })
}

function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timer: number
    const tick = () => {
      window.clearTimeout(timer)
      if (document.hidden) return
      setNow(new Date())
      timer = window.setTimeout(tick, 60_000 - Date.now() % 60_000)
    }
    tick()
    document.addEventListener('visibilitychange', tick)
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', tick) }
  }, [])
  return now
}

export function TimetableOverview() {
  const { i18n } = useTranslation()
  const en = i18n.language.startsWith('en')
  const { data } = useTimetable()
  const now = useClock()
  if (!data?.lessons.length) return null
  const { week, day, inTerm } = termDay(data, now)
  if (!inTerm) return null
  const { lessons, current, upcoming } = dailyPlan(data, week, day, now)
  const next = current ?? upcoming
  return <section className="today-plan" aria-labelledby="today-plan-title">
    <header>
      <h2 id="today-plan-title"><Icon name="calendar" />{en ? 'Today’s classes' : '今日课程'}</h2>
      <LinkButton to="/center/timetable?view=day" size="sm" variant="ghost" iconRight="arrowRight">{en ? 'View day' : '查看日程'}</LinkButton>
    </header>
    <div className="today-plan__body">
      {next ? <>
        <div className="row-gap">
          <Badge tone={current ? 'success' : 'solid'}>{current ? en ? 'In progress' : '正在上课' : en ? 'Next' : '下一节'}</Badge>
          <span className="num">{next.start} – {next.end}</span>
        </div>
        <h3>{next.name}</h3>
        {(next.teacher || next.room) && <p>{[next.teacher, next.room].filter(Boolean).join(' · ')}</p>}
      </> : <p>{lessons.length ? en ? 'All classes are over for today.' : '今天的课程已经结束。' : en ? 'No classes today.' : '今天没有课程。'}</p>}
      <small>{en ? `Week ${week} · ${lessons.length} scheduled` : `第 ${week} 周 · 今日共 ${lessons.length} 门课`}</small>
    </div>
  </section>
}

export function TimetableBrowser({ schedule, days, en }: { schedule: Timetable; days: string[]; en: boolean }) {
  const text = (zh: string, english: string) => en ? english : zh
  const small = useMediaQuery('(max-width: 760px)')
  const [layout, setLayout] = useState<'day' | 'week' | undefined>(() => new URLSearchParams(window.location.search).get('view') === 'day' ? 'day' : undefined)
  const [selection, setSelection] = useState<{ week: number; day: number }>()
  const now = useClock()
  const current = termDay(schedule, now)
  const { week, day } = selection ?? current
  const daily = layout ? layout === 'day' : small
  const weekStart = (week - 1) * 7
  const dates = days.map((_, index) => dateAt(schedule.startDate, weekStart + index))
  const format = (date: Date) => date.toLocaleDateString(en ? 'en' : 'zh-CN', { month: 'short', day: 'numeric' })
  const active = schedule.lessons.filter(item => activeLesson(item, week))
  const plan = dailyPlan(schedule, week, day, now)
  const changeWeek = (week: number) => setSelection({ week, day })
  const isToday = (index: number) => current.inTerm && current.week === week && current.day === index + 1
  const showDay = (day: number) => { setSelection({ week, day }); setLayout('day') }
  return <>
    <div className="timetable__toolbar">
      <div className="timetable__week">
        <Button variant="secondary" icon="chevronLeft" iconOnly aria-label={text('上一周', 'Previous week')} disabled={week <= 1} onClick={() => changeWeek(week - 1)} />
        <Select aria-label={text('选择周次', 'Select week')} value={week} onChange={event => changeWeek(Number(event.target.value))}>
          {Array.from({ length: schedule.totalWeeks }, (_, i) => <option key={i} value={i + 1}>{text(`第 ${i + 1} 周`, `Week ${i + 1}`)}</option>)}
        </Select>
        <Button variant="secondary" icon="chevronRight" iconOnly aria-label={text('下一周', 'Next week')} disabled={week >= schedule.totalWeeks} onClick={() => changeWeek(week + 1)} />
        <Button variant="ghost" disabled={!current.inTerm} onClick={() => setSelection(undefined)}>{daily ? text('今天', 'Today') : text('本周', 'This week')}</Button>
      </div>
      <div className="timetable__switch" role="group" aria-label={text('课表视图', 'View')}>
        <button type="button" aria-pressed={!daily} onClick={() => setLayout('week')}>{text('周视图', 'Week')}</button>
        <button type="button" aria-pressed={daily} onClick={() => setLayout('day')}>{text('日视图', 'Day')}</button>
      </div>
    </div>
    <p className="timetable__range" aria-live="polite">
      {format(dates[0]!)} – {format(dates[6]!)} · {en ? `${active.length} scheduled` : `本周 ${active.length} 门课`}
      {!current.inTerm && <span>{dateString(now) < schedule.startDate ? text('学期尚未开始', 'Term has not started') : text('本学期已结束', 'Term has ended')}</span>}
    </p>
    {daily ? <>
      <div className="timetable__days" role="group" aria-label={text('选择日期', 'Select date')}>
        {dates.map((date, index) => <button key={index} type="button" aria-pressed={day === index + 1}
          aria-current={isToday(index) ? 'date' : undefined} aria-label={days[index] + ' ' + format(date)} onClick={() => showDay(index + 1)}>
          {days[index]}<strong>{date.getDate()}</strong>
        </button>)}
      </div>
      <ol className="timetable__daily" aria-label={format(dates[day - 1]!)}>
        {plan.lessons.map(item => <li key={item.id} data-current={item.id === plan.current?.id || undefined}>
          <div className="timetable__time num"><strong>{item.start}</strong><small>{item.end}</small></div>
          <div className="timetable__item">
            <div className="row-gap">
              <span>{en ? 'Period ' : '第 '}{item.startPeriod}{item.endPeriod !== item.startPeriod && '–' + item.endPeriod}{!en && ' 节'}</span>
              {plan.current?.id === item.id && <Badge tone="success">{text('正在上课', 'In progress')}</Badge>}
              {plan.upcoming?.id === item.id && <Badge tone="solid">{text('下一节', 'Next')}</Badge>}
            </div>
            <strong>{item.name}</strong>
            {(item.room || item.teacher) && <span>{[item.teacher, item.room].filter(Boolean).join(' · ')}</span>}
          </div>
        </li>)}
      </ol>
      {!plan.lessons.length && <StateView icon="calendar" title={text('当天没有课程', 'No lessons on this day')} />}
    </> : <WeeklyTable schedule={schedule} week={week} days={days} dates={dates} today={current.inTerm && current.week === week ? current.day : 0}
      currentId={current.inTerm && current.week === week ? dailyPlan(schedule, week, current.day, now).current?.id : undefined} onDay={showDay} en={en} />}
  </>
}

function WeeklyTable({ schedule, week, days, dates, today, currentId, onDay, en }: {
  schedule: Timetable
  week: number
  days: string[]
  dates: Date[]
  today: number
  currentId?: string
  onDay: (day: number) => void
  en: boolean
}) {
  const active = schedule.lessons.filter(item => activeLesson(item, week))
  const text = (zh: string, english: string) => en ? english : zh
  return <>
    <p className="timetable__scroll-hint">{text('左右滑动查看全周，点日期查看当天课程。', 'Scroll for the week or select a date to see that day.')}</p>
    <div className="timetable__scroll" tabIndex={0} role="region" aria-label={text('每周课程表，可横向滚动', 'Weekly timetable, scroll horizontally')}>
      <table className="timetable__table">
        <thead><tr><th scope="col">{text('节次', 'Period')}</th>{dates.map((date, index) => <th scope="col" key={index} data-today={today === index + 1 || undefined}>
          <button type="button" onClick={() => onDay(index + 1)} aria-current={today === index + 1 ? 'date' : undefined}>
            {days[index]}<small>{date.toLocaleDateString(en ? 'en' : 'zh-CN', { month: 'short', day: 'numeric' })}</small>
          </button>
        </th>)}</tr></thead>
        <tbody>{schedule.periods.map((period, index) => <tr key={index}>
          <th scope="row"><strong>{index + 1}</strong><small>{period.start}<br />{period.end}</small></th>
          {days.map((_, day) => {
            const item = active.find(course => course.day === day + 1 && course.startPeriod <= index + 1 && course.endPeriod >= index + 1)
            if (item && item.startPeriod !== index + 1) return null
            return <td key={day} data-today={today === day + 1 || undefined} rowSpan={item ? item.endPeriod - item.startPeriod + 1 : undefined}>
              {item && <div className="timetable__lesson" data-current={currentId === item.id || undefined}>
                <strong>{item.name}</strong>{item.teacher && <span>{item.teacher}</span>}{item.room && <span>{item.room}</span>}
                {currentId === item.id && <span>{text('正在上课', 'In progress')}</span>}
              </div>}
            </td>
          })}
        </tr>)}</tbody>
      </table>
    </div>
    {!active.length && <p className="timetable__empty">{text('本周暂无课程。', 'No lessons this week.')}</p>}
  </>
}
