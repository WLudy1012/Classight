import type { QualityTier } from '@/shared/api'

const ORDER = ['static', 'low', 'medium', 'high', 'ultra'] as const satisfies readonly QualityTier[]
export const qualityChoices = [...ORDER].reverse()
const KEY = 'classight.quality.cap'
const PREFERENCE_KEY = 'classight.quality.preference.'

const min = (a: QualityTier, b: QualityTier) => (ORDER.indexOf(a) <= ORDER.indexOf(b) ? a : b)

export function parseQuality(value: string | null): QualityTier | undefined {
  return ORDER.find((tier) => tier === value)
}

export function readQualityPreference(userId?: string): QualityTier | undefined {
  if (!userId) return undefined
  try {
    return parseQuality(localStorage.getItem(PREFERENCE_KEY + userId))
  } catch {
    return undefined
  }
}

export function saveQualityPreference(userId: string, tier?: QualityTier): boolean {
  try {
    if (tier) localStorage.setItem(PREFERENCE_KEY + userId, tier)
    else localStorage.removeItem(PREFERENCE_KEY + userId)
    return true
  } catch {
    return false
  }
}

export function hasWebGL2(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2')
  } catch {
    return false
  }
}

export function detectQuality(siteDefault: QualityTier, coarse: boolean, requested?: QualityTier): QualityTier {
  if (requested === 'static' || (!requested && siteDefault === 'static')) return 'static'
  if (!hasWebGL2()) return 'static'
  const preferred = parseQuality(siteDefault) ?? 'medium'
  if (requested || preferred === 'ultra') return requested ?? preferred
  let tier: QualityTier = preferred
  const nav = navigator as Navigator & { deviceMemory?: number }
  const cores = nav.hardwareConcurrency ?? 8
  const mem = nav.deviceMemory ?? 8
  if (coarse) tier = min(tier, 'medium')
  if (cores <= 4 || mem <= 4) tier = min(tier, 'medium')
  if (mem <= 2) tier = min(tier, 'low')
  try {
    const cap = parseQuality(sessionStorage.getItem(KEY))
    if (cap) tier = min(tier, cap)
  } catch {
    /* noop */
  }
  return tier
}

/** Next tier down, remembered for the session so a slow device does not re-learn it on every visit. */
export function downgrade(tier: QualityTier): QualityTier {
  const next = ORDER[Math.max(0, ORDER.indexOf(tier) - 1)]!
  try {
    sessionStorage.setItem(KEY, next)
  } catch {
    /* noop */
  }
  return next
}
