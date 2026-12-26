import { FeedbackAdminResponse } from '../FeedbackAdminResponse'

import FeedbackPage from '@/features/feedback/FeedbackPage'

export default function FeedbackAdmin() {
  return <FeedbackPage response={FeedbackAdminResponse} />
}
