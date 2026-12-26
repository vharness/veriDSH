import { useCallback, useState } from 'react'
import type { ReactNode } from 'react'
import type { HeroBrandMarkOwnerProps, HeroFrameOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { Whale } from './Brand.tsx'
import atlas from './assets/assembly.webp'
import css from './Intro.module.css'

/** Keep embedded conversations out of the introduction without changing the composer layout. */
export function HeroFrame({ hero, children }: HeroFrameOwnerProps & { children: ReactNode }) {
  return (
    <div className={css.heroContents} data-veridsh-home={hero || undefined}>
      {hero && <span className={css.axis} aria-hidden="true" />}
      {children}
    </div>
  )
}

interface Introduction {
  /** Claim one playback for this browser runtime after the image loads. */
  claimIntro: () => boolean
}

/** Show the static mark while loading or when the decoration cannot fit. */
export function HeroMark({ size, claimIntro }: HeroBrandMarkOwnerProps & Introduction) {
  const [playing, setPlaying] = useState(false)
  const prepare = useCallback((mark: HTMLSpanElement | null) => {
    const axis = mark?.closest('[data-veridsh-home]')?.querySelector(`.${css.axis}`)
    if (!mark || !axis || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const image = new Image()
    image.onload = () => {
      if (!mark.isConnected || !axis.isConnected) return
      const bounds = axis.getBoundingClientRect()
      const target = mark.getBoundingClientRect()
      const space = target.top - bounds.top
      if (space < 145 || bounds.width < 240 || !claimIntro()) return
      mark.style.setProperty('--armour-size', Math.min(156, space - 48) + 'px')
      mark.style.setProperty('--armour-x', bounds.left + bounds.width / 2 - target.left - target.width / 2 + 'px')
      setPlaying(true)
    }
    image.src = atlas
    return () => { image.onload = null }
  }, [claimIntro])

  return (
    <span ref={prepare} className={css.anchor} aria-hidden="true">
      <Whale size={size} variant="hero" />
      {playing && (
        <span
          className={css.intro}
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget) setPlaying(false)
          }}
        >
          <span className={css.plates} style={{ backgroundImage: `url("${atlas}")` }}>
            {['far', 'wing', 'body', 'chest', 'sword', 'arm', 'helmet', 'suit'].map(part =>
              <span key={part} className={css[part]} />)}
          </span>
          <span className={css.flight}>
            <Whale size={size} variant="intro" />
          </span>
        </span>
      )}
    </span>
  )
}
