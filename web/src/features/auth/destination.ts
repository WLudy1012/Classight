export const adminPath = /^\/admin(?:[/?#]|$)/

export function loginDestination(search: string, from: unknown, origin: string) {
  const admin = new URLSearchParams(search).get('returnTo')
  const path = admin ?? from
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || /[\u0000-\u001f\u007f\\]/.test(path)) return '/center'
  const destination = new URL(path, origin)
  if (destination.origin !== origin || destination.pathname.startsWith('//') || (admin !== null && !adminPath.test(destination.pathname))) return '/center'
  return destination.pathname + destination.search + destination.hash
}
