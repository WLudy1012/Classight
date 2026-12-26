import { pluginComponent } from '@/shared/plugin-client'
import { registerPluginPresentation } from '../plugin-presentations'

registerPluginPresentation({ id: 'meetings', Settings: pluginComponent<{ readOnly: boolean }>('meetings', 'MeetingSettings'), name: { zh: '班会课件', en: 'Class meetings' }, description: { zh: '班会场次、报名和课件', en: 'Sessions, sign-ups and courseware' } }, import.meta.hot)
