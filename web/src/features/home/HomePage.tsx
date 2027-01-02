import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { setLanguage } from '@/shared/i18n'
import { useCoarsePointer, useDocumentTitle, useReducedMotion } from '@/shared/hooks'
import { easeInOutCubic, lerp, smoothstep } from '@/shared/motion'
import { useClassName, useSite } from '@/shared/site'
import { FestivalSky } from '@/shared/FestivalSky'
import { useNewYear } from '@/shared/newYear'
import { Button, LinkButton, toast } from '@/shared/ui'
import { AccountMenu } from '@/features/auth/AccountMenu'
import { useAuth } from '@/features/auth/store'
import { useClassOverview } from '@/features/class-info/ClassInfoView'
import { Cursor, NAME_TARGET_ID, bracketRect } from './cursor/Cursor'
import { registerMagnet, type ScreenRect } from './cursor/magnet'
import { HomeDock } from './HomeDock'
import policeFilingIcon from './police-filing.png'
import { InfoSheet } from './InfoSheet'
import { detectQuality, downgrade, parseQuality, readQualityPreference } from './quality'
import type { ParticleScene, SceneOptions } from './scene/ParticleScene'
import { drawWordmark, ensureWordmarkFonts, SHRINK, wordmarkCenterY, wordmarkWidth } from './scene/wordmark'
import { runtime, usePhase, useStage } from './stage/store'
import { useStageDriver } from './stage/useStageDriver'
import './home.css'

function staticBox(w: number, h: number, p: number, aspect: number): ScreenRect {
  const e = p * p * (3 - 2 * p)
  const bw = wordmarkWidth(w, h, aspect) * lerp(1, SHRINK, e)
  const bh = bw * aspect
  return { x: (w - bw) / 2, y: wordmarkCenterY(w, h, e) - bh / 2, w: bw, h: bh }
}

function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return 0
  const n = parseInt(m[1]!, 16)
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255
}

export default function HomePage() {
  const { t, i18n } = useTranslation()
  const [params] = useSearchParams()
  const userId = useAuth((s) => s.user?.id)
  const requested = parseQuality(params.get('quality')) ?? readQualityPreference(userId)
  const siteQ = useSite()
  const overview = useClassOverview()
  const site = siteQ.data
  const className = useClassName(site)
  useDocumentTitle(className)
  const reduced = useReducedMotion()
  const coarse = useCoarsePointer()

  const phase = usePhase()
  const zone = useStage((s) => s.zone)
  const quality = useStage((s) => s.quality)
  const sceneFailed = useStage((s) => s.sceneFailed)
  const staticMode = quality === 'static' || sceneFailed

  const rootRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<ParticleScene | null>(null)
  const sheetRef = useRef<HTMLElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const hitRef = useRef<HTMLButtonElement>(null)
  const sloganRef = useRef<HTMLParagraphElement>(null)
  const staticRef = useRef<HTMLDivElement>(null)
  const staticAspect = useRef(0.25)

  const driver = useStageDriver({
    getScroller: () => scrollerRef.current,
    reducedMotion: reduced,
    alwaysLocked: coarse || staticMode,
  })

  // fresh stage on every visit to the home route
  useEffect(() => {
    useStage.getState().reset()
    return () => useStage.getState().reset()
  }, [])

  // choose a quality tier once the site defaults are known
  const siteDefault = site?.appearance.particleQualityDefault
  useEffect(() => {
    if (!siteDefault) return
    useStage.getState().setQuality(detectQuality(siteDefault, coarse, requested))
  }, [siteDefault, coarse, requested])

  const newYear = useNewYear()
  const configured = site?.appearance.palette.particle
  const particleColor = newYear ? '#ffdf98' : configured && luminance(configured) < 0.6 ? configured : '#0b1220'

  /* ---------------- 3D scene lifecycle ---------------- */
  useEffect(() => {
    const container = canvasRef.current
    if (!container || !siteDefault || quality === 'static' || sceneFailed || quality !== useStage.getState().quality) return
    let cancelled = false
    let failed = false
    let warm = 0
    const onFailure = () => {
      if (cancelled || failed) return
      failed = true
      sceneRef.current = null
      if (quality === 'ultra') {
        useStage.getState().setQuality('high')
        toast.info(t('home.ultraUnavailable'))
      } else {
        useStage.getState().setSceneFailed()
        useStage.getState().setIntroDone()
      }
    }
    const options: SceneOptions = {
      container,
      text: className,
      quality,
      color: particleColor,
      festive: !!newYear,
      calm: reduced,
      coarse,
      onIntroDone: () => useStage.getState().setIntroDone(),
      onFailure,
      onFrameTime: (avg) => {
        // the first window includes shader compilation; judge only later ones
        if (cancelled || failed || warm++ < 1) return
        const q = useStage.getState().quality
        if (avg > 28 && q !== 'ultra' && q !== 'low' && q !== 'static' && !requested && siteDefault !== 'ultra') {
          useStage.getState().setQuality(downgrade(q))
          toast.info(t('home.lowPower'))
        }
      },
    }
    let scene: ParticleScene | undefined
    const onResize = () => scene?.resize()
    void import('./scene/ParticleScene').then(async ({ ParticleScene }) => {
      if (cancelled) return
      scene = new ParticleScene(options)
      if (!await scene.init()) return onFailure()
      if (cancelled || failed) return scene.dispose()
      sceneRef.current = scene
      scene.setLocked(useStage.getState().locked)
      window.addEventListener('resize', onResize)
    }).catch(onFailure)
    return () => {
      cancelled = true
      window.removeEventListener('resize', onResize)
      if (sceneRef.current === scene) sceneRef.current = null
      scene?.dispose()
    }
    // t is stable per language; the scene should not rebuild for it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [className, quality, sceneFailed, particleColor, newYear, reduced, coarse, requested, siteDefault])

  // static mode: no intro to wait for
  useEffect(() => {
    if (staticMode) useStage.getState().setIntroDone()
  }, [staticMode])

  // pointer -> scene (mouse and touch), lock -> scene
  useEffect(() => {
    const move = (e: PointerEvent) => sceneRef.current?.setPointer(e.clientX, e.clientY, true)
    const off = () => sceneRef.current?.setPointer(0, 0, false)
    const up = (e: PointerEvent) => { if (e.pointerType === 'touch') off() }
    window.addEventListener('pointermove', move, { passive: true })
    window.addEventListener('pointerdown', move, { passive: true })
    window.addEventListener('pointerup', up, { passive: true })
    window.addEventListener('pointercancel', off, { passive: true })
    window.addEventListener('blur', off)
    document.documentElement.addEventListener('mouseleave', off)
    const unsub = useStage.subscribe((s, prev) => {
      if (s.locked !== prev.locked) sceneRef.current?.setLocked(s.locked)
    })
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerdown', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', off)
      window.removeEventListener('blur', off)
      document.documentElement.removeEventListener('mouseleave', off)
      unsub()
    }
  }, [])

  /* ---------------- name geometry shared by cursor, hit button and fallback ---------------- */
  const getNameBox = useCallback((): ScreenRect => {
    const scene = sceneRef.current
    if (scene) return scene.getNameBox()
    return staticBox(window.innerWidth, window.innerHeight, runtime.progress, staticAspect.current)
  }, [])

  useEffect(
    () =>
      registerMagnet({
        id: NAME_TARGET_ID,
        kind: 'scene',
        getScreenRect: () => (useStage.getState().introDone ? getNameBox() : null),
        radius: 90,
        priority: 3,
        pad: 16,
      }),
    [getNameBox],
  )

  useEffect(() => {
    const container = staticRef.current
    if (!container) return
    let active = true
    const render = () => {
      const canvas = drawWordmark(className, particleColor)
      staticAspect.current = canvas.height / canvas.width
      container.replaceChildren(canvas)
    }
    render()
    void ensureWordmarkFonts(className).then(() => { if (active) render() })
    return () => { active = false }
  }, [className, particleColor, staticMode, site])

  const getSheetRect = useCallback((): ScreenRect | null => {
    const el = sheetRef.current
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.left, y: r.top, w: r.width, h: r.height }
  }, [])

  /* ---------------- per-frame DOM sync (no React renders) ---------------- */
  useEffect(() => {
    let raf = 0
    const frame = () => {
      raf = requestAnimationFrame(frame)
      const p = runtime.progress
      const box = getNameBox()

      rootRef.current?.style.setProperty('--p', String(p))
      const slogan = sloganRef.current
      if (slogan) slogan.style.transform = `translate3d(-50%, ${box.y + box.h + 30}px, 0)`
      const hit = hitRef.current
      if (hit) {
        hit.style.transform = `translate3d(${box.x}px, ${box.y}px, 0)`
        hit.style.width = `${box.w}px`
        hit.style.height = `${box.h}px`
      }

      const st = staticRef.current
      if (st && !sceneRef.current) {
        st.style.transform = `translate3d(${box.x}px, ${box.y}px, 0)`
        st.style.width = `${box.w}px`
        st.style.height = `${box.h}px`
      }

      const sheet = sheetRef.current
      if (sheet) {
        if (p <= 0.001) {
          sheet.style.visibility = 'hidden'
        } else {
          sheet.style.visibility = 'visible'
          sheet.style.opacity = String(smoothstep(0.05, 0.55, p))
          if (p >= 0.999) {
            sheet.style.clipPath = 'none'
          } else {
            const sr = sheet.getBoundingClientRect()
            let b: ScreenRect
            if (bracketRect.active) {
              b = bracketRect
            } else {
              const e = easeInOutCubic(smoothstep(0.02, 0.98, p))
              b = {
                x: lerp(box.x, sr.left, e),
                y: lerp(box.y, sr.top, e),
                w: lerp(box.w, sr.width, e),
                h: lerp(box.h, sr.height, e),
              }
            }
            const top = Math.max(0, b.y - sr.top)
            const left = Math.max(0, b.x - sr.left)
            const right = Math.max(0, sr.right - (b.x + b.w))
            const bottom = Math.max(0, sr.bottom - (b.y + b.h))
            sheet.style.clipPath = `inset(${top}px ${right}px ${bottom}px ${left}px round 18px)`
          }
        }
      }
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [getNameBox])

  const openAt = useCallback(
    (id?: string) => {
      driver.open()
      if (id)
        window.setTimeout(() => {
          scrollerRef.current?.querySelector(`#${id}`)?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
        }, 900)
    },
    [driver, reduced],
  )

  /* ---------------- chrome ---------------- */
  const otherLang = i18n.language === 'en' ? 'zh' : 'en'
  const hint = useMemo(() => {
    if (phase === 'locked') return coarse ? t('home.hintTouch') : t('home.hintDesktop')
    if (phase === 'idle') return coarse ? t('home.hintTouch') : t('home.stage.idle')
    return ''
  }, [phase, coarse, t])

  const hasBracket = !coarse
  const ready = !!site
  const icpFiling = site?.icpFilingNumber?.trim()
  const policeFiling = site?.policeFilingNumber?.trim()
  const policeCode = policeFiling?.match(/[0-9]{14}/)?.[0]

  return (
    <div
      ref={rootRef}
      className="home"
      data-zone={zone}
      data-phase={phase}
      data-bracket={hasBracket}
      data-static={staticMode}
      data-quality={staticMode ? 'static' : quality}
      data-ready={ready}
      data-filing={!!(icpFiling || policeCode)}
    >
      {newYear && <FestivalSky still={staticMode || quality === 'low' || zone !== 'home'} />}
      {!staticMode && <div ref={canvasRef} className="home__canvas" aria-hidden="true" />}
      <h1 className="sr-only">{className}</h1>
      {!ready && siteQ.isError && <div className="home__unavailable" role="alert">
        <strong>{className}</strong>
        <p>{t('common.error')}</p>
        <Button onClick={() => void siteQ.refetch()}>{t('common.retry')}</Button>
      </div>}
      {staticMode && ready && (
        <div ref={staticRef} className="home__static-name" aria-hidden="true" />
      )}

      <button
        ref={hitRef}
        type="button"
        className="home__hit"
        data-name-hit
        tabIndex={ready ? 0 : -1}
        aria-label={zone === 'info' ? t('home.back') : `${className}: ${t('home.hintButton')}`}
        onClick={() => (zone === 'info' ? driver.close() : driver.open())}
        onFocus={() => zone === 'home' && useStage.getState().setLocked(true)}
        onBlur={() => zone === 'home' && useStage.getState().setLocked(false)}
        hidden={!ready}
      />

      {ready && site?.slogan && (
        <p ref={sloganRef} className="home__slogan">
          {site.slogan}
        </p>
      )}
      {ready && <HomeDock overview={overview} visible={zone === 'home'} onOpen={openAt} />}

      <header className="home__masthead">
        <span className="home__brand"><span className="classight-mark" aria-hidden />Classight</span>
        {newYear && <div className="new-year-greeting"><b>{newYear}</b>{i18n.language.startsWith('en') ? 'Happy New Year' : '元旦快乐'}</div>}
        <nav aria-label={t('about.siteNav')}>
          <Link className="home__archive-link home__about" to="/about">{t('about.nav')}</Link>
          <Link className="home__archive-link" to="/class">{t('info.title')}</Link>
          <Button variant="ghost" size="sm" icon="globe" data-magnet data-magnet-pad="5"
            onClick={() => setLanguage(otherLang)} aria-label={`${t('common.language')}: ${otherLang === 'en' ? 'English' : '中文'}`}>
            {otherLang === 'en' ? 'EN' : '中文'}
          </Button>
          <AccountMenu />
        </nav>
      </header>

      <div className="home__br">
        <LinkButton
          to="/center"
          variant="primary"
          size="lg"
          iconRight="arrowRight"
          data-magnet
          data-magnet-priority="2"
          data-magnet-pad="6"
          aria-label={t('home.startAria')}
        >
          {t('home.start')}
        </LinkButton>
      </div>

      <p className="home__hint" data-show={hint !== '' && zone === 'home'} aria-live="polite" key={hint}>
        {hint}
      </p>
      {staticMode && ready && (sceneFailed || (requested ?? siteDefault) !== 'static') && <p className="home__note">{t('home.fallbackNote')}</p>}

      {(icpFiling || policeCode) && (
        <footer className="home__filing">
          {icpFiling && <a href="https://beian.miit.gov.cn/" target="_blank" rel="noreferrer">{icpFiling}</a>}
          {policeCode && (
            <a href={`https://beian.mps.gov.cn/#/query/webSearch?code=${policeCode}`} target="_blank" rel="noreferrer">
              <img src={policeFilingIcon} alt="" width={16} height={16} />
              {policeFiling === policeCode ? `公网安备${policeCode}号` : policeFiling}
            </a>
          )}
        </footer>
      )}

      <InfoSheet ref={sheetRef} overview={overview} open={zone === 'info'} onClose={driver.close} scrollerRef={scrollerRef} />

      {hasBracket && <Cursor getSheetRect={getSheetRect} />}
    </div>
  )
}
