const browsers: [RegExp, string][] = [
  [/MicroMessenger\/(\d+)/i, 'WeChat'],
  [/Edg(?:e|A|iOS)?\/(\d+)/i, 'Edge'],
  [/SamsungBrowser\/(\d+)/i, 'Samsung Internet'],
  [/(?:OPR|Opera)\/(\d+)/i, 'Opera'],
  [/(?:Firefox|FxiOS)\/(\d+)/i, 'Firefox'],
  [/(?:Chrome|CriOS)\/(\d+)/i, 'Chrome'],
  [/Version\/(\d+).*Safari\//i, 'Safari'],
]

const systems: [RegExp, string][] = [
  [/iPad/i, 'iPadOS'], [/iPhone|iPod/i, 'iOS'], [/Android/i, 'Android'],
  [/Windows NT/i, 'Windows'], [/CrOS/i, 'ChromeOS'], [/Macintosh/i, 'macOS'], [/Linux/i, 'Linux'],
]

export function sessionDevice(raw: string) {
  const device = raw.trim()
  const system = systems.find(([pattern]) => pattern.test(device))?.[1]
  for (const [pattern, name] of browsers) {
    const version = pattern.exec(device)?.[1]
    if (version) return [`${name} ${version}`, system].filter(Boolean).join(' · ')
  }
  return system || (device.length <= 48 ? device : '')
}
