import * as react from 'react'
import * as jsx from 'react/jsx-runtime'
import { createPortal, unstable_batchedUpdates } from 'react-dom'
import * as router from 'react-router-dom'
import * as translations from 'react-i18next'
import * as query from '@tanstack/react-query'
import * as api from './api'
import * as client from './api/client'
import * as ui from './ui'
import * as auth from '@/features/auth/store'
import * as i18n from './i18n'
import * as plugins from './plugins'

Object.assign(window, { ClassightHost: { react, jsx, reactDom: { createPortal, unstable_batchedUpdates }, router, translations, query, api, client, ui, auth, i18n, plugins } })
