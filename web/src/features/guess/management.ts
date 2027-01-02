import { isApiError } from '@/shared/api'
import { errorMessage, fieldErrors } from '@/shared/i18n'

export function issueText(error: unknown) {
  const field = Object.values(fieldErrors(error))[0]
  if (field) return field
  return isApiError(error) && error.code.startsWith('guess.') ? error.message : errorMessage(error)
}
