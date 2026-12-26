/**
 * Application mount through a dependency fiber, so replacing `uiRenderer`
 * remounts the application. Shared by `AppWebEntry` and the test carrier.
 * @module @deepseek-ai/dsh-client-web/src/mount
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'

/**
 * Mount the renderer into `container` for the lifetime of the renderer and
 * its initial layout and conversation providers, when present.
 * @param ctx - booted root Context.
 * @param container - application mount point.
 * @returns Resolves when the dependency fiber exists. The effect runs once
 * its providers are active and runs again after they are replaced.
 */
export async function mountClient(ctx: Context, container: HTMLElement): Promise<void> {
  // A theme reload can leave the renderer alive while its root or composer
  // disappears. Renderer-only profiles do not require these services.
  const providers = ['uiRenderer', ...['layout', 'conversation'].filter(key => ctx.get(key) !== undefined)]
  const mounted = ctx.inject(providers, (scope) => {
    scope.effect(() => scope.uiRenderer.mount(container), 'web boot: application mount')
  })
  await mounted
}
