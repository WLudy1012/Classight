import { useTranslation } from 'react-i18next'
export { PageHeader, QueryBoundary } from '@/shared/page'

export const dash = (v?: string | null) => (v ? v : '—')

/** Human label for an audit action code, in the active language. Falls back to the raw code. */
export function useActionLabel() {
  const { t } = useTranslation()
  return (action: string) => t(`admin.audit.actions.${action}`, { defaultValue: action })
}
