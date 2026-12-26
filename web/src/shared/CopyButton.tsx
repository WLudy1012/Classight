import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Dialog, Input, toast } from '@/shared/ui'

export function CopyButton({ value, label, iconOnly = false }: { value: string; label?: string; iconOnly?: boolean }) {
  const { t, i18n } = useTranslation()
  const [manual, setManual] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const caption = label ?? t('common.copy')
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      toast.success(t('common.copied'))
    } catch { setManual(true) }
  }
  return <>
    <Button size="sm" icon="copy" variant={iconOnly ? 'ghost' : 'secondary'} iconOnly={iconOnly}
      aria-label={caption} title={caption} onClick={copy}>{!iconOnly && caption}</Button>
    {manual && <Dialog open onClose={() => setManual(false)} title={caption} initialFocus={input}>
      <div className="form-stack">
        <p className="muted">{i18n.language.startsWith('en') ? 'Copy the selected text manually.' : '浏览器无法自动复制，请手动复制选中的内容。'}</p>
        <Input ref={input} value={value} readOnly spellCheck={false} aria-label={caption} onFocus={event => event.target.select()} />
      </div>
    </Dialog>}
  </>
}
