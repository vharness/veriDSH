// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { expect, it, vi } from 'vitest'
import { mountClient } from '../src/mount.ts'

it.each(['layout', 'conversation'])('unmounts before %s withdraws and remounts on replacement', async (service) => {
  const ctx = new Context()
  const events: string[] = []
  const provider = () => ctx.plugin({
    apply(scope: Context) {
      scope.reflect.provide(service, {})
      scope.effect(() => {
        events.push('register')
        return () => { events.push('unregister') }
      })
    },
  })
  try {
    await ctx.plugin({
      apply(scope: Context) {
        scope.reflect.provide('uiRenderer', {
          mount() {
            events.push('mount')
            return () => { events.push('unmount') }
          },
        })
      },
    })
    const first = provider()
    await first
    await mountClient(ctx, document.createElement('div'))
    await first.dispose()
    expect(events).toEqual(['register', 'mount', 'unmount', 'unregister'])
    await provider()
    await vi.waitFor(() => expect(events.slice(4)).toEqual(['register', 'mount']))
  } finally {
    await ctx.fiber.dispose()
  }
})
