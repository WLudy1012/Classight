import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import type { AppearanceSettings } from './api'
import { useSite } from './site'

const beijingOffset = 8 * 60 * 60 * 1000
const day = 24 * 60 * 60 * 1000
const NewYearContext = createContext<number | null>(null)

export function celebrationYear(mode: AppearanceSettings['newYearTheme'], now: number) {
  const local = new Date(now + beijingOffset)
  const month = local.getUTCMonth()
  const date = local.getUTCDate()
  const holiday = (month === 11 && date >= 26) || (month === 0 && date <= 5)
  if (mode === 'off' || (mode !== 'always' && !holiday)) return null
  return local.getUTCFullYear() + (month === 11 ? 1 : 0)
}

export const useNewYear = () => useContext(NewYearContext)

export function SiteTheme({ children }: { children: ReactNode }) {
  const { data } = useSite()
  const [now, setNow] = useState(Date.now)
  const year = celebrationYear(data?.appearance.newYearTheme, now)

  useEffect(() => {
    let timer: number
    function sync() {
      window.clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      timer = window.setTimeout(sync, day - (time + beijingOffset) % day + 50)
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [])

  useLayoutEffect(() => {
    const root = document.documentElement
    if (year) root.dataset.celebration = 'new-year'
    else delete root.dataset.celebration
    return () => { delete root.dataset.celebration }
  }, [year])

  return <NewYearContext.Provider value={year}>{children}</NewYearContext.Provider>
}
