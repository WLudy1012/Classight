import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button, Dialog, Icon, Input, type IconName } from './ui'
import './quick-jump.css'

export interface JumpDestination {
  to: string
  name: string
  icon: IconName
  keywords?: string
  document?: boolean
}

export function QuickJump({ items }: { items: JumpDestination[] }) {
  const { i18n } = useTranslation()
  const en = i18n.language.startsWith('en')
  const title = en ? 'Quick navigation' : '快速跳转'
  const placeholder = en ? 'Search available pages' : '搜索可访问的页面'
  const shortcut = /Mac|iPad|iPhone/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [term, setTerm] = useState('')
  const [index, setIndex] = useState(0)
  const navigate = useNavigate()
  const location = useLocation()
  const words = term.trim().toLocaleLowerCase().split(/\s+/)
  const results = items.filter(item => {
    const content = [item.name, item.keywords, item.to].join(' ').toLocaleLowerCase()
    return words.every(word => content.includes(word))
  })
  const current = Math.min(index, results.length - 1)

  const show = () => { setTerm(''); setIndex(0); setOpen(true) }
  useEffect(() => { setOpen(false) }, [location.key])
  useEffect(() => {
    function shortcut(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || (!event.ctrlKey && !event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') return
      event.preventDefault()
      if (open) { input.current?.focus(); return }
      const dialogs = document.querySelectorAll('[aria-modal="true"]:not([aria-hidden="true"])')
      if (Array.from(dialogs).some(dialog => dialog.getClientRects().length > 0 && getComputedStyle(dialog).visibility !== 'hidden')) return
      show()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [open])
  useEffect(() => {
    if (!open) return
    const option = list.current?.children[current]
    option?.scrollIntoView?.({ block: 'nearest' })
  }, [current, term, open])

  function visit(item: JumpDestination) {
    setOpen(false)
    if (item.document) window.location.assign(item.to)
    else navigate(item.to)
  }
  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !results.length) return
    const target = results[current]
    if (event.key === 'Enter' && target) { event.preventDefault(); visit(target); return }
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return
    event.preventDefault()
    setIndex((current + (event.key === 'ArrowUp' ? -1 : 1) + results.length) % results.length)
  }

  return <>
    <Button className="jump-trigger" size="sm" variant="ghost" icon="search" title={title + ' (' + shortcut + ')'}
      aria-label={title} aria-keyshortcuts="Control+k Meta+k" aria-haspopup="dialog" aria-expanded={open} onClick={show}>
      <span>{title}</span><kbd>{shortcut}</kbd>
    </Button>
    <Dialog open={open} onClose={() => setOpen(false)} title={title} initialFocus={input}>
      <div className="jump">
        <Input ref={input} type="search" role="combobox" aria-autocomplete="list" autoComplete="off" value={term}
          aria-expanded aria-controls={listId} aria-activedescendant={current >= 0 ? listId + '-' + current : undefined}
          aria-label={placeholder} placeholder={placeholder} onChange={e => { setTerm(e.target.value); setIndex(0) }} onKeyDown={handleKey} />
        <div ref={list} className="jump__list" role="listbox" id={listId} aria-label={title}>
          {results.map((item, i) => <div role="option" aria-selected={i === current} id={listId + '-' + i} key={item.to}
            onClick={() => visit(item)} onPointerMove={e => { if (e.pointerType === 'mouse') setIndex(i) }}>
            <Icon name={item.icon} size={18} /><span>{item.name}</span>
            <Icon name={item.document ? 'externalLink' : 'arrowRight'} size={15} />
          </div>)}
        </div>
        {!results.length && <p className="jump__empty" role="status">{en ? 'No matching pages' : '没有匹配的页面'}</p>}
        <div className="jump__help" aria-hidden="true"><kbd>↑ ↓</kbd>{en ? 'Select' : '选择'}<kbd>Enter</kbd>{en ? 'Open' : '打开'}<kbd>Esc</kbd>{en ? 'Close' : '关闭'}</div>
      </div>
    </Dialog>
  </>
}
