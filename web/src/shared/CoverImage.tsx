import { useState } from 'react'

export function validCoverUrl(value: string) {
  const source = value.trim()
  if (!source) return true
  if (source.includes('\\') || /[\r\n\t]/.test(source)) return false
  if (source.startsWith('/')) return !source.startsWith('//')
  try {
    const url = new URL(source)
    return url.protocol === 'https:' && !url.username && !url.password
  } catch { return false }
}

export function CoverImage({ url, className, fallback }: { url?: string; className: string; fallback?: string }) {
  const [unavailable, setUnavailable] = useState('')
  const source = url?.trim()
  if (!source || !validCoverUrl(source)) return null
  if (source === unavailable) return fallback ? <p className="muted small" role="status">{fallback}</p> : null
  return <img className={className} src={source} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async" onError={() => setUnavailable(source)} />
}
