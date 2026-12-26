/** Exercise the installed loader and profile adapter with real plugin factories. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { EntryOptions } from '@deepseek-ai/cordis-plugin-loader'
import type { Include } from '@deepseek-ai/cordis-plugin-include'
import { boot, publishedProfile, reconcileProfilePatches } from '../src/index.ts'
import { stageProfileTree } from '../src/verified-profile-tree.ts'

const group = {
  id: 'bundle', name: 'cordis:group', group: true,
  config: [{ id: 'child', name: './probe.mjs' }],
}
const stable = { id: 'stable', name: './idle.mjs' }

const first = { id: 'first', name: './probe.mjs', config: { owner: 'first' } }

async function start(dispose: (fn: () => void | Promise<void>) => void, initial: EntryOptions[] = [stable, group]) {
  const dir = mkdtempSync(join(tmpdir(), 'vdsh-provider-'))
  dispose(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'cordis.yml')
  writeFileSync(file, '[]\n')
  writeFileSync(join(dir, 'idle.mjs'), 'export function apply() {}')
  writeFileSync(join(dir, 'probe.mjs'), `
    import { open, unlink } from 'node:fs/promises'
    export async function apply(ctx, config = {}) {
      const path = new URL('./provider.lock', import.meta.url)
      const lock = await open(path, 'wx')
      ctx.effect(() => async () => {
        await lock.close()
        await unlink(path)
      })
      if (config.fail) throw new Error('Provider rejected')
      ctx.provide('titleOwner', config.owner ?? 'child')
    }
  `)
  const ctx = await boot('vdsh', file, [{ insert: initial }])
  dispose(async () => { await ctx.fiber.dispose() })
  const include = [...ctx.loader.entries()].find(row => row.subtree)?.subtree as Include
  expect(ctx.get('titleOwner')).toBe(initial.includes(first) ? 'first' : 'child')
  return { ctx, include }
}

it('removes a live group and mounts it again without a self-dispose write', async ({ onTestFinished }) => {
  const { ctx, include } = await start(onTestFinished)
  await reconcileProfilePatches(ctx, [{ insert: [stable] }], 'vdsh')
  expect(include.store.child).toBeUndefined()
  expect(ctx.get('titleOwner')).toBeUndefined()
  await reconcileProfilePatches(ctx, [{ insert: [stable, group] }], 'vdsh')
  expect(ctx.get('titleOwner')).toBe('child')
})

it('restores group resources if the replacement fails after withdrawal', async ({ onTestFinished }) => {
  const { ctx } = await start(onTestFinished)
  const previous = publishedProfile(ctx)
  const bad = { id: 'new', name: './probe.mjs', config: { fail: true } }
  await expect(reconcileProfilePatches(ctx, [{ insert: [stable, bad] }], 'vdsh', ['new']))
    .rejects.toThrow('Provider rejected')
  expect(publishedProfile(ctx)).toEqual(previous)
  expect(ctx.get('titleOwner')).toBe('child')
})

it('rejects a retained entry rebound during group withdrawal', async ({ onTestFinished }) => {
  const { ctx, include } = await start(onTestFinished)
  const staged = await stageProfileTree(include, [stable], [], [], async () => {})
  const original = include.store.stable!
  try {
    include.store.stable = Object.create(original)
    await expect(staged.publish(() => { throw new Error('Unexpected publish') }))
      .rejects.toThrow('Profile tree changed during validation')
  } finally {
    include.store.stable = original
    await staged.discard()
  }
  expect(ctx.get('titleOwner')).toBe('child')
})

it('drains a disabled provider before opening its successor under another ID', async ({ onTestFinished }) => {
  const { ctx } = await start(onTestFinished, [first])
  const next = { id: 'second', name: './probe.mjs', config: { owner: 'second' } }
  await reconcileProfilePatches(ctx, [{ insert: [{ ...first, disabled: true }, next] }], 'vdsh', ['second'])
  expect(ctx.get('titleOwner')).toBe('second')
})
