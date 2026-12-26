// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { apply, inject } from '../src/client/index.ts'
import { HeroFrame, HeroMark } from '../src/client/Intro.tsx'
import css from '../src/client/Intro.module.css'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('registers and releases all four brand surfaces', async () => {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const slots = ctx.get('slots') as SlotRegistry
  const fiber = ctx.plugin({ apply, inject })
  await fiber.await()
  const holes = ['sidebar.brand.name', 'sidebar.brand.mark', 'conversation.hero.brand.mark', 'conversation.hero.frame'] as const
  slots.register({
    name: 'root',
    children: Object.fromEntries(holes.map(name => [name, {
      kind: name === 'conversation.hero.frame' ? 'hoc' : 'single',
      scope: 'root',
    }])),
  } as never, () => null)
  await Promise.resolve()
  for (const hole of holes) expect(slots.entries(hole)).toHaveLength(1)
  await fiber.dispose()
  for (const hole of holes) expect(slots.entries(hole)).toHaveLength(0)
})

it.each([[true, true], [false, false]])('skips artwork for embedded or reduced motion (%s, %s)', (hero, matches) => {
  vi.stubGlobal('matchMedia', () => ({ matches }))
  const image = vi.fn()
  vi.stubGlobal('Image', image)
  const view = render(<HeroFrame hero={hero}><HeroMark size={34} claimIntro={() => true} /></HeroFrame>)
  expect(view.container.querySelector('[data-variant="hero"]')).toBeTruthy()
  expect(image).not.toHaveBeenCalled()
})

it('keeps the workspace picker outside the layer hidden by onboarding and reduced motion', () => {
  const view = render(<HeroFrame hero><input aria-label="Choose workspace" /></HeroFrame>)
  const picker = view.getByRole('textbox', { name: 'Choose workspace' })
  expect(picker.closest(`.${css.intro}`)).toBeNull()
})

it('leaves a static mark after a successful first visit', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('Image', class {
    onload?: () => void
    set src(_value: string) { this.onload?.() }
  })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return this.querySelector('svg') ? new DOMRect(300, 300, 34, 30) : new DOMRect(0, 0, 800, 600)
  })
  const claim = vi.fn().mockReturnValueOnce(true).mockReturnValue(false)
  const scene = <HeroFrame hero><HeroMark size={34} claimIntro={claim} /></HeroFrame>
  const first = render(scene)
  expect(first.container.querySelector('[data-variant="intro"]')).toBeTruthy()
  first.unmount()
  const second = render(scene)
  expect(second.container.querySelector('[data-variant="intro"]')).toBeNull()
  expect(second.container.querySelector('[data-variant="hero"]')).toBeTruthy()
})
