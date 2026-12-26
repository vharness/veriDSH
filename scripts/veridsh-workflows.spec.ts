/** GitHub Actions entry points, signing scope and draft release dependencies. */
import { readFileSync } from 'node:fs'
import yaml from 'js-yaml'
import { expect, it } from 'vitest'

interface Step {
  if?: string
  run?: string
  uses?: string
  with?: Record<string, string>
}

function workflow(name: string) {
  const file = new URL(`../.github/workflows/veridsh-${name}.yml`, import.meta.url)
  return yaml.load(readFileSync(file, 'utf8')) as {
    on: Record<string, unknown>
    jobs: Record<string, { steps: Step[]; strategy?: { matrix: { os: string } } }>
    permissions: Record<string, string>
  }
}

const ci = workflow('ci')
const desktop = workflow('desktop')
const release = workflow('release')

it('keeps branch and manual builds separate from tag-triggered Desktop builds', () => {
  expect(ci.on.push).toEqual({ branches: ['veriDSH', 'integrate/veridsh-rc*'] })
  expect(ci.on.pull_request).toEqual({ branches: ['veriDSH'] })
  expect(ci.on).toHaveProperty('workflow_call')
  const toggle = { type: 'boolean', default: false }
  expect(ci.on.workflow_dispatch).toMatchObject({ inputs: {
    apple_silicon: toggle, upstream_suite: toggle, sign_macos: toggle, desktop: toggle,
  } })
  expect(ci.jobs.desktop).toEqual({
    uses: './.github/workflows/veridsh-desktop.yml',
    secrets: 'inherit',
    if: "startsWith(github.ref, 'refs/heads/integrate/veridsh-rc') || " +
      "(github.event_name == 'workflow_dispatch' && (inputs.desktop || inputs.sign_macos || github.ref_type == 'tag'))",
    with: { sign_macos: '${{ inputs.sign_macos || false }}' },
  })
  const matrix = ci.jobs.build!.strategy!.matrix.os
  expect(matrix).toContain("startsWith(github.ref, 'refs/heads/integrate/veridsh-rc') || github.ref_type == 'tag'")
  expect(matrix).toContain('["ubuntu-24.04","macos-15-intel","macos-15"]')
})

it('limits signing to tags and manual veriDSH builds', () => {
  expect(desktop.on).toEqual({ workflow_call: { inputs: {
    sign_macos: { required: true, type: 'boolean' },
    build_windows: { default: true, type: 'boolean' },
  } } })
  const mac = desktop.jobs.macos!
  expect(mac).toHaveProperty('environment', "${{ inputs.sign_macos && 'macos-signing' || 'desktop-unsigned' }}")
  expect(mac.steps[0]?.run).toBe('exit 1')
  expect(mac.steps[0]?.if?.replace(/\s+/gu, ' ')).toBe(
    "inputs.sign_macos && !((github.event_name == 'push' && github.ref_type == 'tag') || "
    + "(github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/veriDSH'))",
  )
  expect(mac.steps.filter(step => JSON.stringify(step).includes('secrets.')).map(step => step.if)).toEqual(['inputs.sign_macos'])
  expect(mac.steps).toContainEqual(expect.objectContaining({ if: 'inputs.sign_macos', run: 'pnpm run package:desktop:mac:arm64' }))
  expect(mac.steps).toContainEqual({ if: '${{ !inputs.sign_macos }}', run: 'pnpm run package:desktop --unsigned' })
  const cleanup = mac.steps.find(step => step.if === 'always() && inputs.sign_macos')
  expect(cleanup?.run).toContain('apps/desktop/.env.macos')
})

it('runs the unsigned Windows job only when enabled', () => {
  const windows = desktop.jobs.windows!
  expect(windows).toHaveProperty('if', 'inputs.build_windows')
  expect(windows.steps).toContainEqual({ run: 'pnpm run package:desktop --unsigned' })
  expect(JSON.stringify(windows)).not.toContain('secrets.')
})

it('verifies the signed artifact on an independent Mac without waiting for Windows', () => {
  const verify = desktop.jobs['verify-macos']!
  expect(verify).toMatchObject({ needs: 'macos', if: 'inputs.sign_macos', 'runs-on': 'macos-15' })
  expect(verify).not.toHaveProperty('environment')
  expect(JSON.stringify(verify)).not.toContain('secrets.')
  const upload = desktop.jobs.macos!.steps.find(step => step.uses?.startsWith('actions/upload-artifact@'))!
  expect(upload.with!.name).toBe('veriDSH-desktop-mac-arm64')
  for (const file of ['.dmg', '.zip', '.zip.blockmap', 'stable-mac.yml']) {
    expect(upload.with!.path!.split('\n').some(line => line.endsWith(file))).toBe(true)
  }
  const download = verify.steps.find(step => step.uses?.startsWith('actions/download-artifact@'))
  expect(download?.with).toEqual({ name: upload.with!.name, path: 'dist' })
  expect(verify.steps.at(-1)?.run).toBe('node apps/desktop/scripts/verify-macos-release.mjs dist')
})

it('requires successful CLI checks and skips signing only on plain verified tags', () => {
  expect(release.on).toEqual({ push: { tags: ['v*-verified*'] } })
  for (const file of [ci, desktop, release]) expect(file.permissions).toEqual({ contents: 'read' })
  expect(release.jobs.ci).toEqual({ uses: './.github/workflows/veridsh-ci.yml' })
  expect(release.jobs.desktop).toEqual({
    if: "${{ !endsWith(github.ref_name, '-verified') }}",
    uses: './.github/workflows/veridsh-desktop.yml',
    secrets: 'inherit',
    with: { sign_macos: true, build_windows: false },
  })
  const publish = release.jobs.release!
  expect(publish).toMatchObject({ needs: ['ci', 'desktop'], permissions: { contents: 'write' } })
  expect(publish).toHaveProperty('if', [
    "needs.ci.result == 'success' && !cancelled() &&",
    "((endsWith(github.ref_name, '-verified') && needs.desktop.result == 'skipped') ||",
    "(!endsWith(github.ref_name, '-verified') && needs.desktop.result == 'success'))",
  ].join(' '))
  const script = publish.steps.at(-1)!.run!
  expect(script).toContain('gh release create "$tag" --verify-tag --draft')
  expect(script).toContain("jq -e '.isDraft'")
  expect(script).toContain('gh release upload "$tag" "${files[@]}" "$checksums"')
})

it('checks each CLI archive and includes either the source tree or all four signed Desktop files', () => {
  const script = release.jobs.release!.steps.at(-1)!.run!
  expect(script).toContain('for target in linux-x64 darwin-x64 darwin-arm64; do')
  expect(script).toContain('sha256sum --check "veriDSH-$target.tar.gz.sha256"')
  expect(script).toContain('files+=("veriDSH-$tag-$target.tar.gz")')
  expect(script).toContain('if [[ "$tag" == *-verified ]]; then')
  expect(script).toContain('source="veriDSH-$tag-src.tar.gz"')
  expect(script).toContain('archive --format=tar.gz --prefix=veriDSH/ "$GITHUB_SHA"')
  expect(script).toContain('files+=("$source")')
  expect(script).toContain('shopt -s failglob')
  const files = script.match(/files\+=\((veriDSH-[^)]+)\)/u)?.[1]
  expect(files?.trim().split(/\s+/u)).toEqual([
    'veriDSH-*-mac-arm64.dmg', 'veriDSH-*-mac-arm64.zip',
    'veriDSH-*-mac-arm64.zip.blockmap', 'stable-mac.yml',
  ])
  expect(script).not.toContain('.exe')
  expect(script).toContain('test "${#files[@]}" -eq 7')
})

it('includes the Wasm kernel and manifest in both release checksums', () => {
  const { steps } = release.jobs.release!
  expect(steps[0]).toMatchObject({ uses: 'actions/checkout@v4', with: { 'persist-credentials': false } })
  const script = steps.at(-1)!.run!
  for (const name of ['vh_dsh_wasm-$tag.wasm', 'wasm-manifest-$tag.json', 'veriDSH-$tag-SHA256SUMS.txt']) {
    expect(script).toContain(name)
  }
  expect(script).toContain('files+=("$wasm" "$manifest")')
  expect(script).toContain('sha256sum "${files[@]}" > "$checksums"')
})
