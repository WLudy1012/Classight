import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const m = window.matchMedia(query)
    const on = () => setMatch(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}

export const useReducedMotion = () => useMediaQuery('(prefers-reduced-motion: reduce)')

/** True when the primary pointer is coarse (touch) or hover is unavailable. */
export const useCoarsePointer = () => useMediaQuery('(hover: none), (pointer: coarse)')

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

export function useDocumentTitle(title: string) {
  useEffect(() => {
    const prev = document.title
    document.title = title
    return () => {
      document.title = prev
    }
  }, [title])
}

export function useUnsavedChanges(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
}

export function useActiveInView<T extends HTMLElement>(selector: string, active: string) {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    const list = ref.current
    const item = list?.querySelector(selector)
    if (!list || !item) return
    const reveal = () => {
      if (list.scrollWidth <= list.clientWidth) return
      const rect = item.getBoundingClientRect()
      const box = list.getBoundingClientRect()
      if (rect.right > box.right) list.scrollLeft += rect.right - box.right + 8
      else if (rect.left < box.left) list.scrollLeft -= box.left - rect.left + 8
    }
    reveal()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    observer.observe(item)
    return () => observer.disconnect()
  }, [active, selector])
  return ref
}
